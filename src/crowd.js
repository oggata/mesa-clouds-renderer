// crowd.js — 何人かが同じ場所で同じことをする場面 (行列 / 言い争いと野次馬)。
//
// 住民の動きはこれまで「ひとりで行き先へ歩く」と「二人で立ち話する」しか無かった。
// 人気のラーメン屋の前に列ができる、往来の言い争いに人が集まって輪になる、
// といった**複数人が互いの位置を見て並ぶ動き**をここで持つ。
//
// ── このモジュールが持つもの ──
//   ・店ごとの行列 (誰が何番目か、立ち位置、待ち時間)
//   ・言い争いの場面 (当事者 2 人 / 野次馬の輪 / 仲裁に入る人)
//   ・場面に入っている住民の立ち位置への歩き (a.crowd)
//
// ── このモジュールが持たないもの ──
//   ・店の定員を誰が埋めているか (屋内の人数) — server.js が ctx.occupancy で返す
//   ・入館・解散のあとの行動 — ctx.admit / ctx.release を呼ぶだけ
//   ・ニュース・カメラ・来歴 — ctx のコールバックへ渡す
// social.js / world.js と同じく、server.js のグローバルは一切参照しない。
//
// ── 歩き方 ──
// 場面の中の移動は数セルしかないので、経路探索はせず立ち位置へまっすぐ歩く。
// 通れないセルに踏み込みそうなら、そこで止まる (建物の中へは入らない)。
// 立ち位置そのものも通れるセルの中からしか選ばない。

'use strict';

const DEFAULTS = Object.freeze({
  // ── 行列 ──
  // 席数。ここに書いた業種だけ並ぶ。屋台・弁当屋は持ち帰りなので席が少ない。
  seats:      { ramen:2, gyudon:4, kiosk:2, bento:2, cafe:6 },   // ラーメンはカウンター、喫茶店は広い
  queueMax:   7,      // これ以上の列には並ばない (諦めて他を探す)
  queueGap:   0.55,   // 前の人との間隔 (セル)
  giveUpSec:  120,    // これだけ待っても進まなければ諦める (人によって ±40%)
  // ── 言い争い ──
  fightSec:     12,   // 言い争いの長さ
  fightMax:     2,    // 同時に起きてよい言い争いの数 (画面が騒がしくなりすぎない)
  watchR:       6,    // 野次馬が気づく距離 (セル)
  watchMax:     6,    // 野次馬の最大人数
  watchP:       0.55, // 気づいた人が見に来る確率 (社交性で上下する)
  ringR:        1.9,  // 輪の半径 (セル)
  mediateAfter: 5,    // 始まってから仲裁が入るまで (秒)
  mediateRel:   0.25, // 当事者とこれだけ親しい野次馬が仲裁に入れる
  friendReach:  1.6,  // 知り合いは watchR のこの倍の距離からでも見に来る
  mediateEase:  0.10, // 仲裁で減る恨み
  // ── 周りの出来事への反応 ──
  // 出来事 (刺激) の種類ごとに、見に来る / 離れる の強さ・長さ・届く距離・見物の上限。
  //   commotion … 目撃された犯罪や逮捕 (騒ぎ)
  //   body      … 遺体が見つかった (重い。人が集まり、怖がる人は離れる)
  //   opening   … 新しい店が開いた (明るい。好奇心の強い人がのぞきに来る)
  stim: {
    commotion: { secs:14, r:7, gawk:0.55, flee:0.35, max:8, ringR:2.4 },
    body:      { secs:24, r:8, gawk:0.60, flee:0.45, max:10, ringR:2.6 },
    opening:   { secs:30, r:9, gawk:0.60, flee:0,    max:6, ringR:2.0 },
  },
  stimMax:      3,    // 同時に起きていてよい出来事の数
  // ── 場所ごとの居方 (立ち位置と動作) ──
  // 建物の種類 → そのまわりに置く立ち位置の種類。
  //   bench  … 公園・グラウンドの縁に腰かける
  //   window … 店先で品物を眺める
  //   hang   … コンビニの前でたむろする (2 人ずつ向かい合う)
  //   wait   … 駅前で待つ
  //   view   … 寺社・博物館の前で眺める
  //   sweep  … 店員が店先を掃く (店の側からだけ使う)
  spots: {
    park:['bench'], ground:['bench'],
    shop:['window','sweep'], mall:['window','sweep'], supermarket:['window','sweep'],
    conbini:['window','hang','sweep'], cafe:['sweep'], ramen:['sweep'], bento:['sweep'],
    station:['wait'], temple:['view'], museum:['view'],
  },
  spotPer:  { bench:4, window:2, hang:2, wait:3, view:2, sweep:1 },   // 1 軒あたりの数
  spotSecs: { bench:[25,60], window:[10,25], hang:[25,60], wait:[15,40], view:[15,35], sweep:[15,30] },
  spotR:        7,    // 暇な人が立ち位置を探す距離 (セル)
  spotP:        0.02, // 暇な 1 秒あたりに立ち位置へ向かう確率
  spotShare:    0.25, // 屋外の人のうち、立ち位置に居てよい割合 (歩いている人を残す)
  // ── 歩き ──
  stepPerSec:   0.85, // セル/秒 (ふだんの歩きと同じくらい)
});

