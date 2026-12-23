'use strict';
// building.js — 店・ビル・公共施設の型紙。**すべてメートルで書く**。一戸建ては src/house.js。
//
// 考え方は house.js と同じ: ドア 2.1m・階高 3〜4m という実寸を先に決めて組み、
// 1 マス (約 9.7m 四方) は「建物」ではなく「敷地」として扱う (前庭・駐輪場・植え込みが入る)。
// 絵は src/bldgatlas.js の 1 枚を全業種で共有する。
//
// ★ 見た目だけ。BLDG_TYPES の height / textureFile は住民の目と建設条件に使われるので触らない。
//
// 座標: 敷地の中心が原点、正面 (道路側) が +Y、上が +Z。正面の壁の u は「見る人の左」からの距離。

const KIT=require('./bldgkit.js'), ATLAS=require('./bldgatlas.js');
const {hex,mul,pick}=KIT, {TEX,TILE_M,RECT}=ATLAS;

const LOT1=9.40, LOT2=19.06;                                   // 敷地の一辺 (境界ぶんを引いたもの)
const C={ conc:[0.66,0.66,0.64], asph:[0.36,0.37,0.38], pave:[0.72,0.70,0.66], grass:[0.36,0.44,0.22], dirt:[0.66,0.57,0.42],
  metal:[0.72,0.74,0.75], dark:[0.24,0.25,0.27], white:[0.90,0.90,0.88], line:[0.92,0.92,0.90], cap:[0.55,0.55,0.54],
  flat:[0.60,0.60,0.58], wood:[0.48,0.34,0.23], red:[0.72,0.20,0.15], green:[0.30,0.43,0.19], leaf:[0.24,0.36,0.17], lamp:[1.0,0.92,0.76] };
const CARS=[0xe4e5e3,0xc9ccd0,0x33373d,0x7d2f2b,0x3d6290,0xc8bfa6].map(hex);

// ── 組み立ての道具 ──────────────────────────────────────────────────────────
function site(fp,V,opts){
  const K=KIT.make(), {B,quad,tri,box,at,slab}=K, L=(fp===2?LOT2:LOT1)/2;
  const S={K,B,L,V,opts,top:0,mast:null,panel:null, f:V.flip?-1:1};
  const rise=z=>{ if(z>S.top) S.top=z; };
  const uv=(k,fx,fy)=>{ const [x,y,w,h]=RECT[k]; return [(x+w*fx)/TEX,1-(y+h*(1-fy))/TEX]; };
  const uvs=k=>[uv(k,0,0),uv(k,1,0),uv(k,1,1),uv(k,0,1)];
  const rnd=(i,m)=>pick(V.seed,i,m);

  // 壁に貼る 1 枚の絵
  const pic=(f,u0,u1,z0,z1,k,out,tint)=>{ rise(z1);
    quad('facade',[at(f,u0,z0,out||0),at(f,u1,z0,out||0),at(f,u1,z1,out||0),at(f,u0,z1,out||0)],tint||[0.80,0.80,0.80],uvs(k)); };   // 看板の色は日なたで飛びやすいので落とす
  // 壁 1 面。4.8m ごとに柄をくり返し、窓の所はくり抜いて奥に絵をはめる
  //   open: {u,z,w,h,k(絵), in(奥行き), sill, tint}
  const wall=(f,z0,z1,mat,tint,open,o)=>{
    open=open||[]; o=o||{}; const g=o.ground;                   // ground: 足元の汚れを付ける
    const us=new Set([0,f.w]), zs=new Set([z0,z1]);
    for(let u=TILE_M;u<f.w-0.01;u+=TILE_M) us.add(u);
    for(let z=Math.ceil((z0+0.01)/TILE_M)*TILE_M;z<z1-0.01;z+=TILE_M) zs.add(z);
    if(g&&z1-z0>1.4) zs.add(z0+0.9);
    for(const q of open){ us.add(q.u); us.add(q.u+q.w); zs.add(q.z); zs.add(q.z+q.h); }
    const srt=s=>[...s].filter(v=>v>=-1e-6).sort((a,b)=>a-b).filter((v,i,a)=>!i||v-a[i-1]>1e-4);
    const U=srt(us).filter(u=>u<=f.w+1e-6), Z=srt(zs).filter(z=>z>=z0-1e-6&&z<=z1+1e-6);
    const sh=z=>g?1-0.22*Math.pow(Math.max(0,1-(z-z0)/0.9),2):1;
    for(let j=0;j+1<Z.length;j++) for(let i=0;i+1<U.length;i++){
      const uc=(U[i]+U[i+1])/2, zc=(Z[j]+Z[j+1])/2;
      if(open.some(q=>uc>q.u&&uc<q.u+q.w&&zc>q.z&&zc<q.z+q.h)) continue;
      const tu=Math.floor(uc/TILE_M)*TILE_M, tz=Math.floor(zc/TILE_M)*TILE_M;
      const P=[[U[i],Z[j]],[U[i+1],Z[j]],[U[i+1],Z[j+1]],[U[i],Z[j+1]]];
      quad('facade',P.map(([u,z])=>at(f,u,z)),P.map(([,z])=>mul(tint,sh(z))),P.map(([u,z])=>uv('m_'+mat,(u-tu)/TILE_M,(z-tz)/TILE_M)));
    }
    for(const q of open){
      const d=q.in==null?0.12:q.in, a=q.u,b=q.u+q.w,c=q.z,e=q.z+q.h;
      if(q.k) quad('facade',[at(f,a,c,-d),at(f,b,c,-d),at(f,b,e,-d),at(f,a,e,-d)],q.tint||[0.92,0.93,0.94],uvs(q.k));
      const rv=mul(tint,0.80), dk=mul(tint,0.45);
      quad('trim',[at(f,a,c),at(f,a,c,-d),at(f,a,e,-d),at(f,a,e)],rv); quad('trim',[at(f,b,c,-d),at(f,b,c),at(f,b,e),at(f,b,e,-d)],rv);
      quad('trim',[at(f,a,e,-d),at(f,b,e,-d),at(f,b,e),at(f,a,e)],dk); quad('trim',[at(f,a,c),at(f,b,c),at(f,b,c,-d),at(f,a,c,-d)],rv);
      if(q.sill) slab(f,a-0.05,b+0.05,c-0.07,c,0.07,C.metal);
    }
    rise(z1);
  };
  // 窓の格子。f の幅を n 等分した真ん中に並べる
  const grid=(f,o)=>{ const r=[], m=o.m==null?0.5:o.m, sp=(f.w-2*m)/o.n;
    for(let l=0;l<(o.floors||1);l++) for(let i=0;i<o.n;i++){ if(o.skip&&o.skip(l,i)) continue;
      const ks=o.k; r.push({u:m+sp*(i+0.5)-o.w/2,z:o.z0+l*(o.fh||0)+(o.sill||0),w:o.w,h:o.h,k:ks[rnd((o.salt||0)*97+l*13+i,ks.length)],in:o.in,sill:o.lip}); }
    return r; };
  // 四角い躯体。front/right/left/back に窓の並びを渡す
  const mass=(R,z0,z1,mat,tint,w)=>{ w=w||{}; const F=K.faces(...R);
    for(const s of ['front','right','left','back']) if(w[s]!==false) wall(F[s],z0,z1,mat,tint,w[s],{ground:z0<0.6});
    return F; };
  // 陸屋根。立ち上がりの壁と笠木
  const flat=(R,z,p,mat,tint,o)=>{ o=o||{}; const [x0,x1,y0,y1]=R, t=0.18, i=0.015, in1=mul(tint,0.82), F=K.faces(...R);
    for(const f of Object.values(F)) wall(f,z,z+p,mat,tint);
    quad('roof',[[x0,y0,z+0.05],[x1,y0,z+0.05],[x1,y1,z+0.05],[x0,y1,z+0.05]],o.deck||C.flat);
    for(const q of [[x0+i,x1-i,y1-t,y1-i],[x0+i,x1-i,y0+i,y0+t],[x0+i,x0+t,y0+t,y1-t],[x1-t,x1-i,y0+t,y1-t]]) box(...q,z,z+p,in1);
    const e=0.05,c=o.cap||C.cap, h=0.08;
    for(const q of [[x0-e,x1+e,y1-t-e,y1+e],[x0-e,x1+e,y0-e,y0+t+e],[x0-e,x0+t+e,y0+t+e,y1-t-e],[x1-t-e,x1+e,y0+t+e,y1-t-e]]) box(...q,z+p,z+p+h,c);
    rise(z+p+h);
    if(!o.sub){ S.mast=[x0+(x1-x0)*0.25,y0+(y1-y0)*0.3,z+0.05]; S.panel=[(x0+x1)/2,(y0+y1)/2+0.6,z+0.55]; } };
  // 屋上の設備
  const hvac=(x,y,z,n)=>{ for(let i=0;i<(n||1);i++){ const X=x+i*1.25; box(X-0.5,X+0.5,y-0.4,y+0.4,z+0.12,z+1.15,[0.80,0.81,0.80]); box(X-0.36,X+0.36,y-0.28,y+0.28,z+1.15,z+1.20,C.dark);
      box(X-0.5,X+0.5,y-0.44,y+0.44,z+0.02,z+0.12,C.cap); } };
  const tank=(x,y,z)=>{ for(const a of [-0.7,0.7]) for(const b of [-0.5,0.5]) box(x+a-0.05,x+a+0.05,y+b-0.05,y+b+0.05,z,z+0.7,C.metal);
    box(x-0.95,x+0.95,y-0.75,y+0.75,z+0.7,z+2.1,[0.86,0.85,0.78]); for(const h of [1.15,1.6]) box(x-0.97,x+0.97,y-0.77,y+0.77,z+h,z+h+0.05,[0.70,0.69,0.62]); rise(z+2.1); };
  const house=(R,z,h,mat,tint)=>{ mass(R,z,z+h,mat,tint,{front:[{u:0.3,z:z+0.05,w:0.85,h:2.0,k:'doorSteel',in:0.06}]});   // 塔屋
    quad('roof',[[R[0],R[2],z+h],[R[1],R[2],z+h],[R[1],R[3],z+h],[R[0],R[3],z+h]],C.flat); box(R[0]-0.08,R[1]+0.08,R[2]-0.08,R[3]+0.08,z+h,z+h+0.12,C.cap); rise(z+h+0.12); };
  // 看板。横長は 6:1。箱にして前面だけに絵を貼る
  const sign=(f,u,z,w,k,out,edge)=>{ const h=w/6, o=out||0.22; slab(f,u,u+w,z,z+h,o,edge||C.dark,'trim',0.02); pic(f,u+0.03,u+w-0.03,z+0.03,z+h-0.03,'s_'+k,o+0.012); return h; };
  // 袖看板 (壁から直角に出る縦長)。左右から読める
  const blade=(x,y0,z,h,k,edge)=>{ const w=h/3.5, t=0.10, y1=y0+w, e=edge||C.dark; box(x-t,x+t,y0,y1,z,z+h,e); box(x-0.04,x+0.04,y0-0.18,y0,z+h*0.2,z+h*0.2+0.08,C.metal); box(x-0.04,x+0.04,y0-0.18,y0,z+h*0.8,z+h*0.8+0.08,C.metal);
    pic({o:[x+t,y0],d:[0,1],n:[1,0],w},0.02,w-0.02,z+0.02,z+h-0.02,'b_'+k,0.012); pic({o:[x-t,y1],d:[0,-1],n:[-1,0],w},0.02,w-0.02,z+0.02,z+h-0.02,'b_'+k,0.012); };
  // のぼり旗・自立看板 (正面と裏から読める)
  const flag=(x,y,k)=>{ box(x-0.02,x+0.02,y-0.02,y+0.02,0,2.5,C.metal); box(x-0.18,x+0.18,y-0.18,y+0.18,0,0.12,C.dark);
    const F=K.faces(x+0.04,x+0.60,y-0.012,y+0.012); pic(F.front,0,F.front.w,0.50,2.46,'b_'+k); pic(F.back,0,F.back.w,0.50,2.46,'b_'+k); };
  const pole=(x,y,h,k,w)=>{ const H=w/6; box(x-0.09,x+0.09,y-0.09,y+0.09,0,h,C.metal); box(x-w/2,x+w/2,y-0.14,y+0.14,h,h+w*0.30,C.white);
    const F=K.faces(x-w/2,x+w/2,y-0.14,y+0.14); for(const f of [F.front,F.back]) pic(f,0.05,w-0.05,h+(w*0.30-H)/2,h+(w*0.30+H)/2,'s_'+k,0.012); };
  // 日よけ。縞は板を色違いで並べる
  const awning=(f,u0,u1,z,d,drop,a,b,n)=>{ n=n||Math.max(4,Math.round((u1-u0)/0.45));
    for(let i=0;i<n;i++){ const p=u0+(u1-u0)*i/n,q=u0+(u1-u0)*(i+1)/n,c=i%2?(b||a):a, y=z-drop;
      quad('trim',[at(f,p,y,d),at(f,q,y,d),at(f,q,z,0.02),at(f,p,z,0.02)],c); quad('trim',[at(f,q,y-0.02,d),at(f,p,y-0.02,d),at(f,p,z-0.02,0.02),at(f,q,z-0.02,0.02)],mul(c,0.6));
      quad('trim',[at(f,p,y-0.24,d),at(f,q,y-0.24,d),at(f,q,y,d),at(f,p,y,d)],mul(c,0.92)); quad('trim',[at(f,q,y-0.24,d),at(f,p,y-0.24,d),at(f,p,y,d),at(f,q,y,d)],mul(c,0.6)); } };
  const cyl=(x,y,r0,r1,z0,z1,c,g,n)=>{ n=n||10; g=g||'trim'; for(let i=0;i<n;i++){ const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2, p=(t,r,z)=>[x+Math.cos(t)*r,y+Math.sin(t)*r,z];
      quad(g,[p(a,r0,z0),p(b,r0,z0),p(b,r1,z1),p(a,r1,z1)],c); if(r1>0.01) tri(g,[x,y,z1],p(a,r1,z1),p(b,r1,z1),c,c,c); } rise(z1); };
  const lamp=(f,u,z)=>slab(f,u-0.14,u+0.14,z,z+0.12,0.16,C.lamp,'sign');
  const glow=(x0,x1,y0,y1,z)=>box(x0,x1,y0,y1,z,z+0.05,C.lamp,'sign');

  // ── 外構 ──
  const G=0.10, plate=(x0,x1,y0,y1,c,z)=>box(x0,x1,y0,y1,0,z||G,c);
  const lot=c=>plate(-L,L,-L,L,c);
  const hedge=(x0,x1,y0,y1,h)=>{ const nx=Math.max(1,Math.round((x1-x0)/0.8)), ny=Math.max(1,Math.round((y1-y0)/0.8));
    for(let i=0;i<nx;i++) for(let j=0;j<ny;j++){ const t=rnd(400+i*7+j*3,10)/10; box(x0+(x1-x0)*i/nx+0.02,x0+(x1-x0)*(i+1)/nx-0.02,y0+(y1-y0)*j/ny+0.02,y0+(y1-y0)*(j+1)/ny-0.02,0,(h||0.7)*(0.9+t*0.2),mul(C.leaf,0.9+t*0.25)); } };
  const planter=(x,y,w)=>{ box(x-w/2,x+w/2,y-0.2,y+0.2,0,0.42,[0.52,0.44,0.36]); hedge(x-w/2+0.05,x+w/2-0.05,y-0.15,y+0.15,0.85); };
  const tree=(x,y,k,s)=>opts.THREE&&K.tree(opts.THREE,x,y,s||0,k||1,C.green);
  const car=(x,y,i,back)=>opts.CARMESH&&K.car(opts,x,y,G,CARS[i%CARS.length],back);
  const bike=(x,y,i)=>{ const c=[[0.25,0.30,0.36],[0.62,0.20,0.18],[0.72,0.73,0.74],[0.22,0.40,0.34]][i%4];
    for(const d of [-0.52,0.52]) for(const e of [1,-1]) for(let i=0;i<8;i++){                       // 車輪: 黒い八角形に灰色の内側
      const a=i*Math.PI/4*e, b=(i+1)*Math.PI/4*e, p=(t,r,o)=>[x+e*o,y+d+Math.cos(t)*r,G+0.33+Math.sin(t)*r], ct=[x+e*0.02,y+d,G+0.33];
      tri('trim',ct,p(a,0.33,0.02),p(b,0.33,0.02),C.dark,C.dark,C.dark); tri('trim',[x+e*0.03,y+d,G+0.33],p(a,0.26,0.03),p(b,0.26,0.03),C.metal,C.metal,C.metal); }
    box(x-0.025,x+0.025,y-0.30,y+0.42,G+0.55,G+0.62,c); box(x-0.025,x+0.025,y-0.14,y-0.08,G+0.32,G+0.84,c); box(x-0.025,x+0.025,y+0.38,y+0.43,G+0.36,G+0.96,c); box(x-0.05,x+0.05,y-0.32,y-0.08,G+0.82,G+0.88,C.dark); box(x-0.24,x+0.24,y+0.36,y+0.40,G+0.94,G+0.98,C.metal); box(x-0.14,x+0.14,y+0.46,y+0.74,G+0.66,G+0.88,C.metal); };
  const bikes=(x,y,n)=>{ for(let i=0;i<n;i++) bike(x+i*0.55,y,rnd(300+i,4)); };
  const vend=(x,y)=>{ const F=K.faces(x-0.5,x+0.5,y-0.38,y+0.38); box(x-0.5,x+0.5,y-0.38,y+0.38,0,1.85,[0.80,0.82,0.83]); pic(F.front,0.02,0.98,0.05,1.83,'vend',0.012); };
  const bench=(x,y,w)=>{ box(x-w/2,x+w/2,y-0.22,y+0.22,0.42,0.48,C.wood); for(const d of [-1,1]) box(x+d*(w/2-0.15)-0.04,x+d*(w/2-0.15)+0.04,y-0.2,y+0.2,0,0.42,C.dark); };
  const table=(x,y)=>{ box(x-0.35,x+0.35,y-0.35,y+0.35,0.70,0.74,C.wood); box(x-0.03,x+0.03,y-0.03,y+0.03,0,0.70,C.dark);
    for(const d of [-0.62,0.62]){ box(x+d-0.18,x+d+0.18,y-0.18,y+0.18,0.42,0.46,C.wood); box(x+d-0.15,x+d+0.15,y-0.15,y+0.15,0,0.42,[0.30,0.24,0.20]); } };
  const parasol=(x,y,c)=>{ box(x-0.025,x+0.025,y-0.025,y+0.025,0,2.3,C.white); cyl(x,y,1.15,0.03,2.0,2.5,c,'trim',8); cyl(x,y,1.13,1.13,1.99,2.0,mul(c,0.6),'trim',8); };
  const flagpole=(x,y,h,c)=>{ box(x-0.05,x+0.05,y-0.05,y+0.05,0,h,C.metal); box(x+0.06,x+1.26,y-0.012,y+0.012,h-0.95,h-0.12,c); rise(h); };
  const stall=(x0,x1,y0,y1,n)=>{ for(let i=0;i<=n;i++){ const x=x0+(x1-x0)*i/n; box(x-0.05,x+0.05,y0,y1,0,G+0.006,C.line); }          // 駐車の枠と輪止め
    for(let i=0;i<n;i++){ const x=x0+(x1-x0)*(i+0.5)/n; box(x-0.55,x+0.55,y0+0.45,y0+0.58,0,0.22,C.conc); } };
  const fence=(x0,x1,y0,y1,h,c)=>{ box(x0,x1,y0,y1,0,h,c||[0.68,0.67,0.64]); };
  const rail=(x0,x1,y0,y1,z,h,c)=>{                               // 手すり・メッシュ柵 (棒を並べる)
    const n=Math.max(2,Math.round((x1-x0+y1-y0)/0.9)), t=0.025; c=c||C.metal;
    for(let i=0;i<=n;i++){ const x=x0+(x1-x0)*i/n,y=y0+(y1-y0)*i/n; box(x-t,x+t,y-t,y+t,z,z+h,c); }
    for(const k of [0.15,0.55,1]) box(x0-t,x1+t,y0-t,y1+t,z+h*k-0.04,z+h*k,c); };
  const steps=(x0,x1,y,z,n)=>{ for(let i=0;i<n;i++) box(x0,x1,y,y+(n-i)*0.32,0,z*(i+1)/n,mul(C.pave,1+0.03*i)); };
  const canopy=(x0,x1,y0,y1,z,c,t)=>{ box(x0,x1,y0,y1,z,z+(t||0.22),c||C.white); rise(z); };
  const finish=()=>{ B.top=S.top; B.mast=S.mast; B.panel=S.panel; return B; };
  return Object.assign(S,{uv,rnd,pic,wall,grid,mass,flat,hvac,tank,house,sign,blade,flag,pole,awning,cyl,lamp,glow,plate,lot,hedge,planter,tree,car,bikes,vend,bench,table,parasol,
    flagpole,stall,fence,rail,steps,canopy,finish,rise,box,slab,quad,tri,at,G});
}

