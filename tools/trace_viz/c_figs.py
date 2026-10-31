"""C (経路) の図: 俯瞰図に実際の経路 / A* の広がり GIF / 経路の検算。"""
import sys, json, random, math
from PIL import Image, ImageDraw
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import vc

T, OUT = sys.argv[1], sys.argv[2]
head, rows = vc.load(T)
G = head['grid']
paths = [o for o in rows if o['t'] == 'path']
pos = [o for o in rows if o['t'] == 'pos']
res = {}

# ── 1. 俯瞰図 + 実際に引かれた経路 ──
S = 24
im = vc.draw_map(head, S)
d = ImageDraw.Draw(im, 'RGBA')
pal = [(220, 50, 47), (38, 139, 210), (133, 153, 0), (211, 54, 130), (42, 161, 152), (203, 75, 22), (108, 113, 196), (181, 137, 0)]
seen = set(); shown = []
for o in paths:
    if o['i'] in seen or len(o['path']) < 12: continue
    seen.add(o['i']); shown.append(o)
    if len(shown) == 8: break
for n, o in enumerate(shown):
    col = pal[n % len(pal)]
    pts = [(c * S + S / 2 + (n - 4) * 1.5, r * S + S / 2 + (n - 4) * 1.5) for r, c in o['path']]
    d.line(pts, fill=col + (230,), width=4, joint='curve')
    sx, sy = pts[0]; ex, ey = pts[-1]
    d.ellipse([sx - 6, sy - 6, sx + 6, sy + 6], fill=col + (255,), outline=(255, 255, 255))
    d.rectangle([ex - 6, ey - 6, ex + 6, ey + 6], outline=col + (255,), width=3)
im.save(f'{OUT}/c_overview.png')

# ── 2. 検算: A* と Dijkstra / 記録された経路が最短か ──
cells = [(r, c) for r in range(G) for c in range(G) if head['map'][r][c] in (vc.OTHER, vc.ROAD)]
rnd = random.Random(7)
same = 0; n = 0; opA = opD = 0; detour = []; onroad = []
for _ in range(400):
    s, g = rnd.choice(cells), rnd.choice(cells)
    if s == g: continue
    pa, ca, oa = vc.plan(head, s, g, True)
    pd, cd, od = vc.plan(head, s, g, False)
    if pa is None and pd is None: continue
    n += 1; same += (ca == cd); opA += oa; opD += od
    detour.append((len(pa) - 1) / max(1, abs(s[0] - g[0]) + abs(s[1] - g[1])))
    onroad.append(sum(head['map'][r][c] == vc.ROAD for r, c in pa[1:]) / max(1, len(pa) - 1))
res['pairs'] = n; res['astar_eq_dijkstra'] = same
res['opened_astar'] = round(opA / n, 1); res['opened_dijkstra'] = round(opD / n, 1)
res['detour_mean'] = round(sum(detour) / n, 3); res['onroad_mean'] = round(sum(onroad) / n, 3)
# 記録された (server.js が実際に引いた) 経路
ok = tot = 0; srv_onroad = []
for o in paths:
    p = [tuple(x) for x in o['path']]
    if len(p) < 2: continue
    _, best, _ = vc.plan(head, p[0], p[-1], True)
    tot += 1; ok += (abs(vc.path_cost(head, p) - best) < 1e-9)
    srv_onroad.append(sum(head['map'][r][c] == vc.ROAD for r, c in p[1:-1]) / max(1, len(p) - 2))
res['server_paths'] = tot; res['server_optimal'] = ok
res['server_onroad'] = round(sum(srv_onroad) / max(1, len(srv_onroad)), 3)
res['server_len_mean'] = round(sum(len(o['path']) for o in paths) / max(1, len(paths)), 1)

# ── 3. A* の広がり GIF: Dijkstra と並べ、その後に住民が経路をたどる様子 ──
def turns(p):
    return sum(1 for a, b, c in zip(p, p[1:], p[2:]) if (b[0] - a[0], b[1] - a[1]) != (c[0] - b[0], c[1] - b[1]))
def inner(p):
    return all(2 <= r < G - 2 and 2 <= c < G - 2 for r, c in p)
