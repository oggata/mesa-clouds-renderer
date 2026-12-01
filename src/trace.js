// trace.js — 街の動きを JSONL に書き出す (説明資料の俯瞰図・GIF を作るため)。
//
//   TRACE_FILE=out.jsonl  … 有効にする (既定 OFF)
// 書くもの (1 行 1 JSON):
//   {t:'map', grid, map, roadClass, structs, types}   … 最初に 1 回。セルの種類と建物
//   {t:'pos', k, h, d, a:[[i,x,y,th,in,act,spd], …]}  … 住民の位置 (TRACE_N 人、窓の中だけ)
//   {t:'path', k, i, path, dest}                      … 経路を引き直した瞬間 (C)
//   {t:'dec', k, h, d, i, aid, key, kind, type}       … 行き先が変わった瞬間 (B)。i は agents の添字で、
//                                                       住民が街を出ると詰まってずれるので、人を追うときは aid を使う
//   {t:'who', aid, name, traits, home, work, school, age}  … 住民を初めて見たとき (1 人 1 回)
//   {t:'loc', d, h, a:{aid: 'H'|'W'|'P:型名'|'O'}}       … 10 分ごと、TRACE_N 人がいま実際に居る所
//   {t:'day', d, pop, shops:[[r,c,typeIdx,visits累計,born], …]} … 日が変わったとき (店の開業・閉店と来店)
//   dec の why … 選択の決め手 (server.js vecWhy。項ごとの点と、その項が無ければ行き先が変わったか)
//   {t:'viol', k, i, x, y, th}                       … 壁への踏み出し (その一歩は取り消された)
//   {t:'fpv', k, i, img, act, spd, turn, x, y, th, gx, gy} … 1 人の目線 64x64 (D、base64 の RGB)
// ★ 乱数は引かない。記録のために住民の状態を書き換えない (_tr* の印だけ付ける)。

'use strict';
const fs = require('fs');

function create(file, cfg) {
  const fd = fs.openSync(file, 'w');
  return { fd, cfg, fpvN: 0, n: 0 };
}
const put = (T, o) => { fs.writeSync(T.fd, JSON.stringify(o) + '\n'); T.n++; };
const r3 = v => Math.round(v * 1000) / 1000;

/** 最初に 1 回。map は MAP[r][c] (行 r = 住民の x) */
function header(T, o) { put(T, Object.assign({ t: 'map' }, o)); }

/**
 * 毎 tick。ctx = {k: tick, h: 時刻, d: 日 (起動からの), agents, inWin: 位置を書く窓の中か,
 *   indoors(a), vecKey(a), vecKind(a), act(a) → {act, speed, stop} | null, fpv(a) → Uint8Array | null}
 */
function tick(T, ctx) {
  const c = T.cfg, A = ctx.agents, N = Math.min(c.n, A.length);
  if (ctx.day && ctx.d !== T.lastD) { T.lastD = ctx.d; put(T, Object.assign({ t: 'day', d: ctx.d }, ctx.day())); }
  const slot = ctx.d * 144 + Math.floor(ctx.h * 6);
  if (ctx.loc && N > 0 && slot !== T.lastSlot) {
    T.lastSlot = slot;
    const m = {};
    for (let i = 0; i < N; i++) m[A[i].aid] = ctx.loc(A[i]);
    put(T, { t: 'loc', d: ctx.d, h: r3(ctx.h), a: m });
  }
  for (let i = 0; i < N; i++) {
    const a = A[i];
    if (ctx.who && !a._trWho) { a._trWho = true; put(T, Object.assign({ t: 'who', aid: a.aid }, ctx.who(a))); }
    // 行き先の決定 (B)。窓の外でも書く (1 日の過ごし方を見るため)
    const key = ctx.vecKey(a);
    if (key !== a._trKey) {
      a._trKey = key;
      const o = { t: 'dec', k: ctx.k, h: r3(ctx.h), d: ctx.d, i, aid: a.aid, key, kind: ctx.vecKind(a), type: ctx.vecType(a) };
      const why = ctx.vecWhy ? ctx.vecWhy(a) : null;
      if (why) o.why = why;
      put(T, o);
    }
    if (!ctx.inWin) continue;
    // 経路 (C)。配列が差し替わったときだけ
    if (a.path && a.path !== a._trPath) {
      a._trPath = a.path;
      put(T, { t: 'path', k: ctx.k, i, path: a.path, dest: a.navDest || null });
    }
  }
  if (ctx.inWin && ctx.k % c.every === 0) {
    const rows = [];
    for (let i = 0; i < N; i++) {
      const a = A[i], o = ctx.act(a);
      rows.push([i, r3(a.x), r3(a.y), r3(a.th), ctx.indoors(a) ? 1 : 0,
        o ? o.act : -1, o && o.speed != null ? r3(o.speed) : -1,
        a.gx != null ? r3(a.gx) : null, a.gy != null ? r3(a.gy) : null]);
    }
    put(T, { t: 'pos', k: ctx.k, h: r3(ctx.h), d: ctx.d, a: rows });
  }
  // 目線 (D)。1 人だけ、外を歩いている間に fpvMax 枚まで
  if (ctx.inWin && c.fpvAgent >= 0 && T.fpvN < c.fpvMax && c.fpvAgent < N) {
    const a = A[c.fpvAgent];
    if (!ctx.indoors(a) && a.path) {
      const img = ctx.fpv(a);
      if (img) {
        const o = ctx.act(a);
        put(T, { t: 'fpv', k: ctx.k, i: c.fpvAgent, img: Buffer.from(img).toString('base64'),
          act: o ? o.act : -1, spd: o && o.speed != null ? r3(o.speed) : -1, turn: o && o.turn != null ? r3(o.turn) : null,
          x: r3(a.x), y: r3(a.y), th: r3(a.th), gx: a.gx != null ? r3(a.gx) : null, gy: a.gy != null ? r3(a.gy) : null });
        T.fpvN++;
      }
    }
  }
}

/** 進もうとした先が通れず、その一歩を取り消した (壁への踏み出し)。全員・全時刻 */
function viol(T, k, i, a) { put(T, { t: 'viol', k, i, x: r3(a.x), y: r3(a.y), th: r3(a.th) }); }

function close(T) { fs.closeSync(T.fd); return T.n; }

module.exports = { create, header, tick, viol, close };
