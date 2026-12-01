// skeleton.js — 住民の骨格 (関節・骨・色) と歩行ポーズ。
//
// **server.js から切り出す理由は world.js / roads.js と同じ。**
// 同じ式が最低 2 か所から引かれる:
//   ・server.js  … ジオメトリを組み、頂点シェーダに焼き込む定数を出す
//   ・tools/preview-walk.js … 歩行サイクルを絵にして確かめる
// three と headless-gl が要る server.js はテスト環境で動かせないので、
// ポーズの式をここに置いておかないと「歩き方が正しいか」を確かめる手段が無い。
//
// ── 座標系 ──
//   x = 左右 (+ が左)   y = 前後 (+ が進行方向)   z = 高さ (+ が上)
// server.js の住民ジオメトリと同じ (鼻が +Y にあった向き)。
// 単位は**身長 H の比**。server.js が H = CELL*0.66 を掛ける。
//
// ── なぜボーンではなく頂点シェーダか ──
// three r132 に InstancedSkinnedMesh が無く、SkinnedMesh はインスタンシングと
// 排他になる。住民は全員同じ骨格で、違うのは位相と振幅だけなので、
// 頂点属性 aWalk=(位相,振幅) と aBone=(骨番号) を渡して
// シェーダ側で関節を回せば足りる。ドローコールは 2 本のまま。

'use strict';

// ── 関節 (rest pose)。z は足元からの高さ、身長 H に対する比 ────────────────
// 実際の人体の比率に合わせてある (膝 28% / 腰 53% / 肩 82% / 肘 62%)。
const J = {
  foot:     { x: 0.055, y: 0.075, z: 0.010 },   // つま先 (前に出ている)
  ankle:    { x: 0.055, y: 0.000, z: 0.045 },
  knee:     { x: 0.055, y: 0.000, z: 0.285 },
  hip:      { x: 0.055, y: 0.000, z: 0.530 },
  pelvis:   { x: 0.000, y: 0.000, z: 0.530 },
  chest:    { x: 0.000, y: 0.000, z: 0.700 },
  shoulder: { x: 0.105, y: 0.000, z: 0.818 },
  neck:     { x: 0.000, y: 0.000, z: 0.860 },
  head:     { x: 0.000, y: 0.000, z: 0.935 },
  elbow:    { x: 0.105, y: 0.000, z: 0.620 },
  wrist:    { x: 0.105, y: 0.000, z: 0.440 },
};
const HEAD_R = 0.072;      // 頭の半径 (H 比)
const BONE_R = 0.019;      // 骨の太さ
const JOINT_R = 0.030;     // 関節の玉

// ── 骨番号。シェーダの分岐と 1 対 1 で対応する ─────────────────────────────
const BONE = { TORSO:0, LTHIGH:1, LSHIN:2, RTHIGH:3, RSHIN:4,
               LUARM:5, LFARM:6, RUARM:7, RFARM:8 };

// ── 色 (添付の姿勢推定オーバーレイに寄せた) ────────────────────────────────
const COL = {
  head:  0xdd3fb0,   // 頭 … マゼンタ
  spine: 0x22d3e0,   // 背骨・首・肩 … シアン
  uarm:  0x22d3e0,
  farm:  0x46e8d4,
  hand:  0xdd3fb0,
  hips:  0xe8d022,   // 骨盤・腿 … 黄
  thigh: 0xe8d022,
  shin:  0xf0a020,   // 脛 … 橙
  foot:  0xdd3fb0,
  joint: 0xf2f2f2,   // 関節の玉
};