function createState(opts){
  const cfg=Object.assign({}, DEFAULTS, opts||{});
  if(opts && opts.seats) cfg.seats=Object.assign({}, DEFAULTS.seats, opts.seats);
  return {
    cfg,
    queues: new Map(),       // 店のキー -> {key, st, slots:[[x,y]...], face:[x,y], line:[agent...]}
    scenes: [],              // 言い争い {a, b, cx, cy, t0, until, watchers:[], mediator}
    stims:  [],              // 周りの出来事 {kind, x, y, until, label, gawkers:[]}
    spots:  [],              // 立ち位置 {key, kind, x, y, fx, fy, st}
    spotStamp: -1,           // spots を作ったときの街の版 (建物が変わったら作り直す)
    taken:  new Map(),       // 立ち位置の key -> そこに居る住民
    stats: { queued:0, served:0, gaveUp:0, maxLine:0, fights:0, watchers:0, friends:0, mediated:0, byType:{},
             stims:{}, gawk:0, film:0, fled:0, spotUse:{} },
  };
}

const busy = a => !!a.crowd;

// ── 立ち位置への歩き ────────────────────────────────────────────────────────
// 毎 tick 呼ぶ。dtSec はその tick の秒数。
function walkTo(a, ctx, dtSec, cfg){
  const C=a.crowd; if(!C || C.tx==null) return;
  const dx=C.tx-a.x, dy=C.ty-a.y, d=Math.hypot(dx,dy);
  const step=cfg.stepPerSec*dtSec;
  if(d>0.03){
    const k=Math.min(1, step/d);
    const nx=a.x+dx*k, ny=a.y+dy*k;
    if(ctx.passable(nx, ny)){ a.x=nx; a.y=ny; a.th=Math.atan2(dy, dx); C.moving=true; return; }
  }
  C.moving=false;
  if(C.fx!=null) a.th=Math.atan2(C.fy-a.y, C.fx-a.x);   // 着いたら見るべきほうを向く
}

// ── 行列 ────────────────────────────────────────────────────────────────────
// 店の玄関から外へ向かって立ち位置を並べる。通れないところに当たったら左右に折れる。
//   door … 先頭の立ち位置 (玄関の通れるセルの中の点)、shop … 店のセルの中心
function makeSlots(ctx, door, shop, n, gap){
  let dx=door[0]-shop[0], dy=door[1]-shop[1];
  const L=Math.hypot(dx,dy)||1; dx/=L; dy/=L;
  const slots=[[door[0], door[1]]];
  let x=door[0], y=door[1];
  const turns=[[dx,dy],[-dy,dx],[dy,-dx]];     // まっすぐ / 左 / 右
  let dir=0;
  for(let i=1;i<n;i++){
    let placed=false;
    for(let t=0;t<turns.length && !placed;t++){
      const [ux,uy]=turns[(dir+t)%turns.length];
      const nx=x+ux*gap, ny=y+uy*gap;
      if(ctx.passable(nx, ny)){ x=nx; y=ny; dir=(dir+t)%turns.length; placed=true; }
    }
    if(!placed) break;                          // 行き止まり。そこまでで列は終わり
    slots.push([x, y]);
  }
  return slots;
}

