// bpol.js — 意思決定 (B 層) の小さい方策。vec の選び方 (VEC.match) を、性格を条件にした小さい網に真似させる。
//
// 住民の頭は 5 段: A 人格・記憶 / B 意思決定 / C 経路 (A*) / D 動作スキル / 横に認識。
// D (歩く・避ける) は src/bc.js で手書きの pursuit を CNN に真似させた。ここは B で、やり方も同じ
// (behavioral cloning → 必要なら DAgger):
//   B_RECORD=1  … vec で暮らしながら「状態 + 候補 → vec が選んだ候補」を data/bpol/ に書く
//   B_MODE=net  … data/bpol.json の網で選ぶ。無ければ vec のまま
//   学習は colab/b_policy.ipynb (numpy と torch だけ。手元の CPU で数分)
//
// ── 何を真似させるか ──
// vec は 「欲求ベクトル d(状態, 性格) と 場所の提供ベクトル A の内積 − 移動の手間 + 馴染み + 揺らぎ」
// の argmax。網は **d を自分で作る**: 生の状態 (空腹・疲れ・時刻・時代・性格 …) から
// 学んだ欲求ベクトル D を出し、候補ごとに  score = Σ_c D_c·A_c + R(状態, 候補)  を付ける。
//   ・D は vec の欲求ベクトルと同じ 11 チャンネルなので、読める (「この人は今 何をしたいか」)
//   ・R は移動の手間・馴染み・続ける上乗せなど、内積で書けない残り
//   ・候補は**特徴で**表す (場所の名前や番号ではない) ので、新しい種類の建物にも点が付く
// 手書きの desire() を入力に**入れない**のが肝。入れると網は内積をなぞるだけになり、
// 後で報酬から学び直す (vec にない好みを覚える) 余地が無くなる。
//
// ★ 乱数は引かない (推論は argmax、記録は住民ごとの回数で間引く)。B_RECORD / B_MODE が無ければ
//   server.js からは何も呼ばれず、既定の挙動は変わらない。
// ★ 推論は純粋な JS (行列の掛け算だけ)。vecDecide は同期で呼ばれるので ONNX (非同期) は使えない。
//   網は 1 候補あたり数千回の積和しかないので、100 人 × 40 候補を毎秒やっても軽い。

'use strict';

const fs = require('fs'), path = require('path');
const { npyBuffer } = require('./bc.js');
const VEC = require('./vec.js');

const SCHEMA = 1;
const KINDS = ['place', 'home', 'shelter', 'work', 'walk'];
// 状態の列。**順番を変えるときは SCHEMA を上げる** (ノートブックが列名で引く)
const S_COLS = [
  'hunger', 'fatigue', 'supply', 'bored', 'sick',
  ...VEC.LIFE.map(k => 'vn_' + k),
  'hour_sin', 'hour_cos', 'hour', 'weekend',
  'era0', 'era1', 'era2', 'era3',
  'worker', 'student', 'duty_shift', 'chrono',
  'curiosity', 'gourmet', 'sociability', 'diligence', 'thrift', 'enterprise', 'honesty', 'homebody',
];
// 候補の列
const C_COLS = [
  ...VEC.CH.map(c => 'A_' + c.id),
  'dist', 'fam', 'jit', 'price', 'current',
  ...KINDS.map(k => 'k_' + k),
];
const S_DIM = S_COLS.length, C_DIM = C_COLS.length;
const INFO_COLS = ['agent', 'tick', 'K', 'era', 'switch'];
const DIST_SCALE = 10;     // 距離 (セル) を割る値。街は 32 セル四方なので 0〜4 ほどに収まる

