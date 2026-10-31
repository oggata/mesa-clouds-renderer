#!/usr/bin/env node
'use strict';
// bc-eval.js — 歩き方 (D 層) を同じ種で並べる: pursuit (お手本) と MOVE_MODE=bc (真似たもの)。
//
//   node tools/bc-eval.js [--days=1] [--pop=100] [--seed=4242] [--model=data/bc_policy.onnx] [--model2=<path>] [--cars]
//
//   WALK_SKILLS=1 node tools/bc-eval.js … お手本の歩き方をスキル (運ぶ・散歩) で変えて比べる (環境変数は子に渡る)
//   --shield … 安全層を付けた bc (BC_SHIELD=1) も並べる。壁に掛かる一歩だけ、お手本と同じく壁沿いに滑らせる
//   --cars … 早送りでも車を走らせる (FAST_CARS=1)。車は描画ループで動くので、付けないと 1 台も走らず
//            「車との接触」は常に 0 になる。車は Math.random で湧くので、付けると run ごとに結果が揺れる。
//
// ── 見るもの (server.js WALK_EVAL=1 が数える) ──
//   到着率         … 歩き出した移動のうち、行き先に着いた割合
//   到着までの時間 … 歩き出してから着くまでの tick (平均 / 中央 / 90%)
//   立ち往生       … 歩いている人のうち stall>=3 (足踏み) の割合 / 経路の引き直し / 救出 (位置を寄せた) 回数
//   速さ           … 歩いている人の平均 (セル/tick)
//   接触           … 100 人・1 回の見回りあたり、人と 0.3 セル以内 / 車と 0.5 セル以内 に居た数
//
// ★ 種が同じでも、歩き方が違えば着く時刻が変わり、欲求・来店・事件の流れもそこから分かれる。
//   **並べているのは「その歩き方で街を 1 日回した結果」であって、同じ状況の 1 対 1 比較ではない。**
//   bc は argmax で乱数を引かないので、分かれるのは歩き方の差から来た分だけ。
// ★ server.js は native の headless-gl を使うので、ビルドした Node で回すこと
//   (子プロセスは自分と同じ Node で起動する)。

const {spawn} = require('child_process');
const path = require('path'), os = require('os'), fs = require('fs');
const arg=(k,d)=>{const a=process.argv.find(v=>v.startsWith('--'+k+'='));return a?a.split('=')[1]:d;};
const DAYS=arg('days','1'), POP=arg('pop','100'), SEED=arg('seed','4242');
const MODEL=path.resolve(arg('model', path.join(__dirname,'..','data','bc_policy.onnx')));
const MODEL2=arg('model2', null);
const CARS=process.argv.includes('--cars');
const SHIELD=process.argv.includes('--shield');
const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'mesa-bc-eval-'));

function run(tag, extra, port){
  return new Promise(resolve=>{
    const env=Object.assign({}, process.env, {
      SIM_FAST:'1', SIM_FAST_DAYS:DAYS, SIM_FAST_REPORT_DAYS:'9999', NO_STREAM:'1',
      NUM_AGENTS:POP, GRID:'32', START_VILLAGE:'0', POP_MAX:'0', SIM_SEED:SEED, CITY_SEED:SEED,
      // ★ 本番の街 (data/city_state.json) に書き戻さないよう、必ず一時ファイルを指す
      CITY_STATE_FILE:path.join(TMP, tag+'.json'), PORT:String(port), WALK_EVAL:'1',
      BC_RECORD:'0', FAST_CARS:CARS?'1':'0',
    }, extra);
    const t0=Date.now();
    const p=spawn(process.execPath, [path.join(__dirname,'..','server.js')], {env});
    let out='';
    p.stdout.on('data',d=>out+=d); p.stderr.on('data',d=>out+=d);
    p.on('close',()=>{
      const m=out.match(/\[WalkEvalJSON\] (\{.*\})/);
      resolve({tag, ev:m?JSON.parse(m[1]):null, secs:(Date.now()-t0)/1000,
        bcLine:(out.match(/\[BC\][^\n]*/)||[''])[0],
        errs:(out.match(/(TypeError|ReferenceError|ERR_DLOPEN_FAILED|推論失敗)[^\n]*/g)||[])});
    });
  });
}

