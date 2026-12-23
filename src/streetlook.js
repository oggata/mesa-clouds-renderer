'use strict';
// streetlook.js — 車道のアスファルトと街の木。どちらも画像やモデルのファイルを持たず、起動時に作る。
//
// ★ 見た目だけ。住民の目 (レイキャスタ) は道路アトラスと固定色を見ているので、ここを変えても方策の入力は変わらない。

const KIT=require('./bldgkit.js');

// 継ぎ目なしのアスファルト (RGBA)。size は 2 の冪、meters は 1 枚が覆う長さ。
//   くり返しが目立たないよう、はっきりした模様は置かず、骨材の粒とゆるい色むらだけにする。
function asphalt(size, meters){
  let s=20261223; const rnd=()=>{ s=(Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; };
  const N=size, L=new Float32Array(N*N), ppm=N/meters;
  // 色むら: 端で一致する格子ノイズを 3 段重ねる
  for(const [cells,amp] of [[6,5.0],[17,3.0],[47,2.2]]){
    const g=Float32Array.from({length:cells*cells},()=>rnd()*2-1);
    for(let y=0;y<N;y++) for(let x=0;x<N;x++){
      const fx=x/N*cells, fy=y/N*cells, i=fx|0, j=fy|0; let u=fx-i, v=fy-j; u=u*u*(3-2*u); v=v*v*(3-2*v);
      const i1=(i+1)%cells, j1=(j+1)%cells;
      L[y*N+x]+=amp*((g[j*cells+i]*(1-u)+g[j*cells+i1]*u)*(1-v)+(g[j1*cells+i]*(1-u)+g[j1*cells+i1]*u)*v);
    }
  }
  // 骨材: 画素ごとの細かい粒と、まばらな明るい石
  for(let i=0;i<N*N;i++){ L[i]+=(rnd()+rnd()-1)*11; const r=rnd(); if(r<0.014) L[i]+=16+rnd()*20; else if(r>0.985) L[i]-=13; }
  // 細いひび。長さ 1〜3m をゆらぎながら進む。薄くして遠目には溶けるようにする
  for(let k=0;k<Math.round(meters*0.55);k++){
    let x=rnd()*N, y=rnd()*N, a=rnd()*Math.PI*2; const n=(1+rnd()*2)*ppm;
    for(let t=0;t<n;t++){ a+=(rnd()-0.5)*0.5; x=(x+Math.cos(a)+N)%N; y=(y+Math.sin(a)+N)%N; L[(y|0)*N+(x|0)]-=15; }
  }
  const out=new Uint8Array(N*N*4);
  for(let i=0;i<N*N;i++){ const v=Math.max(28,Math.min(170,82+L[i])); out[i*4]=v; out[i*4+1]=v*1.005; out[i*4+2]=v*1.035; out[i*4+3]=255; }
  return {data:out, width:N, height:N};
}

// 広葉樹 1 本。height (ワールド単位) に合わせた {trunk, leaf}。底面は z=0
//   敷地の庭木 (bldgkit の tree) と同じ葉の塊で組み、街路樹らしく幹を長く、樹冠を大きくする。
function broadleaf(THREE, height){
  const T=KIT.make(), F=KIT.make(), bark=[0.42,0.34,0.27], g=[0.36,0.50,0.23];
  const n=7, ring=(z,r,ox)=>i=>{ const a=i/n*Math.PI*2; return [ox+Math.cos(a)*r, Math.sin(a)*r, z]; };
  const lv=[[0,0.17,0],[0.35,0.115,0],[2.35,0.085,0.05]];
  for(let k=0;k+1<lv.length;k++){ const a=ring(...lv[k]), b=ring(...lv[k+1]);
    for(let i=0;i<n;i++) T.quad('trim',[a(i),a(i+1),b(i+1),b(i)],k?bark:KIT.mul(bark,0.8)); }
  F.blob(THREE, 0.10, 0.08, 3.10, 1.12, g, 1.3);                     // 大きさの違う 3 つ。遠くに何百本も並ぶので三角形は抑える
  F.blob(THREE,-0.62, 0.30, 2.62, 0.82, KIT.mul(g,0.92), 4.1);
  F.blob(THREE, 0.55,-0.42, 2.72, 0.80, KIT.mul(g,1.05), 2.6);
  let top=0; for(let i=2;i<F.B.trim.pos.length;i+=3) top=Math.max(top,F.B.trim.pos[i]);
  const k=height/top, part=K=>{ const d=K.B.trim, c=d.pos.length/3;
    return {pos:Float32Array.from(d.pos,v=>v*k), nrm:new Float32Array(d.nrm), col:new Float32Array(d.col), idx:Uint32Array.from({length:c},(_,i)=>i)}; };
  return {trunk:part(T), leaf:part(F)};
}

module.exports={asphalt, broadleaf};