// ── 業種ごとの型紙 ── tints: 建物の色の候補。V.t で選ぶ
const T={};

T.kiosk={fp:1,tints:[0xb5452f,0x2f6f8a,0x3f7a4a],build(s,tint){
  const {box,L,f}=s; s.lot(C.pave);
  const x0=-1.9,x1=1.9,y0=-1.7,y1=0.6; box(x0,x1,y0,y1,0,0.16,C.conc);
  for(const x of [x0+0.05,x1-0.05]) for(const y of [y0+0.05,y1-0.05]) box(x-0.05,x+0.05,y-0.05,y+0.05,0.16,2.75,C.wood);
  const F=s.K.faces(x0,x1,y0,y1); s.wall(F.back,0.16,2.75,'wood',[0.95,0.90,0.84]);
  s.wall(F.left,0.16,2.75,'wood',[0.95,0.90,0.84]); s.wall(F.right,0.16,2.75,'wood',[0.95,0.90,0.84]);
  s.pic(F.front,0,F.front.w,0.95,2.35,'sfCounter',-0.45); s.wall(F.front,0.16,1.0,'wood',[0.80,0.62,0.48]); box(x0-0.1,x1+0.1,y1-0.45,y1+0.22,1.0,1.07,[0.62,0.46,0.32]);
  for(const g of [s.K.faces(x0-0.25,x1+0.25,y0-0.2,y1)]) s.awning(g.front,0,g.front.w,2.95,1.05,0.42,tint,C.white,12);
  box(x0-0.25,x1+0.25,y0-0.2,y1,2.75,2.95,mul(tint,0.75)); s.sign(F.front,0.25,2.98,3.3,'kiosk',0.05); s.rise(3.55);
  for(let i=0;i<5;i++){ const x=x0+0.35+i*0.78; s.cyl(x,y1+0.80,0.15,0.15,1.98,2.32,[0.92,0.26,0.16],'sign',8); }   // 赤ちょうちん
  s.table(-2.4*f,2.7); s.table(0.2*f,3.1); s.table(2.8*f,2.6); s.parasol(-2.4*f,2.7,tint); s.parasol(2.8*f,2.6,C.white);
  s.flag(-3.6,1.2,'kiosk'); s.flag(3.1,0.9,'kiosk'); box(2.5*f-0.3,2.5*f+0.3,-1.5,-0.9,0,0.85,[0.35,0.45,0.40]);
  s.tree(-3.5*f,-3.2,1.05,2); s.tree(3.4*f,-3.4,0.9,5); s.hedge(-2.2,2.2,-L+0.2,-L+0.8,0.8);
}};

T.conbini={fp:1,tints:[0xf4f5f2],build(s,tint){
  const {box,L,f}=s, R=[-4.4,4.4,-4.45,1.35], h=3.05; s.lot(C.asph); box(-L,L,R[3],R[3]+1.0,0,0.15,C.pave);
  const F=s.mass(R,0,h,'panel',tint,{front:[{u:0.35,z:0.18,w:5.55,h:2.55,k:'sfConbini',in:0.10},{u:6.25,z:0.10,w:2.0,h:2.45,k:'autodoor',in:0.10}],
    right:[{u:3.6,z:0.75,w:1.7,h:1.7,k:'win1',in:0.08}],back:[{u:1.0,z:0.1,w:0.9,h:2.05,k:'doorSteel',in:0.06}]});
  s.flat(R,h,0.95,'panel',tint,{cap:C.metal});
  const b=(z0,z1,c)=>{ for(const k of ['front','right','left']) s.slab(F[k],-0.10,F[k].w+0.10,z0,z1,0.10,c); };   // 3 色の帯
  b(h+0.04,h+0.92,C.white); for(const k of ['front','right','left']){ s.slab(F[k],-0.12,F[k].w+0.12,h+0.06,h+0.18,0.13,[0.78,0.18,0.14]); s.slab(F[k],-0.12,F[k].w+0.12,h+0.18,h+0.30,0.13,[0.92,0.50,0.14]); s.slab(F[k],-0.12,F[k].w+0.12,h+0.80,h+0.92,0.13,[0.10,0.48,0.31]); }
  s.sign(F.front,2.3,h+0.26,4.2,'conbini',0.16,C.white); s.glow(-3.9,3.9,R[3]+0.05,R[3]+0.25,h-0.02);
  s.hvac(-2.5,-2.8,h+0.05,3); const px=-3.55*f;
  for(let i=0;i<4;i++) box(px+(-0.9+i*0.5)*1-0.2,px+(-0.9+i*0.5)+0.2,R[3]+0.12,R[3]+0.55,0.15,1.05,[[0.30,0.50,0.62],[0.62,0.36,0.24],[0.36,0.52,0.34],[0.55,0.56,0.56]][i]);
  s.stall(f>0?-2.9:-2.3,f>0?2.3:2.9,2.45,L,2); s.car(-1.6*f,3.35,1+s.rnd(2,5)); s.bikes(f>0?2.75:-4.4,3.2,f>0?3:4); s.pole(f>0?4.0:-4.0,4.35,4.1,'conbini',1.35);
}};

T.pharmacy={fp:1,tints:[0xeef3ef,0xe9ece6],build(s,tint){
  const {box,L,f}=s, R=[-4.2,4.2,-4.4,2.0], h=3.5; s.lot(C.pave);
  const F=s.mass(R,0,h*2-0.3,'panel',tint,{front:[{u:0.4,z:0.35,w:4.4,h:2.35,k:'sfShop',in:0.10},{u:5.3,z:0.08,w:2.0,h:2.45,k:'autodoor',in:0.12},...s.grid(s.K.faces(...R).front,{n:4,w:1.35,h:1.25,z0:h,sill:1.15,k:['off0','off1'],lip:1})],
    right:s.grid(s.K.faces(...R).right,{n:3,w:1.1,h:1.2,z0:h,sill:1.15,k:['off0','off1'],lip:1}),left:s.grid(s.K.faces(...R).left,{n:3,w:1.1,h:1.2,z0:h,sill:1.15,k:['off1','off0'],lip:1}),back:s.grid(s.K.faces(...R).back,{n:2,w:1.2,h:1.0,z0:h,sill:1.2,k:['off1']})});
  s.flat(R,h*2-0.3,0.5,'panel',tint); for(const k of ['front','right','left']) s.slab(F[k],-0.08,F[k].w+0.08,h-0.35,h+0.75,0.08,[0.16,0.60,0.40]);
  s.sign(F.front,1.6,h-0.18,5.2,'pharmacy',0.14,[0.12,0.45,0.30]); s.pic(F.front,0.35,1.25,h-0.25,h+0.65,'cross',0.10); s.blade(-4.2-0.0+0.5*0,2.2,4.0,2.5,'pharmacy',C.white);
  box(-3.7,3.7,2.0,2.9,0.02,0.16,C.conc); for(let i=0;i<4;i++) box(1.0+i*0.65*1,1.5+i*0.65,2.15,2.6,0.16,0.85+(i%2)*0.2,[[0.85,0.84,0.78],[0.55,0.70,0.80],[0.88,0.70,0.50],[0.70,0.80,0.62]][i]);   // 店先の特売品
  s.hvac(-1.5,-2.5,h*2-0.25,2); s.bikes(f>0?-4.2:2.6,3.7,3); s.flag(3.6*f,3.9,'pharmacy'); s.planter(0.6*f,4.2,1.8);
}};

