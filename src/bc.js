// bc.js — 動作スキル (D 層) の模倣学習 (behavioral cloning) のための記録と読み出し。
//
// walk.js と同じく server.js のグローバルを一切参照しない純粋なモジュール。
// 描画 (renderFPImageCfg) と観測 (buildAux) は server.js が持ったまま、ここは
//   ・pursuit の 1tick の動き → 既存方策と同じ離散行動 (前進/左/右) への落とし方
//   ・サンプルを data/bc/ へ分割して書く (numpy の np.load でそのまま読める .npy)
//   ・その .npy を Node から読む (tools/bc-eval.js / tools/make-bc-linear.js が使う)
// だけを持つ。**ラベルの定義を server.js とツールの 2 箇所に書かないため。**
//
// ── 行動空間 ──
// 既存の歩行方策 (persona_multi_meta.json の actions) と同じ 3 つ。番号も同じにする:
//   0 = forward / 1 = turn_left (th -= rot) / 2 = turn_right (th += rot)
// ★ 左右の向きは FPV と揃っている: renderFPImageCfg の列 0 は th - FOV/2 を見るので、
//   th を減らす = 画面の左へ向く。ここを逆にすると「左に壁が見えたら左へ曲がる」を学ぶ。
//
// ── 自然歩行 (naturalWalk) の落とし方 ──
// naturalWalk は「向きを最大 rot だけ寄せつつ前進」を 1tick で同時にやり、離散の
// 行動番号としては常に 0 を返す。そこで**実際に変わった向き dth を、3 つの離散行動の
// 結果 (th, th-rot, th+rot) のうちいちばん近いものに丸める**:
//   |dth| < rot/2 → 0 / dth < 0 → 1 / dth > 0 → 2
// 丸めで消える情報 (dth そのもの・速度倍率・車待ち) は info に別に残す。後から
// 連続版の頭を学習したくなったときに取り直さなくて済むように。
//
// ★ **行動の番号は既存方策と同じだが、動かし方 (運動学) は違う。**
//   既存方策 (Colab の env) では turn_left/right は「その場で回頭」(前へ進まない)。
//   ところがお手本の自然歩行は 1tick に rot ずつ曲がりながら**同時に進む**ので、
//   実測で約 9 割の tick が回頭のラベルになる (rot=2.5°/tick、角を曲がるのに約36tick)。
//   足が遅いほど速く向き直る (walk.js pivotRate、止まっていれば rot の 4 倍) のも同じ規則で再生する。
//   これを「その場で回頭」で再生すると、真似た住民はほとんど前へ進まない。
//   そこで MOVE_MODE=bc では 行動 = 向きの変え方 (そのまま/左/右)、前進の速さ = 別の頭 (speed)
//   として、**どの行動でも speed だけ進む** (server.js stepAll)。お手本と同じ運動学になる。
//   Colab の env で強化学習に戻すなら、env の回頭も「曲がりながら進む」に揃えること。

'use strict';

const fs = require('fs'), path = require('path');

const ACTIONS = ['forward', 'turn_left', 'turn_right'];

// info の列。**順番を変えるときは SCHEMA を上げる** (ノートブックが列名で引くので
// 名前さえ合っていれば動くが、古い分割ファイルと混ぜたときに気づけるように)。
const INFO_COLS = [
  'dth_rot',   // 実際の向きの変化 ÷ rot (丸める前。自然歩行なら [-1,1])
  'speed',     // 前進の速度倍率 walkMul [0,1] (回頭した tick は 0)
  'wait',      // 縁石で車を待っている (1/0)
  'blocked',   // 全方位ふさがりで回頭している (walkWhy==='blocked')
  'navigate',  // 経路を持って歩いている (1) / 直線 fallback か目的なし (0)
  'agent',     // 住民の通し番号 (aid のハッシュではなく、この記録の中での番号)
  'tick',      // stepCount
  'x', 'y', 'th',
  'gait',      // 歩幅の個人差 (walkPaceNow)。速度を学習するときに割り戻す
];
const SCHEMA = 1;

const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));