// 並ぶべきか。席が埋まっていて、列がまだ長すぎなければ true。
function shouldQueue(S, ctx, st, typeName){
  const seats=S.cfg.seats[typeName];
  if(!seats) return false;
  const q=S.queues.get(ctx.keyOf(st));
  if(q && q.line.length>=Math.min(S.cfg.queueMax, q.slots.length)) return false;
  // 列があるなら、席が空いていても後ろに並ぶ (割り込まない)
  if(q && q.line.length) return true;
  return ctx.occupancy(st) >= seats;
}

// a を列の最後尾に付ける。a は玄関に着いたところ (a.x,a.y が先頭の立ち位置になりうる)。
function joinQueue(S, ctx, a, st){
  const key=ctx.keyOf(st);
  let q=S.queues.get(key);
  const shop=[st.r+0.5*(st.fp||1), st.c+0.5*(st.fp||1)];
  if(!q){
    q={ key, st, slots:makeSlots(ctx, [a.x, a.y], shop, S.cfg.queueMax, S.cfg.queueGap),
        face:shop, line:[], newsAt:0 };
    S.queues.set(key, q);
  }
  const k=q.line.length;
  if(k>=q.slots.length) return false;
  const patience=0.6+0.8*ctx.rng();             // 待てる長さは人による (±40%)
  a.crowd={ kind:'queue', key, t0:ctx.now, giveUpAt:ctx.now+S.cfg.giveUpSec*1000*patience,
            tx:q.slots[k][0], ty:q.slots[k][1], fx:shop[0], fy:shop[1] };
  q.line.push(a);
  S.stats.queued++;
  const tn=ctx.typeName(st); S.stats.byType[tn]=(S.stats.byType[tn]||0)+1;
  if(q.line.length>S.stats.maxLine) S.stats.maxLine=q.line.length;
  return true;
}

function leaveQueue(S, a){
  const C=a.crowd; if(!C || C.kind!=='queue') return;
  const q=S.queues.get(C.key);
  if(q){
    const i=q.line.indexOf(a);
    if(i>=0) q.line.splice(i,1);
    // 後ろの人を1つずつ前へ
    q.line.forEach((b,j)=>{ if(b.crowd){ b.crowd.tx=q.slots[j][0]; b.crowd.ty=q.slots[j][1]; } });
    if(!q.line.length) S.queues.delete(C.key);
  }
  a.crowd=null;
}

// 1 秒ごと。席が空いたら先頭を入れ、待ちくたびれた人は列を離れる。
function secondQueues(S, ctx, alive){
  const cfg=S.cfg;
  for(const q of [...S.queues.values()]){
    // 街を出ていった人は列から外す (後ろが詰める)
    for(const a of [...q.line]) if(!alive.has(a)) leaveQueue(S, a);
    if(!S.queues.has(q.key)) continue;
    // 店が閉まった / 消えた → 解散
    if(!ctx.isOpen(q.st)){
      for(const a of [...q.line]){ leaveQueue(S, a); ctx.release(a, 'closed'); }
      continue;
    }
    // 席が空いた分だけ先頭から入れる。先頭は立ち位置に着いてから (列の絵を崩さない)
    const seats=cfg.seats[ctx.typeName(q.st)]||1;
    while(q.line.length && ctx.occupancy(q.st) < seats){
      const a=q.line[0];
      if(a.crowd && a.crowd.moving) break;
      leaveQueue(S, a);
      S.stats.served++;
      ctx.admit(a, q.st);
    }
    // 諦める人。後ろのほうほど諦めやすい (先が見えない)
    for(const a of [...q.line]){
      if(!a.crowd || ctx.now < a.crowd.giveUpAt) continue;
      leaveQueue(S, a); S.stats.gaveUp++;
      ctx.release(a, 'gaveup', q.st);
    }
    // 3 人以上の列は街の出来事として知らせる (店ごとに 1 日 1 回まで — 呼ぶ側で間引く)
    if(q.line.length>=3) ctx.onLine(q.st, q.line.length);
  }
}