T.cafe={fp:1,tints:[0xa9674a,0x8f5a44,0xb98f6c],build(s,tint){
  const {box,L,f}=s, R=[-4.0,4.0,-4.3,1.2], h=3.4; s.lot([0.60,0.50,0.40]); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'wood',[0.42,0.32,0.25],{front:[{u:0.45,z:0.45,w:4.5,h:2.45,k:'sfCafe',in:0.14},{u:5.5,z:0.06,w:1.05,h:2.2,k:'doorWood',in:0.18}],right:[{u:3.0,z:0.9,w:2.0,h:1.6,k:'sfCafe',in:0.12}],left:[{u:0.5,z:0.9,w:2.0,h:1.6,k:'sfCafe',in:0.12}]});
  s.mass(R,h,h*2-0.2,'brick',tint,{front:s.grid(F0.front,{n:4,w:1.05,h:1.55,z0:h,sill:0.85,k:['tall0','tall1'],lip:1}),right:s.grid(F0.right,{n:2,w:1.0,h:1.5,z0:h,sill:0.85,k:['tall0','tall1'],lip:1}),left:s.grid(F0.left,{n:2,w:1.0,h:1.5,z0:h,sill:0.85,k:['tall1','tall0'],lip:1}),back:s.grid(F0.back,{n:2,w:1.0,h:1.0,z0:h,sill:1.0,k:['win1']})});
  s.slab(F.front,-0.05,F.front.w+0.05,h-0.10,h+0.10,0.10,[0.20,0.16,0.13]); s.flat(R,h*2-0.2,0.55,'brick',tint,{cap:[0.26,0.22,0.19]});
  s.awning(F.front,0.2,5.2,3.15,1.25,0.45,[0.24,0.33,0.27],[0.88,0.84,0.74]); s.sign(F.front,4.95,h-0.62,2.9,'cafe',0.12); s.blade(-3.7,1.4,3.7,2.1,'cafe'); s.lamp(F.front,5.2,2.35);
  box(-L+0.2,L-0.2,1.2,4.4,0,0.16,[0.52,0.38,0.27]); for(const x of [3.0,0.9]) { s.table(x,2.9); s.parasol(x,2.9,[0.86,0.80,0.68]); }       // 板張りのテラス
  s.rail(-0.6,L-0.3,4.35,4.35,0.16,0.85,[0.28,0.22,0.18]); s.planter(-3.6,2.1,1.2); s.tree(-3.7,3.7,0.85,3); box(-2.35,-1.75,3.8,4.0,0.16,1.05,[0.18,0.22,0.19]);
}};

T.gyudon={fp:1,tints:[0xf3e6cc],build(s,tint){
  const {box,L,f}=s, R=[-4.3,4.3,-4.4,1.6], h=3.2; s.lot(C.asph); box(-L,L,1.6,2.6,0,0.14,C.pave);
  const F=s.mass(R,0,h,'stucco',tint,{front:[{u:0.4,z:0.85,w:2.6,h:1.75,k:'lobby',in:0.10},{u:3.3,z:0.10,w:1.9,h:2.4,k:'autodoor',in:0.12},{u:5.5,z:0.85,w:2.6,h:1.75,k:'lobby',in:0.10}],right:[{u:3.2,z:0.85,w:2.4,h:1.6,k:'lobby',in:0.1}],left:[{u:0.4,z:0.85,w:2.4,h:1.6,k:'lobby',in:0.1}]});
  const G1=s.K.hip({x0:R[0],x1:R[1],y0:R[2],y1:R[3],z:h+0.95,pitch:0.30,ov:0.35,rows:6,color:[0.44,0.24,0.18]}); s.rise(G1.top);
  for(const k of ['front','right','left','back']) s.slab(F[k],-0.12,F[k].w+0.12,h,h+0.95,0.12,k==='back'?tint:[0.90,0.47,0.12]);
  s.sign(F.front,1.7,h+0.04,5.2,'gyudon',0.17,[0.90,0.47,0.12]); s.glow(-3.8,3.8,1.75,1.90,h-0.06);
  s.flag(-3.0,2.9,'gyudon'); s.flag(2.6,2.9,'gyudon'); s.stall(f>0?-0.2:-4.6,f>0?4.6:0.2,2.7,L,2); s.car((f>0?1:-1)*3.4,3.45,s.rnd(3,6)); s.pole(-3.9*f,4.2,4.4,'gyudon',1.5); s.planter(-2.2*f,4.3,1.6);
}};

T.ramen={fp:1,tints:[0xe6dccb,0xd8cdb8],build(s,tint){
  const {box,L,f}=s, R=[-3.6,3.6,-4.2,2.1], h=2.95; s.lot(C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'wood',[0.46,0.33,0.25],{front:[{u:0.45,z:0.06,w:3.7,h:2.15,k:'sfRamen',in:0.22},{u:4.6,z:1.0,w:2.0,h:1.2,k:'sfRamen',in:0.10}],right:[{u:2.6,z:1.0,w:1.6,h:1.0,k:'win0',in:0.08}]});
  s.mass(R,h,h+2.6,'stucco',tint,{front:s.grid(F0.front,{n:2,w:1.8,h:1.15,z0:h,sill:0.95,k:['win0'],lip:1}),right:s.grid(F0.right,{n:2,w:1.3,h:1.0,z0:h,sill:0.95,k:['win1','win0'],lip:1}),left:s.grid(F0.left,{n:2,w:1.3,h:1.0,z0:h,sill:0.95,k:['win1','win0'],lip:1}),back:s.grid(F0.back,{n:2,w:1.2,h:1.0,z0:h,sill:0.95,k:['win1']})});
  const g=s.K.gable({x0:R[0],x1:R[1],y0:R[2],y1:R[3],z:h+2.6,pitch:0.42,color:[0.30,0.33,0.38],rows:8}); s.rise(g.top);
  for(const k of ['right','left']){ const q=F[k]; const P=[[0,h+2.6],[q.w,h+2.6],[q.w/2,g.zR]]; s.tri('facade',...P.map(([u,z])=>s.at(q,u,z)),mul(tint,0.92),mul(tint,0.92),mul(tint,0.8),...P.map(([u,z])=>s.uv('m_stucco',Math.min(1,u/6.4),Math.min(1,(z-h-2.6)/4.8)))); }
  const A=s.K.faces(R[0]-0.3,R[1]+0.3,R[2],R[3]); s.awning(A.front,0,A.front.w,h+0.10,1.0,0.42,[0.32,0.33,0.36],[0.27,0.28,0.31],18);              // 瓦の小庇
  s.sign(F.front,1.1,h+0.16,5.0,'ramen',0.24,[0.35,0.10,0.08]); s.pic(F.front,0.55,4.05,1.72,2.42,'noren',0.10); s.pic({o:[-(-3.6)+0-0.55-3.5,2.2],d:[1,0],n:[0,-1],w:3.5},0,3.5,1.72,2.42,'noren',0);
  for(let i=0;i<2;i++) s.cyl(3.2-i*4.15,2.75,0.24,0.24,1.55,2.15,[0.90,0.24,0.14],'sign',10); s.blade(-3.4,2.3,3.4,2.3,'ramen',[0.35,0.10,0.08]);
  s.vend(-4.2*f+0.05*f,1.4); s.bench(-2.0,2.9,1.7); s.flag(3.8*f-0.3,3.6,'ramen'); s.bikes(f>0?-4.3:2.9,3.7,3); s.mast=[0,(R[2]+R[3])/2,g.top];
  box(-0.35+2.3*f,0.35+2.3*f,-3.4,-2.8,h+2.6,h+4.9,[0.62,0.62,0.60]); s.rise(h+4.9);
}};

T.bento={fp:1,tints:[0xf1ead8,0xe8e2d2],build(s,tint){
  const {box,L,f}=s, R=[-3.8,3.8,-4.2,1.7], h=3.1; s.lot(C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h+2.8,'siding',tint,{front:[{u:0.6,z:0.75,w:4.1,h:1.85,k:'sfCounter',in:0.25},{u:5.3,z:0.06,w:1.8,h:2.3,k:'autodoor',in:0.10},...s.grid(F0.front,{n:3,w:1.4,h:1.15,z0:h,sill:0.95,k:['win0','win1'],lip:1})],
    right:s.grid(F0.right,{n:2,w:1.3,h:1.0,z0:h,sill:1.0,k:['win0','win1'],lip:1}),left:s.grid(F0.left,{n:2,w:1.3,h:1.0,z0:h,sill:1.0,k:['win1','win0'],lip:1}),back:s.grid(F0.back,{n:2,w:1.2,h:1.0,z0:h,sill:1.0,k:['win1']})});
  s.slab(F.front,0.5,4.8,0.68,0.75,0.35,C.wood); s.flat(R,h+2.8,0.4,'siding',tint); s.awning(F.front,0.25,7.35,2.98,1.15,0.40,[0.20,0.50,0.25],[0.93,0.90,0.82]);
  s.sign(F.front,1.3,h+0.06,4.6,'bento',0.16,[0.16,0.38,0.2]); s.flag(3.4,3.3,'bento'); s.flag(-3.7,3.3,'bento'); s.hvac(0.5,-2.6,h+2.85,2); box(-0.6,0.6,3.3,3.7,0,0.75,C.wood); for(let i=0;i<5;i++) box(-0.5+i*0.21,-0.35+i*0.21,3.38,3.62,0.75,0.84,[[0.8,0.3,0.2],[0.9,0.8,0.5],[0.4,0.6,0.3]][i%3]);
  s.bikes(f>0?-4.3:3.1,2.9,2); s.planter(2.2*f,4.2,1.6);
}};

T.shop={fp:1,tints:[0xb07a5c,0xdfd6c4,0x9aa7a4],build(s,tint){
  const {box,L,f}=s, k=s.V.t, R=[-4.0,4.0,-4.3,2.0], h=3.3, H=h+3.0*2; s.lot(C.pave); const F0=s.K.faces(...R), m=['brick','stucco','tile'][k], sf=['sfShop','sfFlower','sfShop'][k];
  const F=s.mass(R,0,H,m,tint,{front:[{u:0.4,z:0.35,w:4.3,h:2.35,k:sf,in:0.16},{u:5.2,z:0.08,w:1.9,h:2.4,k:'autodoor',in:0.16},...s.grid(F0.front,{n:3,floors:2,fh:3.0,w:1.45,h:1.35,z0:h,sill:0.95,k:['win0','win1'],lip:1})],
    right:s.grid(F0.right,{n:2,floors:2,fh:3,w:1.2,h:1.2,z0:h,sill:0.95,k:['win0','win1'],lip:1}),left:s.grid(F0.left,{n:2,floors:2,fh:3,w:1.2,h:1.2,z0:h,sill:0.95,k:['win1','win0'],lip:1}),back:s.grid(F0.back,{n:3,floors:2,fh:3,w:1.0,h:1.0,z0:h,sill:1.0,k:['win1','win0']})});
  s.flat(R,H,0.6,m,tint); const a=[[0.18,0.32,0.46],[0.62,0.72,0.58],[0.50,0.32,0.45]][k];
  s.awning(F.front,0.2,7.8,h-0.20,1.2,0.42,a,C.white); s.sign(F.front,1.4,h-0.06,5.0,'shop'+k,0.18); s.blade(-3.8,2.2,4.0,2.4,'shop'+k);
  s.house([-3.2,-0.6,-3.9,-1.6],H,2.3,'stucco',[0.80,0.79,0.76]); s.hvac(1.2,-2.6,H+0.05,2);
  if(k===1) for(let i=0;i<7;i++){ const x=3.6-i*0.62; box(x-0.2,x+0.2,2.5,2.9,0,0.35+0.2*(i%2),[0.50,0.40,0.32]); if(s.opts.THREE) s.K.blob(s.opts.THREE,x,2.7,0.62+0.2*(i%2),0.26,[[0.80,0.36,0.46],[0.88,0.72,0.28],[0.62,0.44,0.72],[0.36,0.50,0.26]][i%4],i); }
  else for(let i=0;i<3;i++) box(2.5-i*1.3,3.5-i*1.3,2.35,2.85,0.05,0.80,[[0.55,0.42,0.30],[0.42,0.50,0.54],[0.62,0.55,0.42]][i]);
  s.bench(-1.7*f,3.7,1.6); s.planter(2.3*f,4.1,1.8);
}};

