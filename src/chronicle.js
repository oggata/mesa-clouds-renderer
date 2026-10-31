// chronicle.js — 住民一人ひとりの来歴。
//
// ── なぜ要るか ──
// 街には出来事が絶えず起きているのに、**どれも1行流れて消えていた**。
// 財布を落とした、昇給した、友達になった、店を開いた — それぞれは面白いが、
// 「誰の話か」が積み上がらないので物語にならない。住民は pref (行きつけ) も
// rel (人間関係) も持っているのに、視聴者から見える形になっていなかった。
//
// ここでは出来事を住民ごとに数十件だけ覚えておく。チャットの `!story ミカ` で
// その人の来歴が読める。`!join` した視聴者が自分の分身の一生を追える、というのが
// いちばん効くところ。
//
// ── 覚えすぎない ──
// 住民は最大 1000 人。全員の全履歴を持つと保存ファイルが際限なく膨らむので、
// 1人 CAP 件の輪バッファにする。古いものから落ちるが、**節目 (mark=true) は
// 別枠で残す** — 引っ越してきた日や店を開いた日が消えると来歴の意味が無くなる。
//
// ── 捨てる前に数える ──
// 輪バッファから落ちた出来事は消えるが、**何度起きたか**は人物像そのもの
// (300日生きた住民と41日目の住民が同じ6行に見えてしまう)。
// そこで push のたびに「種類 × 相手」で回数と最初/最後の日だけ数えておく
// (Honcho の Summarizer に当たる。文章ではなく数で畳むので LLM も要らず、量も増えない)。
//   種類 = e.k (出来事の id 等) があればそれ、無ければアイコン
//   相手 = e.w (相手の名前)。誰との話かが分かる出来事だけ渡す
// 1人 TALLY_CAP 種類まで。あふれたら回数のいちばん少ないものから落とす。

'use strict';

const CAP      = 24;   // ふつうの出来事をいくつ覚えるか
const MARK_CAP = 8;    // 節目 (誕生・起業・就職など) をいくつ覚えるか
const TALLY_CAP = 32;  // 「何度起きたか」を何種類まで数えるか

/**
 * 出来事を1件足す。
 *   e = { day, icon, ja, en, mark }
 * mark=true は「節目」。別枠に積んで、古い出来事に押し出されないようにする。
 */
function push(a, e) {
  if (!a) return;
  if (!e.nt) tally(a, e);   // nt = 回数に数えない (夜の振り返りの気づき等。別の所で根拠つきで読める)
  if (e.mark) {
    (a.marks || (a.marks = [])).push(e);
    while (a.marks.length > MARK_CAP) a.marks.shift();
    return;
  }
  (a.log || (a.log = [])).push(e);
  while (a.log.length > CAP) a.log.shift();
}

// 回数の帳簿。a.tally[key] = [回数, 最初の日, 最後の日, アイコン, 最後の ja, 最後の en, 相手, 文面が変わったか]
function tally(a, e) {
  const key = (e.k || e.icon || '?') + (e.w ? '|' + e.w : '');
  const T = a.tally || (a.tally = {});
  const t = T[key];
  if (t) {
    if (t[4] !== e.ja) t[7] = 1;   // 文面が毎回違う種類 (目撃・実験など) の印
    t[0]++; t[2] = e.day; t[4] = e.ja; t[5] = e.en; return;
  }
  T[key] = [1, e.day, e.day, e.icon || '', e.ja || '', e.en || '', e.w || ''];
  const ks = Object.keys(T);
  if (ks.length > TALLY_CAP) {
    // 回数がいちばん少なく、最後に起きたのがいちばん古いものを落とす (いま足したものは残す)
    let drop = null;
    for (const k of ks) {
      if (k === key) continue;
      if (!drop || T[k][0] < T[drop][0] || (T[k][0] === T[drop][0] && T[k][2] < T[drop][2])) drop = k;
    }
    delete T[drop];
  }
}

