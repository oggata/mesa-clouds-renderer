"""共通: トレース (src/trace.js) の読み込みと、俯瞰図の下絵。"""
import json, heapq, math
from PIL import Image, ImageDraw, ImageFont

FONT = '/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc'
FONT_B = '/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc'
def font(sz, bold=False):
    try: return ImageFont.truetype(FONT_B if bold else FONT, sz)
    except Exception: return ImageFont.truetype(FONT, sz)

OTHER, ROAD, BUILDING, TREE, VOID = 0, 1, 2, 3, 4
CAT = dict(kiosk='eat', conbini='shop', pharmacy='shop', cafe='eat', gyudon='eat', ramen='eat', bento='eat', shop='shop',
           house='home', post='civic', bank='civic', apartment='home', hotel='tour', office='work', tower='work',
           supermarket='shop', temple='tour', school='learn', station='transit', library='learn', hospital='health',
           cityhall='civic', museum='tour', stadium='leisure', mall='shop', park='leisure', ground='leisure',
           police='civic', elementary='learn', junior='learn', high='learn', university='learn', warehouse='work')
CAT_RGB = dict(eat=(214, 112, 76), shop=(222, 170, 70), home=(150, 132, 120), civic=(96, 128, 176), tour=(160, 110, 170),
               work=(110, 116, 128), learn=(90, 150, 150), transit=(120, 120, 160), health=(200, 90, 110),
               leisure=(110, 170, 90))
CAT_JA = dict(eat='飲食', shop='買い物', home='住まい', civic='役所・銀行', tour='観光', work='仕事場', learn='学校・図書館',
              transit='駅', health='病院', leisure='公園・運動')
RC_RGB = {0: (236, 230, 214), 1: (196, 196, 200), 2: (168, 168, 176)}   # 歩行者路 / 一通 / 二車線
GROUND = (222, 226, 206); TREE_RGB = (86, 138, 82); VOID_RGB = (40, 44, 48)


def load(path):
    head, rows = None, []
    with open(path) as f:
        for ln in f:
            o = json.loads(ln)
            if o['t'] == 'map': head = o
            else: rows.append(o)
    return head, rows


def bldg_owner(head):
    """セル → (struct index)。footprint ぶん塗る。"""
    own = {}
    for k, (r, c, fp, ti) in enumerate(head['structs']):
        for dr in range(fp):
            for dc in range(fp):
                own[(r + dr, c + dc)] = k
    return own


def draw_map(head, S, label=True, crop=None):
    """S px / セル。行 r が縦 (下向き)、列 c が横。住民の (x, y) = (行, 列)。"""
    G = head['grid']; M = head['map']; rc = head['roadClass']
    r0, c0, r1, c1 = crop or (0, 0, G, G)
    im = Image.new('RGB', ((c1 - c0) * S, (r1 - r0) * S), GROUND)
    d = ImageDraw.Draw(im)
    own = bldg_owner(head)
    for r in range(r0, r1):
        for c in range(c0, c1):
            v = M[r][c]; x, y = (c - c0) * S, (r - r0) * S
            if v == ROAD: col = RC_RGB.get(rc[r * G + c] if rc else 2, (190, 190, 190))
            elif v == TREE: col = TREE_RGB
            elif v == VOID: col = VOID_RGB
            elif v == BUILDING:
                k = own.get((r, c))
                col = CAT_RGB.get(CAT.get(head['types'][head['structs'][k][3]], ''), (140, 140, 140)) if k is not None else (150, 150, 150)
            else: col = GROUND
            d.rectangle([x, y, x + S - 1, y + S - 1], fill=col)
    # 建物の輪郭と頭文字
    if label:
        f = font(max(9, S // 2))
        for k, (r, c, fp, ti) in enumerate(head['structs']):
            if not (r0 <= r < r1 and c0 <= c < c1): continue
            x, y = (c - c0) * S, (r - r0) * S
            d.rectangle([x, y, x + fp * S - 1, y + fp * S - 1], outline=(60, 60, 60))
    return im


def to_px(x, y, S, crop=None):
    r0, c0 = (crop[0], crop[1]) if crop else (0, 0)
    return ((y - c0) * S, (x - r0) * S)


# ── A* / Dijkstra (server.js _planPath と同じコスト) ──
def passable(head, r, c, gr, gc):
    G = head['grid']; M = head['map']
    if not (0 <= r < G and 0 <= c < G): return False
    v = M[r][c]
    return v in (OTHER, ROAD) or (r == gr and c == gc)


def step_cost(head, r, c):
    v = head['map'][r][c]
    return head['costRoad'] if v == ROAD else (head['costOffroad'] if head['solidBuildings'] else head['costBldg'])


def plan(head, s, g, astar=True, trace=None):
    """trace に開いた順のセルを入れる。戻り値 (path, cost, 開いた数)"""
    sr, sc = s; gr, gc = g
    if not passable(head, sr, sc, gr, gc) or not passable(head, gr, gc, gr, gc): return None, math.inf, 0
    dist = {s: 0}; prev = {}; done = set()
    h = (lambda r, c: abs(r - gr) + abs(c - gc)) if astar else (lambda r, c: 0)
    pq = [(h(sr, sc), 0, s)]; cnt = 0; opened = 0
    while pq:
        _, _, u = heapq.heappop(pq)
        if u in done: continue
        if u == g: break
        done.add(u); opened += 1
        if trace is not None: trace.append(u)
        r, c = u
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nr, nc = r + dr, c + dc
            if not passable(head, nr, nc, gr, gc) or (nr, nc) in done: continue
            nd = dist[u] + step_cost(head, nr, nc)
            if nd < dist.get((nr, nc), math.inf):
                dist[(nr, nc)] = nd; prev[(nr, nc)] = u; cnt += 1
                heapq.heappush(pq, (nd + h(nr, nc), cnt, (nr, nc)))
    if g not in dist: return None, math.inf, opened
    path = [g]
    while path[-1] != s: path.append(prev[path[-1]])
    return path[::-1], dist[g], opened


def path_cost(head, path):
    return sum(step_cost(head, r, c) for r, c in path[1:])


def clock(rows):
    """trace の行 (時刻順) に、起動からの通しの時刻 T (日、0 時起点) を付ける。
    ★ d (街の日) は 0 時ではなく朝 (5 時ごろ) に繰り上がるので、d + h/24 で並べると
      深夜の行が 1 日前に置かれる。h が 12 時間以上戻ったら日をまたいだとみなして数える"""
    wraps, last = 0, None
    for o in rows:
        if 'h' not in o: continue
        if last is not None and o['h'] < last - 12: wraps += 1
        last = o['h']; o['T'] = wraps + o['h'] / 24
    return rows

