"""D (歩く) の図: お手本と方策を並べた GIF / 目線と操作の GIF / 歩いた場所の濃淡 / 数字。"""
import sys, json, math, base64, re
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import vc

TE, TB, LE, LB, OUT = sys.argv[1:6]
hE, rE = vc.load(TE); hB, rB = vc.load(TB)
G = hE['grid']
res = {}

def walk_json(log):
    for ln in open(log, encoding='utf8', errors='replace'):
        if ln.startswith('[WalkEvalJSON] '): return json.loads(ln[15:])
    return None
res['expert'] = walk_json(LE); res['bc'] = walk_json(LB)

posE = [o for o in rE if o['t'] == 'pos']; posB = [o for o in rB if o['t'] == 'pos']

# ── 1. 並べた GIF (同じ種・同じ時刻。1 歩目から決定が分かれるので、人の位置は少しずつずれていく) ──
S = 16
baseE = vc.draw_map(hE, S, label=False); baseB = vc.draw_map(hB, S, label=False)
W, H = baseE.size
F = vc.font(15, True); f2 = vc.font(12)
pal = [tuple(int(v) for v in np.array([math.sin(i * 2.4) * 90 + 130, math.sin(i * 1.7 + 2) * 90 + 120, math.sin(i * 1.3 + 4) * 90 + 140]).clip(20, 235)) for i in range(80)]
def draw_people(im, rows, trails):
    d = ImageDraw.Draw(im, 'RGBA')
    for row in rows:
        i, x, y, th, ind = row[:5]
        if ind: trails.pop(i, None); continue
        p = vc.to_px(x, y, S); tr = trails.setdefault(i, []); tr.append(p); del tr[:-14]
        if len(tr) > 1: d.line(tr, fill=pal[i] + (150,), width=2)
        d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], fill=pal[i] + (255,), outline=(30, 30, 30))
        d.line([p, (p[0] + 8 * math.sin(th), p[1] + 8 * math.cos(th))], fill=(30, 30, 30, 255), width=2)