ntrack = lambda o: sum(1 for q in pos if q['k'] >= o['k'] and any(row[0] == o['i'] and not row[4] for row in q['a']))
cand = [o for o in paths if 16 <= len(o['path']) <= 30 and turns(o['path']) >= 2 and inner(o['path'])]
cand.sort(key=lambda o: -min(ntrack(o), 300))
o = cand[0]
P = [tuple(x) for x in o['path']]; s, g = P[0], P[-1]
trA, trD = [], []
vc.plan(head, s, g, True, trA); vc.plan(head, s, g, False, trD)
res['gif_case'] = dict(turns=turns(P), len=len(P), openedA=len(trA), openedD=len(trD))
pad = 3
r0 = max(0, min(r for r, _ in P) - pad); r1 = min(G, max(r for r, _ in P) + pad + 1)
c0 = max(0, min(c for _, c in P) - pad); c1 = min(G, max(c for _, c in P) + pad + 1)
# Dijkstra は全方向に広がるので、広がった範囲まで見せる
r0 = min(r0, min(r for r, _ in trD)); r1 = max(r1, max(r for r, _ in trD) + 1)
c0 = min(c0, min(c for _, c in trD)); c1 = max(c1, max(c for _, c in trD) + 1)
crop = (r0, c0, r1, c1)
SZ = 22
base = vc.draw_map(head, SZ, crop=crop)
W, H = base.size
F = vc.font(15, True); f2 = vc.font(13)
def panel(tr, k, title, final):
    im = base.copy(); d = ImageDraw.Draw(im, 'RGBA')
    for (r, c) in tr[:k]:
        x, y = (c - c0) * SZ, (r - r0) * SZ
        d.rectangle([x + 2, y + 2, x + SZ - 3, y + SZ - 3], fill=(255, 196, 0, 120))
    if final:
        pts = [((c - c0) * SZ + SZ / 2, (r - r0) * SZ + SZ / 2) for r, c in P]
        d.line(pts, fill=(200, 30, 30, 255), width=4)
    for (r, c), col in ((s, (30, 120, 220)), (g, (200, 30, 30))):
        x, y = (c - c0) * SZ + SZ / 2, (r - r0) * SZ + SZ / 2
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=col + (255,), outline=(255, 255, 255), width=2)
    out = Image.new('RGB', (W, H + 44), (250, 250, 248)); out.paste(im, (0, 44))
    dd = ImageDraw.Draw(out)
    dd.text((8, 4), title, fill=(30, 30, 30), font=F)
    dd.text((8, 24), f'開いたセル {min(k, len(tr))}', fill=(90, 90, 90), font=f2)
    return out
frames = []
steps = max(len(trD), len(trA))
for k in list(range(0, steps + 1, max(1, steps // 45))) + [steps] * 8:
    a = panel(trD, k, 'Dijkstra (見積りなし)', k >= len(trD))
    b = panel(trA, k, 'A* (残りの見積りあり)', k >= len(trA))
    fr = Image.new('RGB', (W * 2 + 12, a.size[1]), (250, 250, 248)); fr.paste(a, (0, 0)); fr.paste(b, (W + 12, 0))
    frames.append(fr)
frames[0].save(f'{OUT}/c_astar.gif', save_all=True, append_images=frames[1:], duration=90, loop=0, optimize=True)

# ── 4. 経路をたどる住民と先読み点 (にんじん) ──
ag = o['i']; k0 = o['k']
track = [(p['k'], row) for p in pos if p['k'] >= k0 for row in p['a'] if row[0] == ag]
track = [(k, r) for k, r in track if k - k0 < 900]
SZ2 = 40
crop = (max(0, min(r for r, _ in P) - 2), max(0, min(c for _, c in P) - 2), min(G, max(r for r, _ in P) + 3), min(G, max(c for _, c in P) + 3))
r0, c0 = crop[0], crop[1]
base2 = vc.draw_map(head, SZ2, crop=crop)
frames = []; trail = []
for k, row in track[::3]:
    _, x, y, th, ind, act, spd, gx, gy = row
    if ind: break
    trail.append(vc.to_px(x, y, SZ2, crop))
    im = base2.copy(); d = ImageDraw.Draw(im, 'RGBA')
    for r, c in P:
        cx, cy = (c - c0) * SZ2 + SZ2 / 2, (r - r0) * SZ2 + SZ2 / 2
        d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=(200, 30, 30, 200))
    if len(trail) > 1: d.line(trail, fill=(30, 120, 220, 200), width=3)
    px, py = trail[-1]
    if gx is not None:
        qx, qy = vc.to_px(gx, gy, SZ2, crop)
        d.line([(px, py), (qx, qy)], fill=(240, 140, 0, 255), width=2)
        d.ellipse([qx - 7, qy - 7, qx + 7, qy + 7], fill=(255, 160, 0, 255), outline=(120, 60, 0), width=2)
    d.ellipse([px - 8, py - 8, px + 8, py + 8], fill=(30, 120, 220, 255), outline=(255, 255, 255), width=2)
    hx, hy = px + 14 * math.sin(th), py + 14 * math.cos(th)
    d.line([(px, py), (hx, hy)], fill=(20, 40, 90, 255), width=3)
    frames.append(im)
frames += [frames[-1]] * 10
frames[0].save(f'{OUT}/c_follow.gif', save_all=True, append_images=frames[1:], duration=70, loop=0, optimize=True)
res['follow_frames'] = len(frames)
json.dump(res, open(f'{OUT}/c_stats.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(res, ensure_ascii=False))