// ── 言い争い ────────────────────────────────────────────────────────────────
// a と b がその場で言い争う。近くの暇な人が輪になって見物し、
// 当事者と親しい人が居れば途中で割って入る。
function startFight(S, ctx, a, b){
  const cfg=S.cfg;
  if(S.scenes.length>=cfg.fightMax || busy(a) || busy(b)) return null;
  const cx=(a.x+b.x)/2, cy=(a.y+b.y)/2;
  for(const sc of S.scenes) if(Math.hypot(sc.cx-cx, sc.cy-cy) < cfg.watchR) return null;
  // 向かい合って 0.9 セル離れて立つ
  let ux=b.x-a.x, uy=b.y-a.y; const L=Math.hypot(ux,uy)||1; ux/=L; uy/=L;
  const pa=[cx-ux*0.45, cy-uy*0.45], pb=[cx+ux*0.45, cy+uy*0.45];
  const sc={ a, b, cx, cy, t0:ctx.now, until:ctx.now+cfg.fightSec*1000, watchers:[], mediator:null };
  a.crowd={ kind:'fight', sc, tx:ctx.passable(...pa)?pa[0]:a.x, ty:ctx.passable(...pa)?pa[1]:a.y, fx:b.x, fy:b.y };
  b.crowd={ kind:'fight', sc, tx:ctx.passable(...pb)?pb[0]:b.x, ty:ctx.passable(...pb)?pb[1]:b.y, fx:a.x, fy:a.y };
  S.scenes.push(sc); S.stats.fights++;
  // 野次馬。当事者の知り合いは少し遠くからでも駆けつけ、必ず来る (仲裁に入れるのはこの人たち)。
  //   知らない人は近い順に、気づいた人が確率で来る。輪の立ち位置は当事者の脇を空けて並べる
  //   ★ 以前は近さだけで選んでいたので、輪に当事者の知り合いがほぼ居らず、仲裁が一度も起きなかった。
  const relTo=w=>Math.max(ctx.relOf(w, a), ctx.relOf(w, b));
  const near=ctx.nearby(cx, cy, cfg.watchR*cfg.friendReach)
    .filter(w=>w!==a && w!==b && ctx.canWatch(w))
    .map(w=>({w, d:Math.hypot(w.x-cx,w.y-cy), rel:relTo(w)}))
    .filter(e=>e.d<=cfg.watchR || e.rel>=cfg.mediateRel)
    .sort((p,q)=>((q.rel>=cfg.mediateRel)-(p.rel>=cfg.mediateRel)) || (p.d-q.d) || (p.w.aid<q.w.aid?-1:1));
  const base=Math.atan2(uy, ux)+Math.PI/2;     // 当事者を結ぶ線と直角の方向から埋める
  for(const {w, rel} of near){
    if(sc.watchers.length>=cfg.watchMax) break;
    const p = rel>=cfg.mediateRel ? 1 : cfg.watchP*(0.5+ctx.curiosity(w));
    if(p<1 && ctx.rng()>=p) continue;
    // 両側に交互に置く: 直角方向 ±、少しずつ回す
    const i=sc.watchers.length;
    const side=(i%2===0)?0:Math.PI, spread=(Math.floor(i/2))*0.55*((i%4<2)?1:-1);
    let spot=null;
    for(let t=0;t<6 && !spot;t++){
      const ang=base+side+spread+t*0.35*(t%2?1:-1);
      const x=cx+Math.cos(ang)*cfg.ringR, y=cy+Math.sin(ang)*cfg.ringR;
      if(ctx.passable(x, y)) spot=[x,y];
    }
    if(!spot) continue;
    w.crowd={ kind:'watch', sc, tx:spot[0], ty:spot[1], fx:cx, fy:cy };
    sc.watchers.push(w); S.stats.watchers++;
    if(rel>=cfg.mediateRel) S.stats.friends++;
  }
  ctx.onFight(sc);
  return sc;
}

function endFight(S, ctx, sc, how){
  const i=S.scenes.indexOf(sc); if(i>=0) S.scenes.splice(i,1);
  for(const p of [sc.a, sc.b, ...sc.watchers, sc.mediator].filter(Boolean)){
    if(p.crowd && p.crowd.sc===sc){ p.crowd=null; ctx.release(p, how); }
  }
  ctx.onFightEnd(sc, how);
}

