"""B (意思決定) を街全体で見る: 100 人の過ごし方の型 / 人の流れ / 選択の決め手 / ホテリングの比べ実験。

  python b_town.py <出力dir> <town_a.jsonl> [<town_b.jsonl> ...] --h <h_*.log と h_*.jsonl のあるdir>

town_*.jsonl は TRACE_FILE=… TRACE_N=100 で 3 日回したもの (dec に why = 選択の決め手が付く)。
h_*.log / h_*.jsonl は村から回したホテリングの 3 条件 (ctl / bonly / def) × 種。
"""
import sys, json, glob, os, re, math
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import vc
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
plt.rcParams['font.family'] = ['Hiragino Sans', 'Hiragino Kaku Gothic Pro']

argv = sys.argv[1:]
def opt(k):
    global argv
    if k not in argv: return None
    i = argv.index(k); v = argv[i + 1]; argv = argv[:i] + argv[i + 2:]; return v
hdir = opt('--h')
CTL = [p for p in (opt('--ctl') or '').split(',') if p]   # 同じ種で AGGLO_MAX=0 にした town (住民の評価に集積なし)
OUT, TOWNS = argv[0], argv[1:]
os.makedirs(OUT, exist_ok=True)
res = {}

GROUP = ['home', 'work', 'eat', 'shop', 'leisure', 'other', 'walk', 'none']
GJA = dict(home='家', work='職場・学校', eat='飲食', shop='買い物', leisure='公園・観光・運動', other='役所・病院・駅など', walk='屋外 (移動中)', none='記録なし')
GCOL = dict(home='#8c7f74', work='#5b6b8c', eat='#d6704c', shop='#deaa46', leisure='#6eaa5a', other='#9a7ab0', walk='#5fb6c4', none='#dddddd')
def group(kind, typ):
    if kind in ('home', 'shelter'): return 'home'
    if kind == 'work': return 'work'
    if kind == 'walk': return 'walk'
    if kind == 'place':
        c = vc.CAT.get(typ, '')
        return {'eat': 'eat', 'shop': 'shop', 'leisure': 'leisure', 'tour': 'leisure'}.get(c, 'other')
    return 'none'

def load_town(p):
    head = None; dec = []; who = {}; days = []; loc = []
    for ln in open(p, encoding='utf8', errors='replace'):
        try: o = json.loads(ln)
        except Exception: continue
        t = o['t']
        if t == 'map': head = o
        elif t == 'dec': dec.append(o)
        elif t == 'who': who[o['aid']] = o
        elif t == 'day': days.append(o)
        elif t == 'loc': loc.append(o)
    vc.clock(loc); vc.clock(dec)
    return head, dec, who, days, loc

towns = [load_town(p) for p in TOWNS]
head0, dec0, who0, days0, loc0 = towns[0]
DAYS = int(max(o['T'] for o in loc0))   # 通しの時刻で丸 1 日ある日数 (1 日目は朝から始まる)

# ── 1. 100 人の過ごし方 (2 日目) と型 ──
def lgroup(code):
    if code == 'H': return 'home'
    if code == 'W': return 'work'
    if code == 'O': return 'walk'
    return group('place', code[2:])
def segs(loc):
    """★ 実際に居た所 (loc、10 分ごと) で描く。dec の行き先 (lastVecKey) は「最後に選んだ行き先」で、
    寝に帰る・閉店で出るなど vec を通らない動きでは書き換わらない (深夜に 17 人が公園やコンビニに居るように見えた)"""
    ev = {}
    for o in loc:
        for a, code in o['a'].items(): ev.setdefault(a, []).append((o['T'], lgroup(code)))
    return {a: [(t, e[j + 1][0] if j + 1 < len(e) else DAYS, g) for j, (t, g) in enumerate(e)] for a, e in ev.items()}