T.post={fp:1,tints:[0xeeeae1],build(s,tint){
  const {box,L,f}=s, R=[-4.2,4.2,-4.4,1.7], h=3.6, H=7.0; s.lot(C.asph); box(-L,L,1.7,2.7,0,0.14,C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,H,'tile',tint,{front:[{u:0.5,z:0.7,w:3.6,h:2.0,k:'lobby',in:0.12},{u:4.6,z:0.10,w:2.0,h:2.45,k:'autodoor',in:0.14},{u:7.0,z:1.0,w:0.9,h:1.6,k:'tall0'},...s.grid(F0.front,{n:4,w:1.4,h:1.3,z0:h,sill:1.0,k:['off0','off1'],lip:1})],
    right:s.grid(F0.right,{n:3,w:1.2,h:1.3,z0:h,sill:1.0,k:['off0','off1'],lip:1}),left:s.grid(F0.left,{n:3,w:1.2,h:1.3,z0:h,sill:1.0,k:['off1','off0'],lip:1}),back:s.grid(F0.back,{n:3,w:1.2,h:1.2,z0:h,sill:1.0,k:['off1']})});
  s.flat(R,H,0.55,'tile',tint); for(const k of ['front','right','left']) s.slab(F[k],-0.08,F[k].w+0.08,h-0.35,h+0.55,0.08,[0.76,0.16,0.13]); s.sign(F.front,1.9,h-0.30,4.6,'post',0.14,[0.76,0.16,0.13]);
  s.canopy(-2.6,-0.2,1.7,2.8,2.85,C.white,0.14); const px=3.6*f; s.cyl(px,2.3,0.30,0.30,0.14,1.35,[0.78,0.15,0.12],null,12); s.cyl(px,2.3,0.34,0.20,1.35,1.55,[0.78,0.15,0.12],null,12); box(px-0.17,px+0.17,2.58,2.62,1.05,1.12,C.dark);   // 丸ポスト
  s.car(-2.6*f,3.35,3); s.flagpole(f>0?3.3:-4.4,4.2,5.4,[0.78,0.18,0.14]); s.hvac(-1.5,-2.5,H+0.05,3); s.bikes(f>0?0.2:-1.8,3.7,3);
}};

T.bank={fp:1,tints:[0xd9d2c2,0xcfd0cb],build(s,tint){
  const {box,L,f}=s, R=[-4.3,4.3,-4.4,2.3], h=4.4, fh=3.4, H=h+fh*2; s.lot(C.pave); const F0=s.K.faces(...R);
  const w=(k,n)=>s.grid(F0[k],{n,floors:2,fh,w:1.15,h:1.9,z0:h,sill:0.75,k:['tall0','tall1','tall1'],in:0.28,salt:n});
  const F=s.mass(R,0,H,'stone',tint,{front:[{u:3.15,z:0.35,w:2.3,h:3.0,k:'lobby',in:0.5},{u:0.75,z:1.0,w:1.6,h:2.5,k:'tall0',in:0.30},{u:6.25,z:1.0,w:1.6,h:2.5,k:'tall0',in:0.30},...w('front',4)],right:[...s.grid(F0.right,{n:3,w:1.3,h:2.4,z0:0,sill:1.0,k:['tall0','tall1'],in:0.28}),...w('right',3)],left:[...s.grid(F0.left,{n:3,w:1.3,h:2.4,z0:0,sill:1.0,k:['tall1','tall0'],in:0.28}),...w('left',3)],back:w('back',3)});
  for(let i=0;i<4;i++){ const u=[0.30,2.70,5.90,8.30][i]; s.slab(F.front,u-0.28,u+0.28,0.02,h-0.2,0.24,mul(tint,1.03)); }             // 付け柱
  for(const k of Object.keys(F)){ s.slab(F[k],-0.18,F[k].w+0.18,h-0.25,h+0.10,0.18,mul(tint,0.95)); s.slab(F[k],-0.30,F[k].w+0.30,H-0.05,H+0.30,0.30,mul(tint,0.95)); }
  s.flat(R,H,0.8,'stone',tint); s.steps(-1.6,1.6,2.3,0.35,2); s.sign(F.front,2.0,h+0.14,4.6,'bank',0.12); s.blade(-4.1,2.5,5.0,2.6,'bank'); s.lamp(F.front,2.9,2.7); s.lamp(F.front,5.7,2.7);
  s.hvac(-2.2,-2.6,H+0.05,3); s.planter(3.2,3.7,1.8); s.planter(-3.2,3.7,1.8);
}};

T.apartment={fp:1,tints:[0xb58f78,0xd6cdbd,0x8f8f8c],build(s,tint){
  const {box,L}=s, N=6, fh=2.85, h=3.0, H=h+fh*(N-1), R=[-4.1,4.1,-4.3,1.7], c2=[0.90,0.88,0.84]; s.lot(C.pave); const F0=s.K.faces(...R);
  const doors=[]; for(let l=0;l<N-1;l++) for(const u of [0.65,2.35,5.05,6.75-0.15]) doors.push({u,z:h+l*fh+0.08,w:1.45,h:2.0,k:s.rnd(l*7+u*10|0,3)?'sweep0':'sweep1',in:0.10});
  const sm=(k,n)=>s.grid(F0[k],{n,floors:N-1,fh,w:0.8,h:1.0,z0:h,sill:1.05,k:['win0','win1','win1'],lip:1,salt:n});
  const F=s.mass(R,0,H,'tile',tint,{front:[{u:2.9,z:0.08,w:2.4,h:2.5,k:'lobby',in:0.9},{u:0.5,z:0.9,w:1.6,h:1.3,k:'win0'},{u:6.1,z:0.9,w:1.6,h:1.3,k:'win1'},...doors],right:sm('right',2),left:sm('left',2),back:sm('back',4)});
  for(let l=0;l<N-1;l++){ const z=h+l*fh; box(-3.95,3.95,1.7,3.0,z-0.14,z,[0.78,0.77,0.74]);                                       // バルコニー
    box(-3.95,3.95,2.90,3.0,z,z+0.55,c2); box(-3.95,3.95,2.92,2.98,z+0.55,z+1.05,[0.62,0.70,0.72]); box(-3.97,3.97,2.89,3.01,z+1.05,z+1.11,C.metal);
    for(const x of [-3.95,-0.05,3.85]) box(x,x+0.10,1.7,2.90,z,z+(x===-0.05?1.9:1.05),c2);
    if(s.rnd(50+l,3)) for(let i=0;i<3;i++) box(1.2+i*0.6,1.65+i*0.6,2.5,2.54,z+1.1,z+1.75,[[0.93,0.93,0.91],[0.55,0.68,0.80],[0.85,0.66,0.55]][(i+l)%3]);
    box(-3.7,-3.0,2.0,2.3,z,z+0.6,[0.86,0.86,0.83]); }
  s.flat(R,H,0.9,'tile',tint); s.house([-1.4,1.4,-3.9,-1.8],H,2.5,'stucco',[0.82,0.81,0.78]); s.tank(2.7,-2.6,H+0.05);
  s.canopy(-1.5,1.5,1.7,3.1,2.72,C.white,0.16); s.sign(F.front,3.1,2.95,2.0,'apartment',1.42); s.bikes(-4.3,3.6,4); s.hedge(1.9,L-0.2,3.6,4.3,0.8); s.tree(3.9,3.0-0.1,0.75,4);
}};

T.hotel={fp:1,tints:[0xc9b494,0xb9a08c],build(s,tint){
  const {box,L}=s, N=6, fh=3.0, h=4.4, H=h+fh*(N-1), R=[-4.2,4.2,-4.3,2.2]; s.lot([0.62,0.58,0.52]); const F0=s.K.faces(...R);
  const g=(k,n)=>s.grid(F0[k],{n,floors:N-1,fh,w:1.15,h:1.65,z0:h,sill:0.72,k:['win0','win1','win0'],in:0.18,lip:1,salt:n});
  const F=s.mass(R,0,h,'stone',[0.42,0.37,0.33],{front:[{u:0.5,z:0.5,w:2.4,h:3.0,k:'lobby',in:0.15},{u:3.1,z:0.08,w:2.2,h:2.9,k:'lobby',in:0.7},{u:5.5,z:0.5,w:2.4,h:3.0,k:'lobby',in:0.15}],right:[{u:3.6,z:0.5,w:2.4,h:3.0,k:'lobby'}],left:[{u:0.5,z:0.5,w:2.4,h:3.0,k:'lobby'}]});
  s.mass(R,h,H,'tile',tint,{front:g('front',4),right:g('right',3),left:g('left',3),back:g('back',4)});
  for(const k of Object.keys(F)){ s.slab(F[k],-0.12,F[k].w+0.12,h-0.15,h+0.15,0.12,[0.80,0.66,0.42]); s.slab(F[k],-0.14,F[k].w+0.14,H-0.1,H+0.12,0.14,[0.80,0.66,0.42]); }
  s.flat(R,H,1.0,'tile',tint); s.canopy(-2.4,2.4,2.2,4.5,3.2,[0.20,0.17,0.15],0.32); for(const x of [-2.2,2.1]) box(x,x+0.12,4.25,4.37,0,3.2,[0.80,0.66,0.42]); s.glow(-2.0,2.0,2.6,4.1,3.15);
  s.sign(s.K.faces(-2.4,2.4,2.2,4.5).front,0.9,3.56,3.0,'hotel',0.05); s.blade(-4.0,2.4,H-9,6.0,'hotel',[0.17,0.15,0.13]); s.house([-2.4,1.0,-3.9,-1.4],H,2.8,'stucco',[0.80,0.78,0.74]); s.hvac(2.0,-2.6,H+0.05,2);
  s.sign(F0.front,1.7,H-0.0+0.14,5.0,'hotel',0.18); box(-1.2,1.2,2.2,4.6,0,0.12,[0.52,0.14,0.13]); s.planter(-3.7,4.0,1.3); s.planter(3.7,4.0,1.3);
}};

const curtain=(s,R,z0,n,fh,bays,tint)=>{                        // カーテンウォールの塔。1 階ごとに絵を並べる
  const F=s.K.faces(...R); for(const k of ['front','right','left','back']){ const f=F[k], b=k==='front'||k==='back'?bays[0]:bays[1], w=f.w/b;
    for(let l=0;l<n;l++) for(let i=0;i<b;i++) s.pic(f,i*w,(i+1)*w,z0+l*fh,z0+(l+1)*fh,'cw'+s.rnd(l*11+i*3+k.length,3),0,tint); }
  return F; };

T.office={fp:1,tints:[0xd2d4d3,0xb7a99a,0x9ba6ac],build(s,tint){
  const {box,L}=s, N=5, fh=3.6, h=4.2, H=h+fh*N, R=[-4.2,4.2,-4.3,2.2]; s.lot(C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'stone',mul(tint,0.72),{front:[{u:0.5,z:0.4,w:3.0,h:3.0,k:'lobby',in:0.2},{u:3.9,z:0.08,w:2.2,h:2.8,k:'autodoor',in:0.7},{u:6.4,z:0.4,w:1.6,h:3.0,k:'tall0',in:0.2}],right:[{u:3.8,z:0.4,w:2.2,h:3.0,k:'lobby'}],left:[{u:0.5,z:0.4,w:2.2,h:3.0,k:'lobby'}]});
  const g=(k,n)=>s.grid(F0[k],{n,m:0.35,floors:N,fh,w:(F0[k].w-0.7)/n-0.42,h:1.95,z0:h,sill:0.95,k:['off0','off1','off1'],in:0.22,salt:n});
  if(s.V.t===2){ curtain(s,R,h,N,fh,[2,2],[1,1,1]); for(const k of Object.keys(F0)) for(const u of [0,F0[k].w/2,F0[k].w]) s.slab(F0[k],u-0.07,u+0.07,h,H,0.16,C.metal); }
  else{ s.mass(R,h,H,'panel',tint,{front:g('front',4),right:g('right',3),left:g('left',3),back:g('back',3)}); for(let i=0;i<=4;i++){ const u=0.35+(F0.front.w-0.7)*i/4; s.slab(F0.front,u-0.12,u+0.12,h,H+0.5,0.20,mul(tint,0.9)); } }
  s.flat(R,H,0.9,'panel',tint); s.canopy(-2.4,0.8,2.2,3.5,3.0,C.dark,0.18); s.sign(F.front,4.1,3.32,3.2,'office',0.10); s.house([-3.0,0.6,-3.9,-1.2],H,3.0,'panel',mul(tint,0.95)); s.hvac(1.7,-3.0,H+0.05,2); s.hvac(1.7,-1.4,H+0.05,2);
  s.planter(3.3,3.9,1.9); s.tree(-3.8,3.8,0.95,6); s.bench(1.2,4.0,1.5);
}};

T.tower={fp:1,tints:[0xc6d2d8,0xb9c4c4],build(s,tint){
  const {box,L}=s, h=5.0, fh=3.7, N=6, H=h+fh*N, R=[-3.9,3.9,-4.0,2.4]; s.lot(C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'stone',[0.36,0.39,0.42],{front:[{u:0.5,z:0.08,w:6.8,h:3.9,k:'lobby',in:0.8}],right:[{u:1.0,z:0.5,w:4.0,h:3.4,k:'lobby',in:0.3}],left:[{u:1.0,z:0.5,w:4.0,h:3.4,k:'lobby',in:0.3}]});
  curtain(s,R,h,N,fh,[2,2],[1,1,1]); for(const [x,y] of [[R[0],R[2]],[R[0],R[3]],[R[1],R[2]],[R[1],R[3]]]) box(x-0.22,x+0.22,y-0.22,y+0.22,0,H+0.5,tint);   // 隅の柱
  for(const k of Object.keys(F0)) for(let l=0;l<=N;l+=2) s.slab(F0[k],0,F0[k].w,h+l*fh-0.10,h+l*fh+0.10,0.10,mul(tint,0.92));
  s.flat(R,H,0.7,'panel',tint); const R2=[-2.7,2.7,-3.0,1.4]; curtain(s,R2,H,1,3.2,[1,1],[1,1,1]); s.flat(R2,H+3.2,0.5,'panel',tint,{sub:1}); s.sign(F0.front,1.4,H-1.05,5.0,'tower',0.24); s.sign(F.front,2.4,4.12,3.0,'tower',0.10);
  box(-0.09,0.09,-0.9,-0.72,H+3.2,H+8.4,C.metal); box(-0.16,0.16,-0.97,-0.65,H+8.4,H+8.6,[1,0.25,0.18],'sign'); s.rise(H+8.6);
  s.canopy(-2.6,2.6,2.4,3.6,3.95,C.dark,0.16); s.planter(-3.4,3.9,1.8); s.planter(3.4,3.9,1.8);
}};