function secondScenes(S, ctx, alive){
  const cfg=S.cfg;
  for(const sc of [...S.scenes]){
    if(!alive.has(sc.a) || !alive.has(sc.b)){ endFight(S, ctx, sc, 'broken'); continue; }
    sc.watchers=sc.watchers.filter(w=>alive.has(w));
    // 当事者がどこかへ連れ出された (逮捕など) → 終わり
    if(!sc.a.crowd || !sc.b.crowd){ endFight(S, ctx, sc, 'broken'); continue; }
    // 仲裁: 当事者のどちらかと親しい野次馬が、間に割って入る
    if(!sc.mediator && ctx.now-sc.t0 >= cfg.mediateAfter*1000){
      let best=null, bs=cfg.mediateRel;
      for(const w of sc.watchers){
        const r=Math.max(ctx.relOf(w, sc.a), ctx.relOf(w, sc.b));
        if(r>bs){ bs=r; best=w; }
      }
      if(best){
        sc.mediator=best;
        sc.watchers.splice(sc.watchers.indexOf(best),1);
        best.crowd={ kind:'mediate', sc, tx:sc.cx, ty:sc.cy, fx:sc.a.x, fy:sc.a.y };
        // 当事者は仲裁人のほうを向き、少し下がる
        for(const [p,q] of [[sc.a,sc.b],[sc.b,sc.a]]){
          const dx=p.x-sc.cx, dy=p.y-sc.cy, L=Math.hypot(dx,dy)||1;
          const x=sc.cx+dx/L*0.8, y=sc.cy+dy/L*0.8;
          if(ctx.passable(x,y)){ p.crowd.tx=x; p.crowd.ty=y; }
          p.crowd.fx=sc.cx; p.crowd.fy=sc.cy;
        }
        // 仲裁が入ると早めに収まる
        sc.until=Math.min(sc.until, ctx.now+4000);
        S.stats.mediated++;
        ctx.onMediate(sc, best);
      }
    }
    if(ctx.now>=sc.until) endFight(S, ctx, sc, sc.mediator?'mediated':'done');
  }
}

// ── 周りの出来事への反応 ──────────────────────────────────────────────────────
// (x,y) で kind の出来事が起きた。近くの手の空いた人が、性格で見に来るか離れるかを決める。
//   見に来る人 … 好奇心が強いほど。輪になって出来事のほうを向く。スマホ時代は撮る人も出る
//   離れる人   … 好奇心が弱いほど (= 怖がり)。出来事から遠ざかる向きへ数セル歩いて、ふだんに戻る
//   opts.skip  … 反応させない人 (当事者)。opts.label … 来歴に書く出来事の名前
function emit(S, ctx, kind, x, y, opts){
  const K=S.cfg.stim[kind]; if(!K) return null;
  const o=opts||{};
  if(S.stims.length>=S.cfg.stimMax) return null;
  for(const t of S.stims) if(t.kind===kind && Math.hypot(t.x-x, t.y-y)<3) return null;   // 同じ騒ぎの二重発火
  const st={ kind, x, y, until:ctx.now+K.secs*1000, label:o.label||kind, gawkers:[] };
  S.stims.push(st);
  S.stats.stims[kind]=(S.stats.stims[kind]||0)+1;
  const skip=new Set(o.skip||[]);
  const near=ctx.nearby(x, y, K.r)
    .filter(w=>!skip.has(w) && ctx.canWatch(w))
    .map(w=>({w, d:Math.hypot(w.x-x, w.y-y)}))
    .sort((p,q)=>(p.d-q.d) || (p.w.aid<q.w.aid?-1:1));
  let k=0;
  for(const {w, d} of near){
    const cur=Math.max(0, Math.min(1, ctx.curiosity(w)));
    const u=ctx.rng();
    const pFlee=K.flee*(1-cur), pGawk=K.gawk*(0.35+cur);
    if(u < pFlee){
      // 出来事から遠ざかる向きへ。通れない向きなら少しずつ回して探す
      const base=Math.atan2(w.y-y, w.x-x), far=K.r+2-d;
      let spot=null;
      for(let t=0;t<7 && !spot;t++){
        const ang=base+(t%2?1:-1)*Math.ceil(t/2)*0.45;
        const tx=w.x+Math.cos(ang)*Math.max(2, far), ty=w.y+Math.sin(ang)*Math.max(2, far);
        if(ctx.passable(tx, ty)) spot=[tx, ty];
      }
      if(!spot) continue;
      w.crowd={ kind:'flee', stim:st, tx:spot[0], ty:spot[1], fx:spot[0], fy:spot[1], t0:ctx.now };
      S.stats.fled++;
      ctx.onReact(w, st, 'flee');
      continue;
    }
    if(st.gawkers.length>=K.max || u >= pFlee+pGawk) continue;
    // 輪の立ち位置。黄金角で回して、先に来た人と重ならないように置く
    let spot=null;
    for(let t=0;t<8 && !spot;t++){
      const ang=(k+t)*2.39996, R=K.ringR*(1+0.18*((k+t)%3));
      const tx=x+Math.cos(ang)*R, ty=y+Math.sin(ang)*R;
      if(ctx.passable(tx, ty)) spot=[tx, ty];
    }
    k++;
    if(!spot) continue;
    const film = ctx.canFilm(w) && ctx.rng() < 0.3+0.5*cur;
    w.crowd={ kind:'gawk', stim:st, film, tx:spot[0], ty:spot[1], fx:x, fy:y,
              leaveAt:st.until + (2+ctx.rng()*6)*1000 };
    st.gawkers.push(w);
    S.stats.gawk++; if(film) S.stats.film++;
    ctx.onReact(w, st, film?'film':'gawk');
  }
  ctx.onStim(st);
  return st;
}

