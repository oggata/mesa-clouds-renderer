'use strict';
// house.js — 一戸建ての型紙。**すべてメートルで書く** (server.js と tools/preview-house.js で共用)。
//
// ── なぜ作り直したか ──
// 従来の住宅は「高さ 1.4 セル = 13.5m の箱に、正面まるごとの写真を貼る」形だった。
// 住民 (1.70m) を基準に測ると玄関ドアが 3.1m あり、一戸建てではなく小さなビルに見える。
// 写真を箱に引き伸ばす限り、建物の高さを変えるたびにドアの大きさも変わってしまう。
//
// ここでは逆に、**ドア 2.1m・階高 2.75m という実寸を先に決めて**形を組む。壁の絵は
// 「1 枚で正面まるごと」ではなく、外壁の板・窓・ドアを部品として並べた 1 枚 (アトラス) で、
// 各面が自分の寸法ぶんだけを切り出して使う。家の形を変えても板の幅は変わらない。
//
// 1 マス (約 9.7m 四方) は「家」ではなく「敷地」として扱う:
//   家 6.1 x 6.0m + 駐車スペース + 前庭 + ブロック塀。
//
// ★ 見た目だけ。観測 (住民の目) は MAP / BUILDING_TYPES と textures/v4/house.jpg から
//   レイキャスタが描いているので、ここを変えても方策の入力は変わらない。
//
// 座標: 敷地の中心が原点、正面 (道路側) が +Y、上が +Z。server.js の facing と同じ向き。
// 返すグループは server.js の GROUP_ORDER と同じ facade / trim / roof / sign。
//   facade … アトラスを貼る面 (外壁・窓・ドア)。夜は窓だけが光る
//   trim   … 頂点カラーで塗る部品 (塀・庭・ベランダ・車)
//   roof   … 屋根
//   sign   … 夜に光る灯り (玄関灯)

const KIT=require('./bldgkit.js');

// ── 寸法 (m) ────────────────────────────────────────────────────────────────
const LOT    = 9.40;              // 敷地の一辺 (1 マス 9.66m から境界ぶんを引いたもの)
const BASE   = 0.40;              // 基礎の高さ
const F1     = 2.80, F2 = 2.70;   // 階高
const EAVE   = BASE + F1 + F2;    // 軒の高さ 5.90m
const HX0 = -1.95, HX1 = 4.15;    // 家の左右 (左の余白が駐車スペース)
const HY0 = -3.75, HY1 = 2.05;    // 家の奥行き (手前が前庭)
const DOOR_W = 0.95, DOOR_H = 2.10;
const HEIGHT = 7.75;              // 棟までの高さの目安 (カメラの見通し判定に使う)

// ── アトラス ────────────────────────────────────────────────────────────────
// 1024x1024。WebGL1 で繰り返しとミップマップを使うため 2 の冪にする。
const TEX = 1024;
const WALL_PPM = 74;              // 外壁の 1m あたりの画素数
const WALL_W = 6.6, WALL_H = 5.9; // 外壁 1 枚ぶんの大きさ (m)
const BOARD = 0.182;              // 外壁の板の幅 (サイディングの働き幅)
const RECT = {                    // [x, y, w, h] (画素)
  siding: [6,   6, Math.round(WALL_W*WALL_PPM), Math.round(WALL_H*WALL_PPM)],
  stucco: [518, 6, Math.round(WALL_W*WALL_PPM), Math.round(WALL_H*WALL_PPM)],
  door:   [8,   456, 142, 316],
  sweep0: [162, 456, 256, 302],   // 掃き出し窓 (明かりの点く部屋)
  sweep1: [430, 456, 256, 302],
  waist0: [698, 456, 248, 166],   // 腰高窓
  waist1: [698, 634, 248, 166],
  small0: [8,   788, 112, 136],   // 小窓 (洗面・トイレ)
  small1: [132, 788, 112, 136],
};
// 夜に明かりが点く窓。全部点けると家が提灯に見えるので半分だけ。
const LIT = { sweep0:1, waist0:1, small1:0.75 };