def at(seg, t): return next((g for t0, t1, g in seg if t0 <= t < t1), 'none')
def profile(seg):
    """2〜3 日目の 1 時間ごとの群 (24 × 群の割合)"""
    M = np.zeros((24, len(GROUP)))
    for d in range(1, DAYS):
        for h in range(24):
            M[h, GROUP.index(at(seg, d + (h + 0.5) / 24))] += 1
    return M / max(1, DAYS - 1)

def kmeans(X, k, it=100, tries=20):
    """k-means++ を何度か初期化し直して、まとまりの一番良いものを採る (1 人だけの型ができにくい)"""
    best = None
    for sd in range(tries):
        rng = np.random.default_rng(sd)
        C = [X[rng.integers(len(X))]]
        for _ in range(1, k):
            d2 = np.min([((X - c) ** 2).sum(1) for c in C], 0)
            C.append(X[rng.choice(len(X), p=d2 / d2.sum())])
        C = np.array(C)
        for _ in range(it):
            lab = ((X[:, None] - C[None]) ** 2).sum(-1).argmin(1)
            C2 = np.array([X[lab == j].mean(0) if (lab == j).any() else C[j] for j in range(k)])
            if np.allclose(C, C2): break
            C = C2
        sse = ((X - C[lab]) ** 2).sum()
        if best is None or sse < best[0]: best = (sse, lab, C)
    return best[1], best[2]

# 特徴 = 時間帯 (朝 5-9 / 昼 9-17 / 夕 17-22 / 夜 22-5) × 居た所 の時間 (2〜3 日目の平均)。
#   1 時間刻み × 群のままだと 2 日ぶんでは揺れが大きく、1 人だけの型ができた
BANDS = [('朝', range(5, 9)), ('昼', range(9, 17)), ('夕方', range(17, 22)), ('夜', [22, 23, 0, 1, 2, 3, 4])]
FG = ['home', 'work', 'eat', 'shop', 'leisure', 'other', 'walk']
def feat(P):
    return np.array([P[list(hs), GROUP.index(g)].sum() for _, hs in BANDS for g in FG])
FNAME = [f'{b}に{GJA[g]}' for b, _ in BANDS for g in FG]

def cluster_name(c, mean):
    """型の名前は中身から機械的に付ける: 全員の平均より一番長く居る「時間帯 × 所」と、一番短いもの"""
    d = c - mean
    up = int(np.argmax(d)); dn = int(np.argmin(d))
    nick = {'夕方に職場・学校': '残業型', '昼に職場・学校': '定時の勤め人型', '昼に公園・観光・運動': '昼は公園型',
            '昼に飲食': '昼に出歩く型', '昼に買い物': '昼に出歩く型', '昼に屋外 (移動中)': '昼に出歩く型'}.get(FNAME[up], FNAME[up] + '型')
    return f'{nick} / {FNAME[up]}が長い (+{d[up]:.1f}h) / {FNAME[dn]}が短い ({d[dn]:.1f}h)'

seg0 = segs(loc0)
ids = [a for a in seg0 if len(seg0[a]) >= 4]
PR = {a: profile(seg0[a]) for a in ids}
X = np.array([feat(PR[a]) for a in ids])
K = 4
lab, C = kmeans(X, K)
Cp = {j: np.mean([PR[ids[i]] for i in range(len(ids)) if lab[i] == j], 0) for j in range(K)}
# 型の並びは「昼に職場に居る時間」の長い順
order = sorted(range(K), key=lambda j: -C[j][FNAME.index('昼に職場・学校')])
names = {j: cluster_name(C[j], X.mean(0)) for j in range(K)}
rows = sorted(range(len(ids)), key=lambda i: (order.index(lab[i]), -X[i][FNAME.index('昼に職場・学校')]))
fig, ax = plt.subplots(figsize=(12, 9))
for y, i in enumerate(rows):
    for t0, t1, g in seg0[ids[i]]:
        a0, a1 = max(t0, 1), min(t1, 2)
        if a1 > a0: ax.barh(y, (a1 - a0) * 24, left=(a0 - 1) * 24, height=1.0, color=GCOL[g], linewidth=0)