T.supermarket={fp:2,tints:[0xf0ece2,0xe9e6df],build(s,tint){
  const {box,L,f}=s, R=[-9.0,9.0,-9.1,1.2], h=5.2; s.lot(C.asph); box(-L,L,1.2,3.0,0,0.14,C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'panel',tint,{front:[{u:0.8,z:0.25,w:5.6,h:2.7,k:'sfConbini',in:0.15},{u:7.3,z:0.10,w:3.4,h:2.8,k:'autodoor',in:0.5},{u:11.6,z:0.25,w:5.6,h:2.7,k:'sfConbini',in:0.15}],right:s.grid(F0.right,{n:3,w:2.4,h:1.1,z0:0,sill:2.6,k:['off0','off1']}),left:s.grid(F0.left,{n:3,w:2.4,h:1.1,z0:0,sill:2.6,k:['off0','off1']}),back:[{u:2.0,z:0.1,w:3.4,h:3.2,k:'shutter'},{u:7.0,z:0.1,w:0.95,h:2.1,k:'doorSteel'}]});
  s.flat(R,h,0.7,'panel',tint); for(const k of ['front','right','left']) s.slab(F[k],-0.10,F[k].w+0.10,h-1.55,h-0.45,0.10,[0.20,0.56,0.30]); 
  box(-3.6,3.6,1.0,2.2,h-1.9,h+2.0,[0.20,0.56,0.30]); s.rise(h+2); s.sign(s.K.faces(-3.6,3.6,1.0,2.2).front,0.3,h-0.1,6.6,'supermarket',0.08); s.canopy(-9.0,9.0,1.2,2.8,3.15,C.white,0.18); for(const x of [-8.6,-4.4,4.4,8.6]) box(x-0.07,x+0.07,2.55,2.69,0,3.15,C.metal); s.glow(-8.5,8.5,1.7,1.9,3.10);
  for(let i=0;i<4;i++) box(-6.8+i*0.95,-6.1+i*0.95,2.0,2.6,0.14,0.75,[[0.80,0.42,0.22],[0.56,0.66,0.30],[0.84,0.70,0.28],[0.68,0.26,0.24]][i]);
  s.stall(-8.0,5.0,4.9,L-0.1,5); for(let i=0;i<5;i++) if(s.rnd(20+i,4)) s.car(-6.7+i*2.6,6.9,s.rnd(30+i,6),s.rnd(40+i,2)); s.bikes(6.0,4.4,5); s.pole(8.2,8.2,5.2,'supermarket',2.6); s.flag(5.8,8.6,'supermarket'); s.flag(-8.9,3.6,'supermarket');
  for(let i=0;i<4;i++) s.hvac(-6+i*3.6,-5.5,h+0.05,2); s.tree(-8.9,8.8,0.8,1); s.hedge(6.4,7.6,8.3,9.1,0.7);
}};

T.temple={fp:2,tints:[0xb23a28,0x7a5a40],build(s,tint){
  const {box,L}=s, red=tint, wd=s.V.t?[0.44,0.32,0.23]:[0.70,0.24,0.17], z=1.0; s.lot([0.74,0.71,0.64]);
  const st=[0.70,0.68,0.62]; box(-7.0,7.0,-8.4,-0.2,0,0.55,st); box(-6.4,6.4,-7.9,-0.7,0.55,z,[0.52,0.38,0.27]);                          // 石の基壇と縁
  const R=[-5.0,5.0,-7.2,-2.0], h=3.6, F=s.mass(R,z,z+h,'stucco',[0.97,0.96,0.92],{front:[{u:3.2,z:z+0.05,w:3.6,h:2.6,k:'sfRamen',in:0.15},{u:0.6,z:z+0.6,w:1.8,h:1.9,k:'sfRamen',in:0.1},{u:7.6,z:z+0.6,w:1.8,h:1.9,k:'sfRamen',in:0.1}],right:[{u:1.6,z:z+0.6,w:2.0,h:1.9,k:'sfRamen',in:0.1}],left:[{u:1.6,z:z+0.6,w:2.0,h:1.9,k:'sfRamen',in:0.1}]});
  for(const k of Object.keys(F)){ const q=F[k], n=k==='front'||k==='back'?5:3; for(let i=0;i<=n;i++) s.slab(q,q.w*i/n-0.13,q.w*i/n+0.13,z,z+h,0.10,wd); for(const v of [0.30,2.9,h-0.2]) s.slab(q,-0.1,q.w+0.1,z+v,z+v+0.2,0.08,wd); }
  for(const x of [-5.6,-2.0,2.0,5.6]) s.cyl(x,-1.0,0.16,0.16,z,z+h-0.1,wd,null,8); box(-6.0,6.0,-1.15,-0.85,z+h-0.35,z+h-0.05,wd);
  s.rail(2.3,6.3,-0.75,-0.75,z,0.8,wd); s.rail(-6.3,-2.3,-0.75,-0.75,z,0.8,wd); s.steps(-1.9,1.9,-0.7,z,5);
  const rc=s.V.t?[0.27,0.30,0.34]:[0.32,0.40,0.38], hp=s.K.hip({x0:-5.8,x1:5.8,y0:-8.0,y1:-1.0,z:z+h,pitch:0.42,ov:0.9,rows:11,hipK:0.62,color:rc,soffit:[0.60,0.44,0.32],fascia:wd}); s.rise(hp.top);
  const gb=s.K.gable({x0:-3.6,x1:3.6,y0:-6.3,y1:-2.7,z:hp.top-1.15,pitch:0.78,ov:0.5,gv:0.3,rows:6,color:rc,fascia:wd}); s.rise(gb.top); for(const x of [-3.5,3.5]) s.tri('trim',...(x>0?[[x,-6.3,hp.top-1.2],[x,-2.7,hp.top-1.2]]:[[x,-2.7,hp.top-1.2],[x,-6.3,hp.top-1.2]]),[x,-4.5,gb.zR],[0.88,0.85,0.78],[0.88,0.85,0.78],[0.88,0.85,0.78]);
  box(-4.1,4.1,-4.62,-4.38,gb.top,gb.top+0.28,mul(rc,0.7),'roof'); for(let i=-2;i<=2;i++) box(i*1.4-0.13,i*1.4+0.13,-4.95,-4.05,gb.top+0.28,gb.top+0.50,mul(rc,0.6),'roof');
  s.sign(F.front,3.8,z+2.92,2.4,'temple',0.16,wd);
  const ty=7.9, tx=2.5; for(const x of [-tx,tx]){ s.cyl(x,ty,0.24,0.20,0,4.7,red,null,12); s.cyl(x,ty,0.36,0.34,0,0.4,C.dark,null,12); }                      // 鳥居
  box(-tx-0.9,tx+0.9,ty-0.13,ty+0.13,3.55,3.85,red); box(-tx-1.3,tx+1.3,ty-0.20,ty+0.20,4.65,4.95,red); box(-tx-1.5,tx+1.5,ty-0.26,ty+0.26,4.95,5.13,C.dark); box(-0.35,0.35,ty-0.08,ty+0.08,3.85,4.65,wd);
  box(-1.3,1.3,1.0,L,0,0.13,[0.80,0.77,0.70]); for(const y of [1.6,4.2,6.6]) for(const x of [-2.2,2.2]){ box(x-0.3,x+0.3,y-0.3,y+0.3,0,0.3,st); box(x-0.12,x+0.12,y-0.12,y+0.12,0.3,1.25,st); box(x-0.24,x+0.24,y-0.24,y+0.24,1.25,1.65,C.lamp,'sign'); s.cyl(x,y,0.46,0.06,1.65,2.0,st,null,4); }
  box(5.0,7.4,3.2,4.6,0,0.65,st); box(5.15,7.25,3.35,4.45,0.60,0.67,[0.36,0.48,0.52]); for(const x of [5.0,7.3]) for(const y of [3.2,4.5]) box(x,x+0.1,y,y+0.1,0.65,2.4,wd); s.rise(s.K.gable({x0:5.0,x1:7.4,y0:3.2,y1:4.6,z:2.4,pitch:0.45,ov:0.4,rows:4,color:rc,fascia:wd}).top);   // 手水舎
  for(const [x,y,k] of [[-7.6,6.6,1.5],[-6.2,3.0,1.25],[7.6,7.4,1.35],[-8.0,-1.0,1.3],[8.0,0.4,1.2],[8.0,-7.8,1.3],[-8.0,-7.8,1.3]]) s.tree(x,y,k,x+y); s.hedge(-L+0.1,-4.6,L-0.7,L-0.1,0.8); s.hedge(4.6,L-0.1,L-0.7,L-0.1,0.8);
}};

// 学校の校舎。教室の横長窓が並ぶ長い箱
const schoolBlock=(s,R,N,fh,mat,tint,o)=>{ o=o||{}; const F0=s.K.faces(...R), H=fh*N+0.2, n=k=>Math.max(1,Math.round((F0[k].w-0.8)/(o.pitch||3.3)));
  const g=k=>s.grid(F0[k],{n:n(k),m:0.4,floors:N,fh,w:(F0[k].w-0.8)/n(k)-0.5,h:1.75,z0:0.2,sill:0.95,k:['sch0','sch1','sch1'],in:0.18,salt:k.length,skip:(l,i)=>k==='front'&&l===0&&o.door!=null&&Math.abs(0.4+(F0.front.w-0.8)*(i+0.5)/n(k)-o.door)<(o.dw||1.6)});
  const fr=g('front'); if(o.door!=null) fr.push({u:o.door-1.3,z:0.22,w:2.6,h:2.55,k:'lobby',in:0.5});
  const F=s.mass(R,0,H,mat,tint,{front:fr,right:g('right'),left:g('left'),back:g('back')});
  for(const k of Object.keys(F)) for(let l=1;l<=N;l++) s.slab(F[k],-0.06,F[k].w+0.06,0.2+l*fh-0.22,0.2+l*fh-0.02,0.06,mul(tint,0.90));
  s.flat(R,H,0.9,mat,tint); return {F,H}; };
const gate=(s,k,x)=>{ const {box,L}=s; box(x-1.0,x+0.0,L-0.45,L-0.1,0,1.7,[0.62,0.58,0.52]); s.pic({o:[x,L-0.1],d:[-1,0],n:[0,1],w:1.0},0.04,0.96,1.0,1.0+0.92/4.5,'s_'+k,0.012); };