// ── 骨の一覧 ────────────────────────────────────────────────────────────────
// side: +1 = 左 (x をそのまま) / -1 = 右 (x を反転) / 0 = 中央
// 左右のある骨は side ごとに 2 本作る。
const BONES = [
  { a:'pelvis',   b:'chest',    r:BONE_R*1.15, col:'spine', bone:BONE.TORSO, side:0 },
  { a:'chest',    b:'neck',     r:BONE_R*1.05, col:'spine', bone:BONE.TORSO, side:0 },
  { a:'neck',     b:'head',     r:BONE_R*0.9,  col:'spine', bone:BONE.TORSO, side:0 },
  { a:'shoulder', b:'shoulder', r:BONE_R*0.9,  col:'spine', bone:BONE.TORSO, side:2 },  // 肩の横棒
  { a:'hip',      b:'hip',      r:BONE_R*0.95, col:'hips',  bone:BONE.TORSO, side:2 },  // 骨盤の横棒
  { a:'hip',      b:'knee',     r:BONE_R,      col:'thigh', bone:'THIGH', side:1 },
  { a:'knee',     b:'ankle',    r:BONE_R*0.9,  col:'shin',  bone:'SHIN',  side:1 },
  { a:'ankle',    b:'foot',     r:BONE_R*0.8,  col:'foot',  bone:'SHIN',  side:1 },
  { a:'shoulder', b:'elbow',    r:BONE_R*0.85, col:'uarm',  bone:'UARM',  side:1 },
  { a:'elbow',    b:'wrist',    r:BONE_R*0.75, col:'farm',  bone:'FARM',  side:1 },
];
// 関節の玉。骨の継ぎ目を隠して、姿勢推定の絵のように節が見えるようにする。
const JOINTS = [
  { j:'pelvis', r:JOINT_R*0.9, bone:BONE.TORSO, side:0 },
  { j:'chest',  r:JOINT_R*0.8, bone:BONE.TORSO, side:0 },
  { j:'shoulder', r:JOINT_R*0.85, bone:BONE.TORSO, side:1 },
  { j:'hip',    r:JOINT_R*0.85, bone:BONE.TORSO, side:1 },
  { j:'knee',   r:JOINT_R*0.8,  bone:'THIGH', side:1 },   // 腿と一緒に動く
  { j:'ankle',  r:JOINT_R*0.7,  bone:'SHIN',  side:1 },
  { j:'elbow',  r:JOINT_R*0.7,  bone:'UARM',  side:1 },
  { j:'wrist',  r:JOINT_R*0.6,  bone:'FARM',  side:1 },
];

// ── 服を着た人体 ────────────────────────────────────────────────────────────
// 骨格 (BONES/JOINTS) は **姿勢推定オーバーレイ風の見た目** 専用にそのまま残す。
// こちらは同じ関節 J・同じ骨番号 BONE の上に「人の形」を載せた別の型紙で、
// server.js が CHAR_STYLE で切り替える。リグは共通なので歩行の式は一切変わらない
// (= tools/check-walk-shader.js の検算もそのまま通る)。
//
// 部位ごとの色の決まり方。1頂点につき1つの区分を持たせ、頂点シェーダで解決する:
//   BAKED  … 型紙に焼き込んだ固定色 (靴)
//   TOP    … 上衣。住民ごとの色 = instanceColor (ペルソナ色。誰が誰か分かるように)
//   BOTTOM … 下衣。住民ごとの色 = aWear.rgb (PANTS から抽選)
//   SKIN   … 肌。aWear.w が指す SKIN_TONES
//   HAIR   … 髪。aWear.w が指す HAIR_TONES
// 5 以降は**住民ごとに出したり消したりする小物**。ジオメトリは全員が全部持っていて、
// シェーダが aLook を見て、付けていない人の分を 1 点に潰す (InstancedMesh のまま)。
//   CAP      … つば付きの帽子        BEANIE … ニット帽 (てっぺんに玉)
//   BAG      … リュック              SHOE   … 靴 (色は SHOE_COLS から)
//   HAIR_LONG … 背中に流れる長い髪   HAIR_BUN … 後ろのお団子
const PART = { BAKED:0, TOP:1, BOTTOM:2, SKIN:3, HAIR:4,
               CAP:5, BEANIE:6, BAG:7, SHOE:8, HAIR_LONG:9, HAIR_BUN:10 };
// 小物の組み合わせ。style = hat + 3*bag + 6*hair (シェーダもこの式でほどく)。
const LOOK = { HAT_NONE:0, HAT_CAP:1, HAT_BEANIE:2, HAIR_SHORT:0, HAIR_LONG:1, HAIR_BUN:2, HAIR_BALD:3 };
const lookStyle = (hat, bag, hair) => hat + 3*bag + 6*hair;