// s = server.js の vecDesire が VEC.desire に渡すものと同じ材料 (+ 性格 8)
function stateFeatures(s, out){
  const f = out || new Float32Array(S_DIM);
  let i = 0;
  f[i++] = s.hunger; f[i++] = s.fatigue; f[i++] = s.supply; f[i++] = s.bored; f[i++] = s.sick;
  for (const k of VEC.LIFE) f[i++] = s.vn[k] || 0;
  const th = s.hour / 24 * Math.PI * 2;
  f[i++] = Math.sin(th); f[i++] = Math.cos(th); f[i++] = s.hour / 24; f[i++] = s.weekend ? 1 : 0;
  for (let e = 0; e < 4; e++) f[i++] = s.era === e ? 1 : 0;
  f[i++] = s.worker ? 1 : 0; f[i++] = s.student ? 1 : 0; f[i++] = s.dutyShift || 0; f[i++] = s.chrono || 0;
  for (let t = 0; t < 8; t++) f[i++] = s.traits[t];
  return f;
}
function candFeatures(k, current, out, off){
  const f = out || new Float32Array(C_DIM), o = off || 0;
  let i = o;
  for (let c = 0; c < VEC.NC; c++) f[i++] = k.A[c];
  f[i++] = k.dist / DIST_SCALE; f[i++] = k.fam || 0; f[i++] = k.jit || 0; f[i++] = k.price || 0;
  f[i++] = k.key === current ? 1 : 0;
  for (const kd of KINDS) f[i++] = k.kind === kd ? 1 : 0;
  return f;
}

// ── 記録 ──
// 1 件 = 1 回の決定。候補の数は決定ごとに違うので、候補は全件を縦に積み、off で区切る:
//   <name>_s.npy (n, S) / <name>_c.npy (Σk, C) / <name>_off.npy (n+1,) int32 / <name>_y.npy (n,) int32 (選んだ候補の番号)
//   <name>_info.npy (n, 5) = agent, tick, K, era, switch (vec が行き先を変えた決定なら 1)
//   <name>_cs.npy (Σk,) = vec が各候補に付けた点 / <name>_d.npy (n, 11) = vec の欲求ベクトル
//     ★ 選んだ 1 つだけでなく**全候補の点**を真似させる (蒸留)。vec の選択は点の小さい差で決まるので、
//       「どれを選んだか」だけで学ぶと境目で揺れる (実測: 行き先を変えた決定の一致 16%、余計に変える 0.9%)
class Recorder {
  constructor(dir, opt){
    this.dir = dir; this.max = opt.max || 20000; this.shardSize = opt.shardSize || 5000;
    this.prefix = opt.prefix || 'run'; this.meta = opt.meta || {}; this.runMeta = opt.runMeta || {};
    fs.mkdirSync(dir, { recursive: true });
    this.total = 0; this.shard = 0; this.done = false; this._agents = new Map();
    this._reset();
  }
  _reset(){ this.S = []; this.C = []; this.Y = []; this.K = []; this.I = []; this.CS = []; this.DV = []; }
  agentNo(key){ if (!this._agents.has(key)) this._agents.set(key, this._agents.size); return this._agents.get(key); }
  // S: Float32Array(S_DIM) / C: Float32Array(K*C_DIM) / y: 選んだ候補の番号 / cs: 各候補の点 (K) / d: 欲求 (NC)
  add(S, C, y, info, cs, d){
    if (this.done) return false;
    this.S.push(Float32Array.from(S)); this.C.push(Float32Array.from(C)); this.Y.push(y);
    this.CS.push(Float32Array.from(cs)); this.DV.push(Float32Array.from(d));
    this.K.push(C.length / C_DIM); this.I.push(info);
    this.total++;
    if (this.S.length >= this.shardSize) this.flush();
    if (this.total >= this.max){ this.flush(); this.done = true; }
    return true;
  }
  flush(){
    const n = this.S.length; if (!n) return;
    const name = `${this.prefix}_${String(this.shard++).padStart(4, '0')}`;
    const tot = this.K.reduce((a, b) => a + b, 0);
    const s = new Float32Array(n * S_DIM), c = new Float32Array(tot * C_DIM), off = new Int32Array(n + 1);
    const y = new Int32Array(n), info = new Float32Array(n * INFO_COLS.length);
    const cs = new Float32Array(tot), dv = new Float32Array(n * VEC.NC);
    let p = 0;
    for (let j = 0; j < n; j++){
      s.set(this.S[j], j * S_DIM); c.set(this.C[j], p * C_DIM); cs.set(this.CS[j], p); dv.set(this.DV[j], j * VEC.NC);
      off[j] = p; p += this.K[j];
      y[j] = this.Y[j]; info.set(this.I[j], j * INFO_COLS.length);
    }
    off[n] = p;
    const w = (suf, dt, sh, a) => fs.writeFileSync(path.join(this.dir, `${name}_${suf}.npy`), npyBuffer(dt, sh, a));
    w('s', 'f32', [n, S_DIM], s); w('c', 'f32', [tot, C_DIM], c); w('off', 'i32', [n + 1], off);
    w('y', 'i32', [n], y); w('info', 'f32', [n, INFO_COLS.length], info);
    w('cs', 'f32', [tot], cs); w('d', 'f32', [n, VEC.NC], dv);
    this._index(name, n, tot);
    this._reset();
  }
  _index(name, n, tot){
    const ip = path.join(this.dir, 'index.json');
    let idx = null;
    try { idx = JSON.parse(fs.readFileSync(ip, 'utf8')); } catch {}
    if (!idx || idx.schema !== SCHEMA) idx = { schema: SCHEMA, shards: [] };
    const key = JSON.stringify([S_COLS, C_COLS]);
    if (idx.key && idx.key !== key) throw new Error(`[BPol] ${ip} は別の列で集めたもの。B_DIR を変えること`);
    Object.assign(idx, { key, s_cols: S_COLS, c_cols: C_COLS, info_cols: INFO_COLS,
                         kinds: KINDS, channels: VEC.CH.map(c => ({ id: c.id, w: c.w })), dist_scale: DIST_SCALE }, this.meta);
    idx.shards = idx.shards.filter(s => s.name !== name);
    idx.shards.push(Object.assign({ name, n, cands: tot, run: this.prefix }, this.runMeta));
    idx.total = idx.shards.reduce((a, s) => a + s.n, 0);
    fs.writeFileSync(ip, JSON.stringify(idx, null, 1));
  }
}