y = 0
for j in order:
    n = int((lab == j).sum())
    if not n: continue
    ax.axhline(y - 0.5, color='#222', lw=0.8)
    ax.text(24.3, y + n / 2, f'型 {order.index(j) + 1} ({n} 人)\n' + names[j].replace(' / ', '\n'), va='center', fontsize=8)
    y += n
ax.set_xlim(0, 24); ax.set_ylim(len(rows) - 0.5, -0.5); ax.set_xticks(range(0, 25, 3)); ax.set_yticks([])
ax.set_xlabel('2 日目の時刻'); ax.set_ylabel(f'住民 {len(rows)} 人 (型ごとに並べた)')
ax.legend(handles=[Patch(color=GCOL[g], label=GJA[g]) for g in GROUP[:-1]], ncol=7, loc='upper center', bbox_to_anchor=(0.5, -0.06), fontsize=8, frameon=False)
ax.set_title('100 人の 1 日 (1 行が 1 人。似た過ごし方の人を同じ型にまとめた)')
fig.tight_layout(rect=(0, 0, 0.86, 1)); fig.savefig(f'{OUT}/t_people.png', dpi=110); plt.close(fig)

# 型ごとの性格 (who の traits) と 1 日の形
TR = ['好奇心', '食いしん坊', '社交', '勤勉', '倹約', '起業心', '正直', '出不精']
fig, axs = plt.subplots(1, len(order), figsize=(3.0 * len(order), 3.4), sharey=True)
types = []
for ax, j in zip(axs, order):
    P = Cp[j]
    ax.stackplot(np.arange(24) + 0.5, P.T, colors=[GCOL[g] for g in GROUP], linewidth=0)
    ax.set_xlim(0, 24); ax.set_ylim(0, 1); ax.set_xticks([0, 6, 12, 18, 24]); ax.set_title(f'型 {order.index(j) + 1}: {int((lab == j).sum())} 人\n' + names[j].replace(' / ', '\n'), fontsize=8)
    mem = [ids[i] for i in range(len(ids)) if lab[i] == j]
    tr = np.array([who0[a]['traits'] for a in mem if a in who0]) if mem else np.zeros((0, 8))
    age = [who0[a]['age'] for a in mem if a in who0 and who0[a].get('age')]
    stu = sum(1 for a in mem if a in who0 and who0[a].get('school'))
    wk = sum(1 for a in mem if a in who0 and who0[a].get('work'))
    types.append({'no': order.index(j) + 1, 'name': names[j], 'hours': dict(zip(FNAME, np.round(C[j], 2).tolist())), 'n': len(mem), 'traits': dict(zip(TR, np.round(tr.mean(0), 2).tolist())) if len(tr) else {},
                  'age': round(float(np.mean(age)), 1) if age else None, 'workers': wk, 'students': stu,
                  'share': {GJA[g]: round(float(P[:, k].mean()), 3) for k, g in enumerate(GROUP)}})
axs[0].set_ylabel('型の中の人の割合')
fig.legend(handles=[Patch(color=GCOL[g], label=GJA[g]) for g in GROUP[:-1]], ncol=7, loc='lower center', fontsize=8, frameon=False)
fig.tight_layout(rect=(0, 0.09, 1, 1)); fig.savefig(f'{OUT}/t_types.png', dpi=110); plt.close(fig)
res['types'] = types

# ── 2. 人の流れ (どこからどこへ) ──
def flows(dec):
    F = {}; last = {}
    for o in dec:
        w = o.get('why')
        if not w or not w.get('dest') or None in w['dest']: continue   # 街を歩く (walk) は行き先のセルが無い
        d = tuple(w['dest']); g = group(o['kind'], o['type'])
        p = last.get(o['aid'])
        if p and p[0] != d: F[(p[0], d, g)] = F.get((p[0], d, g), 0) + 1
        last[o['aid']] = (d, g)
    return F