// 種類ごとの短い名前。[相手つき ja, en, 相手なし ja, en]
//   相手なしは「相手の名前が無い古い保存」から数え直した分 (いろんな相手の合計)。
//   最後の一文をそのまま使うと、最後の相手との回数に見えてしまう。
//   ここに無い種類は最後の一文をそのまま使う (出来事は種類ごとに一文が決まっている)。
const KIND = {
  '🍻': ['と出かけた', 'outings with', '誰かと出かけた', 'outings'],
  '💸': ['に貸した', 'lent to', 'お金を貸した', 'lent money'],
  '🧾': ['が返してくれた', 'repaid by', '貸したお金が返ってきた', 'got repaid'],
  '🤝': ['と友達になった', 'befriended', '友達ができた', 'made friends'],
  '💢': ['と険悪になった', 'fell out with', '誰かと険悪になった', 'fell out'],
  // 相手を持たないが、文面が毎回違う種類。最後の一文を出すと「同じことが何度も」に見える
  '👁': [null, null, '何かを目撃した', 'witnessed something'],
  '🧪': [null, null, '研究の実験をした', 'ran experiments'],
  '🔎': [null, null, '素材を見つけた', 'found materials'],
  '🔧': [null, null, '発明した', 'invented things'],
  '💡': [null, null, '発明した', 'invented things'],
  '🏗': [null, null, '店を開いた', 'opened shops'],
  '🕯': [null, null, '亡くなった人を見つけた', 'found someone dead'],
};

/**
 * 回数の多い順の要約。min 回以上起きたものだけ、n 行まで。
 *   例: 「🍻 タロウと出かけた 14回 (Day3〜Day88)」「🧪 実験した 23回」
 */
function summary(a, ja, n, min) {
  const T = a.tally;
  if (!T) return [];
  const rows = Object.values(T).filter(t => t[0] >= (min || 2))
    .sort((x, y) => (y[0] - x[0]) || (y[2] - x[2])).slice(0, n || 5);
  return rows.map(([cnt, d0, d1, icon, lj, le, w, varied]) => {
    const K = KIND[icon];
    const what = (w && K && K[0]) ? (ja ? `${w}${K[0]}` : `${K[1]} ${w}`)
               : K ? (ja ? K[2] : K[3])
               : varied ? (ja ? `${lj} など` : `${le} etc.`)   // 一文が毎回違う、名前の無い種類
               : (ja ? lj : le);
    const span = d0 === d1 ? `Day${d0 + 1}` : `Day${d0 + 1}〜${d1 + 1}`;
    return ja ? `${icon} ${what} ${cnt}回 (${span})` : `${icon} ${what} x${cnt} (${span})`;
  });
}

/** 節目と出来事を日付順に並べた1本の年表。 */
function timeline(a) {
  const all = [...(a.marks || []), ...(a.log || [])];
  return all.sort((x, y) => (x.day - y.day) || 0);
}

/** 表示用の行。n 件まで、新しいものを優先して古い順に並べる。 */
function lines(a, ja, n) {
  const t = timeline(a);
  const take = t.slice(Math.max(0, t.length - (n || 10)));
  return take.map(e => `Day${e.day + 1} ${e.icon} ${ja ? e.ja : e.en}`);
}

/** 保存用。日付と本文だけ残す (アイコンは再生成できないので持つ)。 */
function serialize(a) {
  const pack = arr => (arr && arr.length)
    ? arr.map(e => [e.day, e.icon, e.ja, e.en]) : undefined;
  const l = pack(a.log), m = pack(a.marks);
  const t = (a.tally && Object.keys(a.tally).length) ? a.tally : undefined;
  return (l || m || t) ? { l, m, t } : undefined;
}

function restore(a, sv) {
  if (!sv) return;
  const un = arr => (arr || []).map(([day, icon, ja, en]) => ({ day, icon, ja, en }));
  if (sv.l) a.log = un(sv.l);
  if (sv.m) a.marks = un(sv.m).map(e => ({ ...e, mark: true }));
  // 回数の帳簿。古い保存には無いので、そのときは残っている来歴から数え直す
  //   (落ちた分は数えられないが、ゼロから始めるより実態に近い)。
  if (sv.t && typeof sv.t === 'object') a.tally = sv.t;
  else for (const e of timeline(a)) tally(a, e);
}

module.exports = { CAP, MARK_CAP, TALLY_CAP, push, timeline, lines, summary, serialize, restore };