const SKIN_TONES = [0xecc39c, 0xd8a87e, 0xb8834f, 0x82502f];
const HAIR_TONES = [0x2a2320, 0x4a352a, 0x6b4a30, 0x8f8579];   // 黒 / 焦茶 / 茶 / 白髪
// ズボン/スカートの色。彩度を落として現実の街の色味に寄せる。上衣がペルソナ色
// (原色) なので、下まで派手にすると 1000 人が万華鏡になる。
const PANTS = [0x2b3242, 0x39404a, 0x23262b, 0x4a5468, 0x6b6152, 0x3d4a3f];
const SHOE_COL = 0x1e2026;
// 帽子 / リュック / 靴の色。**8 色まで** (シェーダの if 連鎖と aLook の詰め方がこの数を前提にしている)。
const HAT_COLS  = [0x2b3a67, 0xc0392b, 0xe8e2d0, 0x2e7d4f, 0xf2b134, 0x1d1f24, 0x7a4a8c, 0x5a7d9a];
const BAG_COLS  = [0x1d1f24, 0x2b3a67, 0xb03a2e, 0x4f6b3a, 0xd9a441, 0x6d4c3d, 0x3a8fb7, 0x8e8e8e];
const SHOE_COLS = [0x1e2026, 0xeeeeea, 0x6b4a30, 0x2b3a67, 0xc0392b, 0x8a8f96, 0x2e7d4f, 0xe8b04a];