T.school={fp:2,tints:[0xc98f62,0xb7a58a],build(s,tint){
  const {box,L}=s; s.lot(C.pave); const A=schoolBlock(s,[-9.0,9.0,-9.0,-2.4],3,3.5,'brick',tint,{door:9.0,dw:2.0}), W=[-1.9,1.9,-3.4,-1.2];
  s.mass(W,0.0,13.6,'stucco',[0.95,0.93,0.88],{front:[{u:0.6,z:0.22,w:2.6,h:2.6,k:'lobby',in:0.5},{u:1.2,z:4.2,w:1.4,h:4.6,k:'tall0',in:0.2}]}); s.pic(s.K.faces(...W).front,1.0,2.8,10.4,12.2,'clock',0.03);
  const p=s.K.hip({x0:W[0],x1:W[1],y0:W[2],y1:W[3],z:13.6,pitch:0.95,ov:0.35,rows:6,color:[0.30,0.38,0.42]}); s.rise(p.top); s.canopy(-2.6,2.6,-1.2,0.6,2.95,C.white,0.2); s.sign(A.F.front,2.0,3.36,3.8,'school',0.12); 
  s.plate(-L+0.2,-2.4,1.2,L-0.8,C.grass,0.14); s.plate(2.4,L-0.2,1.2,L-0.8,C.grass,0.14); for(const [x,y] of [[-7.4,3.0],[-4.4,6.4],[7.4,3.0],[4.4,6.4],[-7.6,7.4],[7.6,7.4]]) s.tree(x,y,1.25,x); s.bench(-3.4,2.6,1.6); s.bench(3.4,2.6,1.6);
  s.hedge(-L+0.1,-2.6,L-0.7,L-0.1,0.8); s.hedge(2.6,L-0.1,L-0.7,L-0.1,0.8); gate(s,'school',-1.6); s.flagpole(7.6,0.2,8,[0.48,0.34,0.22]); s.hvac(-7,-6,A.H+0.05,3);
}};
T.elementary={fp:1,tints:[0xf0dfb8,0xe9e3d2],build(s,tint){
  const {box,L}=s, A=(s.lot(C.dirt),schoolBlock(s,[-4.5,4.5,-4.6,-0.4],2,3.4,'stucco',tint,{door:6.9,pitch:2.9,dw:1.4}));
  s.canopy(-3.9,-0.9,-0.4,0.8,2.95,[0.90,0.52,0.20],0.18); s.sign(A.F.front,2.4,3.34,4.0,'elementary',0.10); s.pic(A.F.front,4.05,4.95,5.75,6.65,'clock',0.10);
  box(2.0,4.2,2.2,2.3,0,0.12,C.wood); for(const x of [2.0,4.1]) box(x,x+0.1,2.2,2.3,0,2.0,[0.24,0.46,0.62]); box(2.0,4.2,2.21,2.29,1.92,2.0,[0.24,0.46,0.62]); for(const x of [2.6,3.5]){ box(x,x+0.03,2.23,2.26,0.5,1.92,C.dark); box(x+0.4,x+0.43,2.23,2.26,0.5,1.92,C.dark); box(x-0.03,x+0.46,2.15,2.35,0.45,0.5,[0.80,0.28,0.2]); }   // ぶらんこ
  for(const x of [-3.6,-2.6,-1.6]){ box(x,x+0.08,2.4,2.48,0,1.5+(-x-1.6)*0.25,[0.88,0.70,0.20]); } box(-3.6,-1.52,2.41,2.47,1.42,1.5,[0.88,0.70,0.20]);                       // 鉄棒
  s.rail(-L+0.1,0.9,L-0.1,L-0.1,0,1.3,[0.42,0.60,0.50]); s.rail(2.9,L-0.1,L-0.1,L-0.1,0,1.3,[0.42,0.60,0.50]); gate(s,'elementary',0.95+0.0); s.tree(-3.8,3.6,0.85,2); s.tree(3.9,3.7,0.75,5); s.flagpole(3.2,0.5,5.6,[0.90,0.52,0.20]);
}};
T.junior={fp:1,tints:[0xdcdad2,0xcfd6d2],build(s,tint){
  const {box,L}=s, A=(s.lot(C.dirt),schoolBlock(s,[-4.5,4.5,-4.6,0.2],3,3.5,'concrete',tint,{door:4.5,pitch:2.9,dw:1.6}));
  s.canopy(-1.7,1.7,0.2,1.5,3.0,C.white,0.2); s.sign(A.F.front,2.5,3.44,4.0,'junior',0.10); s.pic(A.F.front,4.0,5.0,9.55,10.55,'clock',0.08);
  for(const x of [2.4,3.9]) box(x,x+0.08,2.5,2.58,0,2.2,C.metal); s.rail(-L+0.1,-1.9,L-0.1,L-0.1,0,1.5,C.metal); s.rail(1.9,L-0.1,L-0.1,L-0.1,0,1.5,C.metal); gate(s,'junior',-0.95+0.0); s.bikes(-4.2,2.2,4); s.tree(3.9,3.7,1.0,1); s.tree(-3.9,3.9,0.9,8); s.flagpole(3.1,1.2,7,[0.20,0.46,0.36]);
}};
T.high={fp:2,tints:[0xe2ddd0,0xd3d7d8],build(s,tint){
  const {box,L}=s; s.lot(C.dirt); const A=schoolBlock(s,[-9.0,9.0,-9.1,-3.0],4,3.5,'concrete',tint,{door:9.0,dw:1.9}); s.canopy(-2.4,2.4,-3.0,-0.9,3.1,C.white,0.25); for(const x of [-2.2,2.1]) box(x,x+0.15,-1.15,-1.0,0,3.1,C.white);
  s.sign(A.F.front,6.2,3.5,5.6,'high',0.12); s.pic(A.F.front,8.1,9.9,12.0,13.8,'clock',0.08); const gx=[2.6,9.0,0.6,6.8];                               // 体育館
  s.mass(gx,0,6.2,'corrug',[0.72,0.80,0.84],{front:[{u:2.0,z:0.1,w:2.4,h:2.6,k:'doorSteel',in:0.1}],left:s.grid(s.K.faces(...gx).left,{n:4,w:1.1,h:0.9,z0:0,sill:4.3,k:['off0','off1']}),right:s.grid(s.K.faces(...gx).right,{n:4,w:1.1,h:0.9,z0:0,sill:4.3,k:['off1','off0']})});
  const g=s.K.gable({x0:gx[0],x1:gx[1],y0:gx[2],y1:gx[3],z:6.2,sw:true,pitch:0.30,ov:0.3,gv:0.2,rows:5,color:[0.30,0.46,0.58]}); s.rise(g.top); for(const y of [gx[2],gx[3]]) s.tri('trim',...(y>1?[[gx[1],y,6.2],[gx[0],y,6.2]]:[[gx[0],y,6.2],[gx[1],y,6.2]]),[(gx[0]+gx[1])/2,y,g.zR],[0.70,0.76,0.80],[0.70,0.76,0.80],[0.70,0.76,0.80]);
  box(-8.6,0.6,0.6,0.66,0,0.106,C.line); box(-8.6,0.6,7.6,7.66,0,0.106,C.line); box(-8.6,-8.54,0.6,7.6,0,0.106,C.line); box(0.54,0.6,0.6,7.6,0,0.106,C.line);
  for(const x of [-8.5,0.4]){ box(x,x+0.08,3.0,3.08,0,2.0,C.white); box(x,x+0.08,5.4,5.48,0,2.0,C.white); box(x,x+0.08,3.0,5.48,1.92,2.0,C.white); }
  s.rail(-L+0.1,-2.6,L-0.1,L-0.1,0,1.6,C.metal); s.hedge(2.8,L-0.1,L-0.7,L-0.1,0.9); gate(s,'high',2.9); s.tree(8.4,8.0,1.0,2); s.tree(4.0,8.0,1.0,4); s.flagpole(-8.8,0.0,8,[0.20,0.38,0.60]); s.house([-8.0,-4.8,-8.6,-5.6],A.H,2.8,'concrete',tint); s.tank(5.8,-6.4,A.H+0.05);
}};
T.university={fp:2,tints:[0xa8684e,0xb99a78],build(s,tint){
  const {box,L}=s; s.lot(C.pave); const A=schoolBlock(s,[-9.0,9.0,-9.1,-3.6],4,3.7,'brick',tint,{door:9.0,dw:2.2,pitch:3.0}), W=[-2.3,2.3,-4.8,-2.0], H=21; const cr=[0.92,0.89,0.82];
  s.mass(W,0,H,'brick',tint,{front:[{u:1.0,z:0.3,w:2.6,h:3.0,k:'lobby',in:0.6},...[0,1,2].map(i=>({u:1.6,z:4.6+i*3.7,w:1.4,h:2.7,k:'tall'+(i%2),in:0.25}))],right:[{u:0.8,z:16.9,w:1.0,h:2.4,k:'tall1'}],left:[{u:0.8,z:16.9,w:1.0,h:2.4,k:'tall1'}]});
  const FW=s.K.faces(...W); for(const k of Object.keys(FW)){ for(const u of [0,FW[k].w]) s.slab(FW[k],u-0.22,u+0.22,0,H,0.12,cr); for(const z of [3.9,15.6,H-0.3]) s.slab(FW[k],-0.2,FW[k].w+0.2,z,z+0.3,0.22,cr); }
  s.pic(FW.front,1.3,3.3,16.9,18.9,'clock',0.06); const p=s.K.hip({x0:W[0],x1:W[1],y0:W[2],y1:W[3],z:H,pitch:1.5,ov:0.3,rows:7,color:[0.28,0.42,0.38]}); s.rise(p.top); s.steps(-2.3,2.3,-2.0,0.3,2); s.sign(A.F.front,1.6,3.55,4.8,'university',0.14);
  s.plate(-L+0.3,-1.8,-0.2,L-0.8,C.grass,0.14); s.plate(1.8,L-0.3,-0.2,L-0.8,C.grass,0.14); for(const y of [1.6,4.6,7.4]) for(const x of [-3.0,3.0]) s.tree(x,y,1.3,x*y); for(const [x,y] of [[-7.4,2.2],[7.2,3.0],[-7.0,6.6],[7.4,7.0]]) s.tree(x,y,1.5,y);
  s.bench(-1.4+0.0,3.1,1.0); s.bench(1.4,6.0,1.0); s.hedge(-L+0.1,-2.4,L-0.7,L-0.1,0.7); s.hedge(2.4,L-0.1,L-0.7,L-0.1,0.7); gate(s,'university',-1.4);
}};

T.station={fp:2,tints:[0xe9e4d8,0xc9ab90],build(s,tint){
  const {box,L}=s, m=s.V.t?'brick':'tile', R=[-9.1,9.1,-9.0,0.2], h=4.2, H=8.0; s.lot(C.pave); const F0=s.K.faces(...R);
  const fr=[{u:0.6,z:0.3,w:4.0,h:2.9,k:'sfConbini',in:0.15},{u:5.6,z:0.06,w:7.0,h:3.4,k:'lobby',in:1.2},{u:13.6,z:0.3,w:4.0,h:2.9,k:'sfCafe',in:0.15}];
  const F=s.mass(R,0,H,m,tint,{front:[...fr,...s.grid(F0.front,{n:8,w:1.5,h:1.7,z0:h,sill:1.1,k:['tall0','tall1','tall0'],lip:1,in:0.2,skip:(l,i)=>i>2&&i<5})],right:s.grid(F0.right,{n:4,floors:2,fh:h,w:1.5,h:1.7,z0:0,sill:1.2,k:['tall0','tall1'],lip:1}),left:s.grid(F0.left,{n:4,floors:2,fh:h,w:1.5,h:1.7,z0:0,sill:1.2,k:['tall1','tall0'],lip:1}),back:s.grid(F0.back,{n:7,w:1.5,h:1.7,z0:h,sill:1.1,k:['tall1','tall0'],lip:1})});
  s.flat(R,H,0.7,m,tint); const E=[-3.6,3.6,-7.0,0.7], z=10.2; s.mass(E,3.7,z,m,tint,{front:[{u:1.2,z:4.9,w:4.8,h:3.4,k:'lobby',in:0.3}]}); 
  const g=s.K.gable({x0:E[0],x1:E[1],y0:E[2],y1:E[3],z,sw:true,pitch:0.55,ov:0.5,gv:0.4,rows:8,color:[0.26,0.40,0.46]}); s.rise(g.top); for(const y of [E[2],E[3]]) s.tri('trim',...(y>0?[[E[1],y,z],[E[0],y,z]]:[[E[0],y,z],[E[1],y,z]]),[0,y,g.zR],mul(tint,0.95),mul(tint,0.95),mul(tint,0.9)); s.pic(s.K.faces(...E).front,2.75,4.45,8.5,10.2,'clock',0.05);
  s.canopy(-9.1,9.1,0.2,2.6,3.6,[0.30,0.42,0.48],0.2); for(const x of [-8.6,-4.6,4.6,8.6]) s.cyl(x,2.3,0.09,0.09,0,3.6,C.metal,null,8); s.glow(-8.4,8.4,1.2,1.45,3.55); s.sign(s.K.faces(-9.1,9.1,0.2,2.6).front,6.3,3.82,5.6,'station',0.02);
  s.plate(-L-0.02,L+0.02,5.4,L+0.02,C.asph,0.115); box(-L,L,7.35,7.45,0,0.12,C.line); s.car(-5.6,7.0,0); s.car(-3.4,7.0,2); s.car(4.6,7.0,3); for(let i=0;i<3;i++) box(6.4+i*0.0,8.8,4.3+i*0,5.0,2.4,2.5,C.metal); for(const x of [6.5,8.7]) box(x-0.05,x+0.05,4.6,4.7,0,2.4,C.metal); s.bench(7.6,4.5,1.8);
  s.planter(-1.8,4.4,2.6); s.planter(1.8,4.4,2.6); s.tree(-7.8,4.3,1.1,2); s.vend(-8.3,0.75); s.bikes(3.9,4.5,4); s.hvac(-7.4,-5,H+0.05,3); s.hvac(5.2,-5,H+0.05,3);
}};

T.library={fp:2,tints:[0xb98a68,0xcdc3b0],build(s,tint){
  const {box,L}=s, R=[-8.8,8.8,-9.0,0.6], h=4.0, H=8.2; s.lot(C.pave); const F0=s.K.faces(...R), tl=(k,n)=>s.grid(F0[k],{n,w:0.95,h:2.9,z0:h,sill:0.7,k:['tall0','tall0','tall1'],in:0.35,salt:n});
  const F=s.mass(R,0,H,s.V.t?'stone':'brick',tint,{front:[...s.grid(F0.front,{n:9,w:1.35,h:2.9,z0:0,sill:0.5,k:['sfShop'],in:0.30,skip:(l,i)=>i>=3&&i<=5}),{u:6.6,z:0.2,w:4.4,h:3.2,k:'lobby',in:0.9},...tl('front',12)],right:[...tl('right',6),...s.grid(F0.right,{n:4,w:1.4,h:1.6,z0:0,sill:1.1,k:['win0','win1'],in:0.2})],left:[...tl('left',6),...s.grid(F0.left,{n:4,w:1.4,h:1.6,z0:0,sill:1.1,k:['win1','win0'],in:0.2})],back:tl('back',8)});
  for(const k of Object.keys(F)) s.slab(F[k],-0.1,F[k].w+0.1,h-0.05,h+0.25,0.14,[0.86,0.84,0.78]); s.flat(R,H,0.6,s.V.t?'stone':'brick',tint); const E=[-4.6,4.6,-7.0,-2.2]; s.mass(E,H,H+1.5,'panel',C.white,{front:s.grid(s.K.faces(...E).front,{n:4,w:1.9,h:0.95,z0:H,sill:0.35,k:['off0','off1']})}); s.flat(E,H+1.5,0.2,'panel',C.white,{sub:1});
  s.canopy(-3.4,3.4,0.6,3.4,3.5,[0.34,0.30,0.28],0.25); for(const x of [-3.1,3.0]) box(x,x+0.16,3.05,3.21,0,3.5,[0.34,0.30,0.28]); s.sign(s.K.faces(-3.4,3.4,0.6,3.4).front,1.4,3.78,4.0,'library',0.02); s.steps(-3.2,3.2,0.6,0.2,1);
  s.plate(-L+0.3,-3.8,3.4,L-0.7,C.grass,0.14); s.plate(3.8,L-0.3,3.4,L-0.7,C.grass,0.14); for(const [x,y] of [[-7.6,5.2],[-5.0,7.2],[7.6,5.2],[5.2,7.4]]) s.tree(x,y,1.35,x); s.bench(-2.8,5.4,1.7); s.bench(2.8,5.4,1.7); s.bikes(5.2,1.9,5); s.hedge(-L+0.1,-3.8,L-0.6,L-0.1,0.6); s.hedge(3.8,L-0.1,L-0.6,L-0.1,0.6);
}};

