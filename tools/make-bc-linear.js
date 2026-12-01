#!/usr/bin/env node
'use strict';
// make-bc-linear.js — data/bc の aux だけで線形の歩行方策を当てて、bc_policy.onnx の形で書く。
//
//   node tools/make-bc-linear.js [--data=data/bc] [--out=<dir>] [--iters=600] [--force]
//
// ── なぜ要るか ──
// 本物の CNN は colab/bc_walk_policy.ipynb で学習する (手元に torch が無い)。その間、
// server.js の MOVE_MODE=bc (読み込み / 観測の組み立て / バッチ推論 / 曲がりながら進む /
// 速度頭) は**一度も動かさずに置かれる**ことになる。配線の間違いは学習の失敗と見分けが
// つかないので、先に潰しておく (make-dummy-hlp.js と同じ考え)。
//
// ただしでたらめな重みではなく、**aux (compass など) だけのロジスティック回帰**を実際に
// 当てる。「画像を見ない模倣でどこまで歩けるか」の下限になるので、CNN の比較相手にもなる
// (tools/bc-eval.js で pursuit / これ / CNN を並べる)。
//
// 出すグラフ (入出力の名前と形は server.js loadBcPolicy と同じ):
//   image (n,3,H,W) ─ReduceMean×0─┐        ※画像は**使わない**。入力に載せるためだけに繋ぐ
//   aux (n,A) ─Gemm─────────────── Add ─→ logits (n,3)
//   aux (n,A) ─Gemm─ Sigmoid ───────────→ speed  (n,1)
//
// ★ onnx も torch も要らないように、ONNX の protobuf を直に書いている (make-dummy-hlp.js と同じ)。