function atlasSvg(night){
  const o=[];
  const r=(x,y,w,h,f,extra)=>o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${extra||''}/>`);
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${TEX}" height="${TEX}">`);
  o.push(`<defs>
    <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4"/>
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.55 0 0 0 -0.20"/></filter>
    <filter id="stain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.030 0.006" numOctaves="3" seed="9"/>
      <feColorMatrix values="0 0 0 0 0.25  0 0 0 0 0.22  0 0 0 0 0.18  0.60 0 0 0 -0.24"/></filter>
    <linearGradient id="glass" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="#8fa9b8"/><stop offset="0.45" stop-color="#5d7482"/><stop offset="1" stop-color="#33444f"/></linearGradient>
    <linearGradient id="room" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#b98a4a"/><stop offset="1" stop-color="#8a5a26"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#6b4a33"/><stop offset="0.5" stop-color="#7d5940"/><stop offset="1" stop-color="#64452f"/></linearGradient>
  </defs>`);
  r(0,0,TEX,TEX, night?'#000':'#d8d5cd');

  // ── 外壁 ── 白に近い色で描き、家ごとの色は頂点カラーで掛ける
  if(!night){
    const [sx,sy,sw,sh]=RECT.siding;
    r(sx-6,sy-6,sw+12,sh+12,'#ebe9e4');
    const p=BOARD*WALL_PPM;
    for(let i=0;i*p<sh+p;i++){           // 板の重なり: 下端の影の線と、その下の明るい縁
      const y=sy+sh-i*p;
      if(y<sy) break;
      r(sx-6,(y-2.0).toFixed(2),sw+12,2.0,'#a9a59c');
      r(sx-6,(y-p).toFixed(2),sw+12,1.6,'#f8f7f3');
    }
    for(const k of [0.34,0.78]) r((sx+sw*k).toFixed(1),sy-6,1.4,sh+12,'#bab6ad');   // 板の継ぎ目
    r(sx-6,sy-6,sw+12,sh+12,'#000','filter="url(#grain)" opacity="0.35"');
    r(sx-6,sy-6,sw+12,sh+12,'#000','filter="url(#stain)" opacity="0.55"');
    const [tx,ty,tw,th]=RECT.stucco;
    r(tx-6,ty-6,tw+12,th+12,'#e6e3dc');
    r(tx-6,ty-6,tw+12,th+12,'#000','filter="url(#grain)" opacity="0.75"');
    r(tx-6,ty-6,tw+12,th+12,'#000','filter="url(#stain)" opacity="0.75"');
  }

  // ── 窓 ── アルミサッシの枠 + 引き違いの 2 枚 + カーテン
  const win=(key,panes)=>{
    const [x,y,w,h]=RECT[key], lit=LIT[key]||0, f=9;
    if(night){
      if(!lit) return;
      r(x+f,y+f,w-f*2,h-f*2,'url(#room)',`opacity="${lit}"`);
      if(panes===2){ r(x+f,y+f,w*0.17,h-f*2,'#6e4218'); r(x+w-f-w*0.17,y+f,w*0.17,h-f*2,'#6e4218'); r(x+w/2-6,y,12,h,'#000'); }
      return;
    }
    r(x-4,y-4,w+8,h+8,'#5a5f63');
    r(x,y,w,h,'#c9ccce');
    r(x+f,y+f,w-f*2,h-f*2,'url(#glass)');
    // カーテン。両脇に束ねたひだと、レースの白み
    if(panes===2){
      r(x+f,y+f,w-f*2,h-f*2,'#f3f1ea',`opacity="${lit?0.34:0.16}"`);
      for(const side of [0,1]) for(let i=0;i<5;i++){
        const cw=w*0.034, cx=side?x+w-f-(i+1)*cw:x+f+i*cw;
        r(cx.toFixed(1),y+f,cw.toFixed(1),h-f*2,i%2?'#d5cdbb':'#c3b9a4','opacity="0.85"');
      }
    }else r(x+f,y+f,w-f*2,h-f*2,'#dfe6e8','opacity="0.45"');   // 型板ガラス
    // 空の映り込み (斜めの明るい帯)
    o.push(`<polygon points="${x+f},${y+h*0.55} ${x+w*0.42},${y+f} ${x+w*0.60},${y+f} ${x+f},${y+h*0.86}" fill="#dcebf3" opacity="0.26"/>`);
    if(panes===2){ r(x+w/2-7,y,14,h,'#b9bdc0'); r(x+w/2-1,y,2,h,'#7d8286'); }
    r(x+f,y+f,w-f*2,4,'#20282d','opacity="0.55"');              // 枠の内側に落ちる影
    r(x+f,y+f,3,h-f*2,'#20282d','opacity="0.40"');
  };
  win('sweep0',2); win('sweep1',2); win('waist0',2); win('waist1',2); win('small0',1); win('small1',1);

  // ── 玄関ドア ── 0.95 x 2.10m。縦の細い明かり取りと、縦長の取っ手
  {
    const [x,y,w,h]=RECT.door;
    if(night) r(x+w*0.72,y+34,14,h-90,'#a87a3c');
    else{
      r(x-4,y-4,w+8,h+8,'#3b332c');
      r(x,y,w,h,'url(#wood)');
      for(let i=1;i<7;i++) r((x+w*i/7).toFixed(1),y,1.4,h,'#4a3222','opacity="0.7"');
      r(x+w*0.72,y+34,14,h-90,'#aebfc6');
      r(x+w*0.12,y+h*0.36,7,h*0.24,'#d4d6d7');
      r(x,y,w,5,'#1d1712','opacity="0.5"');
    }
  }
  o.push('</svg>');
  return o.join('');
}