F0 = flows(dec0)
S = 22
base = vc.draw_map(head0, S, label=False).convert('RGBA')
from PIL import Image, ImageDraw
ov = Image.new('RGBA', base.size, (0, 0, 0, 0)); dr = ImageDraw.Draw(ov)
mx = max(F0.values()) if F0 else 1
for (a, b, g), n in sorted(F0.items(), key=lambda kv: kv[1]):
    if n < 2: continue
    col = tuple(int(GCOL[g][k:k + 2], 16) for k in (1, 3, 5))
    p = ((a[1] + 0.5) * S, (a[0] + 0.5) * S); q = ((b[1] + 0.5) * S, (b[0] + 0.5) * S)
    dr.line([p, q], fill=col + (int(60 + 180 * n / mx),), width=max(1, int(1 + 7 * n / mx)))
arr = {}
for (a, b, g), n in F0.items(): arr[b] = arr.get(b, 0) + n
for b, n in arr.items():
    if n < 3: continue
    r = 3 + 12 * math.sqrt(n / max(arr.values()))
    x, y = (b[1] + 0.5) * S, (b[0] + 0.5) * S
    dr.ellipse([x - r, y - r, x + r, y + r], outline=(30, 30, 30, 220), width=2)
im = Image.alpha_composite(base, ov).convert('RGB')
d2 = ImageDraw.Draw(im); f = vc.font(14, True)
d2.rectangle([0, 0, im.size[0], 24], fill=(250, 250, 248))
d2.text((6, 4), '人の流れ (3 日・100 人。線 = 行き先を変えた移動、太いほど多い / 丸 = 着いた回数)', fill=(30, 30, 30), font=f)
im.save(f'{OUT}/t_flows.png')
res['flows'] = {'pairs': len(F0), 'moves': sum(F0.values()),
                'top': [{'from': list(a), 'to': list(b), 'group': GJA[g], 'n': n} for (a, b, g), n in sorted(F0.items(), key=lambda kv: -kv[1])[:10]]}

# ── 3. 選択の決め手 ──
TERM_JA = dict(trav='移動の手間 (距離)', thr='値段', pref='行きつけ', taste='見た目の好み', agglo='集積 (ホテリング) ※見積り', jit='日ごとの揺らぎ', stick='続ける上乗せ')
CH_JA = dict(food='満腹', rest='休息', supply='日用品', fun='楽しさ', care='治療', duty='務め', errand='用事', social='人と会う', novelty='新しさ', nature='自然', active='体を動かす')
def drivers(dec):
    W = [o for o in dec if o.get('why')]
    P = [o for o in W if o['kind'] == 'place']
    flip = {k: sum(k in o['why']['flip'] for o in W) / max(1, len(W)) for k in TERM_JA}
    flipP = {k: sum(k in o['why']['flip'] for o in P) / max(1, len(P)) for k in TERM_JA}
    anyf = sum(1 for o in W if o['why']['flip']) / max(1, len(W))
    ch = {}
    for o in W: ch[o['why']['ch']] = ch.get(o['why']['ch'], 0) + 1
    ag = [o['why']['t']['agglo'] for o in P]
    mg = [o['why']['margin'] for o in W if o['why']['margin'] is not None]
    fitshare = []
    for o in P:
        t = o['why']['t']; tot = sum(abs(v) for v in t.values()) or 1
        fitshare.append({k: abs(v) / tot for k, v in t.items()})
    share = {k: float(np.mean([s[k] for s in fitshare])) for k in (fitshare[0] if fitshare else {})}
    # その項で行き先が変わったとき、代わりの先は同じ種類の店か (= どの店かが変わっただけ)
    same = {}
    for k in TERM_JA:
        fl = [o for o in W if k in o['why']['flip'] and o['why'].get('flipTo')]
        same[k] = sum(o['why']['flipTo'].get(k) == (o['type'] if o['kind'] == 'place' else o['kind']) for o in fl) / max(1, len(fl))
    return dict(n=len(W), nPlace=len(P), flip=flip, flipPlace=flipP, anyFlip=anyf, ch=ch, sameType=same,
                aggloMean=float(np.mean(ag)) if ag else 0, aggloMax=float(np.max(ag)) if ag else 0,
                aggloNonzero=float(np.mean([v > 0 for v in ag])) if ag else 0,
                marginP50=float(np.median(mg)) if mg else None, share=share)