// 実際に変わった向き → 離散行動。上の「落とし方」を参照。
function labelFromTurn(dth, rot){
  const d = wrap(dth);
  if (Math.abs(d) < rot * 0.5) return 0;
  return d < 0 ? 1 : 2;
}

// ── .npy の書き出し ─────────────────────────────────────────────────────────
// 形式は v1.0: magic + ver + u16 ヘッダ長 + ヘッダ (python の dict 表記) + 生データ。
// ヘッダは 64 バイト境界に揃えて改行で終える (numpy の決まり)。
const NPY_DT = { u8: '|u1', f32: '<f4', i32: '<i4' };
function npyBuffer(dtype, shape, data){
  const descr = NPY_DT[dtype];
  if (!descr) throw new Error('npy: 未対応の dtype ' + dtype);
  const sh = shape.length === 1 ? `(${shape[0]},)` : `(${shape.join(', ')})`;
  let h = `{'descr': '${descr}', 'fortran_order': False, 'shape': ${sh}, }`;
  const pre = 10;                                          // magic(6)+ver(2)+len(2)
  const pad = 64 - ((pre + h.length + 1) % 64);
  h = h + ' '.repeat(pad % 64) + '\n';
  const head = Buffer.alloc(pre);
  head.write('\x93NUMPY', 0, 'latin1'); head[6] = 1; head[7] = 0; head.writeUInt16LE(h.length, 8);
  const body = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return Buffer.concat([head, Buffer.from(h, 'latin1'), body]);
}

// .npy を読む (自分が書いた形式だけ: C 順・リトルエンディアン)。
function readNpy(file){
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 6) !== '\x93NUMPY') throw new Error('npy ではない: ' + file);
  const hl = b[6] === 1 ? b.readUInt16LE(8) : b.readUInt32LE(8);
  const off = b[6] === 1 ? 10 : 12;
  const h = b.toString('latin1', off, off + hl);
  const descr = /'descr':\s*'([^']+)'/.exec(h)[1];
  const shape = /'shape':\s*\(([^)]*)\)/.exec(h)[1].split(',').map(s => s.trim()).filter(Boolean).map(Number);
  const raw = b.subarray(off + hl);
  // コピーしてから型付き配列にする (Buffer の byteOffset が 4 の倍数とは限らないため)
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const data = descr === '|u1' ? new Uint8Array(ab) : descr === '<f4' ? new Float32Array(ab)
             : descr === '<i4' ? new Int32Array(ab) : null;
  if (!data) throw new Error('npy: 未対応の dtype ' + descr);
  return { shape, data };
}

