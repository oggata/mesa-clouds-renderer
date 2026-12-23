#!/usr/bin/env node
'use strict';
// preview-house.js — 一戸建て (src/house.js) を大きく描いて確かめる。
//
//   node tools/preview-house.js [out.png] [--w=560] [--h=420] [--night]
//
// 屋根の 4 種類を、斜め前と斜め後ろから 1 枚に並べる。家の前に立つ棒は身長 1.70m の住民。

const path=require('path');
const THREE=require('three');
const gl=require('gl');
const sharp=require('sharp');
const SCALE=require('../src/scale.js');
const CARMESH=require('../src/carmesh.js');
const HOUSE=require('../src/house.js');

const arg=(k,d)=>{ const a=process.argv.find(v=>v.startsWith('--'+k+'=')); return a?parseInt(a.split('=')[1]):d; };
const CW=arg('w',560), CH=arg('h',420), SS=2, NIGHT=process.argv.includes('--night');
const out=process.argv.slice(2).find(a=>!a.startsWith('--'))
       || path.join(__dirname,'..','docs','images','house_preview.png');
const DIM=SCALE.make(2, SCALE.DEFAULT_CHAR_SCALE, process.env);
const VIEWS=[[Math.PI*0.30,0.30],[Math.PI*1.28,0.42]];
const W=CW*HOUSE.SHAPES*SS, H=CH*VIEWS.length*SS;

(async()=>{
  const tex=async night=>{
    const {data,info}=await sharp(Buffer.from(HOUSE.atlasSvg(night))).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const t=new THREE.DataTexture(new Uint8Array(data),info.width,info.height,THREE.RGBAFormat);
    t.magFilter=THREE.LinearFilter; t.minFilter=THREE.LinearMipmapLinearFilter; t.generateMipmaps=true; t.flipY=true; t.needsUpdate=true;
    return t;
  };
  const map=await tex(false), lit=await tex(true);
  const ctx=gl(W,H,{preserveDrawingBuffer:true});
  const canvas={width:W,height:H,style:{},addEventListener(){},removeEventListener(){},setAttribute(){},getContext:()=>ctx};
  const R=new THREE.WebGLRenderer({canvas,context:ctx,antialias:false});
  R.setSize(W,H,false); R.setPixelRatio(1);
  R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=0.78;
  R.shadowMap.enabled=true; R.shadowMap.type=THREE.PCFSoftShadowMap;
  const S=new THREE.Scene();
  S.add(new THREE.AmbientLight(0xbcd0e0,NIGHT?0.2:0.54), new THREE.HemisphereLight(0xeaf2f7,0xc8c0b0,NIGHT?0.12:0.56));
  const sun=new THREE.DirectionalLight(0xfff4e0,NIGHT?0.12:2.35); sun.position.set(14,16,20); sun.castShadow=!NIGHT;
  Object.assign(sun.shadow.camera,{left:-10,right:10,top:10,bottom:-10,near:1,far:70}); sun.shadow.mapSize.set(2048,2048); sun.shadow.bias=-0.0016;
  S.add(sun);
  const gnd=new THREE.Mesh(new THREE.PlaneGeometry(60,60),new THREE.MeshLambertMaterial({color:0x8b8d8c})); gnd.receiveShadow=true; S.add(gnd);
  const man=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.28,SCALE.HUMAN_M),new THREE.MeshLambertMaterial({color:0xd8483a}));
  man.position.set(0.9,5.3,SCALE.HUMAN_M/2); man.castShadow=true; S.add(man);
  const cam=new THREE.PerspectiveCamera(32,CW/CH,0.5,200); cam.up.set(0,0,1);
  R.setScissorTest(true); R.setClearColor(NIGHT?0x10151d:0xc9d8e2,1);
  let maxTri=0;
  for(let s=0;s<HOUSE.SHAPES;s++){
    const V={shape:s,wall:[0,3,1,2][s],roof:s,mirror:s%2,car:[1,3,0,4][s],balcony:s!==2,twotone:s!==0,laundry:s===1};
    const B=HOUSE.build(V,{THREE,CARMESH,SCALE:DIM}), grp=new THREE.Group();
    let tri=0;
    for(const k of ['facade','trim','roof','sign']){
      const g=new THREE.BufferGeometry(); tri+=B[k].pos.length/9;
      for(const [n,a,c] of [['position',B[k].pos,3],['normal',B[k].nrm,3],['color',B[k].col,3],['uv',B[k].uv,2]])
        g.setAttribute(n,new THREE.BufferAttribute(new Float32Array(a),c));
      const m=new THREE.MeshLambertMaterial({vertexColors:true, map:k==='facade'?map:null});
      if(NIGHT&&k==='facade'){ m.emissive=new THREE.Color(0xffffff); m.emissiveMap=lit; m.emissiveIntensity=2.6; }
      if(NIGHT&&k==='sign'){ m.emissive=new THREE.Color(0xffd79a); m.emissiveIntensity=1.5; }
      const me=new THREE.Mesh(g,m); me.castShadow=me.receiveShadow=true; grp.add(me);
    }
    maxTri=Math.max(maxTri,tri); S.add(grp);
    VIEWS.forEach(([az,el],i)=>{
      const D=23;
      cam.position.set(Math.cos(az)*Math.cos(el)*D,Math.sin(az)*Math.cos(el)*D,3+Math.sin(el)*D); cam.lookAt(0,0,2.7);
      const x=s*CW*SS, y=(VIEWS.length-1-i)*CH*SS;
      R.setViewport(x,y,CW*SS,CH*SS); R.setScissor(x,y,CW*SS,CH*SS); R.render(S,cam);
    });
    S.remove(grp);
    console.log(`[House] 屋根${s} 棟の高さ ${B.top.toFixed(2)}m 三角形 ${tri}`);
  }
  const px=new Uint8Array(W*H*4); ctx.readPixels(0,0,W,H,ctx.RGBA,ctx.UNSIGNED_BYTE,px);
  require('fs').mkdirSync(path.dirname(out),{recursive:true});
  await sharp(Buffer.from(px.buffer),{raw:{width:W,height:H,channels:4}}).flip().removeAlpha().resize(W/SS,H/SS).png().toFile(out);
  console.log(`[House] ${out}`);
})().catch(e=>{ console.error(e); process.exit(1); });