function secondStims(S, ctx, alive){
  for(const st of [...S.stims]){
    st.gawkers=st.gawkers.filter(w=>alive.has(w) && w.crowd && w.crowd.stim===st);
    // 見終わった人から順に戻る (一斉に散らない)
    for(const w of [...st.gawkers]){
      if(ctx.now < w.crowd.leaveAt) continue;
      st.gawkers.splice(st.gawkers.indexOf(w),1);
      w.crowd=null; ctx.release(w, 'seen');
    }
    if(ctx.now>=st.until && !st.gawkers.length) S.stims.splice(S.stims.indexOf(st),1);
  }
  // 離れる人: 着いたら (もう歩いていなければ) ふだんに戻る。長くかかっても 20 秒で打ち切る
  for(const a of ctx.agents){
    const C=a.crowd;
    if(!C || C.kind!=='flee') continue;
    if((!C.moving && Math.hypot(a.x-C.tx, a.y-C.ty)<0.6) || ctx.now-C.t0>20000 || (C.moving===false && ctx.now-C.t0>3000)){
      a.crowd=null; ctx.release(a, 'fled');
    }
  }
}

// ── 場所ごとの居方 ──────────────────────────────────────────────────────────
// 建物のまわりの通れるセルに立ち位置を置く。位置はセルの中で建物側へ少し寄せ、
// 動作に合った向き (建物 / 公園 / 相手) を持たせる。街の版 (ctx.stamp) が変わったら作り直す。
function buildSpots(S, ctx){
  if(S.spotStamp===ctx.stamp) return;
  S.spotStamp=ctx.stamp; S.spots=[];
  for(const st of ctx.structs()){
    const kinds=S.cfg.spots[ctx.typeName(st)];
    if(!kinds || st.state!=='open') continue;
    const fp=st.fp||1, cx=st.r+fp/2, cy=st.c+fp/2;
    // 建物の外周に接する通れるセル (決まった順に並べる)
    const cells=[];
    for(let dr=-1;dr<=fp;dr++) for(let dc=-1;dc<=fp;dc++){
      const edge=(dr===-1||dr===fp)!==(dc===-1||dc===fp);      // 角は除く (4 近傍だけ)
      if(!edge) continue;
      const r=st.r+dr, c=st.c+dc;
      if(ctx.passable(r+0.5, c+0.5)) cells.push([r,c]);
    }
    if(!cells.length) continue;
    for(const kind of kinds){
      const n=S.cfg.spotPer[kind]||1;
      if(kind==='hang'){
        // 1 つのセルに 2 人、向かい合わせ
        const [r,c]=cells[0];
        const ux=(r+0.5)-cx, uy=(c+0.5)-cy, L=Math.hypot(ux,uy)||1, px=-uy/L*0.28, py=ux/L*0.28;
        S.spots.push({key:`${st.r}_${st.c}:hang0`, kind, st, x:r+0.5+px, y:c+0.5+py, fx:r+0.5-px, fy:c+0.5-py});
        S.spots.push({key:`${st.r}_${st.c}:hang1`, kind, st, x:r+0.5-px, y:c+0.5-py, fx:r+0.5+px, fy:c+0.5+py});
        continue;
      }
      for(let i=0;i<Math.min(n, cells.length);i++){
        // 種類ごとに使うセルをずらす (店先と掃く人が同じ点にならないように)
        const [r,c]=cells[(i + (kind==='sweep'?1:0) + (kind==='wait'?1:0)) % cells.length];
        const ux=cx-(r+0.5), uy=cy-(c+0.5), L=Math.hypot(ux,uy)||1;
        const x=r+0.5+ux/L*0.28, y=c+0.5+uy/L*0.28;
        S.spots.push({key:`${st.r}_${st.c}:${kind}${i}`, kind, st, x, y, fx:cx, fy:cy});
      }
    }
  }
}

