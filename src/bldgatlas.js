'use strict';
// bldgatlas.js — 店・ビル・公共施設の壁、窓、店先、看板を 1 枚に並べた絵 (SVG)。src/building.js が使う。
//
//   壁   … 4.8m 四方のくり返し柄。白っぽく描き、建物ごとの色は頂点カラーで掛ける
//   部品 … 窓・店先・ドア。壁のくり抜きにはめる
//   看板 … 6:1 の横長と 1:3.5 の縦長。文字は日本語 (フォントが無いときは英語)
// 夜の版は「光る所だけ」を黒地に描く (emissiveMap)。絵の並びは昼と同じ。

const {pick}=require('./bldgkit.js');
const TEX=2048, PAD=6, TILE_M=4.8, WALL_PX=336;
const WALLS=['tile','brick','concrete','panel','siding','stucco','corrug','wood','stone','paver'];

// 看板: [日本語, 英語, 地の色, 文字の色, 差し色]。実在の店名は使わない
const SIGN={
  kiosk:['たこ焼き・焼きそば','STREET FOOD','#c8321f','#fff6dc','#f2b233'],
  conbini:['まちマート 24','MACHI MART 24','#f7f8f6','#12784f','#ef7d1a'],
  pharmacy:['くすり 薬局','PHARMACY','#1f9a63','#ffffff','#d8f0e2'],
  cafe:['喫茶 こもれび','KOMOREBI COFFEE','#3a2a20','#f0dfc0','#a9743f'],
  gyudon:['牛丼 まるうし','GYUDON','#e8791a','#ffffff','#7a2413'],
  ramen:['らーめん 一番星','RAMEN','#b3241b','#ffe9b8','#1f1a18'],
  bento:['手づくり弁当','BENTO','#2f7d3a','#fffbe6','#f3c33c'],
  shop0:['本と文具','BOOKS','#27496d','#ffffff','#e4b04a'],
  shop1:['花屋 はなこよみ','FLOWERS','#f3efe4','#3f6b46','#d9748c'],
  shop2:['くらしの雑貨','GENERAL STORE','#7c4f6e','#ffffff','#f0c9a0'],
  post:['〒 郵便局','POST OFFICE','#c9211e','#ffffff','#ffffff'],
  bank:['まちの銀行','CITY BANK','#1d3f6e','#ffffff','#c9a44c'],
  apartment:['コーポ みなみ','MINAMI HEIGHTS','#4a4038','#efe6d6','#b89a6a'],
  hotel:['ホテル メサ','HOTEL MESA','#2b2622','#f1d9a0','#b98f45'],
  office:['中央ビル','CHUO BLDG.','#3c444c','#ffffff','#8fa6b8'],
  tower:['メサタワー','MESA TOWER','#20303f','#ffffff','#58a6c8'],
  supermarket:['スーパー みどりや','MIDORIYA SUPER','#2f9148','#ffffff','#f6d13b'],
  temple:['八幡神社','SHRINE','#2a211b','#e4c069','#8c6a2c'],
  school:['まちの学び舎','ACADEMY','#5b4632','#fff4dc','#d3a24d'],
  station:['中央駅','CHUO STATION','#1b4f9c','#ffffff','#7fc4ea'],
  library:['市立図書館','CITY LIBRARY','#4b3d63','#ffffff','#c8b6e0'],
  hospital:['総合病院','GENERAL HOSPITAL','#f4f7f8','#1c6fa8','#38a3a0'],
  cityhall:['市役所','CITY HALL','#555a5e','#ffffff','#cfd4d6'],
  museum:['市立博物館','CITY MUSEUM','#6f6247','#fff7e2','#cdb988'],
  stadium:['市民競技場','STADIUM','#1f7a5c','#ffffff','#f1c94b'],
  mall:['メサモール','MESA MALL','#d0355a','#ffffff','#ffd0dc'],
  police:['警察署','POLICE','#22406b','#ffffff','#d9b34c'],
  elementary:['市立小学校','ELEMENTARY','#a86a24','#ffffff','#f7dfa8'],
  junior:['市立中学校','JUNIOR HIGH','#2f7258','#ffffff','#bfe0d0'],
  high:['市立高等学校','HIGH SCHOOL','#2c5a94','#ffffff','#bcd4ee'],
  university:['メサ大学','MESA UNIVERSITY','#5d3a7c','#ffffff','#d9c48c'],
  warehouse:['物流センター','LOGISTICS','#e9ecec','#2d4d72','#ee8a1d'],
};
const BLADE={
  kiosk:['たこ焼き','FOOD'], conbini:['24時間','OPEN 24H'], pharmacy:['くすり','DRUG'], cafe:['珈琲','COFFEE'],
  gyudon:['牛丼','GYUDON'], ramen:['らーめん','RAMEN'], bento:['お弁当','BENTO'], shop0:['本','BOOKS'], shop1:['花','FLOWER'],
  shop2:['雑貨','STORE'], bank:['銀行','BANK'], hotel:['ホテル','HOTEL'], supermarket:['大売出し','SALE'], mall:['メサモール','MALL'],
};