// 体のパーツ。単位は骨格と同じ「身長 H の比」。
//   cone … 上下に伸びるテーパー付き円柱 (a→b, 半径 r1→r2)。sy で前後を潰す
//   ball … 楕円体 (半径 r に sx/sy/sz を掛ける)
//   cap  … 上半分だけの球 (髪)
//   box  … 直方体 (靴)
// rest pose では手足の骨はすべて鉛直なので、cone は「Y 軸で作って Z 向きに倒し、
// 中点へ運び、y だけ潰す」だけで済む (server.js 側の実装が簡単になる)。
function bodyParts() {
  const out = [];
  const cone = (a, b, r1, r2, part, bone, opt) =>
    out.push(Object.assign({ type:'cone', a, b, r1, r2, part, bone, sy:1, seg:8 }, opt||{}));
  const ball = (p, r, part, bone, opt) =>
    out.push(Object.assign({ type:'ball', p, r, part, bone, sx:1, sy:1, sz:1, seg:[8,6] }, opt||{}));

  // 胴。腰を細く胸を広く、前後を潰して板ではなく人の断面にする。
  cone({x:0,y:0,z:0.500}, {x:0,y:0,z:0.845}, 0.088, 0.108, PART.TOP, BONE.TORSO, {sy:0.60});
  // 腰まわり (下衣)。胴の裾に少し食い込ませて隙間を作らない。
  cone({x:0,y:0,z:0.450}, {x:0,y:0,z:0.548}, 0.082, 0.096, PART.BOTTOM, BONE.TORSO, {sy:0.66});
  // 首と頭と髪。**すべて TORSO** なので前傾と一緒に動く。
  cone({x:0,y:0,z:0.836}, {x:0,y:0,z:0.880}, 0.032, 0.030, PART.SKIN, BONE.TORSO, {sy:1, seg:6});
  ball({x:0,y:0,z:J.head.z}, HEAD_R, PART.SKIN, BONE.TORSO, {sy:0.92, sz:1.06});
  // 髪は頭より一回り大きい「上半分だけの球」の殻。
  //   theta は頭頂から何度ぶん覆うか。**半球 (PI*0.5) まで伸ばすと眉から下も
  //   隠れて顔が無くなる**ので、生え際が眉の上で止まるところまでに留める。
  //   さらに y を後ろへずらして、前髪側をもう少し上げる。
  out.push({ type:'cap', p:{x:0,y:-0.012,z:J.head.z+0.010}, r:HEAD_R*1.05,
             sx:1.0, sy:0.96, sz:1.02, theta:Math.PI*0.40, seg:[8,4],
             part:PART.HAIR, bone:BONE.TORSO });

  // ── 付けたり外したりする小物 (住民ごとに aLook で選ぶ) ──
  //   どれも TORSO に付けるので、前傾・首振りと一緒に動く。
  const hz=J.head.z;
  // つば付きの帽子: 髪より一回り大きい殻 + 前に張り出したつば
  out.push({ type:'cap', p:{x:0,y:-0.004,z:hz+0.014}, r:HEAD_R*1.13,
             sx:1.0, sy:1.0, sz:0.95, theta:Math.PI*0.44, seg:[8,4], part:PART.CAP, bone:BONE.TORSO });
  out.push({ type:'box', p:{x:0, y:0.078, z:hz+0.030}, w:0.118, d:0.070, h:0.010,
             part:PART.CAP, bone:BONE.TORSO });
  // ニット帽: 頭に深くかぶる殻 + てっぺんの玉
  out.push({ type:'cap', p:{x:0,y:-0.004,z:hz+0.006}, r:HEAD_R*1.14,
             sx:1.0, sy:1.0, sz:1.12, theta:Math.PI*0.46, seg:[8,4], part:PART.BEANIE, bone:BONE.TORSO });
  ball({x:0,y:-0.004,z:hz+0.092}, 0.026, PART.BEANIE, BONE.TORSO, {seg:[6,4]});
  // リュック: 背中 (-y) に箱 + 上のふた
  out.push({ type:'box', p:{x:0, y:-0.092, z:0.700}, w:0.150, d:0.070, h:0.210,
             part:PART.BAG, bone:BONE.TORSO });
  out.push({ type:'box', p:{x:0, y:-0.086, z:0.812}, w:0.140, d:0.074, h:0.030,
             part:PART.BAG, bone:BONE.TORSO });
  // 長い髪: 後頭部から肩の下まで流れる板。髪の色で塗る
  cone({x:0,y:-0.040,z:hz+0.020}, {x:0,y:-0.052,z:0.775}, 0.074, 0.070,
       PART.HAIR_LONG, BONE.TORSO, {sy:0.48, seg:8});
  // お団子: 後頭部の高いところに玉
  ball({x:0,y:-0.068,z:hz+0.040}, 0.036, PART.HAIR_BUN, BONE.TORSO, {seg:[6,5]});

  for (const s of [1, -1]) {
    const id = k => BONE[(s > 0 ? 'L' : 'R') + k];
    const X = v => v * s;
    // 脚。腿の付け根は股関節より少し上から始めて、回したときに穴が開かないようにする。
    cone({x:X(J.hip.x),y:0,z:0.548}, {x:X(J.knee.x),y:0,z:0.285}, 0.058, 0.046,
         PART.BOTTOM, id('THIGH'), {sy:0.94, seg:7});
    cone({x:X(J.knee.x),y:0,z:0.292}, {x:X(J.ankle.x),y:0,z:0.058}, 0.046, 0.036,
         PART.BOTTOM, id('SHIN'), {sy:0.94, seg:7});
    // 靴。足首から下、つま先 (J.foot.y) の方向へ伸ばす。脛と一緒に動く。
    out.push({ type:'box', p:{x:X(J.ankle.x), y:0.026, z:0.029},
               w:0.074, d:0.124, h:0.058, part:PART.SHOE, col:SHOE_COL, bone:id('SHIN') });
    // 腕。袖 (上腕) は上衣の色、前腕から先は肌。
    cone({x:X(J.shoulder.x),y:0,z:0.828}, {x:X(J.elbow.x),y:0,z:0.620}, 0.042, 0.034,
         PART.TOP, id('UARM'), {seg:6});
    cone({x:X(J.elbow.x),y:0,z:0.624}, {x:X(J.wrist.x),y:0,z:0.452}, 0.034, 0.028,
         PART.SKIN, id('FARM'), {seg:6});
    ball({x:X(J.wrist.x),y:0,z:0.430}, 0.036, PART.SKIN, id('FARM'), {sz:1.2, seg:[5,4]});
  }
  return out;
}