DR = [drivers(t[1]) for t in towns]
res['drivers'] = DR
fig, ax = plt.subplots(1, 2, figsize=(13, 4.6), gridspec_kw={'width_ratios': [1.25, 1]})
keys = list(TERM_JA)
yy = np.arange(len(keys))
for n, D in enumerate(DR):
    ax[0].barh(yy + n * 0.38 - 0.19, [D['flip'][k] * 100 for k in keys], height=0.36, color=['#5b6b8c', '#a3b1cc'][n % 2],
               label=f'街 {n + 1} (種 {os.path.basename(TOWNS[n]).split("_")[-1].split(".")[0]})')
ax[0].set_yticks(yy); ax[0].set_yticklabels([TERM_JA[k] for k in keys]); ax[0].invert_yaxis()
ax[0].set_xlabel('その項を消すと行き先が変わる決定の割合 (%)'); ax[0].legend(fontsize=8)
ax[0].set_title('どの項が行き先を「決めた」か (残りの点はすべて欲求 × 場所)')
chs = sorted(DR[0]['ch'], key=lambda k: -DR[0]['ch'][k])
tot = sum(DR[0]['ch'].values())
ax[1].bar(range(len(chs)), [DR[0]['ch'][k] / tot * 100 for k in chs], color='#d6704c')
ax[1].set_xticks(range(len(chs))); ax[1].set_xticklabels([CH_JA.get(k, str(k)) for k in chs], rotation=40, fontsize=8)
ax[1].set_ylabel('%'); ax[1].set_title('行き先を選んだときに一番効いた欲求')
fig.tight_layout(); fig.savefig(f'{OUT}/t_drivers.png', dpi=110); plt.close(fig)

# 時刻ごとの「一番効いた欲求」
fig, ax = plt.subplots(figsize=(11, 3.8))
chl = [k for k in CH_JA if any(k in D['ch'] for D in DR)]
M = np.zeros((24, len(chl)))
for o in dec0:
    w = o.get('why')
    if w and w['ch'] in chl: M[int(o['h']) % 24, chl.index(w['ch'])] += 1
M = M / np.maximum(1, M.sum(1, keepdims=True))
cmap = plt.get_cmap('tab20')
ax.stackplot(np.arange(24) + 0.5, M.T, colors=[cmap(i) for i in range(len(chl))], labels=[CH_JA[k] for k in chl], linewidth=0)
ax.set_xlim(0, 24); ax.set_ylim(0, 1); ax.set_xticks(range(0, 25, 3)); ax.set_xlabel('時刻')
ax.legend(ncol=6, fontsize=8, loc='upper center', bbox_to_anchor=(0.5, -0.18), frameon=False)
ax.set_title('時刻ごとの、行き先を決めた欲求の内訳 (3 日・100 人)')
fig.tight_layout(); fig.savefig(f'{OUT}/t_desire_hour.png', dpi=110); plt.close(fig)