// ── 並べる ── 高い順に詰める。入りきらなければ止める (黙って欠けさせない)
const ITEMS={
  sfConbini:[486,234], sfShop:[360,234], sfFlower:[300,234], sfCafe:[324,225], sfRamen:[324,200], sfCounter:[300,150],
  autodoor:[172,216], lobby:[320,240], shutter:[256,240], doorWood:[84,190], doorSteel:[84,190],
  win0:[150,110], win1:[150,110], sweep0:[150,170], sweep1:[150,170], off0:[160,130], off1:[160,130],
  sch0:[240,130], sch1:[240,130], cw0:[240,240], cw1:[240,240], cw2:[240,240], tall0:[90,220], tall1:[90,220],
  clock:[128,128], cross:[100,100], noren:[320,70], vend:[84,160], heli:[160,160],
};
const RECT={};
(function layout(){
  const L=[];
  for(const k of WALLS) L.push(['m_'+k,WALL_PX+12,WALL_PX+12]);
  for(const k in ITEMS) L.push([k,...ITEMS[k]]);
  for(const k in SIGN)  L.push(['s_'+k,336,56]);
  for(const k in BLADE) L.push(['b_'+k,72,252]);
  L.sort((a,b)=>b[2]-a[2]||b[1]-a[1]);
  // 今までに置いた物の上端 (2px 刻みの地平線) を持ち、いちばん低く置ける所へ左から詰める
  const Q=2, sky=new Array(TEX/Q).fill(0);
  for(const [k,w,h] of L){
    const n=Math.ceil((w+PAD*2)/Q); let bx=-1, by=Infinity;
    for(let x=0;x+n<=sky.length;x+=2){ let y=0; for(let i=x;i<x+n&&y<by;i++) if(sky[i]>y) y=sky[i]; if(y<by){ by=y; bx=x; } }
    if(by+h+PAD*2>TEX) throw new Error('アトラスに入りきらない: '+k);
    RECT[k]=[bx*Q+PAD,by+PAD,w,h]; sky.fill(by+h+PAD*2,bx,bx+n);
  }
  for(const k of WALLS){ const r=RECT['m_'+k]; RECT['m_'+k]=[r[0]+6,r[1]+6,WALL_PX,WALL_PX]; }   // 縁 6px は柄の続き
})();

const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');

