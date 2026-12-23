#!/usr/bin/env node
'use strict';
// preview-buildings.js — 実寸の建物 (src/building.js) を業種ごとに並べて描いて確かめる。
//
//   node tools/preview-buildings.js [out.png] [--types=cafe,ramen] [--w=480] [--h=400] [--cols=5] [--view=0|1] [--night] [--v=0]
//
// 前に立つ赤い棒は身長 1.70m の住民。--view=1 で斜め後ろから、--v で別の変化を見る。

const path=require('path'), THREE=require('three'), gl=require('gl'), sharp=require('sharp');
const SCALE=require('../src/scale.js'), CARMESH=require('../src/carmesh.js'), BLDG=require('../src/building.js'), ATLAS=require('../src/bldgatlas.js');
const str=(k,d)=>{ const a=process.argv.find(v=>v.startsWith('--'+k+'=')); return a?a.slice(k.length+3):d; }, num=(k,d)=>parseFloat(str(k,d));
const CW=num('w',480), CH=num('h',400), COLS=num('cols',5), SS=2, NIGHT=process.argv.includes('--night'), VIEW=num('view',0), VAR=num('v',0);
const out=process.argv.slice(2).find(a=>!a.startsWith('--')) || path.join(__dirname,'..','docs','images','buildings_preview.png');
const names=str('types','')?str('types','').split(','):Object.keys(BLDG.TYPES);
const DIM=SCALE.make(2, SCALE.DEFAULT_CHAR_SCALE, process.env), ROWS=Math.ceil(names.length/COLS);

(async()=>{
  const tex=async night=>{
    const {data,info}=await sharp(Buffer.from(ATLAS.atlasSvg(night))).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const t=new THREE.DataTexture(new Uint8Array(data),info.width,info.height,THREE.RGBAFormat);
    t.magFilter=THREE.LinearFilter; t.minFilter=THREE.LinearMipmapLinearFilter; t.generateMipmaps=true; t.flipY=true; t.needsUpdate=true; return t; };
  const [map,lit]=await Promise.all([tex(false),tex(true)]);
  const W=CW*SS, H=CH*SS, ctx=gl(W,H,{preserveDrawingBuffer:true});
  const canvas={width:W,height:H,style:{},addEventListener(){},removeEventListener(){},setAttribute(){},getContext:()=>ctx};
  const R=new THREE.WebGLRenderer({canvas,context:ctx,antialias:false}); R.setSize(W,H,false); R.setPixelRatio(1);
  R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=0.78; R.shadowMap.enabled=true; R.shadowMap.type=THREE.PCFSoftShadowMap;
  const S=new THREE.Scene();
  S.add(new THREE.AmbientLight(0xbcd0e0,NIGHT?0.2:0.54), new THREE.HemisphereLight(0xeaf2f7,0xc8c0b0,NIGHT?0.12:0.56));
  const sun=new THREE.DirectionalLight(0xfff4e0,NIGHT?0.12:2.35); sun.position.set(24,32,38); sun.castShadow=!NIGHT;
  Object.assign(sun.shadow.camera,{left:-24,right:24,top:28,bottom:-24,near:1,far:130}); sun.shadow.mapSize.set(2048,2048); sun.shadow.bias=-0.0016; S.add(sun);
  const gnd=new THREE.Mesh(new THREE.PlaneGeometry(160,160),new THREE.MeshLambertMaterial({color:0x8b8d8c})); gnd.receiveShadow=true; S.add(gnd);
  const man=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.28,SCALE.HUMAN_M),new THREE.MeshLambertMaterial({color:0xd8483a})); man.castShadow=true; S.add(man);
  const cam=new THREE.PerspectiveCamera(30,CW/CH,0.5,400); cam.up.set(0,0,1); R.setClearColor(NIGHT?0x10151d:0xc9d8e2,1);
  const comp=[];
  for(let i=0;i<names.length;i++){
    const n=names[i], V=BLDG.variant(n,7919*(i+1)+VAR*104729); if(VAR) V.t=VAR%BLDG.TYPES[n].tints.length;
    const B=BLDG.build(V,{THREE,CARMESH,SCALE:DIM}), grp=new THREE.Group(), fp=BLDG.TYPES[n].fp, half=fp*4.83; let tri=0;
    for(const k of ['facade','trim','roof','sign']){
      const g=new THREE.BufferGeometry(); tri+=B[k].pos.length/9;
      for(const [m,a,c] of [['position',B[k].pos,3],['normal',B[k].nrm,3],['color',B[k].col,3],['uv',B[k].uv,2]]) g.setAttribute(m,new THREE.BufferAttribute(new Float32Array(a),c));
      const m=new THREE.MeshLambertMaterial({vertexColors:true,map:k==='facade'?map:null});
      if(NIGHT&&k==='facade'){ m.emissive=new THREE.Color(0xffffff); m.emissiveMap=lit; m.emissiveIntensity=2.6; }
      if(NIGHT&&k==='sign'){ m.emissive=new THREE.Color(0xffc880); m.emissiveIntensity=1.5; }
      const me=new THREE.Mesh(g,m); me.castShadow=me.receiveShadow=true; grp.add(me);
    }
    S.add(grp); man.position.set(half*0.35,half+0.6,SCALE.HUMAN_M/2);
    const top=B.top, r=Math.max(half*1.32,top*0.60+half*0.16), D=r/Math.tan(15*Math.PI/180)*1.02, [az,el]=[[1.02,0.30],[-2.1,0.42],[1.5708,0.10]][VIEW];
    cam.position.set(Math.cos(az)*Math.cos(el)*D,Math.sin(az)*Math.cos(el)*D,top*0.42+Math.sin(el)*D); cam.lookAt(0,0,top*0.42);
    R.render(S,cam); const px=new Uint8Array(W*H*4); ctx.readPixels(0,0,W,H,ctx.RGBA,ctx.UNSIGNED_BYTE,px);
    let ex=0; for(const k of ['facade','trim','roof','sign']) for(let q=0;q<B[k].pos.length;q+=3) ex=Math.max(ex,Math.abs(B[k].pos[q]),Math.abs(B[k].pos[q+1]));
    const label=Buffer.from(`<svg width="${CW}" height="26"><text x="8" y="19" font-size="15" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-family="Menlo">${n} ${top.toFixed(1)}m ${tri}</text></svg>`);
    comp.push({input:await sharp(await sharp(Buffer.from(px.buffer),{raw:{width:W,height:H,channels:4}}).flip().removeAlpha().resize(CW,CH).png().toBuffer()).composite([{input:label,left:0,top:0}]).png().toBuffer(),left:(i%COLS)*CW,top:Math.floor(i/COLS)*CH});
    console.log(`[Building] ${n.padEnd(12)} 高さ ${top.toFixed(1)}m 三角形 ${tri}${ex>half?`  ★敷地からはみ出し ${ex.toFixed(2)} > ${half}`:''}`);
    S.remove(grp); grp.traverse(o=>{ if(o.geometry){ o.geometry.dispose(); o.material.dispose(); } });
  }
  require('fs').mkdirSync(path.dirname(out),{recursive:true});
  await sharp({create:{width:CW*COLS,height:CH*ROWS,channels:3,background:'#223'}}).composite(comp).png().toFile(out); console.log(`[Building] ${out}`);
})().catch(e=>{ console.error(e); process.exit(1); });