const fs = require('fs'), path = require('path');
const BC = require('../src/bc.js');
const arg = (k, d) => { const a = process.argv.find(v => v.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const DATA  = arg('data', path.join(__dirname, '..', 'data', 'bc'));
const OUT   = arg('out', path.join(__dirname, '..', 'data'));
const ITERS = +arg('iters', 600);

// ── データ ──
const d = BC.loadAll(DATA, { fields: ['aux', 'act', 'info'] });
const idx = d.index, N = d.n, A = idx.aux_dim, K = idx.info_cols.length;
const SPD = idx.info_cols.indexOf('speed'), BLK = idx.info_cols.indexOf('blocked');
// 左右反転で水増し (ノートブックの flip_aux と同じ並び。aux の並びは server.js buildAux)
const NEG = [0, 7], SWAP = [[4, 5], [10, 11], [12, 13]], AFLIP = [0, 2, 1];
// ★ 全方位ふさがり (blocked) の行は行動の学習から外す (Y=-1)。お手本はこのとき住民 id の
//   文字コードの偶奇で回頭の向きを決めるので、観測からは当てられない (ノートブックと同じ扱い)。
//   速度の学習には残す。
const X = [], Y = [], S = [];
for (let i = 0; i < N; i++){
  const a = Array.from(d.aux.subarray(i * A, (i + 1) * A));
  const f = a.slice(); for (const k of NEG) f[k] = -f[k]; for (const [p, q] of SWAP) [f[p], f[q]] = [f[q], f[p]];
  const blk = d.info[i * K + BLK] > 0.5;
  X.push(a, f); Y.push(blk ? -1 : d.act[i], blk ? -1 : AFLIP[d.act[i]]);
  const s = d.info[i * K + SPD]; S.push(s, s);
}
const M = X.length;
const cnt = [0, 0, 0]; for (const y of Y) if (y >= 0) cnt[y]++;
const MY = cnt[0] + cnt[1] + cnt[2];
// クラスの重み = 頻度の逆数の平方根 (ノートブックと同じ。「そのまま」が数 % しか無いため)
const cw = cnt.map(c => Math.sqrt(MY / Math.max(1, c))); const cwm = cw.reduce((s, v) => s + v, 0) / 3;
for (let k = 0; k < 3; k++) cw[k] /= cwm;

// ── 学習 (全件の勾配降下 + Adam。16 次元なので一瞬) ──
function adam(n){ return { m: new Float64Array(n), v: new Float64Array(n), t: 0 }; }
function step(p, g, st, lr){
  st.t++; const b1 = 0.9, b2 = 0.999;
  for (let i = 0; i < p.length; i++){
    st.m[i] = b1 * st.m[i] + (1 - b1) * g[i]; st.v[i] = b2 * st.v[i] + (1 - b2) * g[i] * g[i];
    p[i] -= lr * (st.m[i] / (1 - b1 ** st.t)) / (Math.sqrt(st.v[i] / (1 - b2 ** st.t)) + 1e-8);
  }
}
const Wl = new Float64Array((A + 1) * 3), Ws = new Float64Array(A + 1);   // 最後の行がバイアス
const sl = adam(Wl.length), ss = adam(Ws.length);
for (let it = 0; it < ITERS; it++){
  const gl = new Float64Array(Wl.length), gs = new Float64Array(Ws.length);
  for (let n = 0; n < M; n++){
    const x = X[n], z = [0, 0, 0];
    if (Y[n] >= 0){
    for (let k = 0; k < 3; k++){ let v = Wl[A * 3 + k]; for (let j = 0; j < A; j++) v += x[j] * Wl[j * 3 + k]; z[k] = v; }
    const mx = Math.max(...z), e = z.map(v => Math.exp(v - mx)), se = e[0] + e[1] + e[2];
    const w = cw[Y[n]] / MY;
    for (let k = 0; k < 3; k++){
      const g = w * (e[k] / se - (k === Y[n] ? 1 : 0));
      for (let j = 0; j < A; j++) gl[j * 3 + k] += g * x[j];
      gl[A * 3 + k] += g;
    }
    }
    let u = Ws[A]; for (let j = 0; j < A; j++) u += x[j] * Ws[j];
    const p = 1 / (1 + Math.exp(-u)), gsp = 2 * (p - S[n]) * p * (1 - p) / M;
    for (let j = 0; j < A; j++) gs[j] += gsp * x[j];
    gs[A] += gsp;
  }
  step(Wl, gl, sl, 0.05); step(Ws, gs, ss, 0.05);
}
// 当てはまり (学習データ上。検証はノートブック側の仕事)
let ok = 0, mae = 0; const conf = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
for (let n = 0; n < M; n++){
  const x = X[n], z = [0, 1, 2].map(k => { let v = Wl[A * 3 + k]; for (let j = 0; j < A; j++) v += x[j] * Wl[j * 3 + k]; return v; });
  let u0 = Ws[A]; for (let j = 0; j < A; j++) u0 += x[j] * Ws[j]; mae += Math.abs(1 / (1 + Math.exp(-u0)) - S[n]);
  if (Y[n] < 0) continue;
  const p = z.indexOf(Math.max(...z)); ok += p === Y[n]; conf[Y[n]][p]++;
}
console.log(`aux 線形: ${N}件 (反転込み ${M}, blocked を除いて ${MY})  一致 ${(ok / MY * 100).toFixed(1)}%  速度 MAE ${(mae / M).toFixed(3)}`);
console.log('  混同行列 (行=お手本 列=予測)', JSON.stringify(conf));

// ── protobuf の最小エンコーダ (make-dummy-hlp.js と同じ) ──
const varint = n => { const o = []; let v = BigInt(n); do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; o.push(b); } while (v); return Buffer.from(o); };
const tag    = (f, wire) => varint((f << 3) | wire);
const lenf   = (f, buf) => Buffer.concat([tag(f, 2), varint(buf.length), buf]);
const varf   = (f, n)   => Buffer.concat([tag(f, 0), varint(n)]);
const strf   = (f, s)   => lenf(f, Buffer.from(s, 'utf8'));
const cat    = (...b)   => Buffer.concat(b.filter(Boolean));
const tensor = (name, dims, floats) => {
  const raw = Buffer.alloc(floats.length * 4);
  floats.forEach((v, i) => raw.writeFloatLE(v, i * 4));
  return cat(...dims.map(dd => varf(1, dd)), varf(2, 1), strf(8, name), lenf(9, raw));
};
const dim   = dd => lenf(1, typeof dd === 'string' ? strf(2, dd) : varf(1, dd));
const vinfo = (name, dims) => cat(strf(1, name), lenf(2, lenf(1, cat(varf(1, 1), lenf(2, cat(...dims.map(dim)))))));
let _seq = 0;
const node = (op, ins, outs, attrs) => cat(...ins.map(i => strf(1, i)), ...outs.map(o => strf(2, o)),
  strf(3, `${op}_${_seq++}`), strf(4, op), ...(attrs || []));
// AttributeProto { name=1, i=3, ints=8, type=20 }  INT=2 / INTS=7
const attrInts = (name, ints) => lenf(5, cat(strf(1, name), ...ints.map(i => varf(8, i)), varf(20, 7)));
const attrInt  = (name, i) => lenf(5, cat(strf(1, name), varf(3, i), varf(20, 2)));

const H = idx.img_h, W = idx.img_w;
const graph = cat(
  lenf(1, node('ReduceMean', ['image'], ['img_m'], [attrInts('axes', [1, 2, 3]), attrInt('keepdims', 1)])),
  lenf(1, node('Reshape', ['img_m', 'shape_n1'], ['img_v'])),
  lenf(1, node('Mul', ['img_v', 'zero'], ['img_z'])),
  lenf(1, node('Gemm', ['aux', 'Wl', 'bl'], ['l0'])),
  lenf(1, node('Add', ['l0', 'img_z'], ['logits'])),
  lenf(1, node('Gemm', ['aux', 'Ws', 'bs'], ['s0'])),
  lenf(1, node('Sigmoid', ['s0'], ['speed'])),
  strf(2, 'bc_aux_linear'),
  lenf(5, tensor('Wl', [A, 3], Array.from(Wl.subarray(0, A * 3)))),
  lenf(5, tensor('bl', [3], Array.from(Wl.subarray(A * 3)))),
  lenf(5, tensor('Ws', [A, 1], Array.from(Ws.subarray(0, A)))),
  lenf(5, tensor('bs', [1], [Ws[A]])),
  lenf(5, tensor('zero', [1], [0])),
  // Reshape の形 [-1,1] は int64 (data_type=7) の初期値で渡す
  lenf(5, cat(varf(1, 2), varf(2, 7), strf(8, 'shape_n1'), lenf(9, (() => { const b = Buffer.alloc(16); b.writeBigInt64LE(-1n, 0); b.writeBigInt64LE(1n, 8); return b; })()))),
  lenf(11, vinfo('image', ['n', 3, H, W])),
  lenf(11, vinfo('aux', ['n', A])),
  lenf(12, vinfo('logits', ['n', 3])),
  lenf(12, vinfo('speed', ['n', 1])),
);
const model = cat(varf(1, 8), strf(2, 'make-bc-linear'), lenf(7, graph), lenf(8, cat(strf(1, ''), varf(2, 17))));

fs.mkdirSync(OUT, { recursive: true });
const op = path.join(OUT, 'bc_policy.onnx'), mp = path.join(OUT, 'bc_policy_meta.json');
// ★ **学習済みの CNN を踏まない。** data/ が既定の出力先なので、上書きすると Colab の学習が消える
if (fs.existsSync(mp) && !process.argv.includes('--force')){
  let ex = null; try { ex = JSON.parse(fs.readFileSync(mp, 'utf8')); } catch {}
  if (!ex || ex.baseline !== 'aux_linear'){
    console.error(`✗ ${mp} に学習済みらしいメタがある。上書きしない (本当に置き換えるなら --force、別の場所なら --out=<dir>)`);
    process.exit(1);
  }
}
fs.writeFileSync(op, model);
fs.writeFileSync(mp, JSON.stringify({
  model_type: 'bc_walk_policy', baseline: 'aux_linear', dummy: true, schema: idx.schema,
  _note: '画像を見ない aux だけの線形モデル。配線の確認と、CNN の比較相手 (下限) のためのもの。',
  actions: idx.actions, motion: 'turn_while_walking',
  render: idx.render, aux_spec: idx.aux_spec, aux_layout: idx.aux_layout, rot_per_tick: idx.rot_per_tick,
  expert: idx.expert, world: idx.world,
  trained_on: { n: N, fit_acc: +(ok / MY).toFixed(4), speed_mae: +(mae / M).toFixed(4) },
}, null, 1));
console.log(`✓ ${op} (${model.length}B) + ${path.basename(mp)}`);