T.hospital={fp:2,tints:[0xf2f3f0,0xe8e4da],build(s,tint){
  const {box,L}=s, N=5, fh=3.7, h=4.2, H=h+fh*(N-1), R=[-8.6,8.6,-9.0,-1.4], P=[-9.1,9.1,-9.1,1.4]; s.lot(C.asph); const F0=s.K.faces(...R), FP=s.K.faces(...P);
  s.mass(P,0,h,'panel',mul(tint,0.94),{front:[{u:0.7,z:0.4,w:5.0,h:2.7,k:'lobby',in:0.15},{u:7.1,z:0.10,w:4.0,h:3.0,k:'lobby',in:0.8},{u:12.5,z:0.4,w:5.0,h:2.7,k:'lobby',in:0.15}],right:s.grid(FP.right,{n:3,w:2.0,h:1.5,z0:0,sill:1.1,k:['off0','off1'],lip:1}),left:s.grid(FP.left,{n:3,w:2.0,h:1.5,z0:0,sill:1.1,k:['off1','off0'],lip:1})}); s.flat(P,h,0.3,'panel',tint,{sub:1});
  const g=(k,n)=>s.grid(F0[k],{n,floors:N-1,fh,w:1.75,h:1.55,z0:h,sill:1.0,k:['win0','win1','off0'],in:0.15,lip:1,salt:n}); s.mass(R,h,H,'panel',tint,{front:g('front',7),right:g('right',3),left:g('left',3),back:g('back',7)});
  for(const k of ['front','right','left','back']) for(let l=1;l<N;l++) s.slab(F0[k],-0.05,F0[k].w+0.05,h+(l-1)*fh+0.45,h+(l-1)*fh+0.75,0.05,[0.42,0.68,0.68]); s.flat(R,H,1.0,'panel',tint);
  s.sign(F0.front,1.0,H-0.02,7.2,'hospital',0.20,C.white); s.pic(F0.front,13.6,16.0,H-1.6,H+0.8,'cross',0.10); s.canopy(-4.0,4.0,1.4,4.6,3.3,C.white,0.3); for(const x of [-3.7,3.55]) box(x,x+0.16,4.1,4.26,0,3.3,C.metal); s.glow(-3.4,3.4,2.4,2.7,3.25); s.sign(s.K.faces(-4,4,1.4,4.6).front,2.3,3.62,3.4,'hospital',0.02,C.white);
  box(-8.0,-2.0,-8.4,-2.4,H+0.05,H+1.3,C.conc); s.quad('facade',[[-7.9,-8.3,H+1.32],[-2.1,-8.3,H+1.32],[-2.1,-2.5,H+1.32],[-7.9,-2.5,H+1.32]],[1,1,1],[s.uv('heli',0,0),s.uv('heli',1,0),s.uv('heli',1,1),s.uv('heli',0,1)]); s.house([3.0,6.0,-8.4,-5.4],H,3.0,'panel',tint); s.hvac(1.2,-4.0,H+0.05,4);
  box(-L,L,1.4,2.2,0,0.14,C.pave); s.stall(-8.8,-3.4,5.6,L-0.3,2); s.car(-7.4,7.3,1); const x=6.6, y=6.6;                                             // 救急車
  box(x-0.95,x+0.95,y-2.6,y+1.4,0.45,2.45,C.white); box(x-0.95,x+0.95,y+1.4,y+2.4,0.45,1.35,C.white); box(x-0.9,x+0.9,y+1.4,y+1.9,1.35,2.2,[0.24,0.30,0.35]); box(x-0.97,x+0.97,y-2.62,y+2.0,1.05,1.25,[0.78,0.16,0.14]); box(x-0.7,x+0.7,y+0.8,y+1.1,2.45,2.62,[1,0.22,0.18],'sign'); for(const a of [-0.9,0.7]) for(const b of [-1.8,1.5]) box(x+a,x+a+0.2,y+b-0.32,y+b+0.32,0.02,0.66,C.dark);
  s.hedge(-1.6,3.6,L-0.7,L-0.1,0.7); s.tree(-0.6,7.6,1.1,1); s.tree(2.8,7.6,1.1,5);
}};

T.cityhall={fp:2,tints:[0xd5d0c4,0xc2c4c0],build(s,tint){
  const {box,L}=s, N=4, fh=3.7, H=0.4+fh*N, R=[-8.9,8.9,-9.0,-1.8]; s.lot(C.pave); const F0=s.K.faces(...R), g=(k,n)=>s.grid(F0[k],{n,floors:N,fh,w:1.25,h:2.1,z0:0.4,sill:0.95,k:['off0','off1','off1'],in:0.35,salt:n,skip:(l,i)=>k==='front'&&l===0&&i>2&&i<6});
  const F=s.mass(R,0,H,'stone',tint,{front:[...g('front',9),{u:6.5,z:0.42,w:4.8,h:3.2,k:'lobby',in:0.7}],right:g('right',4),left:g('left',4),back:g('back',8)}); for(let i=0;i<=9;i++){ const u=0.5+(F0.front.w-1)*i/9; if(i<4||i>5) s.slab(F0.front,u-0.2,u+0.2,0.02,H,0.28,mul(tint,1.03)); }
  for(const k of Object.keys(F)) s.slab(F[k],-0.35,F[k].w+0.35,H-0.1,H+0.3,0.35,mul(tint,0.96)); s.flat(R,H,0.9,'stone',tint);
  const W=[-1.7,1.7,-6.0,-2.6]; s.mass(W,H,H+5.2,'stone',tint,{}); for(const k of ['front','right','left']) s.pic(s.K.faces(...W)[k],0.7,2.7,H+2.5,H+4.5,'clock',0.04); const p=s.K.hip({x0:W[0],x1:W[1],y0:W[2],y1:W[3],z:H+5.2,pitch:0.9,ov:0.4,rows:5,color:[0.32,0.46,0.42]}); s.rise(p.top);
  s.canopy(-3.4,3.4,-1.8,1.2,3.95,mul(tint,0.98),0.4); for(const x of [-3.0,-1.1,1.1,3.0]) s.cyl(x,0.8,0.22,0.20,0,3.95,mul(tint,1.02),null,10); s.steps(-3.4,3.4,-1.8,0.4,3); s.sign(s.K.faces(-3.4,3.4,-1.8,1.2).front,1.3,4.0,4.2,'cityhall',0.06);
  for(let i=0;i<3;i++) s.flagpole(5.2+i*1.5,2.4,8.5,[[0.94,0.94,0.92],[0.25,0.44,0.64],[0.32,0.56,0.40]][i]); s.plate(-L+0.3,-4.2,2.2,L-0.7,C.grass,0.14); s.plate(4.2,L-0.3,4.2,L-0.7,C.grass,0.14); s.cyl(0,5.6,2.3,2.3,0,0.5,C.conc,null,16); s.cyl(0,5.6,2.05,2.05,0.5,0.52,[0.40,0.56,0.62],null,16); s.cyl(0,5.6,0.35,0.2,0.5,1.3,C.conc,null,10);   // 噴水
  for(const [x,y] of [[-7.4,4.0],[-5.6,7.2],[7.6,6.0],[5.4,7.6]]) s.tree(x,y,1.3,x); s.bench(-3.2,5.6,1.4); s.bench(3.2,5.6,1.4); s.hedge(-L+0.1,-3.6,L-0.7,L-0.1,0.7); s.hedge(3.6,L-0.1,L-0.7,L-0.1,0.7); s.hvac(-7.5,-6,H+0.05,3); s.hvac(4.2,-6,H+0.05,3);
}};

T.museum={fp:2,tints:[0xd8cdb4,0xcfcac0],build(s,tint){
  const {box,L}=s, z=1.2, H=z+8.2, R=[-8.8,8.8,-9.0,-2.6]; s.lot(C.pave); box(-9.2,9.2,-9.2,-2.2,0,z,mul(tint,0.85)); const F0=s.K.faces(...R);
  s.mass(R,z,H,'stone',tint,{front:[...[1.0,3.0,13.1,15.1].map((u,i)=>({u,z:z+1.4,w:1.5,h:4.6,k:'tall'+(i%2),in:0.4})),{u:7.2,z:z+0.05,w:3.2,h:4.6,k:'lobby',in:0.6}],right:s.grid(F0.right,{n:3,w:1.4,h:4.4,z0:z,sill:1.5,k:['tall0','tall1'],in:0.4}),left:s.grid(F0.left,{n:3,w:1.4,h:4.4,z0:z,sill:1.5,k:['tall1','tall0'],in:0.4})}); s.flat(R,H,0.8,'stone',tint); for(const k of Object.keys(F0)) s.slab(F0[k],-0.35,F0[k].w+0.35,H-0.2,H+0.2,0.35,mul(tint,0.97));
  box(-4.8,4.8,-2.6,1.0,0,z,mul(tint,0.92)); for(let i=0;i<6;i++){ const x=-4.1+i*1.64; box(x-0.45,x+0.45,-0.05,0.85,z,z+0.25,tint); s.cyl(x,0.4,0.36,0.30,z+0.25,z+6.3,mul(tint,1.05),null,12); box(x-0.45,x+0.45,-0.05,0.85,z+6.3,z+6.6,tint); }
  box(-4.8,4.8,-2.6,1.0,z+6.6,z+7.6,mul(tint,1.0)); s.sign(s.K.faces(-4.8,4.8,-2.6,1.0).front,2.5,z+6.72,4.6,'museum',0.05); const g=s.K.gable({x0:-4.8,x1:4.8,y0:-2.6,y1:1.0,z:z+7.6,sw:true,pitch:0.42,ov:0.35,gv:0.35,rows:5,color:[0.40,0.50,0.46],soffit:tint,fascia:mul(tint,0.95)}); s.rise(g.top); s.tri('trim',[4.8,0.98,z+7.6],[-4.8,0.98,z+7.6],[0,0.98,g.zR],mul(tint,0.92),mul(tint,0.92),mul(tint,0.85));
  s.steps(-4.8,4.8,1.0,z,6); for(const x of [-6.4,6.4]){ box(x-0.6,x+0.6,2.4,3.6,0,1.1,C.conc); s.cyl(x,3.0,0.30,0.20,1.1,2.3,[0.28,0.36,0.33],null,8); s.cyl(x,3.0,0.24,0.08,2.3,2.8,[0.28,0.36,0.33],null,8); }      // 彫像
  s.plate(-L+0.3,-3.4,4.6,L-0.7,C.grass,0.14); s.plate(3.4,L-0.3,4.6,L-0.7,C.grass,0.14); for(const [x,y] of [[-7.4,6.0],[-4.8,7.6],[7.4,6.0],[4.8,7.6]]) s.tree(x,y,1.25,y+x); s.bench(-1.9,7.0,1.6); s.bench(1.9,7.0,1.6); s.hedge(-L+0.1,-3.0,L-0.7,L-0.1,0.6); s.hedge(3.0,L-0.1,L-0.7,L-0.1,0.6);
}};