(async()=>{
  console.log(`歩き方の比較  ${DAYS}日 / 人口${POP} / seed=${SEED}${CARS?' / 車あり':' / 車なし (--cars で走らせる)'}  (Node ${process.version})`);
  const jobs=[run('pursuit', {MOVE_MODE:'pursuit'}, 9701),
              run('bc',      {MOVE_MODE:'bc', BC_MODEL:MODEL}, 9702)];
  if(MODEL2) jobs.push(run('bc2', {MOVE_MODE:'bc', BC_MODEL:path.resolve(MODEL2)}, 9703));
  if(SHIELD) jobs.push(run('bc+shield', {MOVE_MODE:'bc', BC_MODEL:MODEL, BC_SHIELD:'1'}, 9704));
  const R=await Promise.all(jobs);
  for(const r of R){
    if(r.errs.length) console.log(`  ⚠ ${r.tag}: ${r.errs[0]}`);
    if(r.tag!=='pursuit') console.log(`  ${r.tag}: ${r.bcLine||'(BC の行が無い)'}`);
    if(r.ev && r.tag!=='pursuit' && !r.ev.bc) console.log(`  ⚠ ${r.tag}: モデルが使われていない (pursuit に落ちた) — 比べても同じになる`);
  }
  const rows=[
    ['歩き出した移動',          e=>e.started],
    ['着いた',                  e=>e.arrived],
    ['到着率 %',                e=>(e.arriveRate*100).toFixed(1)],
    ['到着までの tick 平均',    e=>e.tripMean],
    ['  中央 / 90%',            e=>`${e.tripP50} / ${e.tripP90}`],
    ['立ち往生 (stall>=3) %',   e=>e.stallPct],
    ['その場で向き直り %',      e=>e.pivotPct],
    ['  うち左右に揺れた %',    e=>e.pivotFlipPct],
    ['道路上: 歩道 %',          e=>e.sidewalkPct],
    ['  横断歩道 %',            e=>e.crosswalkPct],
    ['  車道 % (うち交差点)',   e=>`${e.roadwayPct} (${e.roadwayXingPct})`],
    ['経路の引き直し',          e=>e.replans],
    ['救出 (位置を寄せた)',     e=>e.unstick],
    ['壁への踏み出し (viols)',  e=>e.viols],
    ['  安全層が滑らせた',      e=>e.shield&&e.shield.slid ? e.shield.slid : '-'],
    ['速さ (セル/tick)',        e=>e.speed],
    ['人との接触 /100人',       e=>e.personContacts],
    ['車との接触 /100人',       e=>e.carContacts],
  ];
  const head=R.map(r=>r.tag.padStart(10)).join('');
  console.log(`\n${''.padEnd(24)}${head}`);
  for(const [label,f] of rows)
    console.log(`  ${label.padEnd(22)}${R.map(r=>String(r.ev?f(r.ev):'-').padStart(10)).join('')}`);
  console.log(`  ${'実時間 (秒)'.padEnd(22)}${R.map(r=>r.secs.toFixed(0).padStart(10)).join('')}`);
  // スキル別 (WALK_SKILLS=1 で歩き方が変わる)。速さ / 人と接触していた割合
  const sks=[...new Set(R.flatMap(r=>r.ev&&r.ev.bySkill?Object.keys(r.ev.bySkill):[]))];
  if(sks.length>1){
    console.log('\n  スキル別  速さ (セル/tick) / 人と接触 %  (歩いた tick)');
    for(const k of sks) console.log(`  ${k.padEnd(22)}${R.map(r=>{const b=r.ev&&r.ev.bySkill&&r.ev.bySkill[k];
      return (b?`${b.speed.toFixed(3)}/${b.contactPct}`:'-').padStart(10);}).join('')}   (${R.map(r=>(r.ev&&r.ev.bySkill&&r.ev.bySkill[k]||{}).walking||0).join(' / ')})`);
  }
  console.log('\n[BcEvalJSON] '+JSON.stringify(Object.fromEntries(R.map(r=>[r.tag, r.ev]))));
  fs.rmSync(TMP, {recursive:true, force:true});
})();
