#!/usr/bin/env node
'use strict';
// b-eval.js — 意思決定 (B 層) を同じ種で並べる: vec (お手本) と B_MODE=net (真似た網、src/bpol.js)。
//
//   node tools/b-eval.js [--days=3] [--pop=100] [--seed=4242] [--model=data/bpol.json] [--era=0]
//
// ── 見るもの ──
//   ① 暮らしの健全さ … 飢えている人 / 疲れ切った人 / 深夜に自宅 / 平日 11 時に働いている / 来店 / 開業と閉店
//                      (vec-report.js と同じ [LifeJSON])
//   ② 過ごし方の種類 … 1 日に出た署名の数とエントロピー ([VecJSON])
//   ③ 網の決定       … vec と同じ候補を選んだ割合・選んだ種類の割合・学んだ欲求の偏り ([BPolJSON])
//
// ★ 一致率は「網で暮らした街で、各決定のときに vec ならどれを選んだか」と比べたもの。
//   網が違う所へ行けば、そこから先の状態 (空腹・居場所) は vec の街とずれていくので、
//   ①② は「その選び方で街を回した結果」であって、同じ状況の 1 対 1 比較ではない。
// ★ server.js は native の headless-gl を使うので、ビルドした Node で回すこと。

const {spawn} = require('child_process');
const path = require('path'), os = require('os'), fs = require('fs');
const arg=(k,d)=>{const a=process.argv.find(v=>v.startsWith('--'+k+'='));return a?a.split('=')[1]:d;};
const DAYS=arg('days','3'), POP=arg('pop','100'), SEED=arg('seed','4242'), ERA=arg('era','0');
const MODEL=path.resolve(arg('model', path.join(__dirname,'..','data','bpol.json')));
const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'mesa-b-eval-'));

function run(tag, extra, port){
  return new Promise(resolve=>{
    const env=Object.assign({}, process.env, {
      SIM_FAST:'1', SIM_FAST_DAYS:DAYS, SIM_FAST_REPORT_DAYS:'9999', NO_STREAM:'1',
      NUM_AGENTS:POP, GRID:'32', START_VILLAGE:'0', POP_MAX:'0', SIM_SEED:SEED, CITY_SEED:SEED,
      TECH_START_ERA:ERA, B_RECORD:'0',
      // ★ 本番の街 (data/city_state.json) に書き戻さないよう、必ず一時ファイルを指す
      CITY_STATE_FILE:path.join(TMP, tag+'.json'), PORT:String(port),
    }, extra);
    const t0=Date.now();
    const p=spawn(process.execPath, [path.join(__dirname,'..','server.js')], {env});
    let out='';
    p.stdout.on('data',d=>out+=d); p.stderr.on('data',d=>out+=d);
    p.on('close',()=>{
      const pick=re=>[...out.matchAll(re)].map(m=>JSON.parse(m[1]));
      resolve({tag, life:pick(/\[LifeJSON\] (\{.*\})/g), vec:pick(/\[VecJSON\] (\{.*\})/g),
        bpol:pick(/\[BPolJSON\] (\{.*\})/g)[0]||null, bline:(out.match(/\[BPol\][^\n]*/)||[''])[0],
        secs:(Date.now()-t0)/1000, errs:(out.match(/(TypeError|ReferenceError|ERR_DLOPEN_FAILED)[^\n]*/g)||[])});
    });
  });
}
const avg=(rows,k)=>rows.length ? rows.reduce((s,r)=>s+(r[k]||0),0)/rows.length : null;
const f1=v=>v==null?'-':(+v).toFixed(1);

(async()=>{
  console.log(`意思決定の比較  ${DAYS}日 / 人口${POP} / seed=${SEED} / 時代${ERA}  (Node ${process.version})`);
  const [A,B]=await Promise.all([run('vec',{B_MODE:'vec'},9731), run('net',{B_MODE:'net', B_MODEL:MODEL},9732)]);
  for(const r of [A,B]) if(r.errs.length) console.log(`  ⚠ ${r.tag}: ${r.errs[0]}`);
  console.log('  net: '+(B.bline||'(BPol の行が無い)'));
  if(!B.bpol) console.log('  ⚠ net: 網が使われていない (vec に落ちた) — 比べても同じになる');
  const last=r=>r.life[r.life.length-1]||{};
  console.log('\n① 暮らしの健全さ (日の平均)          vec     net');
  for(const [k,label] of [['starving','飢えている人 %'],['exhausted','疲れ切った人 %'],['nightAtHome','深夜に自宅 %'],['workersWorking','平日11時に働いている %']])
    console.log(`  ${label.padEnd(24)} ${f1(avg(A.life,k)).padStart(6)}  ${f1(avg(B.life,k)).padStart(6)}`);
  console.log(`  ${'来店の累計'.padEnd(26)} ${String(last(A).econ).padStart(6)}  ${String(last(B).econ).padStart(6)}`);
  console.log(`  ${'開業 / 閉店'.padEnd(25)} ${(last(A).opened+'/'+last(A).closed).padStart(6)}  ${(last(B).opened+'/'+last(B).closed).padStart(6)}`);
  console.log('\n② 過ごし方の種類');
  console.log(`  1日の種類 平均             ${f1(avg(A.vec,'kinds')).padStart(6)}  ${f1(avg(B.vec,'kinds')).padStart(6)}`);
  console.log(`  エントロピー (bit)          ${f1(avg(A.vec,'entropyBits')).padStart(6)}  ${f1(avg(B.vec,'entropyBits')).padStart(6)}`);
  if(B.bpol){
    const p=B.bpol;
    console.log(`\n③ 網の決定  ${p.decisions} 回、vec と同じ候補 ${(p.agree*100).toFixed(2)}%`);
    console.log('  選んだ種類 %      '+Object.keys(Object.assign({},p.kinds,p.expertKinds)).map(k=>`${k} ${p.kinds[k]||0} (vec ${p.expertKinds[k]||0})`).join('  '));
    const bias=Object.entries(p.desireBias).sort((x,y)=>Math.abs(y[1])-Math.abs(x[1])).slice(0,4);
    console.log('  学んだ欲求 − vec の欲求 (平均、大きい順): '+bias.map(([k,v])=>`${k} ${v>0?'+':''}${v}`).join('  '));
  }
  console.log(`\n  実時間 (秒)                 ${A.secs.toFixed(0).padStart(6)}  ${B.secs.toFixed(0).padStart(6)}`);
  console.log('\n[BEvalJSON] '+JSON.stringify({vec:{life:A.life, kinds:A.vec}, net:{life:B.life, kinds:B.vec, bpol:B.bpol}}));
  fs.rmSync(TMP, {recursive:true, force:true});
})();