// ── 歩行のパラメータ ────────────────────────────────────────────────────────
// ── しぐさ (歩行以外の姿勢) ──────────────────────────────────────────────────
// 歩いていないときに載せる姿勢。歩行 (WALK) とは **振幅で混ぜる**:
// 歩き出すと amp が上がり、しぐさは自然に消える。
//   角度の符号は WALK と同じ (X軸まわり)。thigh は前に振ると負、
//   knee は曲げると正、shd は腕を前に上げると負。
//   yaw … 胴ごとの左右の首振り (Z軸)。head は TORSO と同じ骨なので胴で回す。
//   dz  … 体の上下 (身長 H 比)。座る/屈むで沈める。
//   osc … 1 のとき poseTime で揺らす (立ち話の手振り、ダンス、見回し)
const POSE = {
  none:   0,
  sit:    1,   // 座り込む
  talk:   2,   // 立ち話
  look:   3,   // 周りを見回す
  carry:  4,   // 何かを持つ
  phone:  5,   // 携帯をいじる
  sick:   6,   // 具合が悪そう
  crouch: 7,   // 腰を屈める
  dance:  8,   // 踊る
  wave:   9,   // 手を振る
  argue: 10,   // 言い争う (身を乗り出して両腕を振る)
};
// GLSL へそのまま流し込む係数。**ここを直せば見た目が変わる** (シェーダは自動生成)。
const POSE_DEF = {
  sit:    { thigh:-1.45, knee:1.65, shd:-0.25, elb:0.55, lean:0.12, dz:-0.215, yaw:0,    osc:0 },
  talk:   { thigh:0,     knee:0.05, shd:-0.35, elb:0.95, lean:0.05, dz:0,      yaw:0.10, osc:1 },
  look:   { thigh:0,     knee:0.03, shd:-0.05, elb:0.20, lean:0,    dz:0,      yaw:0.55, osc:1 },
  carry:  { thigh:0,     knee:0.03, shd:-0.45, elb:1.45, lean:0.06, dz:0,      yaw:0,    osc:0 },
  phone:  { thigh:0,     knee:0.03, shd:-0.15, elb:0.35, lean:0.10, dz:0,      yaw:0.06, osc:1 },
  sick:   { thigh:-0.10, knee:0.30, shd:0.10,  elb:0.30, lean:0.42, dz:-0.035, yaw:0.05, osc:1 },
  crouch: { thigh:-1.05, knee:1.55, shd:-0.55, elb:0.85, lean:0.50, dz:-0.130, yaw:0,    osc:0 },
  dance:  { thigh:0,     knee:0.22, shd:-1.05, elb:1.15, lean:0,    dz:0,      yaw:0.30, osc:1 },
  wave:   { thigh:0,     knee:0.03, shd:-0.25, elb:0.35, lean:0,    dz:0,      yaw:0.08, osc:1 },
  // server.js のシェーダ (WALK_ANGLES_GLSL) には値を直接書いてある。ここを変えたらそちらも
  argue:  { thigh:0,     knee:0.08, shd:-0.95, elb:1.25, lean:0.22, dz:0,      yaw:0.15, osc:1 },
};

const WALK = {
  thigh:      0.62,   // 腿の振れ角 (rad)
  kneeSwing:  1.15,   // 遊脚期の膝の曲げ
  kneeStance: 0.10,   // 立脚期の膝の緩み (棒足に見えないように)
  arm:        0.36,   // 腕の振れ角
  // 肘は**前に振ったときだけ深く曲がる**。常時屈曲を大きくすると、腕が後ろに
  // 振れている間も前腕が前を向いたままになり、上腕と「く」の字に折れて見える。
  elbowBase:  0.12,   // 後ろに振り切ったときの屈曲 (ほぼ伸びている)
  elbowSwing: 0.42,   // 前に振ったときの追加ぶん
  bob:        0.016,  // 上下動 (H 比)。1 周期に 2 回沈む
  lean:       0.13,   // 前傾 (rad)
};

/**
 * 片側ぶんの関節角。side: +1 = 左 / -1 = 右。
 * 右は位相を π ずらす (sin の奇関数性では膝のカーブがずれないため、位相自体を回す)。
 */
function limbAngles(phase, amp, side) {
  const p = phase + (side > 0 ? 0 : Math.PI);
  const cp = Math.max(0, Math.cos(p));
  // 腕は**同じ側の脚と逆位相**。腕を前に出すのは反対側の脚が前のとき。
  const pa = p + Math.PI;
  return {
    thigh: WALK.thigh * amp * Math.sin(p),
    // 膝は遊脚期 (つま先が離れて振り出すまで) にだけ深く曲がる。
    // cos(p) が正の区間 = 蹴り出し〜振り出し。立脚期は伸びたまま。
    knee: -amp * (WALK.kneeStance + WALK.kneeSwing * Math.pow(cp, 1.5)),
    sh: WALK.arm * amp * Math.sin(pa),
    el: amp * (WALK.elbowBase + WALK.elbowSwing * Math.max(0, Math.sin(pa))),
  };
}