# ── 4. ホテリングの比べ実験 ──
ARM_JA = dict(ctl='対照 (集積なし)', bonly='住民の評価だけ集積あり', def_='既定 (評価 + 立地選び)')
if hdir:
    SHOP = {'eat', 'shop'}
    H = {}
    for lg in sorted(glob.glob(f'{hdir}/h_*.log')):
        m = re.match(r'h_(\w+?)_(\d+)\.log', os.path.basename(lg))
        arm, seed = m.group(1), m.group(2)
        fj = None
        for ln in open(lg, encoding='utf8', errors='replace'):
            if ln.startswith('[FastJSON] '): fj = json.loads(ln[11:])
        jl = lg[:-4] + '.jsonl'
        types = None; series = []; last = None
        if os.path.exists(jl):
            hd, _, _, dy, _ = load_town(jl)
            types = hd['types'] if hd else None
            for o in dy:
                if types is None: continue
                sh = [s for s in o['shops'] if vc.CAT.get(types[s[2]], '') in SHOP]
                series.append((o['d'], len(sh), o['pop']))
                last = (o, sh)
        H.setdefault(arm, []).append(dict(seed=seed, fast=fj, series=series, last=last, head=hd if os.path.exists(jl) else None))
    res['hotelling'] = {arm: [dict(seed=r['seed'], **({k: r['fast'][k] for k in ('shops', 'ce', 'pairs', 'pop', 'opened', 'closed', 'nn', 'econ', 'unmet')} if r['fast'] else {}),
                                   shopsEatShop=r['series'][-1][1] if r['series'] else None) for r in rs] for arm, rs in H.items()}
    arms = [a for a in ('ctl', 'bonly', 'def') if a in H]
    col = dict(ctl='#8c8c8c', bonly='#5fb6c4', def_='#d6704c')
    fig, ax = plt.subplots(1, 2, figsize=(13, 4.4))
    for arm in arms:
        for k, r in enumerate(H[arm]):
            if not r['series']: continue
            d = [s[0] for s in r['series']]; n = [s[1] for s in r['series']]; p = [s[2] for s in r['series']]
            c = col['def_' if arm == 'def' else arm]
            ax[0].plot(d, n, color=c, alpha=0.85, lw=1.6, label=ARM_JA['def_' if arm == 'def' else arm] if k == 0 else None)
            ax[1].plot(d, p, color=c, alpha=0.85, lw=1.6, label=ARM_JA['def_' if arm == 'def' else arm] if k == 0 else None)
    ax[0].set_title('営業中の飲食・買い物の店 (村から、種 3 つずつ)'); ax[0].set_xlabel('日'); ax[0].set_ylabel('軒'); ax[0].legend(fontsize=8)
    ax[1].set_title('人口'); ax[1].set_xlabel('日'); ax[1].set_ylabel('人'); ax[1].legend(fontsize=8)
    fig.tight_layout(); fig.savefig(f'{OUT}/t_hotel_series.png', dpi=110); plt.close(fig)
    # 最後の日の店の配置 (各条件の最初の種)
    ims = []
    for arm in arms:
        r = H[arm][0]
        if not r['last'] or not r['head']: continue
        hd = r['head']; S2 = 12
        im = vc.draw_map(hd, S2, label=False).convert('RGB'); dd = ImageDraw.Draw(im)
        for s in r['last'][1]:
            x, y = (s[1] + 0.5) * S2, (s[0] + 0.5) * S2
            cc = vc.CAT_RGB[vc.CAT[hd['types'][s[2]]]]
            dd.ellipse([x - 6, y - 6, x + 6, y + 6], fill=cc, outline=(20, 20, 20), width=2)
        fr = Image.new('RGB', (im.size[0], im.size[1] + 26), (250, 250, 248)); fr.paste(im, (0, 26))
        ImageDraw.Draw(fr).text((4, 4), f"{ARM_JA['def_' if arm == 'def' else arm]} (種 {r['seed']}、{r['last'][0]['d']} 日目)", fill=(30, 30, 30), font=vc.font(13, True))
        ims.append(fr)
    if ims:
        W = sum(i.size[0] for i in ims) + 12 * (len(ims) - 1); Hh = max(i.size[1] for i in ims)
        cv = Image.new('RGB', (W, Hh), (250, 250, 248)); x = 0
        for i in ims: cv.paste(i, (x, 0)); x += i.size[0] + 12
        cv.save(f'{OUT}/t_hotel_maps.png')
        res['hotel_map_note'] = '地図は day イベントの最後の日の店 (飲食・買い物)。下絵の建物はその run の 1 日目の配置'

