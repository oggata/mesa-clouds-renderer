// sight.js — 店の前を通ったとき、目に映った店先を MobileCLIP に通して「この店の印象」を覚える。
//
// taste.js の好みは**種類ごと**の見た目 (写真 1 枚を事前に埋め込んだもの) なので、
// 同じ種類の店はどれも同じに見える。ここでは住民の目線をその場で描いて推論し、
// 「いま見たこの店は、同じ種類の店がふだん見える姿より、自分の好みに近いか」を店ごとに持つ。
//   ・角度・距離、手前の人だかり、隣の建物や木が写り込むので、同じ種類でも店ごとに違う
//   ・推論は重い (MobileCLIP-S0 の画像側で 1 枚 ~50ms) ので、呼ぶ側が回数を絞る
//     (店の前を通ったときだけ / 1 人 1 日 perDay 枚まで / 街全体で every tick に 1 枚)
//
// ── 印象の測り方 ───────────────────────────────────────────────────────────
// 目線の絵は写真とは別物 (レイキャスタの粗い絵、空と床が大きく写る) なので、
// 埋め込みを写真の埋め込み (taste.js の S.emb) と直接比べると、絵と写真の差ばかりが出る。
// そこで**絵どうしで**比べる:
//   1. 絵の埋め込みを、これまでに撮った全部の絵の平均で中心化する (絵らしさを消す)
//   2. その店の種類の絵の平均を引く → 「この種類にしては、どう見えたか」だけが残る
//   3. 住民の好みのベクトル (taste.js と同じ式) との内積を、全員ぶんの散らばりで z 値にする
// 平均は撮るたびに更新するので、撮り始めはぶれる。種類ごとに minShots 枚たまるまでは印象を付けない。
//
// ★ 乱数は引かない。誰を撮るかは呼ぶ側が順番で決める。
// ★ 印象は住民のメモリにだけ持ち、街の保存には入れない (再起動で忘れる)。

'use strict';

const DEFAULTS = Object.freeze({
  minShots: 3,     // 種類ごとにこれだけ絵がたまるまで印象を付けない
  minDev:   10,    // 散らばり (z の分母) はこれだけ溜まるまで仮の値を使う
  devInit:  0.05,  // そのときの仮の散らばり
  clamp:    2.5,   // 印象 (z) の上限
  keepDays: 3,     // 見てから何日で忘れるか
  ema:      0.5,   // 同じ店を見直したとき、新しい印象をどれだけ混ぜるか
  maxShops: 24,    // 1 人が覚えていられる店の数 (古いものから忘れる)
});

const unit = v => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** ort … onnxruntime-node / modelPath … MobileCLIP-S0 の vision_model.onnx (fp32。量子化版は壊れている) */
async function create(ort, modelPath, cfg) {
  const sess = await ort.InferenceSession.create(modelPath);
  return {
    ort, sess, inName: sess.inputNames[0], outName: sess.outputNames[0], size: 256,
    cfg: Object.assign({}, DEFAULTS, cfg || {}),
    mu: null, nAll: 0,              // 全部の絵の平均 (1.)
    typeMean: new Map(),            // typeIdx → {m, n} 中心化した絵の、種類ごとの平均 (2.)
    dev: { n: 0, s: 0, s2: 0 },     // 内積の散らばり (3.)
    stats: { shots: 0, ms: 0, imp: 0, impS: 0, impS2: 0, byType: {} },
  };
}

/** chw … 0〜1 の CHW (size×size、MobileCLIP の前処理は 1/255 だけで正規化しない) → 単位ベクトル 512 */
async function embed(S, chw) {
  const t0 = Date.now();
  const x = new S.ort.Tensor('float32', chw, [1, 3, S.size, S.size]);
  const out = await S.sess.run({ [S.inName]: x });
  S.stats.shots++; S.stats.ms += Date.now() - t0;
  return unit(Float32Array.from(out[S.outName].data));
}