function atlasSvg(night, opts){
  const ja=!opts||opts.ja!==false, font=(opts&&opts.font)||'M PLUS 1p, Hiragino Sans, Noto Sans CJK JP, sans-serif';
  const px=night?TEX/2:TEX, o=[];
  const r=(x,y,w,h,f,e)=>o.push(`<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${+w.toFixed(2)}" height="${+h.toFixed(2)}" fill="${f}" ${e||''}/>`);
  const clip=(x,y,w,h,fn)=>{ o.push(`<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`); fn(); o.push('</svg>'); };
  const text=(s,x,y,size,f,maxW,e)=>{
    const est=[...s].reduce((a,c)=>a+(c.charCodeAt(0)<256?0.60:1.0),0)*size, z=Math.min(1,maxW/est)*size;
    o.push(`<text x="${x}" y="${(y+z*0.36).toFixed(1)}" font-size="${z.toFixed(1)}" font-weight="bold" stroke="${f}" stroke-width="${(z*0.035).toFixed(2)}" text-anchor="middle" fill="${f}" font-family="${font}" ${e||''}>${esc(s)}</text>`);
  };
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${TEX} ${TEX}"><defs>
    <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="7"/>
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.5 0 0 0 -0.18"/></filter>
    <linearGradient id="glass" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#93adbb"/><stop offset="0.45" stop-color="#5f7886"/><stop offset="1" stop-color="#364852"/></linearGradient>
    <linearGradient id="cw" x1="0" y1="0" x2="0.2" y2="1"><stop offset="0" stop-color="#9dbccb"/><stop offset="0.6" stop-color="#64869a"/><stop offset="1" stop-color="#4a6a7c"/></linearGradient>
    <linearGradient id="room" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b98a4a"/><stop offset="1" stop-color="#8a5a26"/></linearGradient>
    <linearGradient id="desk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9b09c"/><stop offset="1" stop-color="#5e6458"/></linearGradient>
  </defs>`);
  r(0,0,TEX,TEX,night?'#000':'#b9b6ae');

  // ── 壁 ── 柄のくり返しは 4.8m を割り切る寸法だけを使う (つぎ目で柄が切れない)
  const M=WALL_PX/TILE_M;
  const mat=(k,base,fn,grain)=>{ if(night) return; const [x,y]=RECT['m_'+k], W=WALL_PX;
    clip(x-6,y-6,W+12,W+12,()=>{ r(0,0,W+12,W+12,base); o.push('<g transform="translate(6 6)">'); fn(W); o.push('</g>');
      r(0,0,W+12,W+12,'#000',`filter="url(#grain)" opacity="${grain}"`); }); };
  const rows=(p,fn)=>{ for(let i=-1;i*p*M<WALL_PX+p*M;i++) fn(i*p*M,((i%1e3)+1e3)%1e3,i); };
  mat('tile','#ece9e2',W=>{ rows(0.10,y=>r(-9,y,W+18,0.9,'#c3beb3')); rows(0.20,x=>r(x,-9,0.9,W+18,'#cbc6bb'));
    for(let i=0;i<150;i++) r(pick(5,i,24)*14,pick(6,i,48)*7,14,7,i%2?'#fffdf6':'#d3cec2','opacity="0.45"'); },0.25);
  mat('brick','#d9d3cb',W=>{ const h=0.08*M, w=0.24*M;
    for(let j=-1;j<=60;j++) for(let i=-1;i<=20;i++){ const t=pick(11,((j+60)%60)*20+((i+20)%20),5);
      r(i*w+(((j%2)+2)%2)*w/2+0.5,j*h+0.5,w-1,h-1,['#b9a79c','#c9b8ac','#a99689','#d3c4b8','#bfaea2'][t]); } },0.4);
  mat('concrete','#d9d8d3',W=>{ rows(1.2,x=>r(x-0.7,-9,1.4,W+18,'#a9a8a2')); rows(2.4,y=>r(-9,y-0.7,W+18,1.4,'#a09f99'));
    rows(1.2,x=>rows(1.2,y=>{ for(const d of [0.25,0.75]) o.push(`<circle cx="${x+d*1.2*M}" cy="${y+0.6*M}" r="1.3" fill="#8f8e88"/>`); })); },0.4);
  mat('panel','#e6e8e8',W=>{ rows(1.2,y=>{ r(-9,y-1,W+18,2,'#a7acae'); r(-9,y+1,W+18,1,'#fafbfb'); }); rows(2.4,x=>r(x-0.8,-9,1.6,W+18,'#b3b8ba')); },0.15);
  mat('siding','#ebe9e4',W=>rows(0.16,y=>{ r(-9,y-1.6,W+18,1.6,'#aca89f'); r(-9,y,W+18,1.2,'#f9f8f4'); }),0.3);
  mat('stucco','#e6e3dc',()=>{},0.5);
  mat('corrug','#dfe2e3',W=>rows(0.20,x=>{ r(x,-9,4,W+18,'#b4b9bb'); r(x+7,-9,3,W+18,'#f7f8f8'); }),0.15);
  mat('wood','#b99b7c',W=>rows(0.16,(x,k)=>{ r(x,-9,0.16*M,W+18,['#b2937a','#bfa184','#a78a70','#b99a7b'][pick(3,k%30,4)]); r(x,-9,1.2,W+18,'#6f5742'); }),0.55);
  mat('stone','#dcd8ce',W=>{ for(let j=-1;j<=8;j++) for(let i=-1;i<=4;i++){ const t=pick(17,((j+8)%8)*4+((i+4)%4),4);
      r(i*1.2*M+(((j%2)+2)%2)*0.6*M+0.8,j*0.6*M+0.8,1.2*M-1.6,0.6*M-1.6,['#e3dfd5','#d5d0c5','#dedacf','#cfcabe'][t]); }
      rows(0.6,y=>r(-9,y-0.8,W+18,1.6,'#a29c8f')); },0.5);
  mat('paver','#c9c6bf',W=>{ for(let j=-1;j<=16;j++) for(let i=-1;i<=16;i++){ const t=pick(23,((j+16)%16)*16+((i+16)%16),4);
      r(i*0.3*M+0.6,j*0.3*M+0.6,0.3*M-1.2,0.3*M-1.2,['#cdcac3','#c2bfb7','#d5d2cb','#bcb8b0'][t]); } },0.5);

  // ── 窓 ──
  const at=(k,fn)=>{ const [x,y,w,h]=RECT[k]; clip(x,y,w,h,()=>fn(w,h)); };
  const glint=(w,h,a)=>o.push(`<polygon points="0,${h*0.55} ${w*0.42},0 ${w*0.60},0 0,${h*0.86}" fill="#dcebf3" opacity="${a||0.24}"/>`);
  const frame=(w,h,f,c)=>{ r(0,0,w,f,c); r(0,h-f,w,f,c); r(0,0,f,h,c); r(w-f,0,f,h,c); };
  const win=(k,lit,n,kind)=>at(k,(w,h)=>{
    const f=6;
    if(night){ if(!lit) return;
      r(f,f,w-f*2,h-f*2,kind==='home'?'url(#room)':'url(#desk)',`opacity="${kind==='home'?1:0.85}"`);
      if(kind==='home') for(const x of [f,w-f-w*0.16]) r(x,f,w*0.16,h-f*2,'#6e4218');
      else for(let i=1;i<6;i++) r(f,f+i*7,w-f*2,1.5,'#2c3029');
    }else{
      r(0,0,w,h,'url(#glass)');
      if(kind==='home'){ r(0,0,w,h,'#f3f1ea',`opacity="${lit?0.34:0.16}"`);
        for(const s of [0,1]) for(let i=0;i<4;i++){ const cw=w*0.04; r(s?w-f-(i+1)*cw:f+i*cw,f,cw,h,i%2?'#d5cdbb':'#c3b9a4','opacity="0.85"'); } }
      else if(kind==='desk'){ const b=lit?0.30:0.62; for(let y=f;y<h*b;y+=4) r(f,y,w-f*2,2.6,'#e4e6e2','opacity="0.85"'); }   // ブラインド
      else { r(0,h*0.62,w,h*0.38,'#2a363c','opacity="0.35"'); r(w*0.04,0,w*0.07,h,'#efe6cf','opacity="0.75"'); r(w*0.89,0,w*0.07,h,'#efe6cf','opacity="0.75"'); }
      glint(w,h); frame(w,h,f,'#c4c8ca'); r(f,f,w-f*2,3,'#20282d','opacity="0.5"');
    }
    for(let i=1;i<n;i++) r(w*i/n-3,0,6,h,night?'#000':'#b9bdc0');
  });
  win('win0',1,2,'home'); win('win1',0,2,'home'); win('sweep0',1,2,'home'); win('sweep1',0,2,'home');
  win('off0',1,2,'desk'); win('off1',0,2,'desk'); win('sch0',1,4,'class'); win('sch1',0,4,'class');
  // カーテンウォール 1 階ぶん (3 スパン)。床の帯・天井の灯り・縦の方立
  for(const [k,on] of [['cw0',[1,1,0]],['cw1',[0,0,0]],['cw2',[0,1,1]]]) at(k,(w,h)=>{
    const s=w/3, sp=h*0.20;                                   // 上の 2 割は床と天井裏を隠す帯
    if(!night){ r(0,0,w,h,'url(#cw)'); r(0,0,w,sp,'#4f6472'); }
    for(let i=0;i<3;i++){
      if(night){ if(on[i]){ r(i*s+3,sp+2,s-6,h-sp-4,'url(#desk)'); r(i*s+8,sp+6,s-16,4,'#e8ecd8'); } }
      else{ if(on[i]) r(i*s,sp,s,h*0.30,'#e9ebe6','opacity="0.45"'); r(i*s,h*0.78,s,h*0.22,'#22323b','opacity="0.35"'); }
    }
    if(!night){ glint(w,h,0.14); for(let i=0;i<=3;i++) r(i*s-2.5,0,5,h,'#c3cace'); r(0,sp-2,w,4,'#c3cace'); r(0,0,w,3,'#aeb6ba'); }
  });
  for(const [k,lit] of [['tall0',1],['tall1',0]]) at(k,(w,h)=>{
    if(night){ if(lit){ r(5,5,w-10,h-10,'url(#room)'); for(let i=1;i<5;i++) r(0,h*i/5-2,w,4,'#000'); r(w/2-2,0,4,h,'#000'); } return; }
    r(0,0,w,h,'url(#glass)'); glint(w,h); frame(w,h,5,'#5a5148'); r(w/2-2,0,4,h,'#5a5148'); for(let i=1;i<5;i++) r(0,h*i/5-2,w,4,'#5a5148');
  });

  // ── 店先 ── ガラスの向こうの棚・灯り・人の気配。夜はそのまま光る
  const GOODS=['#c94f3d','#e0a63a','#4f8a5b','#4a78a8','#e8e2d2','#8d5a7a','#d98a5a','#6aa0a0'];
  const N=(c,n)=>night?n:c;                                    // 昼の色 / 夜の色
  const shelf=(x,y,w,h,seed,n)=>{ for(let i=0,p=x;p<x+w-3;i++){ const b=6+pick(seed,i,9), t=h*(0.55+pick(seed+1,i,9)/20);
      r(p,y+h-t,Math.min(b-1,x+w-p),t,GOODS[pick(seed+2,i,n||8)],night?'opacity="0.55"':''); p+=b; } r(x,y+h,w,2.5,N('#e9e7e1','#8a8878')); };
  at('sfConbini',(w,h)=>{
    r(0,0,w,h,N('#8fa09f','#7f8576')); r(0,0,w,h*0.13,N('#dfe5e2','#d8dccb'));
    for(let i=0;i<6;i++) r(w*(i+0.12)/6,h*0.05,w*0.12,5,N('#ffffff','#ffffff'));
    for(let j=0;j<4;j++) for(let i=0;i<4;i++) shelf(w*i/4+8,h*(0.17+j*0.17),w/4-16,h*0.14,i*10+j*3+1);
    r(0,h*0.86,w,h*0.14,N('#a9aaa2','#6b6d60'));
    if(!night){ r(0,0,w,h,'#6f8894','opacity="0.20"'); glint(w,h,0.20); }
    for(let i=0;i<=4;i++) r(Math.min(w-5,w*i/4-2.5*(i>0)),0,5,h,N('#dfe3e4','#000')); frame(w,h,5,N('#dfe3e4','#000'));
  });
  at('sfShop',(w,h)=>{
    r(0,0,w,h,N('#7d746a','#8a6f48')); r(0,0,w,h*0.12,N('#cfc6b8','#c9ad78'));
    for(let j=0;j<4;j++) for(let i=0;i<3;i++) shelf(w*i/3+7,h*(0.15+j*0.18),w/3-14,h*0.15,i*13+j*5+70);
    if(!night){ r(0,0,w,h,'#70828a','opacity="0.24"'); glint(w,h,0.22); }
    for(let i=1;i<3;i++) r(w*i/3-3,0,6,h,N('#4d4640','#000')); frame(w,h,7,N('#4d4640','#000'));
  });
  at('sfFlower',(w,h)=>{
    r(0,0,w,h,N('#65705f','#6f6a44')); r(0,0,w,h*0.12,N('#d9dccb','#c9b57c'));
    const F=['#d9627f','#f0b93f','#e9e4ee','#c0508e','#ef8a5a','#8a6bc0'];
    for(let i=0;i<150;i++){ const j=i%4, x=pick(31,i,100)/100*w, y=h*(0.34+j*0.17)-pick(32,i,20);
      o.push(`<circle cx="${x.toFixed(1)}" cy="${(y+7).toFixed(1)}" r="8" fill="${N('#3f6a3c','#2c3f1e')}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${4+pick(33,i,4)}" fill="${F[pick(34,i,6)]}" opacity="${night?0.6:1}"/>`); }
    if(!night) glint(w,h,0.16); r(w/2-3,0,6,h,N('#efece2','#000')); frame(w,h,7,N('#efece2','#000'));
  });
  at('sfCafe',(w,h)=>{
    r(0,0,w,h,N('#5a4433','#9a6a34')); r(0,h*0.62,w,h*0.38,N('#3d2d22','#5a3817'));
    for(let j=0;j<2;j++) shelf(w*0.55,h*(0.26+j*0.15),w*0.38,h*0.11,90+j,3);
    for(let i=0;i<4;i++){ const x=w*(0.13+i*0.245); r(x-0.8,0,1.6,h*0.20,'#1c1512');
      o.push(`<circle cx="${x}" cy="${h*0.24}" r="${night?15:9}" fill="${N('#ffe2a6','#ffd388')}" opacity="${night?0.95:1}"/>`); }
    for(let i=0;i<3;i++){ const x=w*(0.16+i*0.28); r(x-22,h*0.70,44,5,N('#a5764a','#c08a4c')); r(x-2,h*0.70,4,h*0.25,'#2a1f18');
      for(const d of [-34,26]) r(x+d,h*0.62,8,h*0.30,N('#6f4d33','#4b2f16')); }
    if(!night){ r(0,0,w,h,'#7c8a8c','opacity="0.14"'); glint(w,h,0.18); }
    for(let i=1;i<3;i++) r(w*i/3-4,0,8,h,N('#4a3323','#000')); r(0,h*0.16,w,5,N('#4a3323','#000')); frame(w,h,9,N('#4a3323','#000'));
  });
  at('sfRamen',(w,h)=>{                                       // 格子の引き戸 4 枚
    r(0,0,w,h,N('#d8c49c','#c08a42'));
    for(let i=0;i<4;i++){ const x=w*i/4; for(let j=1;j<7;j++) r(x+w/4*j/7-1.5,0,3,h*0.72,N('#5a3f2a','#000')); r(x,h*0.72,w/4,h*0.28,N('#6d4c33','#000')); r(x-3,0,6,h,N('#4a3322','#000')); }
    for(const y of [0.24,0.48,0.72]) r(0,h*y-2,w,4,N('#5a3f2a','#000')); frame(w,h,7,N('#4a3322','#000'));
  });
  at('sfCounter',(w,h)=>{                                     // 注文口。奥の厨房とカウンターの品
    r(0,0,w,h,N('#c9c3b4','#c2a468')); r(0,0,w,h*0.20,N('#8d8779','#6a5836'));
    for(let i=0;i<5;i++) r(w*(0.03+i*0.195),h*0.05,w*0.165,h*0.24,N('#fbf6e6','#fff0c4')),r(w*(0.045+i*0.195),h*0.08,w*0.075,h*0.17,GOODS[i%4],night?'opacity="0.7"':'');
    r(0,h*0.36,w,h*0.34,N('#a7a294','#84683a')); r(w*0.10,h*0.40,w*0.22,h*0.28,N('#7f8385','#4e4a3c')); r(w*0.62,h*0.44,w*0.26,h*0.22,N('#8d9092','#575240'));
    r(0,h*0.70,w,h*0.30,N('#7a5236','#5a3a1c')); shelf(8,h*0.56,w-16,h*0.15,140,3); frame(w,h,6,N('#5f5648','#000'));
  });
  at('autodoor',(w,h)=>{ r(0,0,w,h,N('#7f9095','#77796a')); r(0,0,w,h*0.10,N('#cdd4d3','#cfd2c0')); r(w*0.10,h*0.30,w*0.8,h*0.5,N('#5d6a6c','#55564a'));
    if(!night){ glint(w,h,0.28); } for(const y of [0.46]) r(8,h*y,w-16,7,N('#e88b2a','#7c4a18'),'opacity="0.8"');
    r(w/2-4,0,8,h,N('#d5dadb','#000')); frame(w,h,8,N('#d5dadb','#000')); r(0,0,w,14,N('#b9bfc1','#000')); });
  at('lobby',(w,h)=>{ r(0,0,w,h,N('#7f7a6e','#a8803f')); r(0,h*0.74,w,h*0.26,N('#a59d8c','#6b4d22')); r(w*0.30,h*0.48,w*0.40,h*0.28,N('#5d4936','#5a3c1a'));
    for(let i=0;i<6;i++) o.push(`<circle cx="${w*(i+0.5)/6}" cy="${h*0.10}" r="6" fill="#ffedc4"/>`);
    for(const x of [0.10,0.84]) r(w*x,h*0.44,w*0.06,h*0.34,N('#4c6a45','#2d3c1c'));
    if(!night){ r(0,0,w,h,'#7b929c','opacity="0.26"'); glint(w,h,0.24); }
    for(const x of [1,2,3]) r(w*x/4-3,0,6,h,N('#c9cdce','#000')); r(0,h*0.22,w,5,N('#c9cdce','#000')); frame(w,h,6,N('#c9cdce','#000')); });
  if(!night){
    at('shutter',(w,h)=>{ r(0,0,w,h,'#c4c8c9'); for(let y=0;y<h;y+=7){ r(0,y,w,1.6,'#8d9294'); r(0,y+1.6,w,1.4,'#e3e6e6'); } frame(w,h,6,'#8f9597'); });
    at('doorWood',(w,h)=>{ r(0,0,w,h,'#74523a'); for(let i=1;i<6;i++) r(w*i/6,0,1.4,h,'#4a3222'); r(w*0.80,h*0.42,5,h*0.18,'#d8d3c6'); frame(w,h,4,'#3b2a1e'); });
    at('doorSteel',(w,h)=>{ r(0,0,w,h,'#9aa3a6'); r(w*0.12,h*0.06,w*0.76,h*0.40,'#a8b1b4'); r(w*0.76,h*0.50,11,4,'#e2e4e4'); frame(w,h,4,'#6b7376'); });
    at('noren',(w,h)=>{ r(0,0,w,h,'#23314f'); for(let i=1;i<5;i++) r(w*i/5-1,h*0.2,2,h,'#d9d6cc'); r(0,0,w,4,'#8b6a45');
      const s=ja?['ら','ー','め','ん','!']:['R','A','M','E','N']; s.forEach((c,i)=>text(c,w*(i+0.5)/5,h*0.55,40,'#f4efe2',46)); });
  }
  at('clock',(w)=>{ const c=w/2; o.push(`<circle cx="${c}" cy="${c}" r="${c-3}" fill="${N('#f6f3ea','#b7ab86')}" stroke="${N('#3a3a3a','#000')}" stroke-width="6"/>`);
    for(let i=0;i<12;i++){ const a=i*Math.PI/6; o.push(`<line x1="${c+Math.sin(a)*46}" y1="${c-Math.cos(a)*46}" x2="${c+Math.sin(a)*54}" y2="${c-Math.cos(a)*54}" stroke="#222" stroke-width="4"/>`); }
    o.push(`<path d="M${c} ${c} L${c-20} ${c-24} M${c} ${c} L${c+30} ${c-34}" stroke="#222" stroke-width="6" stroke-linecap="round"/>`); });
  at('cross',(w)=>{ r(0,0,w,w,N('#ffffff','#5a6f78')); r(w*0.38,w*0.14,w*0.24,w*0.72,'#1f86b4'); r(w*0.14,w*0.38,w*0.72,w*0.24,'#1f86b4'); });
  at('vend',(w,h)=>{ r(0,0,w,h,N('#d9dee0','#4a4f52')); r(6,8,w-12,h*0.52,N('#f6f8f8','#d6dcd8'));
    for(let j=0;j<3;j++) for(let i=0;i<6;i++) r(10+i*11,14+j*26,8,19,GOODS[pick(41,j*6+i,8)]); r(12,h*0.80,w-24,h*0.10,'#2b3033'); });
  if(!night) at('heli',(w)=>{ r(0,0,w,w,'#8d9290'); o.push(`<circle cx="${w/2}" cy="${w/2}" r="${w*0.42}" fill="none" stroke="#f2f2ec" stroke-width="8"/>`); text('H',w/2,w/2,96,'#f2f2ec',90); });

  // ── 看板 ── 夜は内側から照らされた色 (地の色を少し落とす)
  const dim=night?'opacity="0.55"':'';
  for(const k in SIGN) at('s_'+k,(w,h)=>{ const [j,e,bg,fg,ac]=SIGN[k];
    r(0,0,w,h,bg,dim); 
    if(k==='conbini'){ r(0,0,w,7,'#12784f',dim); r(0,h-14,w,7,ac,dim); r(0,h-7,w,7,'#c8321f',dim); text(ja?j:e,w/2,h*0.46,28,fg,w*0.86); }
    else{ r(0,h-6,w,6,ac,dim); text(ja?j:e,w/2,h*0.45,36,fg,w*0.88); } });
  for(const k in BLADE) at('b_'+k,(w,h)=>{ const [,,bg,fg,ac]=SIGN[k], [j,e]=BLADE[k];
    r(0,0,w,h,bg,dim); r(0,0,w,8,ac,dim); r(0,h-8,w,8,ac,dim);
    if(ja){ const c=[...j], s=Math.min(56,(h-36)/c.length); c.forEach((q,i)=>{ const cy=h/2+(i-(c.length-1)/2)*s;
        if(q==='ー') text('ー',w/2,cy,s*0.9,fg,w,`transform="rotate(90 ${w/2} ${cy.toFixed(1)})"`); else text(q,w/2,cy,s*0.9,fg,w-12); }); }
    else text(e,w/2,h/2,46,fg,h-40,`transform="rotate(90 ${w/2} ${h/2})"`); });
  o.push('</svg>');
  return o.join('');
}
module.exports={TEX,TILE_M,RECT,SIGN,BLADE,atlasSvg};