# ── 5. 住民の評価の集積 (AGGLO_MAX) あり / なし を同じ種で ──
#   1 対 1 の決定の比較にはならない (最初に違う店を選んだ所から街が分かれる)。街全体の分布で比べる。
NONPLACE = {'home', 'work'}
def near_count(head_or_day, types):
    pts = [(s[0], s[1]) for s in head_or_day if vc.CAT.get(types[s[2]], 'work') not in NONPLACE]
    return lambda r, c: sum(1 for (a, b) in pts if abs(a - r) <= 3 and abs(b - c) <= 3)
def town_stats(t):
    head, dec, who, days, loc = t
    types = head['types']; nc = near_count(days[0]['shops'], types)
    P = [o for o in dec if o['kind'] == 'place' and o.get('why') and None not in o['why']['dest']]
    nn = [nc(*o['why']['dest']) - 1 for o in P]
    cnt = {}
    for o in P: k = tuple(o['why']['dest']); cnt[k] = cnt.get(k, 0) + 1
    v = np.sort(np.array(list(cnt.values())))[::-1]
    top10 = float(v[:10].sum() / max(1, v.sum()))
    tm = {g: 0 for g in GROUP}
    for o in loc:
        for code in o['a'].values(): tm[lgroup(code)] += 1
    T = sum(tm.values()) or 1
    return dict(placeDecisions=len(P), meanNeighbors=float(np.mean(nn)) if nn else None,
                crowded=float(np.mean([x >= 5 for x in nn])) if nn else None,
                shopsUsed=len(cnt), top10=top10, time={GJA[g]: round(tm[g] / T, 3) for g in GROUP})
if CTL:
    AB = {'def': [town_stats(t) for t in towns[:len(CTL)]], 'ctl': [town_stats(load_town(p)) for p in CTL]}
    res['agglo_ab'] = AB
    fig, ax = plt.subplots(1, 2, figsize=(12, 4))
    lab_ = ['既定 (集積あり)', '集積なし (AGGLO_MAX=0)']
    for n, arm in enumerate(('def', 'ctl')):
        for k, st in enumerate(AB[arm]):
            ax[0].bar(k * 3 + n, st['meanNeighbors'], color=['#d6704c', '#8c8c8c'][n], label=lab_[n] if k == 0 else None)
            ax[1].bar(k * 3 + n, st['top10'] * 100, color=['#d6704c', '#8c8c8c'][n], label=lab_[n] if k == 0 else None)
            ax[0].text(k * 3 + n, st['meanNeighbors'], f"{st['meanNeighbors']:.2f}", ha='center', va='bottom', fontsize=9)
            ax[1].text(k * 3 + n, st['top10'] * 100, f"{st['top10'] * 100:.1f}", ha='center', va='bottom', fontsize=9)
    seeds = [os.path.basename(p).split('_')[-1].split('.')[0] for p in TOWNS[:len(CTL)]]
    for a_, t_ in ((ax[0], '選んだ場所の近く (3 セル以内) にある別の場所の数 (平均)'), (ax[1], '選ばれた回数の上位 10 か所が占める割合 (%)')):
        a_.set_xticks([k * 3 + 0.5 for k in range(len(seeds))]); a_.set_xticklabels([f'種 {s}' for s in seeds]); a_.set_title(t_, fontsize=10); a_.legend(fontsize=8)
    fig.tight_layout(); fig.savefig(f'{OUT}/t_agglo_ab.png', dpi=110); plt.close(fig)

json.dump(res, open(f'{OUT}/t_stats.json', 'w'), ensure_ascii=False, indent=1)
if CTL: print(json.dumps(res['agglo_ab'], ensure_ascii=False))
print(json.dumps({k: res[k] for k in res if k in ('types', 'hotelling')}, ensure_ascii=False)[:3000])
print(json.dumps([{k: D[k] for k in ('n', 'nPlace', 'anyFlip', 'flip', 'sameType', 'aggloMean', 'aggloNonzero', 'marginP50')} for D in DR], ensure_ascii=False))