// 住民の好みのベクトル。taste.js の scores() と同じ式 (人柄の文 + Σ w × 種類の見た目)。
function tasteVec(T, TASTE, a) {
  TASTE.scores(T, a);                       // a._tasteBase / a.taste を用意させる
  const v = new Float32Array(T.dim);
  if (a._tasteBase) v.set(a._tasteBase);
  const w = (a.taste && a.taste.w) || {};
  for (const n in w) {
    const e = T.emb[T.typeNames.indexOf(n)];
    if (e) for (let i = 0; i < T.dim; i++) v[i] += w[n] * e[i];
  }
  return unit(v);
}

/**
 * 撮った絵 e (embed の戻り値) から、住民 a にとってのこの店の印象 (z 値) を出す。
 * 平均と散らばりはここで更新する。まだ測れないときは null。
 */
function impress(S, T, TASTE, a, typeIdx, e) {
  const c = S.cfg, D = e.length;
  if (!S.mu) S.mu = new Float32Array(D);
  // 1. 絵らしさを消す (更新前の平均で)
  const x = Float32Array.from(e, (v, i) => v - S.mu[i]);
  S.nAll++;
  for (let i = 0; i < D; i++) S.mu[i] += (e[i] - S.mu[i]) / S.nAll;
  if (S.nAll < 2) return null;
  unit(x);
  // 2. 種類の平均を引く
  let tm = S.typeMean.get(typeIdx);
  if (!tm) { tm = { m: new Float32Array(D), n: 0 }; S.typeMean.set(typeIdx, tm); }
  const ready = tm.n >= c.minShots;
  const dv = Float32Array.from(x, (v, i) => v - tm.m[i]);
  tm.n++;
  for (let i = 0; i < D; i++) tm.m[i] += (x[i] - tm.m[i]) / tm.n;
  if (!ready) return null;
  // 3. 好みとの内積を z に
  const raw = dot(dv, tasteVec(T, TASTE, a));
  const d = S.dev; d.n++; d.s += raw; d.s2 += raw * raw;
  const sd = d.n >= c.minDev ? Math.sqrt(Math.max(1e-8, d.s2 / d.n - (d.s / d.n) ** 2)) : c.devInit;
  const z = Math.max(-c.clamp, Math.min(c.clamp, raw / sd));
  const st = S.stats; st.imp++; st.impS += z; st.impS2 += z * z;
  return z;
}

/** 印象を覚える。同じ店を見直したら混ぜる。 */
function remember(S, a, key, z, day) {
  const m = (a.sight || (a.sight = { m: {}, day, n: 0 })).m;
  const e = m[key];
  m[key] = { z: e ? e.z + S.cfg.ema * (z - e.z) : z, day, seen: (e ? e.seen : 0) + 1 };
  const keys = Object.keys(m);
  if (keys.length > S.cfg.maxShops) {
    keys.sort((p, q) => m[p].day - m[q].day);
    for (const k of keys.slice(0, keys.length - S.cfg.maxShops)) delete m[k];
  }
}

/** 日が替わったら古い印象を忘れる。 */
function forget(S, a, day) {
  const m = a.sight && a.sight.m;
  if (!m) return;
  for (const k in m) if (day - m[k].day >= S.cfg.keepDays) delete m[k];
}

/** その店の印象 (無ければ 0)。 */
const of = (a, key) => (a.sight && a.sight.m[key] ? a.sight.m[key].z : 0);

/** 今日もう見たか。 */
const seenToday = (a, key, day) => !!(a.sight && a.sight.m[key] && a.sight.m[key].day === day);

function report(S) {
  const st = S.stats;
  return {
    shots: st.shots, msPerShot: st.shots ? +(st.ms / st.shots).toFixed(1) : null,
    impressions: st.imp,
    impMean: st.imp ? +(st.impS / st.imp).toFixed(3) : null,
    impSd: st.imp ? +Math.sqrt(Math.max(0, st.impS2 / st.imp - (st.impS / st.imp) ** 2)).toFixed(3) : null,
    typesSeen: S.typeMean.size,
  };
}

module.exports = { DEFAULTS, create, embed, impress, remember, forget, of, seenToday, report, tasteVec };