// a をいちばん近い空いた立ち位置へ向かわせる。kinds の種類だけ、maxDist セル以内。
//   opts.st … その建物の立ち位置だけ (店員の掃除)。opts.secs … 居る長さを上書き
function takeSpot(S, ctx, a, kinds, maxDist, opts){
  buildSpots(S, ctx);
  const o=opts||{};
  let best=null, bd=Infinity;
  for(const sp of S.spots){
    if(!kinds.includes(sp.kind) || S.taken.has(sp.key)) continue;
    if(o.st && sp.st!==o.st) continue;
    const d=Math.hypot(sp.x-a.x, sp.y-a.y);
    if(d<=maxDist && d<bd){ bd=d; best=sp; }
  }
  if(!best) return null;
  const [lo,hi]=S.cfg.spotSecs[best.kind]||[20,40];
  const secs=o.secs || (lo+(hi-lo)*ctx.rng());
  S.taken.set(best.key, a);
  a.crowd={ kind:'spot', spot:best, act:best.kind, tx:best.x, ty:best.y, fx:best.fx, fy:best.fy,
            leaveAt:ctx.now+secs*1000, back:o.back||null, idle:!!o.idle };
  S.stats.spotUse[best.kind]=(S.stats.spotUse[best.kind]||0)+1;
  return best;
}

function freeSpot(S, a){
  const C=a.crowd;
  if(C && C.kind==='spot' && C.spot && S.taken.get(C.spot.key)===a) S.taken.delete(C.spot.key);
}

function secondSpots(S, ctx, alive){
  for(const [k, a] of [...S.taken]){
    if(!alive.has(a) || !a.crowd || a.crowd.kind!=='spot' || a.crowd.spot.key!==k){ S.taken.delete(k); continue; }
    const C=a.crowd;
    // 時間まで居る。ただし用事ができたら (お腹が空いた、勤務が終わった等) すぐ切り上げる
    if(ctx.now < C.leaveAt && ctx.isOpen(C.spot.st) && ctx.keepSpot(a, C)) continue;
    S.taken.delete(k);
    a.crowd=null;
    ctx.release(a, C.back ? 'back' : 'spot', C.back || C.spot.st);
  }
}

// ── 毎 tick / 毎秒 ───────────────────────────────────────────────────────────
function stepTick(S, ctx, dtSec){
  for(const a of ctx.agents) if(a.crowd) walkTo(a, ctx, dtSec, S.cfg);
}
function stepSecond(S, ctx){
  const alive=new Set(ctx.agents);
  secondQueues(S, ctx, alive);
  secondScenes(S, ctx, alive);
  secondStims(S, ctx, alive);
  secondSpots(S, ctx, alive);
}

// 住民を場面から外す (逮捕・転出・強制的な行き先変更など、外の都合で抜けるとき)。
//   呼ぶ側が直後に行動を決め直すので、ここでは ctx.release を呼ばない。
function detach(S, ctx, a){
  const C=a.crowd; if(!C) return;
  if(C.kind==='queue'){ leaveQueue(S, a); return; }
  if(C.kind==='spot'){ freeSpot(S, a); a.crowd=null; return; }
  if(C.stim){ const g=C.stim.gawkers, i=g.indexOf(a); if(i>=0) g.splice(i,1); a.crowd=null; return; }
  const sc=C.sc; a.crowd=null;
  if(!sc) return;
  if(a===sc.a || a===sc.b){ endFight(S, ctx, sc, 'broken'); return; }
  const i=sc.watchers.indexOf(a); if(i>=0) sc.watchers.splice(i,1);
  if(sc.mediator===a) sc.mediator=null;
}

module.exports = {
  DEFAULTS, createState, busy,
  shouldQueue, joinQueue, leaveQueue, startFight, endFight, detach, emit,
  buildSpots, takeSpot,
  stepTick, stepSecond, makeSlots,
};