// X 軸まわりの回転 (矢状面)。正の角で、支点より下の点が進行方向 (+y) へ出る。
function rotX(p, pz, a) {
  const s = Math.sin(a), c = Math.cos(a);
  const y = p.y, z = p.z - pz;
  return { x: p.x, y: y * c - z * s, z: pz + y * s + z * c };
}

/**
 * rest pose の 1 点を、歩行位相 phase・振幅 amp のときの位置へ動かす。
 * **シェーダはこれとまったく同じ順序で回す。** ここを直したらシェーダも直すこと
 * (定数はどちらも WALK / J から出しているので、式の形だけが二重になっている)。
 */
function poseVertex(p, boneId, phase, amp) {
  const isLeft = boneId === BONE.LTHIGH || boneId === BONE.LSHIN
              || boneId === BONE.LUARM || boneId === BONE.LFARM;
  const A = limbAngles(phase, amp, isLeft ? 1 : -1);
  let q = { x: p.x, y: p.y, z: p.z };
  switch (boneId) {
    case BONE.LSHIN: case BONE.RSHIN:
      q = rotX(q, J.knee.z, A.knee);
      q = rotX(q, J.hip.z, A.thigh);
      break;
    case BONE.LTHIGH: case BONE.RTHIGH:
      q = rotX(q, J.hip.z, A.thigh);
      break;
    case BONE.LFARM: case BONE.RFARM:
      q = rotX(q, J.elbow.z, A.el);
      q = rotX(q, J.shoulder.z, A.sh);
      q = rotX(q, J.pelvis.z, WALK.lean * amp);      // 上体の前傾
      break;
    case BONE.LUARM: case BONE.RUARM:
      q = rotX(q, J.shoulder.z, A.sh);
      q = rotX(q, J.pelvis.z, WALK.lean * amp);
      break;
    default:                                          // 胴・頭
      q = rotX(q, J.pelvis.z, WALK.lean * amp);
  }
  // 上下動。1 歩ごとに沈むので周期は歩行位相の 2 倍。
  q.z += WALK.bob * amp * Math.cos(2 * phase);
  return q;
}

/** 骨の一覧を「左右に展開した具体的な線分」にする。server.js とプレビューが共用。 */
function boneSegments() {
  const out = [];
  const pick = (name, sx) => ({ x: J[name].x * sx, y: J[name].y, z: J[name].z });
  for (const b of BONES) {
    if (b.side === 0) { out.push({ a: pick(b.a, 1), b: pick(b.b, 1), r: b.r, col: COL[b.col], bone: b.bone }); continue; }
    if (b.side === 2) { out.push({ a: pick(b.a, -1), b: pick(b.b, 1), r: b.r, col: COL[b.col], bone: b.bone }); continue; }
    for (const s of [1, -1]) {
      const id = BONE[(s > 0 ? 'L' : 'R') + b.bone];
      out.push({ a: pick(b.a, s), b: pick(b.b, s), r: b.r, col: COL[b.col], bone: id });
    }
  }
  return out;
}

/** 関節の玉の一覧。頭も球なのでここに混ぜる。 */
function jointSpheres() {
  const out = [{ p: { x: 0, y: 0, z: J.head.z }, r: HEAD_R, col: COL.head, bone: BONE.TORSO }];
  for (const s of JOINTS) {
    if (s.side === 0) { out.push({ p: { ...J[s.j] }, r: s.r, col: COL.joint, bone: s.bone }); continue; }
    for (const sg of [1, -1]) {
      const id = typeof s.bone === 'string' ? BONE[(sg > 0 ? 'L' : 'R') + s.bone] : s.bone;
      out.push({ p: { x: J[s.j].x * sg, y: J[s.j].y, z: J[s.j].z }, r: s.r, col: COL.joint, bone: id });
    }
  }
  return out;
}

module.exports = { POSE, POSE_DEF, J, BONE, COL, BONES, JOINTS, WALK, HEAD_R, BONE_R, JOINT_R,
                   PART, SKIN_TONES, HAIR_TONES, PANTS, SHOE_COL, bodyParts,
                   LOOK, lookStyle, HAT_COLS, BAG_COLS, SHOE_COLS,
                   limbAngles, rotX, poseVertex, boneSegments, jointSpheres };
