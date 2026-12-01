#!/usr/bin/env node
'use strict';
// bc-merge.js — 別々の BC_DIR に撮った記録 (src/bc.js Recorder) を 1 つの索引に寄せる。
//
//   node tools/bc-merge.js <src_dir>... <dst_dir>        例: node tools/bc-merge.js /tmp/bc_dagger/* data/bc
//
// ★ 同時に回す run は別々の BC_DIR に書くこと。Recorder は shard を書くたびに index.json を
//   読んで書き直すので、同じ場所に 4 つ同時に書くと索引を取り合って shard が消える。
// ★ 描画・aux の形 (index.json の key) が違う記録は寄せない (混ぜると学習が黙って壊れる)。
//   同じ名前の shard が既にあるときも止める (上書きすると前の記録が消える)。
// 寄せた後の src はそのまま残す (消すのは自分で確かめてから)。

const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
if (args.length < 2) { console.error('usage: node tools/bc-merge.js <src_dir>... <dst_dir>'); process.exit(1); }
const dst = path.resolve(args.pop());
const FIELDS = ['img', 'aux', 'act', 'info'];
const readIdx = d => JSON.parse(fs.readFileSync(path.join(d, 'index.json'), 'utf8'));

const D = readIdx(dst);
const have = new Set(D.shards.map(s => s.name));
const plan = [];
for (const src of args.map(a => path.resolve(a))) {
  const S = readIdx(src);
  if (S.key !== D.key) throw new Error(`${src} は ${dst} と描画/aux の設定が違う (key 不一致)`);
  if (S.schema !== D.schema) throw new Error(`${src} は schema ${S.schema} (${dst} は ${D.schema})`);
  for (const s of S.shards) {
    if (have.has(s.name)) throw new Error(`${s.name} は ${dst} に既にある (BC_TAG を変えて撮ること)`);
    for (const f of FIELDS)
      if (!fs.existsSync(path.join(src, `${s.name}_${f}.npy`))) throw new Error(`${src}/${s.name}_${f}.npy が無い`);
    have.add(s.name); plan.push([src, s]);
  }
}
// 先に全部確かめてから写す (途中で止まって索引と中身が食い違わないように)
for (const [src, s] of plan) {
  for (const f of FIELDS) fs.copyFileSync(path.join(src, `${s.name}_${f}.npy`), path.join(dst, `${s.name}_${f}.npy`));
  D.shards.push(s);
}
D.total = D.shards.reduce((t, s) => t + s.n, 0);
fs.writeFileSync(path.join(dst, 'index.json'), JSON.stringify(D, null, 1));
const dag = D.shards.filter(s => s.dagger).reduce((t, s) => t + s.n, 0);
console.log(`${plan.length} shard (${plan.reduce((t, [, s]) => t + s.n, 0)} 件) を ${dst} に寄せた → 合計 ${D.total} 件 (うち DAgger ${dag})`);
