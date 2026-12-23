'use strict';
// bldgkit.js — 建物を m 単位で組むための部品。src/house.js (一戸建て) と src/building.js (店・ビル・公共施設) が使う。
//
// 座標は敷地の中心が原点、正面 (道路側) が +Y、上が +Z。頂点は外から見て反時計回り。
// 返すグループ (facade / trim / roof / sign) は server.js の GROUP_ORDER と同じ。

const hex=h=>[(h>>16&255)/255,(h>>8&255)/255,(h&255)/255];
const mul=(c,k)=>[c[0]*k,c[1]*k,c[2]*k];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
// 日なたの光は強く (平行光 2.35 + 環境光)、明るい色をそのまま置くと白く飛ぶ。
// 色は見た目の値で書いておき、頂点へ入れるときにまとめて落とす。
const tone=c=>c.map(v=>0.86*Math.pow(Math.max(0,v),1.45));

const SOFFIT=[0.80,0.79,0.76], FASCIA=[0.42,0.40,0.38];

function make(){
  const B={}; for(const k of ['facade','trim','roof','sign']) B[k]={pos:[],nrm:[],uv:[],col:[]};

  // 三角形 1 枚。色は頂点ごとに渡せる。ns を渡すと法線を面からではなくそこから取る (丸い物用)。
  const tri=(g,a,b,c,ca,cb,cc,ua,ub,uc,ns)=>{
    const u=sub(b,a), v=sub(c,a);
    let n=[u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    const l=Math.hypot(...n); if(l<1e-9) return;
    n=n.map(x=>x/l);
    const d=B[g];
    d.pos.push(...a,...b,...c); d.nrm.push(...(ns||[n,n,n]).flat()); d.col.push(...tone(ca),...tone(cb),...tone(cc));
    d.uv.push(...(ua||[0,0]),...(ub||[0,0]),...(uc||[0,0]));
  };
  const quad=(g,p,c,uv)=>{       // p = 4 点、c = 1 色か 4 色
    const C=Array.isArray(c[0])?c:[c,c,c,c], U=uv||[];
    tri(g,p[0],p[1],p[2],C[0],C[1],C[2],U[0],U[1],U[2]);
    tri(g,p[0],p[2],p[3],C[0],C[2],C[3],U[0],U[2],U[3]);
  };
  const box=(x0,x1,y0,y1,z0,z1,a,g)=>{
    g=g||'trim';
    quad(g,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],a);
    if(z0>0.03) quad(g,[[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],[x0,y0,z0]],mul(a,0.8));
    quad(g,[[x1,y1,z0],[x0,y1,z0],[x0,y1,z1],[x1,y1,z1]],a);
    quad(g,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],a);
    quad(g,[[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1]],a);
    quad(g,[[x0,y1,z0],[x0,y0,z0],[x0,y0,z1],[x0,y1,z1]],a);
  };

  // 箱の 4 面。外から見て左端 o、右向き d、外向き n。u は左端からの距離。
  const faces=(x0,x1,y0,y1)=>({
    front:{o:[x1,y1],d:[-1,0],n:[0,1], w:x1-x0},
    back: {o:[x0,y0],d:[1,0], n:[0,-1],w:x1-x0},
    right:{o:[x1,y0],d:[0,1], n:[1,0], w:y1-y0},
    left: {o:[x0,y1],d:[0,-1],n:[-1,0],w:y1-y0},
  });
  const at=(f,u,z,out)=>[f.o[0]+f.d[0]*u+f.n[0]*(out||0), f.o[1]+f.d[1]*u+f.n[1]*(out||0), z];
  // 壁に付く板。out0 から out1 まで外へ出る箱
  const slab=(f,u0,u1,z0,z1,out,c,g,out0)=>{
    const a=at(f,u0,0,out0||0), b=at(f,u1,0,out);
    box(Math.min(a[0],b[0]),Math.max(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[1],b[1]),z0,z1,c,g);
  };

  // 屋根の斜面 1 枚。下端の 2 点と上端の 2 点 (外から見て左下・右下・右上・左上)。
  // 段葺きにして、1 段ごとに下端を少し浮かせる = 瓦の影の線が形で出る。
  const slope=(bl,br,tr,tl,rows,color,lift)=>{
    const u=sub(br,bl), v=sub(tl,bl), h=lift==null?0.05:lift;
    let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const l=Math.hypot(...n)||1; n=n.map(x=>x/l);
    const up=(p,k)=>[p[0]+n[0]*k,p[1]+n[1]*k,p[2]+n[2]*k];
    for(let i=0;i<rows;i++){
      const a=lerp(bl,tl,i/rows), b=lerp(br,tr,i/rows), c=lerp(br,tr,(i+1)/rows), d=lerp(bl,tl,(i+1)/rows);
      quad('roof',[up(a,h),up(b,h),up(c,0.005),up(d,0.005)],mul(color,i%2?0.97:1.04));
      quad('roof',[a,b,up(b,h),up(a,h)],mul(color,0.55));
    }
  };

  // 切妻。sw=false は棟が X に伸びる (軒が正面)、true は棟が Y に伸びる (妻面が正面)。
  // o: {x0,x1,y0,y1,z(軒の高さ),sw,pitch,color,ov,gv,rows}。戻り値 {zR(棟の下端),top}
  const gable=o=>{
    const T=0.14, OV=o.ov==null?0.50:o.ov, GV=o.gv==null?0.35:o.gv, rows=o.rows||9, sw=!!o.sw, pitch=o.pitch;
    const soffit=o.soffit||SOFFIT, fascia=o.fascia||FASCIA;
    const a0=sw?o.y0:o.x0, a1=sw?o.y1:o.x1, b0=sw?o.x0:o.y0, b1=sw?o.x1:o.y1;     // a=棟の向き, b=流れの向き
    const P=(a,b,z)=>sw?[b,a,z]:[a,b,z];
    const mid=(b0+b1)/2, half=(b1-b0)/2;
    const zE=o.z+0.02-OV*pitch, zR=o.z+0.02+half*pitch;
    const A0=a0-GV, A1=a1+GV, bL=b0-OV, bH=b1+OV;
    const face=(pts,fn)=>fn(sw?[pts[1],pts[0],pts[3],pts[2]]:pts);         // 入れ替えで裏返るぶんを戻す
    face([P(A1,bH,zE+T),P(A0,bH,zE+T),P(A0,mid,zR+T),P(A1,mid,zR+T)],p=>slope(p[0],p[1],p[2],p[3],rows,o.color));
    face([P(A0,bL,zE+T),P(A1,bL,zE+T),P(A1,mid,zR+T),P(A0,mid,zR+T)],p=>slope(p[0],p[1],p[2],p[3],rows,o.color));
    const q=(pts,c)=>face(pts,p=>quad('trim',p,c));
    q([P(A0,bH,zE),P(A1,bH,zE),P(A1,mid,zR),P(A0,mid,zR)],soffit);        // 軒裏
    q([P(A1,bL,zE),P(A0,bL,zE),P(A0,mid,zR),P(A1,mid,zR)],soffit);
    q([P(A1,bH,zE),P(A0,bH,zE),P(A0,bH,zE+T),P(A1,bH,zE+T)],fascia);      // 鼻隠し
    q([P(A0,bL,zE),P(A1,bL,zE),P(A1,bL,zE+T),P(A0,bL,zE+T)],fascia);
    q([P(A1,bL,zE),P(A1,mid,zR),P(A1,mid,zR+T),P(A1,bL,zE+T)],fascia);    // 破風
    q([P(A1,mid,zR),P(A1,bH,zE),P(A1,bH,zE+T),P(A1,mid,zR+T)],fascia);
    q([P(A0,mid,zR),P(A0,bL,zE),P(A0,bL,zE+T),P(A0,mid,zR+T)],fascia);
    q([P(A0,bH,zE),P(A0,mid,zR),P(A0,mid,zR+T),P(A0,bH,zE+T)],fascia);
    const rb=sw?[mid-0.11,mid+0.11,A0,A1]:[A0,A1,mid-0.11,mid+0.11];
    box(...rb,zR+T-0.02,zR+T+0.10,mul(o.color,0.80),'roof');              // 棟
    return {zR, top:zR+T};
  };
  // 寄棟。軒が四方に回る。棟は X 向き。hipK は隅の入り込み (1 で 45 度の隅棟)
  const hip=o=>{
    const T=0.14, OV=o.ov==null?0.50:o.ov, rows=o.rows||9, k=o.hipK||0.86;
    const soffit=o.soffit||SOFFIT, fascia=o.fascia||FASCIA;
    const zE=o.z, x0=o.x0-OV,x1=o.x1+OV,y0=o.y0-OV,y1=o.y1+OV, my=(y0+y1)/2, half=(y1-y0)/2;
    const zR=zE+T+half*o.pitch, r0=x0+half*k, r1=x1-half*k;
    box(x0,x1,y0,y1,zE,zE+T,fascia);
    quad('trim',[[x0,y1,zE-0.004],[x1,y1,zE-0.004],[x1,y0,zE-0.004],[x0,y0,zE-0.004]],soffit);
    const z=zE+T;
    slope([x1,y1,z],[x0,y1,z],[r0,my,zR],[r1,my,zR],rows,o.color);
    slope([x0,y0,z],[x1,y0,z],[r1,my,zR],[r0,my,zR],rows,o.color);
    slope([x1,y0,z],[x1,y1,z],[r1,my,zR],[r1,my,zR],rows,o.color);
    slope([x0,y1,z],[x0,y0,z],[r0,my,zR],[r0,my,zR],rows,o.color);
    box(r0-0.05,r1+0.05,my-0.11,my+0.11,zR-0.05,zR+0.08,mul(o.color,0.80),'roof');
    return {zR, top:zR};
  };

  // 葉の塊。球を少し崩して、下ほど暗くする
  const blob=(T3,cx,cy,cz,r,c,seed)=>{
    let g=new T3.IcosahedronGeometry(1,1); if(g.index) g=g.toNonIndexed();
    const p=g.attributes.position;
    const pt=i=>{ const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const w=1+0.16*Math.sin(x*5.1+seed)*Math.cos(y*4.3+seed*1.7)+0.10*Math.sin(z*6.7+seed);
      return [cx+x*r*w,cy+y*r*w,cz+z*r*w*0.88]; };
    const cl=q=>mul(c,0.72+0.42*Math.min(1,Math.max(0,(q[2]-cz)/r*0.5+0.5)));
    const nm=q=>{ const v=[q[0]-cx,q[1]-cy,q[2]-cz], l=Math.hypot(...v)||1; return v.map(e=>e/l); };
    for(let i=0;i<p.count;i+=3){ const a=pt(i),b=pt(i+1),d=pt(i+2);
      tri('trim',a,b,d,cl(a),cl(b),cl(d),null,null,null,[nm(a),nm(b),nm(d)]); }
    g.dispose();
  };
  // 庭木 1 本。葉の塊を 3 つ重ねる
  const tree=(T3,tx,ty,seed,k,green)=>{
    k=k||1; green=green||[0.30,0.43,0.19];
    box(tx-0.07*k,tx+0.07*k,ty-0.07*k,ty+0.07*k,0,1.9*k,[0.36,0.27,0.20]);
    blob(T3,tx,ty,2.35*k,0.78*k,green,1.3+seed); blob(T3,tx-0.42*k,ty+0.18*k,1.95*k,0.52*k,mul(green,0.92),4.1+seed);
    blob(T3,tx+0.30*k,ty-0.25*k,2.95*k,0.50*k,mul(green,1.1),7.7+seed);
  };
  // 停めてある車。街を走る車と同じ型紙・同じ大きさ。back=true で頭から入れる
  const car=(opts,cx,cy,z,paint,back)=>{
    const m=opts.SCALE.mPerWu, s=back?-1:1;
    const parts=opts.CARMESH.build(opts.THREE,opts.SCALE.CAR);
    for(const [list,own] of [[parts.body,paint],[parts.trim,null],[parts.lamp,null]]) for(const it of list){
      const g=it.geo.index?it.geo.toNonIndexed():it.geo, p=g.attributes.position;
      const c=own||[it.color.r,it.color.g,it.color.b];
      const pt=i=>[cx-p.getY(i)*m*s, cy+p.getX(i)*m*s, z+p.getZ(i)*m];           // 車の +X (前) を道路 (+Y) へ
      for(let i=0;i<p.count;i+=3) tri('trim',pt(i),pt(i+1),pt(i+2),c,c,c);
      it.geo.dispose();
    }
  };
  // 左右の反転 (三角形の向きも一緒に直す)。文字の入った面があるときは使わないこと
  const mirror=()=>{
    for(const d of Object.values(B)) for(let i=0;i<d.pos.length;i+=9){
      for(const [arr,n] of [[d.pos,3],[d.nrm,3],[d.col,3],[d.uv,2]]){
        const s=i/3*n;
        for(let e=0;e<n;e++){ const t=arr[s+n+e]; arr[s+n+e]=arr[s+2*n+e]; arr[s+2*n+e]=t; }
      }
      for(let e=0;e<9;e+=3){ d.pos[i+e]*=-1; d.nrm[i+e]*=-1; }
    }
  };
  return {B,tri,quad,box,faces,at,slab,slope,gable,hip,blob,tree,car,mirror};
}

// 座標から決まる擬似乱数 (0..m-1)。シミュレーションの乱数 (RNG) は使わない = 見た目が街の動きを変えない
function pick(h,i,m){
  let x=Math.imul((h>>>0)^Math.imul(i+1,0x9E3779B1),0x85EBCA6B)>>>0;
  x=Math.imul(x^(x>>>13),0xC2B2AE35)>>>0;
  return (x>>>9)%m;
}

module.exports={make,hex,mul,sub,lerp,tone,pick,SOFFIT,FASCIA};