n = min(len(posE), len(posB)); idx = list(range(0, n, max(1, n // 220)))
frames = []; tE = {}; tB = {}
for j in idx:
    a = baseE.copy(); b = baseB.copy()
    draw_people(a, posE[j]['a'], tE); draw_people(b, posB[j]['a'], tB)
    fr = Image.new('RGB', (W * 2 + 14, H + 40), (250, 250, 248))
    fr.paste(a, (0, 40)); fr.paste(b, (W + 14, 40))
    d = ImageDraw.Draw(fr)
    h = posE[j]['h']; hh = int(h); mm = int((h - hh) * 60)
    d.text((6, 4), 'お手本 (手書きの歩き方)', fill=(30, 30, 30), font=F)
    d.text((W + 20, 4), '学習した方策 (MOVE_MODE=bc)', fill=(30, 30, 30), font=F)
    d.text((W * 2 - 40, 22), f'{hh}:{mm:02d}', fill=(90, 90, 90), font=f2)
    frames.append(fr)
frames[0].save(f'{OUT}/d_side.gif', save_all=True, append_images=frames[1:], duration=80, loop=0, optimize=True)
res['side_frames'] = len(frames)

# ── 2. 目線と操作 (学習した方策) ──
fp = [o for o in rB if o['t'] == 'fpv']
ACT = {0: 'まっすぐ', 1: '左へ', 2: '右へ', -1: '—'}
Z = 4; L = 64 * Z; LOC = 9; SL = 28
mapB = vc.draw_map(hB, SL, label=False)
frames = []
for o in fp[::2]:
    img = np.frombuffer(base64.b64decode(o['img']), dtype=np.uint8).reshape(64, 64, 3)
    eye = Image.fromarray(img).resize((L, L), Image.NEAREST)
    # まわりの俯瞰 (住民を中心に 9x9 セル)
    x, y = o['x'], o['y']
    cx, cy = y * SL, x * SL
    loc = mapB.crop((int(cx - LOC / 2 * SL), int(cy - LOC / 2 * SL), int(cx + LOC / 2 * SL), int(cy + LOC / 2 * SL))).resize((L, L))
    d = ImageDraw.Draw(loc, 'RGBA'); k = L / (LOC * SL); m = L / 2
    if o['gx'] is not None:
        gx, gy = (o['gy'] - y) * SL * k + m, (o['gx'] - x) * SL * k + m
        d.line([(m, m), (gx, gy)], fill=(240, 140, 0, 255), width=2)
        d.ellipse([gx - 6, gy - 6, gx + 6, gy + 6], fill=(255, 160, 0, 255))
    th = o['th']; fov = math.radians(60)
    for s in (-1, 1):
        d.line([(m, m), (m + 120 * math.sin(th + s * fov / 2), m + 120 * math.cos(th + s * fov / 2))], fill=(30, 120, 220, 140), width=1)
    d.ellipse([m - 7, m - 7, m + 7, m + 7], fill=(30, 120, 220, 255), outline=(255, 255, 255), width=2)
    fr = Image.new('RGB', (L * 2 + 12, L + 64), (250, 250, 248))
    fr.paste(eye, (0, 0)); fr.paste(loc, (L + 12, 0))
    dd = ImageDraw.Draw(fr)
    tn = o.get('turn')
    lab = ACT.get(o['act'], '?') + (f'  (曲がる量 {tn:.1f} 倍)' if o['act'] in (1, 2) and tn is not None else '')
    dd.text((4, L + 6), f'方策の出力: {lab}', fill=(30, 30, 30), font=F)
    sp = max(0, o['spd'])
    dd.text((4, L + 30), '速さ', fill=(90, 90, 90), font=f2)
    dd.rectangle([40, L + 32, 40 + 200, L + 44], outline=(160, 160, 160))
    dd.rectangle([40, L + 32, 40 + int(200 * sp), L + 44], fill=(30, 120, 220))
    dd.text((L + 16, L + 6), '目線 64×64 (左) と、そのときの位置 (右)', fill=(90, 90, 90), font=f2)
    dd.text((L + 16, L + 26), '橙 = 先読み点 (C から渡る行き先)', fill=(90, 90, 90), font=f2)
    frames.append(fr)
if frames:
    frames[0].save(f'{OUT}/d_fpv.gif', save_all=True, append_images=frames[1:], duration=110, loop=0, optimize=True)
res['fpv_frames'] = len(frames)
res['fpv_actions'] = {ACT[k]: sum(1 for o in fp if o['act'] == k) for k in (0, 1, 2)}

# ── 3. 歩いた場所の濃淡 ──
def heat(pos, head):
    Hm = np.zeros((G * 4, G * 4))
    for o in pos:
        for row in o['a']:
            if row[4]: continue
            Hm[min(G * 4 - 1, int(row[1] * 4)), min(G * 4 - 1, int(row[2] * 4))] += 1
    return Hm
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
plt.rcParams['font.family'] = ['Hiragino Sans', 'Hiragino Kaku Gothic Pro']
fig, ax = plt.subplots(1, 2, figsize=(11, 5.4))
for a, pos, head, t in ((ax[0], posE, hE, 'お手本'), (ax[1], posB, hB, '学習した方策')):
    a.imshow(np.asarray(vc.draw_map(head, 4, label=False)), extent=(0, G, G, 0))
    Hm = heat(pos, head); Hm = np.ma.masked_where(Hm == 0, np.log1p(Hm))
    a.imshow(Hm, extent=(0, G, G, 0), cmap='magma_r', alpha=0.75)
    a.set_title(t); a.set_xticks([]); a.set_yticks([])
fig.suptitle('どこを歩いたか (7:00〜10:00、60 人の位置の濃さ。濃いほど多く通った)')
fig.tight_layout(); fig.savefig(f'{OUT}/d_heat.png', dpi=110); plt.close(fig)

# ── 4. 壁への踏み出しの場所 (学習した方策、2 日ぶん全員) ──
vio = [o for o in rB if o['t'] == 'viol']
res['viol_traced'] = len(vio)
if vio:
    fig, ax = plt.subplots(figsize=(6.4, 6.4))
    ax.imshow(np.asarray(vc.draw_map(hB, 6, label=False)), extent=(0, G, G, 0))
    ax.scatter([o['y'] for o in vio], [o['x'] for o in vio], s=6, c='#c0392b', alpha=0.35, linewidths=0)
    ax.set_xticks([]); ax.set_yticks([])
    ax.set_title(f'壁への踏み出しが起きた場所 (学習した方策、2 日・100 人、{len(vio):,} 回)', fontsize=10)
    fig.tight_layout(); fig.savefig(f'{OUT}/d_viol.png', dpi=110); plt.close(fig)
    # 建物の角か (踏み出した位置の 8 近傍に建物と道が両方あるか)
    def corner(o):
        r, c = int(o['x']), int(o['y']); M = hB['map']; nb = set()
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if 0 <= r + dr < G and 0 <= c + dc < G: nb.add(M[r + dr][c + dc])
        return vc.BUILDING in nb or vc.TREE in nb
    res['viol_near_wall'] = round(sum(map(corner, vio)) / len(vio), 3)

# 道の上を歩いた割合 (屋外の位置のうち ROAD セル)
def onroad(pos, head):
    n = r = 0
    for o in pos:
        for row in o['a']:
            if row[4]: continue
            n += 1; r += head['map'][int(row[1])][int(row[2])] == vc.ROAD
    return round(r / max(1, n), 3)
res['onroad'] = {'expert': onroad(posE, hE), 'bc': onroad(posB, hB)}
json.dump(res, open(f'{OUT}/d_stats.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps({k: res[k] for k in ('side_frames', 'fpv_frames', 'fpv_actions', 'onroad')}, ensure_ascii=False))