// ── 色 ──────────────────────────────────────────────────────────────────────
// 日本の住宅地の外壁。白・ベージュ・灰・薄茶が大半で、たまに濃い色。
const WALLS=[ [0xf1ede4,0xd9c9ae], [0xe9dfcb,0xb99f80], [0xd9dad8,0x8d9294],
              [0xf4f2ec,0x7c8287], [0xdcc9ad,0xf0e8da], [0xb9b4aa,0xe9e5dc] ];
const ROOFS=[0x4b4f55,0x6b4a3e,0x3f4a57,0x5a564e,0x7a4f43];
const CARS =[0xe4e5e3,0xc9ccd0,0x33373d,0x7d2f2b,0x3d6290,0xc8bfa6];
const {hex,mul}=KIT;

// 座標から決まる変化。キャッシュが膨らまないよう段階で持つ。
//   shape 0=切妻 (棟が道路と平行) 1=切妻 (妻面が正面) 2=寄棟 3=陸屋根の箱型
function variant(h){
  const n=(i,m)=>KIT.pick(h,i,m);
  return { shape:[0,1,2,0,1,2,3][n(0,7)],      // 勾配屋根を主に、箱型は 7 軒に 1 軒ほど
           wall:n(1,WALLS.length), roof:n(2,ROOFS.length), mirror:n(3,2),
           car:n(4,10)<6 ? 1+n(5,CARS.length) : 0, balcony:n(6,10)<7, twotone:n(7,10)<6, laundry:n(8,10)<5 };
}
const variantKey=V=>[V.shape,V.wall,V.roof,V.mirror,V.car,+V.balcony,+V.twotone,+V.laundry].join('.');

/**
 * 家 1 軒ぶんの頂点を作る。
 * @param V       variant() の戻り値
 * @param opts    { THREE, CARMESH, SCALE } 庭先の車に使う (無ければ車を置かない)
 * @returns {facade,trim,roof,sign} それぞれ {pos,nrm,uv,col}。単位は m、Z-up、正面 +Y
 */