// ── 推論 ──
// bpol.json = { s_cols, c_cols, D: [層...], R: [層...], ch_w: [11], stick_bias }。層 = {w: [out][in], b: [out], act: 'relu'|null}
//   stick_bias … いまの行き先の点への上乗せ。学習データは「続けた決定」を 1/B_EVERY に間引いているので、
//                網の点は変えたがりに偏っている。その偏りを戻す値 (ノートブックが検証で選ぶ)
function loadNet(file){
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (JSON.stringify(m.s_cols) !== JSON.stringify(S_COLS) || JSON.stringify(m.c_cols) !== JSON.stringify(C_COLS))
    throw new Error('bpol.json の列が bpol.js と違う (学習し直すこと)');
  // 重みは 1 本の Float32Array に並べる (行ごとの配列の配列より約 2 倍速い)。W[j*nin + i] = w[j][i]
  const prep = L => L.map(l => {
    const nout = l.w.length, nin = l.w[0].length, W = new Float32Array(nout * nin);
    for (let j = 0; j < nout; j++) W.set(l.w[j], j * nin);
    return { W, nin, nout, b: Float32Array.from(l.b), relu: l.act === 'relu' };
  });
  return { D: prep(m.D), R: prep(m.R), L: m.L ? prep(m.L) : null, extra: !!m.extra,
           chW: Float32Array.from(m.ch_w), stick: +m.stick_bias || 0, meta: m };
}
function mlp(L, x){
  let h = x;
  for (const l of L){
    const o = new Float32Array(l.nout), W = l.W, n = l.nin;
    for (let j = 0; j < l.nout; j++){
      let s = l.b[j]; const r = j * n;
      for (let i = 0; i < n; i++) s += W[r + i] * h[i];
      o[j] = (l.relu && s < 0) ? 0 : s;
    }
    h = o;
  }
  return h;
}
// 学んだ欲求ベクトル (11)。読むため・点を付けるため
function desireOf(net, S){ return mlp(net.D, S); }
// 候補ごとの点。cands は vecCandidates の戻り値
//   extra … 世界の側の手間 2 つ [距離 × (0.6 + 疲れ), 値段 × 倹約] を候補の特徴の後ろに足す (網に掛け算を近似させない)
//   L     … 候補の特徴 (+ extra) の 1 次式。馴染み・揺らぎ・続ける上乗せ・手間を正確に足す道
//   ★ R の 1 層目の入力は [状態 30 | 候補 21 | extra 2] の順 (ノートブックの torch.cat と同じ)
const I_FAT = S_COLS.indexOf('fatigue'), I_THR = S_COLS.indexOf('thrift');
const I_DIST = C_COLS.indexOf('dist'), I_PRICE = C_COLS.indexOf('price');
// ★ 速さ: R の 1 層目は [状態 | 候補] に掛かるので、状態の側 (W_s·S + b) は**決定ごとに 1 回**だけ計算し、
//   候補ごとには候補の側 (W_c·c) だけを足す。作業用の配列も使い回す (候補ごとに new すると、
//   100 人の街で早送りが 13 倍遅くなった)
const _buf = { x: null, h: [] };
function _work(net, NX){
  const n = C_DIM + NX;
  if (!_buf.x || _buf.x.length !== n) _buf.x = new Float32Array(n);
  if (_buf.h.length !== net.R.length) _buf.h = net.R.map(l => new Float32Array(l.nout));
  if (!_buf.hs || _buf.hs.length !== net.R[0].nout) _buf.hs = new Float32Array(net.R[0].nout);
  return _buf;
}
function scores(net, S, cands, current){
  const D = desireOf(net, S);
  const NX = net.extra ? 2 : 0, B = _work(net, NX), x = B.x, R = net.R, L = net.L ? net.L[0] : null;
  // R の 1 層目の状態の側
  const l0 = R[0], hs = B.hs, W0 = l0.W, n0 = l0.nin;
  for (let j = 0; j < hs.length; j++){
    let v = l0.b[j]; const r = j * n0;
    for (let i = 0; i < S_DIM; i++) v += W0[r + i] * S[i];
    hs[j] = v;
  }
  const out = new Float32Array(cands.length);
  for (let k = 0; k < cands.length; k++){
    candFeatures(cands[k], current, x, 0);
    if (NX){ x[C_DIM] = x[I_DIST] * (0.6 + S[I_FAT]); x[C_DIM + 1] = x[I_PRICE] * S[I_THR]; }
    // 1 層目 = 状態の側 + 候補の側
    let h = B.h[0];
    const nx = x.length;
    for (let j = 0; j < h.length; j++){
      let v = hs[j]; const r = j * n0 + S_DIM;
      for (let i = 0; i < nx; i++) v += W0[r + i] * x[i];
      h[j] = (l0.relu && v < 0) ? 0 : v;
    }
    for (let li = 1; li < R.length; li++){
      const l = R[li], o = B.h[li], W = l.W, n = l.nin;
      for (let j = 0; j < l.nout; j++){
        let v = l.b[j]; const r = j * n;
        for (let i = 0; i < n; i++) v += W[r + i] * h[i];
        o[j] = (l.relu && v < 0) ? 0 : v;
      }
      h = o;
    }
    let s = h[0];
    for (let c = 0; c < VEC.NC; c++) s += net.chW[c] * D[c] * cands[k].A[c];
    if (L){ let v = L.b[0]; const W = L.W; for (let i = 0; i < nx; i++) v += W[i] * x[i]; s += v; }
    out[k] = s + (cands[k].key === current ? net.stick : 0);
  }
  return { out, D };
}
function choose(net, S, cands, current){
  const { out, D } = scores(net, S, cands, current);
  let j = 0;
  for (let k = 1; k < out.length; k++) if (out[k] > out[j]) j = k;
  return { index: j, D };
}

module.exports = { SCHEMA, KINDS, S_COLS, C_COLS, INFO_COLS, S_DIM, C_DIM, DIST_SCALE,
  stateFeatures, candFeatures, Recorder, loadNet, desireOf, scores, choose };