// ── 記録器 ──────────────────────────────────────────────────────────────────
// 1 サンプル = 目線画像 (H,W,3 uint8) + aux (float32) + 行動 (uint8) + info (float32)。
// shard ごとに 4 本の .npy と、全体の索引 index.json を書く:
//   data/bc/shard_0000_img.npy  (n,H,W,3) u8
//   data/bc/shard_0000_aux.npy  (n,A)     f32
//   data/bc/shard_0000_act.npy  (n,)      u8
//   data/bc/shard_0000_info.npy (n,K)     f32   列は INFO_COLS
// ★ 画像を HWC の uint8 で持つのは、推論時もいったん uint8 に丸めてから /255 するため
//   (server.js の bcObserve)。学習と推論で 1 画素も違わない絵を入力にする。
// ★ 既存の shard は消さない。run ごとに prefix を変えて同じ索引に足していく
//   (別の種・別の街で集めたものを混ぜて学習できるように)。
class Recorder {
  constructor(dir, opt){
    this.dir = dir;
    this.H = opt.h; this.W = opt.w; this.A = opt.auxDim;
    this.shardSize = opt.shardSize || 1000;
    this.max = opt.max || Infinity;
    this.prefix = opt.prefix || 'shard';
    this.meta = opt.meta || {};           // 索引に残す設定 (描画・aux・行動の大きさ)
    this.runMeta = opt.runMeta || {};     // shard ごとに残す run の条件 (種・車の有無)。混ぜて学習するときの仕分け用
    this.total = 0; this.counts = [0, 0, 0];
    this.done = false; this._seq = 0; this._agents = new Map();
    fs.mkdirSync(dir, { recursive: true });
    this._alloc();
  }
  _alloc(){
    const n = this.shardSize;
    this.img = new Uint8Array(n * this.H * this.W * 3);
    this.aux = new Float32Array(n * this.A);
    this.act = new Uint8Array(n);
    this.info = new Float32Array(n * INFO_COLS.length);
    this.n = 0;
  }
  agentNo(key){
    if (!this._agents.has(key)) this._agents.set(key, this._agents.size);
    return this._agents.get(key);
  }
  // img: Uint8Array(H*W*3, HWC) / aux: Float32Array(A) / info: {列名: 値}
  add(img, aux, act, info){
    if (this.done) return false;
    const i = this.n, HW3 = this.H * this.W * 3, K = INFO_COLS.length;
    this.img.set(img, i * HW3);
    this.aux.set(aux, i * this.A);
    this.act[i] = act;
    for (let k = 0; k < K; k++){ const v = info[INFO_COLS[k]]; this.info[i * K + k] = v == null ? 0 : +v; }
    this.n++; this.total++; this.counts[act]++;
    if (this.n >= this.shardSize) this.flush();
    if (this.total >= this.max){ this.flush(); this.done = true; }
    return true;
  }
  // 同期で書く。process.on('exit') からも呼ぶので非同期にはしない。
  flush(){
    if (!this.n) return;
    const n = this.n, K = INFO_COLS.length, name = `${this.prefix}_${String(this._seq++).padStart(4, '0')}`;
    const w = (suf, dt, shape, arr) =>
      fs.writeFileSync(path.join(this.dir, `${name}_${suf}.npy`), npyBuffer(dt, shape, arr));
    w('img', 'u8', [n, this.H, this.W, 3], this.img.subarray(0, n * this.H * this.W * 3));
    w('aux', 'f32', [n, this.A], this.aux.subarray(0, n * this.A));
    w('act', 'u8', [n], this.act.subarray(0, n));
    w('info', 'f32', [n, K], this.info.subarray(0, n * K));
    this._index(name, n);
    this.n = 0;
  }
  _index(name, n){
    const ip = path.join(this.dir, 'index.json');
    let idx = null;
    try { idx = JSON.parse(fs.readFileSync(ip, 'utf8')); } catch {}
    if (!idx || idx.schema !== SCHEMA) idx = { schema: SCHEMA, shards: [] };
    // 描画や aux の形が違う run を同じ索引に混ぜない (混ぜると学習が黙って壊れる)
    const key = JSON.stringify([this.H, this.W, this.A, this.meta.render, this.meta.aux_layout]);
    if (idx.key && idx.key !== key)
      throw new Error(`[BC] ${ip} は別の設定 (画像/aux) で集めたもの。BC_DIR を変えること`);
    idx.key = key;
    Object.assign(idx, { actions: ACTIONS, info_cols: INFO_COLS, img_h: this.H, img_w: this.W,
                         aux_dim: this.A }, this.meta);
    idx.shards = idx.shards.filter(s => s.name !== name);
    idx.shards.push(Object.assign({ name, n, run: this.prefix }, this.runMeta));
    idx.total = idx.shards.reduce((s, x) => s + x.n, 0);
    fs.writeFileSync(ip, JSON.stringify(idx, null, 1));
  }
}

// 索引に載っている shard をすべて読んで連結する (Node 側のツール用)。
function loadAll(dir, opt){
  const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const want = (opt && opt.fields) || ['img', 'aux', 'act', 'info'];
  const out = { index: idx };
  for (const f of want){
    const parts = idx.shards.map(s => readNpy(path.join(dir, `${s.name}_${f}.npy`)));
    const len = parts.reduce((s, p) => s + p.data.length, 0);
    const arr = new parts[0].data.constructor(len);
    let o = 0; for (const p of parts){ arr.set(p.data, o); o += p.data.length; }
    out[f] = arr;
  }
  out.n = idx.total;
  return out;
}

module.exports = { ACTIONS, INFO_COLS, SCHEMA, labelFromTurn, npyBuffer, readNpy, Recorder, loadAll };