function build(V, opts){
  const K=KIT.make(), {B,tri,quad,box,at,slab,slope}=K;
  const [wallA,wallB]=WALLS[V.wall].map(hex), roofC=hex(ROOFS[V.roof]);

  // ── 壁 ────────────────────────────────────────────────────────────────────
  // face: 外から見て左端 o、右向き d、外向き n。u は左端からの距離、z は地面から。
  const FACES=K.faces(HX0,HX1,HY0,HY1);
  const texUV=(key,fx,fy)=>{ const [x,y,w,h]=RECT[key]; return [(x+w*fx)/TEX, 1-(y+h*(1-fy))/TEX]; };
  const wallUV=(mat,u,z)=>{
    let v=z-BASE; while(v>WALL_H-0.01) v-=BOARD*18;    // 妻壁の三角は板の目を合わせたまま下へずらす
    return texUV(mat,Math.min(1,Math.max(0,u/WALL_W)),Math.min(1,Math.max(0,v/WALL_H)));
  };
  // 焼き込みの陰: 足元の汚れと、軒の真下の暗がり。影を切った設定でも家が地面に着いて見える。
  const shade=z=>{
    const lo=Math.max(0,1-(z-BASE)/0.9), hi=Math.max(0,1-(EAVE-z)/0.7);
    return (1-0.20*lo*lo)*(1-(z>EAVE?0:0.26*hi*hi));
  };
  const split=V.twotone?BASE+F1:null;
  const matAt=z=>split!=null&&z<split?'stucco':'siding';
  const tintAt=z=>split!=null&&z<split?wallB:wallA;

  // 窓の所で壁をくり抜き、奥へ下げた面に窓の絵を貼る。
  //   openings: {u,z,w,h,key,in,hood}
  function wall(f,openings){
    const us=new Set([0,f.w]), zs=new Set([BASE,BASE+0.9,EAVE-0.7,EAVE]);
    if(split!=null) zs.add(split);
    for(const q of openings){ us.add(q.u); us.add(q.u+q.w); zs.add(q.z); zs.add(q.z+q.h); }
    const U=[...us].sort((a,b)=>a-b), Z=[...zs].sort((a,b)=>a-b);
    for(let i=0;i+1<U.length;i++)for(let j=0;j+1<Z.length;j++){
      const uc=(U[i]+U[i+1])/2, zc=(Z[j]+Z[j+1])/2;
      if(openings.some(q=>uc>q.u&&uc<q.u+q.w&&zc>q.z&&zc<q.z+q.h)) continue;
      const m=matAt(zc), t=tintAt(zc), P=[[U[i],Z[j]],[U[i+1],Z[j]],[U[i+1],Z[j+1]],[U[i],Z[j+1]]];
      quad('facade',P.map(([u,z])=>at(f,u,z)),P.map(([,z])=>mul(t,shade(z))),P.map(([u,z])=>wallUV(m,u,z)));
    }
    for(const q of openings){
      const d=q.in, a=q.u, b=q.u+q.w, z0=q.z, z1=q.z+q.h, W=q.key==='door'?[1,1,1]:[0.84,0.86,0.88];
      quad('facade',[at(f,a,z0,-d),at(f,b,z0,-d),at(f,b,z1,-d),at(f,a,z1,-d)],W,
           [texUV(q.key,0,0),texUV(q.key,1,0),texUV(q.key,1,1),texUV(q.key,0,1)]);
      const rev=mul(tintAt((z0+z1)/2),0.86), dark=mul(rev,0.55);         // くり抜いた厚みの面
      quad('trim',[at(f,a,z0),at(f,a,z0,-d),at(f,a,z1,-d),at(f,a,z1)],rev);
      quad('trim',[at(f,b,z0,-d),at(f,b,z0),at(f,b,z1),at(f,b,z1,-d)],rev);
      quad('trim',[at(f,a,z1,-d),at(f,b,z1,-d),at(f,b,z1),at(f,a,z1)],dark);
      quad('trim',[at(f,a,z0),at(f,b,z0),at(f,b,z0,-d),at(f,a,z0,-d)],rev);
      if(q.key!=='door'){
        slab(f,a-0.06,b+0.06,z0-0.06,z0,0.07,[0.74,0.75,0.75]);          // 窓台
        if(q.hood) slab(f,a-0.08,b+0.08,z1+0.02,z1+0.26,0.17,[0.70,0.71,0.71]);   // シャッターの箱
        else       slab(f,a-0.05,b+0.05,z1,z1+0.05,0.06,[0.74,0.75,0.75]);
      }
    }
    slabFull(f,0.02,BASE,0.035,[0.60,0.59,0.57]);                         // 基礎
    if(split!=null) slab(f,0,f.w,split-0.06,split+0.06,0.035,mul(wallA,0.92));    // 胴差しの帯
  }
  function slabFull(f,z0,z1,out,c){ slab(f,-out,f.w+out,z0,z1,out,c); }

  const z1f=BASE+0.05, z2f=BASE+F1;
  const bal=V.balcony;
  wall(FACES.front,[
    {u:0.85,z:z1f,w:1.70,h:2.00,key:'sweep0',in:0.10,hood:true},
    {u:4.15,z:BASE+0.02,w:DOOR_W,h:DOOR_H,key:'door',in:0.16},
    bal ? {u:0.85,z:z2f+0.12,w:1.70,h:1.95,key:'sweep1',in:0.10,hood:true}
        : {u:0.85,z:z2f+0.85,w:1.65,h:1.10,key:'waist1',in:0.10,hood:true},
    {u:3.95,z:z2f+0.85,w:1.35,h:1.05,key:'waist0',in:0.10},
  ]);
  wall(FACES.right,[
    {u:0.95,z:BASE+1.25,w:0.72,h:0.88,key:'small1',in:0.09},
    {u:3.35,z:BASE+0.85,w:1.60,h:1.10,key:'waist0',in:0.10,hood:true},
    {u:0.95,z:z2f+0.90,w:1.45,h:1.05,key:'waist1',in:0.10},
    {u:3.95,z:z2f+1.10,w:0.72,h:0.88,key:'small0',in:0.09},
  ]);
  wall(FACES.left,[
    {u:1.95,z:BASE+1.30,w:0.72,h:0.88,key:'small0',in:0.09},
    {u:4.10,z:BASE+1.30,w:0.72,h:0.88,key:'small1',in:0.09},
    {u:1.25,z:z2f+0.90,w:1.45,h:1.05,key:'waist0',in:0.10},
    {u:4.10,z:z2f+1.10,w:0.72,h:0.88,key:'small0',in:0.09},
  ]);
  wall(FACES.back,[
    {u:0.70,z:BASE+1.05,w:1.20,h:0.95,key:'waist1',in:0.09},
    {u:4.20,z:BASE+1.30,w:0.72,h:0.88,key:'small0',in:0.09},
    {u:0.70,z:z2f+0.90,w:1.45,h:1.05,key:'waist0',in:0.10},
    {u:4.00,z:z2f+0.90,w:1.45,h:1.05,key:'waist1',in:0.10},
  ]);

  // ── 屋根 ──────────────────────────────────────────────────────────────────
  let top=EAVE;
  if(V.shape<=1){
    const sw=V.shape===1, G1=K.gable({x0:HX0,x1:HX1,y0:HY0,y1:HY1,z:EAVE,sw,pitch:0.52,color:roofC}), zR=G1.zR; top=G1.top;
    // 妻壁の三角
    for(const e of [0,1]){
      const f=sw?(e?FACES.front:FACES.back):(e?FACES.right:FACES.left);
      const m=split!=null?'siding':matAt(EAVE), pts=[[0,EAVE],[f.w,EAVE],[f.w/2,zR]];
      tri('facade',...pts.map(([u,z])=>at(f,u,z)),...pts.map(([,z])=>mul(wallA,z>EAVE+0.1?0.82:0.96)),...pts.map(([u,z])=>wallUV(m,u,z)));
      slab(f,f.w/2-0.22,f.w/2+0.22,EAVE+0.42,EAVE+0.74,0.04,[0.62,0.63,0.63]);     // 換気ガラリ
    }
  }else if(V.shape===2){
    top=K.hip({x0:HX0,x1:HX1,y0:HY0,y1:HY1,z:EAVE-0.10,pitch:0.46,color:roofC}).top;
  }else{
    // 陸屋根の箱型。低い立ち上がりと笠木
    const p=0.42, t=0.16; top=EAVE+p;
    for(const f of Object.values(FACES)){
      const pts=[[0,EAVE],[f.w,EAVE],[f.w,EAVE+p],[0,EAVE+p]];
      quad('facade',pts.map(([u,z])=>at(f,u,z)),wallA,pts.map(([u,z])=>wallUV('siding',u,z)));
    }
    quad('roof',[[HX0,HY0,EAVE+0.12],[HX1,HY0,EAVE+0.12],[HX1,HY1,EAVE+0.12],[HX0,HY1,EAVE+0.12]],[0.62,0.62,0.60]);
    const e=0.05, cap=[0.38,0.39,0.40];
    box(HX0-e,HX1+e,HY1-t,HY1+e,top-0.02,top+0.06,cap); box(HX0-e,HX1+e,HY0-e,HY0+t,top-0.02,top+0.06,cap);
    box(HX0-e,HX0+t,HY0,HY1,top-0.02,top+0.06,cap);     box(HX1-t,HX1+e,HY0,HY1,top-0.02,top+0.06,cap);
  }

  // ── 雨どい ── 角の縦樋。軒のある屋根だけ横樋も付ける
  const pipe=[0.66,0.65,0.62];
  for(const [x,y] of [[HX1+0.03,HY1-0.25],[HX0-0.10,HY0+0.25]]) box(x,x+0.07,y,y+0.07,BASE-0.1,EAVE-0.12,pipe);

  // ── 玄関 ── 段 2 つ・庇・柱・玄関灯。ドアは正面の壁の u=4.15..5.10
  const dx=HX1-4.15-DOOR_W/2;                         // ドアの中心の x
  box(dx-0.90,dx+0.90,HY1,HY1+1.15,0,0.20,[0.66,0.63,0.58]);
  box(dx-0.72,dx+0.72,HY1,HY1+0.72,0.20,BASE,[0.72,0.69,0.63]);
  box(dx-0.95,dx+0.95,HY1,HY1+1.10,2.72,2.86,[0.86,0.85,0.82]);
  box(dx-0.98,dx+0.98,HY1,HY1+1.13,2.86,2.91,[0.40,0.40,0.41]);
  box(dx-0.88,dx-0.78,HY1+0.94,HY1+1.04,0.20,2.72,[0.80,0.79,0.76]);
  box(dx+0.60,dx+0.72,HY1,HY1+0.10,1.95,2.17,[1.0,0.86,0.62],'sign');
  // ── ベランダ ──
  if(bal){
    const x0=HX1-3.25, x1=HX1-0.15, y1=HY1+1.10, zf=z2f-0.06, c=mul(V.twotone?wallB:wallA,0.95), t=0.10;
    box(x0,x1,HY1,y1,zf-0.16,zf,[0.78,0.77,0.74]);
    box(x0,x1,y1-t,y1,zf,zf+1.05,c); box(x0,x0+t,HY1,y1-t,zf,zf+1.05,c); box(x1-t,x1,HY1,y1-t,zf,zf+1.05,c);
    box(x0-0.02,x1+0.02,y1-t-0.03,y1+0.03,zf+1.05,zf+1.12,[0.36,0.37,0.38]);      // 手すりの笠木
    box(x0-0.02,x0+t+0.03,HY1,y1-t,zf+1.05,zf+1.12,[0.36,0.37,0.38]);
    box(x1-t-0.03,x1+0.02,HY1,y1-t,zf+1.05,zf+1.12,[0.36,0.37,0.38]);
    if(V.laundry){                                                                // 物干し竿と洗濯物
      const yb=HY1+0.62, zb=zf+1.90;
      box(x0+0.15,x1-0.15,yb-0.015,yb+0.015,zb,zb+0.03,[0.75,0.76,0.77]);
      const L=[[0.93,0.93,0.91],[0.55,0.68,0.80],[0.91,0.88,0.80],[0.80,0.52,0.48]];
      for(let i=0;i<4;i++) box(x0+0.38+i*0.62,x0+0.38+i*0.62+0.44,yb-0.02,yb+0.02,zb-0.58-(i%2)*0.14,zb,L[i]);
    }
  }
  // ── 室外機と給湯器 ──
  const ac=(x,y)=>{ box(x-0.40,x+0.40,y-0.15,y+0.15,0.10,0.68,[0.86,0.86,0.83]);
                    box(x-0.30,x+0.10,y+0.15,y+0.165,0.18,0.60,[0.34,0.35,0.36]); };
  ac(HX1-0.55-0.02,HY1+0.36-0.12+0.02);
  box(HX0-0.24,HX0,-2.35,-1.90,0.95,1.60,[0.82,0.82,0.79]);

  // ── 敷地 ──────────────────────────────────────────────────────────────────
  const L=LOT/2, G=0.10;
  const grass=[0.36,0.44,0.22], gravel=[0.56,0.54,0.49], conc=[0.66,0.66,0.64];
  const plate=(x0,x1,y0,y1,z,c)=>box(x0,x1,y0,y1,0,z,c);
  plate(-L,HX0-0.05,-L,L,G,conc);                                  // 駐車スペース
  for(const y of [-2.3,0.1,2.5]) box(-L+0.1,HX0-0.15,y-0.03,y+0.03,0,G+0.004,[0.48,0.48,0.46]);   // 目地
  plate(HX0-0.05,L,-L,HY1,G-0.02,gravel);                          // 家のまわりの砂利
  plate(HX0-0.05,L,HY1,L,G,grass);                                 // 前庭
  for(let i=0;i<4;i++) box(dx-0.48,dx+0.48,HY1+1.25+i*0.50,HY1+1.25+i*0.50+0.42,0,G+0.03,[0.70,0.66,0.58]);   // 飛び石
  // ブロック塀 (奥と両脇)。目線より低い 1.1m で、笠木を載せる
  const blk=[0.68,0.67,0.64], cap=[0.55,0.54,0.52], FH=1.10;
  const fence=(x0,x1,y0,y1)=>{ box(x0,x1,y0,y1,0,FH,blk); box(x0-0.02,x1+0.02,y0-0.02,y1+0.02,FH,FH+0.05,cap); };
  fence(-L,L,-L,-L+0.12); fence(-L,-L+0.12,-L+0.12,L-1.2); fence(L-0.12,L,-L+0.12,L);
  // 門柱 (表札・ポスト) と生け垣
  const gx=dx+0.85;
  box(gx,gx+0.42,L-0.24,L,0,1.45,mul(V.twotone?wallB:wallA,0.92)); box(gx-0.02,gx+0.44,L-0.26,L+0.02,1.45,1.50,cap);
  box(gx+0.08,gx+0.34,L,L+0.02,1.12,1.24,[0.20,0.21,0.22]); box(gx+0.06,gx+0.36,L,L+0.05,0.80,0.96,[0.45,0.46,0.47]);
  let k=0;
  for(let x=gx+0.52;x<L-0.55;x+=0.52,k++){                        // 1 株ずつ高さと緑を変える
    const j=((k*7+V.wall*3)%5)/5;
    box(x,x+0.50,L-0.52+j*0.05,L-0.06,0,0.78+j*0.18,mul([0.24,0.36,0.17],0.88+j*0.3));
  }
  // 庭木。葉は球を少し崩した塊を 3 つ重ねる
  if(opts && opts.THREE){
    const T3=opts.THREE;
    const green=[0.30,0.43,0.19];
    K.tree(T3,L-0.95,HY1+1.55,0,1,green);
    K.blob(T3,HX1-3.05,HY1+0.42,0.36,0.34,mul(green,0.95),2.2);
    if(V.car && opts.CARMESH && opts.SCALE) K.car(opts,(-L+HX0)/2,0.75,G,hex(CARS[V.car-1]));   // 駐車スペースの車
  }

  // 左右の反転。駐車スペースが右に来る家も作る (三角形の向きも一緒に直す)
  if(V.mirror) K.mirror();
  B.top=top;
  return B;
}