T.stadium={fp:2,tints:[0xdedfdb,0xcfd6da],build(s,tint){
  const {box,quad,L}=s, n=40; s.lot(C.pave); const P=(i,a,b,z)=>{ const t=i/n*Math.PI*2, c=Math.cos(t), d=Math.sin(t), e=0.72; return [Math.sign(c)*Math.pow(Math.abs(c),e)*a,-0.6+Math.sign(d)*Math.pow(Math.abs(d),e)*b,z]; };
  const ring=(a0,b0,z0,a1,b1,z1,c,g)=>{ for(let i=0;i<n;i++) quad(g||'trim',[P(i,a0,b0,z0),P(i+1,a0,b0,z0),P(i+1,a1,b1,z1),P(i,a1,b1,z1)],typeof c==='function'?c(i):c); };
  const A=9.0,D=8.2, seat=[[0.20,0.46,0.62],[0.24,0.52,0.68],[0.86,0.86,0.84]];
  for(let i=0;i<n;i++) quad('facade',[P(i,A,D,3.0),P(i+1,A,D,3.0),P(i+1,A,D,6.6),P(i,A,D,6.6)],tint,[s.uv('m_panel',(i%4)/4,0),s.uv('m_panel',(i%4+1)/4,0),s.uv('m_panel',(i%4+1)/4,0.75),s.uv('m_panel',(i%4)/4,0.75)]);
  ring(A-0.7,D-0.7,0,A-0.7,D-0.7,3.0,i=>i%2?[0.42,0.44,0.46]:[0.52,0.54,0.55]); ring(A-0.7,D-0.7,3.0,A,D,3.0,[0.5,0.5,0.5]); for(let i=0;i<n;i+=2){ const p=P(i,A-0.1,D-0.1,0); box(p[0]-0.16,p[0]+0.16,p[1]-0.16,p[1]+0.16,0,3.0,tint); }
  for(let k=0;k<6;k++){ const t=k/6,u=(k+1)/6, a=A-0.25-t*3.0,b=D-0.25-t*3.0,a2=A-0.25-u*3.0,b2=D-0.25-u*3.0, z=6.3-t*4.6, z2=6.3-u*4.6; ring(a,b,z2+0.02,a2,b2,z2+0.02,i=>i%5===0?C.conc:mul(seat[k%2],i%10<5?1:0.94)); ring(a,b,z,a,b,z2,[0.46,0.48,0.50]); }
  ring(A-0.25,D-0.25,6.6,A-0.25,D-0.25,6.3,[0.6,0.6,0.6]); ring(A,D,6.6,A-0.3,D-0.3,6.6,C.cap);
  for(let i=0;i<n;i++){ s.tri('trim',[0,-0.6,0.17],P(i,A-3.3,D-3.3,0.17),P(i+1,A-3.3,D-3.3,0.17),[0.62,0.32,0.24],[0.62,0.32,0.24],[0.62,0.32,0.24]); s.tri('trim',[0,-0.6,0.19],P(i,A-4.3,D-4.3,0.19),P(i+1,A-4.3,D-4.3,0.19),[0.30,0.50,0.22],[0.30,0.50,0.22],[0.30,0.50,0.22]); }
  box(-0.03,0.03,-4.0,2.8,0.18,0.20,C.line); for(let i=0;i<n;i++){ const y=P(i+0.5,A,D,0)[1]; if(y>-2.0) continue; quad('roof',[P(i+1,A+0.2,D+0.2,8.6),P(i,A+0.2,D+0.2,8.6),P(i,A-3.0,D-3.0,9.2),P(i+1,A-3.0,D-3.0,9.2)].reverse(),C.white); quad('trim',[P(i+1,A+0.2,D+0.2,8.55),P(i,A+0.2,D+0.2,8.55),P(i,A-3.0,D-3.0,9.15),P(i+1,A-3.0,D-3.0,9.15)],[0.6,0.62,0.64]); if(i%3===0){ const p=P(i,A-0.1,D-0.1,0); box(p[0]-0.07,p[0]+0.07,p[1]-0.07,p[1]+0.07,6.6,8.7,C.metal); } } s.rise(9.2);
  for(const [x,y] of [[-8.6,7.4],[8.6,7.4],[-8.6,-8.8],[8.6,-8.8]]){ box(x-0.12,x+0.12,y-0.12,y+0.12,0,13,C.metal); box(x-0.9,x+0.9,y-0.15,y+0.15,12.4,13.6,C.dark); for(let i=0;i<8;i++) box(x-0.78+(i%4)*0.42,x-0.48+(i%4)*0.42,y+(y>0?-0.22:0.15),y+(y>0?-0.15:0.22),12.5+(i>3?0.55:0),12.9+(i>3?0.55:0),C.lamp,'sign'); s.rise(13.6); }
  box(-3.0,3.0,7.2,8.2,0,4.6,mul(tint,0.9)); const E=s.K.faces(-3,3,7.2,8.2); s.pic(E.front,1.0,5.0,0.1,2.9,'lobby',0.02); s.sign(E.front,0.4,3.25,5.2,'stadium',0.10); s.tree(-7.0,8.7,0.9,1); s.tree(7.0,8.7,0.9,3); s.planter(-4.3,8.9,1.6); s.planter(4.3,8.9,1.6);
}};

T.mall={fp:2,tints:[0xe8e6e1,0xd9cfc2],build(s,tint){
  const {box,L}=s, N=5, fh=4.2, h=4.8, H=h+fh*(N-1), R=[-9.0,9.0,-9.1,4.2]; s.lot(C.pave); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'stone',[0.46,0.44,0.43],{front:[{u:0.6,z:0.25,w:4.8,h:3.3,k:'sfShop',in:0.2},{u:6.4,z:0.08,w:5.2,h:3.7,k:'lobby',in:1.0},{u:12.6,z:0.25,w:4.8,h:3.3,k:'sfCafe',in:0.2}],right:[{u:1.2,z:0.25,w:4.6,h:3.0,k:'sfConbini'},{u:7.2,z:0.25,w:4.6,h:3.0,k:'sfShop'}],left:[{u:1.2,z:0.25,w:4.6,h:3.0,k:'sfShop'},{u:7.2,z:0.25,w:4.6,h:3.0,k:'sfConbini'}],back:[{u:2,z:0.1,w:3.6,h:3.4,k:'shutter'},{u:7,z:0.1,w:3.6,h:3.4,k:'shutter'}]});
  const g=k=>s.grid(F0[k],{n:4,floors:N-1,fh,w:2.6,h:1.5,z0:h,sill:1.4,k:['sfShop','off0','off1'],in:0.2,salt:k.length}); s.mass(R,h,H,'panel',tint,{front:[{u:5.9,z:h+0.3,w:6.2,h:fh*(N-1)-0.6,in:0.35},...s.grid(F0.front,{n:6,m:0,floors:N-1,fh,w:2.2,h:2.4,z0:h,sill:1.0,k:['sfShop','sfFlower','off0'],in:0.25,skip:(l,i)=>i===2||i===3})],right:g('right'),left:g('left'),back:s.grid(F0.back,{n:5,floors:N-1,fh,w:1.6,h:1.2,z0:h,sill:1.6,k:['off1']})});
  for(let l=0;l<N-1;l++) for(let i=0;i<2;i++){ const zz=(fh*(N-1)-0.6)/(N-1); s.pic(F0.front,5.9+i*3.1,9.0+i*3.1,h+0.3+l*zz,h+0.3+(l+1)*zz,'cw'+(l+i)%3,-0.30); }                          // 吹き抜けのガラス
  s.flat(R,H,1.1,'panel',tint); s.canopy(-9.2,9.2,4.2,6.0,3.95,[0.78,0.22,0.34],0.3); s.glow(-8.6,8.6,4.8,5.1,3.9); s.sign(F0.front,5.6,H-0.25,6.8,'mall',0.28,[0.60,0.14,0.26]); s.sign(s.K.faces(-9.2,9.2,4.2,6.0).front,7.0,4.28,4.4,'mall',0.02,[0.60,0.14,0.26]); s.blade(-8.7,4.4,h+3.5,7.5,'mall',[0.60,0.14,0.26]);
  s.house([-7.6,-3.8,-8.4,-4.6],H,3.2,'panel',tint); s.hvac(-1.5,-6.6,H+0.05,4); s.hvac(-1.5,-4.6,H+0.05,4); s.tank(6.6,-5.4,H+0.05); s.plate(1.5,8.0,-2.6,3.0,C.grass,0.01+0.09);
  for(const x of [-7.6,-4.6,4.6,7.6]) s.tree(x,7.9,1.15,x); for(const x of [-6.1,6.1]) s.bench(x,7.9,1.6); s.planter(-1.8,8.6,2.2); s.planter(1.8,8.6,2.2); s.flag(-2.9,6.9,'mall'); s.flag(2.3,6.9,'mall');
}};

T.police={fp:1,tints:[0xdfe1df,0xd2cdc2],build(s,tint){
  const {box,L,f}=s, N=3, fh=3.5, H=0.2+fh*N, R=[-4.3,4.3,-4.4,1.4]; s.lot(C.asph); box(-L,L,1.4,2.3,0,0.14,C.pave); const F0=s.K.faces(...R), g=(k,n)=>s.grid(F0[k],{n,floors:N-1,fh,w:1.35,h:1.45,z0:0.2+fh,sill:1.0,k:['off0','off1','off0'],in:0.16,lip:1,salt:n});
  const F=s.mass(R,0,H,'tile',tint,{front:[{u:3.1,z:0.16,w:2.4,h:2.6,k:'lobby',in:0.5},{u:0.6,z:1.0,w:1.8,h:1.5,k:'off0'},{u:6.2,z:1.0,w:1.8,h:1.5,k:'off0'},...g('front',4)],right:[...g('right',3),...s.grid(F0.right,{n:3,w:1.2,h:1.3,z0:0,sill:1.1,k:['off0','off1']})],left:[...g('left',3),...s.grid(F0.left,{n:3,w:1.2,h:1.3,z0:0,sill:1.1,k:['off1','off0']})],back:g('back',3)});
  s.flat(R,H,0.8,'tile',tint); for(const k of ['front','right','left']) s.slab(F[k],-0.06,F[k].w+0.06,0.2+fh-0.10,0.2+fh+0.62,0.07,[0.15,0.27,0.44]); s.sign(F.front,2.4,0.2+fh-0.06,3.9,'police',0.12,[0.15,0.27,0.44]); s.canopy(-1.7,1.7,1.4,2.9,2.95,C.white,0.2); box(-0.16,0.16,2.55,2.87,2.62,2.95,[1,0.25,0.18],'sign');   // 赤い門灯
  { const g=[0.84,0.68,0.28], z=0.2+fh*2+0.02, P=i=>{ const r=i%2?0.20:0.48, a=i*Math.PI/5; return [Math.sin(-a)*r,1.45,z+Math.cos(a)*r]; }; for(let i=0;i<10;i++) s.tri('trim',[0,1.50,z],P(i),P(i+1),g,mul(g,0.85),mul(g,0.85)); }   // 記章
  const x=-2.7*f, y=3.42; s.car(x,y,0); box(x-0.42,x+0.42,y-0.15,y+0.05,1.38,1.50,[1,0.2,0.16],'sign'); s.bikes(f>0?2.0:-4.0,3.4,3); s.flagpole(f>0?3.4:-4.4,4.3,5.8,[0.20,0.34,0.54]); s.house([-3.4,-0.6,-4.0,-1.6],H,2.5,'tile',tint); box(1.9,2.0,-2.8,-2.7,H,H+5.5,C.metal); for(let i=0;i<3;i++) box(1.45,2.45,-2.78,-2.72,H+3.4+i*0.7,H+3.46+i*0.7,C.metal); s.rise(H+5.5);
}};

T.warehouse={fp:1,tints:[0xc4ced2,0xd8d2c2,0xa9bcc6],build(s,tint){
  const {box,L,f}=s, R=[-4.5,4.5,-4.55,0.4], h=6.0; s.lot(C.conc); const F0=s.K.faces(...R);
  const F=s.mass(R,0,h,'corrug',tint,{front:[{u:0.6,z:0.12,w:3.3,h:3.6,k:'shutter',in:0.18},{u:4.4,z:0.12,w:3.3,h:3.6,k:s.V.t===1?null:'shutter',in:0.18},{u:7.95,z:0.12,w:0.85,h:2.05,k:'doorSteel',in:0.08}],right:s.grid(F0.right,{n:3,w:1.1,h:0.7,z0:0,sill:4.6,k:['off0','off1']}),left:s.grid(F0.left,{n:3,w:1.1,h:0.7,z0:0,sill:4.6,k:['off1','off0']})});
  if(s.V.t===1) s.pic(F0.front,4.4,7.7,0.12,3.72,'sfShop',-0.17,[0.6,0.6,0.6]);
  const g=s.K.gable({x0:R[0],x1:R[1],y0:R[2],y1:R[3],z:h,sw:true,pitch:0.20,ov:0.25,gv:0.25,rows:5,color:mul(tint,0.70)}); s.rise(g.top); for(const y of [R[2],R[3]]) s.tri('trim',...(y>0?[[R[1],y,h],[R[0],y,h]]:[[R[0],y,h],[R[1],y,h]]),[0,y,g.zR],mul(tint,0.9),mul(tint,0.9),mul(tint,0.85));
  s.canopy(-3.3,4.1,0.4,1.8,4.0,mul(tint,0.72),0.16); s.sign(F.front,1.8,4.55,5.4,'warehouse',0.12,C.white); for(const u of [0.5,3.95,4.35,7.75]) s.slab(F0.front,u-0.05,u+0.05,0.1,1.1,0.12,[0.88,0.72,0.16]);
  const x=2.2*f, y=2.35; box(x-0.98,x+0.98,y-1.35,y+1.0,0.75,2.95,[0.93,0.94,0.94]); box(x-0.92,x+0.92,y+1.08,y+2.1,0.5,1.35,[0.20,0.42,0.64]); box(x-0.86,x+0.86,y+1.08,y+1.85,1.35,2.15,[0.22,0.28,0.33]); box(x-0.9,x+0.9,y+1.08,y+1.8,2.15,2.25,[0.20,0.42,0.64]); box(x-0.8,x+0.8,y-1.3,y+2.0,0.45,0.75,C.dark); for(const a of [-0.95,0.70]) for(const b of [-0.7,1.55]) box(x+a,x+a+0.25,y+b-0.38,y+b+0.38,0.10,0.86,[0.13,0.13,0.14]); box(x-0.99,x+0.99,y-1.2,y+0.9,1.6,1.78,[0.92,0.54,0.12]);   // 配送トラック
  for(let i=0;i<5;i++){ const px=-2.0*f+((i%3)-1)*0.95, pz=i>2?1.0:0.15; box(px-0.42,px+0.42,2.0,2.8,pz,pz+0.82,[[0.74,0.58,0.40],[0.70,0.54,0.36],[0.78,0.62,0.44]][i%3]); } for(const px of [-0.95,0,0.95]) box(-2.0*f+px-0.46,-2.0*f+px+0.46,1.95,2.85,0.02,0.15,C.wood);
  s.rail(f>0?-L+0.1:0.6,f>0?-0.6:L-0.1,L-0.1,L-0.1,0,1.3,C.metal);
}};

// ── 呼び出し口 ──────────────────────────────────────────────────────────────
const has=(name,fp)=>!!T[name]&&T[name].fp===fp;
function variant(name,h){ const d=T[name], t=pick(h,1,d.tints.length), flip=pick(h,2,2), seed=pick(h,3,3); return {name,t,flip,seed}; }
const variantKey=V=>[V.name,V.t,V.flip,V.seed].join('.');
function build(V,opts){ const d=T[V.name], s=site(d.fp,V,opts||{}); d.build(s,hex(d.tints[V.t])); return s.finish(); }
module.exports={TYPES:T,has,variant,variantKey,build};