// 屋根に載る物 (時代ごとの小物) の置き場所。家の形しだいで棟の位置も斜面の向きも違う。
//   mast  … アンテナやパラボラの足元 [x,y,z]
//   panel … 太陽光パネルの中心と傾き (rz → rx の順に回す)
function anchors(V, top){
  const mx=(HX0+HX1)/2, my=(HY0+HY1)/2, m=V.mirror?-1:1;
  const A = V.shape===0 ? {mast:[mx+1.9,my,top], panel:[mx,my+1.5,top-0.52*1.5+0.10], rz:0, rx:-Math.atan(0.52)}
          : V.shape===1 ? {mast:[mx,my-1.6,top], panel:[mx+1.6,my,top-0.52*1.6+0.10], rz:-Math.PI/2*m, rx:-Math.atan(0.52)}
          : V.shape===2 ? {mast:[mx,my,top],     panel:[mx,my+1.6,top-0.46*1.6+0.10], rz:0, rx:-Math.atan(0.46)}
          :               {mast:[HX1-0.9,HY0+0.9,EAVE+0.12], panel:[mx,my,EAVE+0.60], rz:0, rx:-0.22};
  A.mast[0]*=m; A.panel[0]*=m;
  return A;
}

module.exports = { TEX, HEIGHT, atlasSvg, variant, variantKey, build, anchors, SHAPES:4, DOOR_H, DOOR_W, EAVE };
