"""B (意思決定) の図: 住民の 1 日の行き先 (vec と網) / 時刻ごとの行き先の内訳 / 数字。"""
import sys, json
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import vc
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
plt.rcParams['font.family'] = ['Hiragino Sans', 'Hiragino Kaku Gothic Pro']

TV, TN, LV, LN, OUT = sys.argv[1:6]
_, rV = vc.load(TV); _, rN = vc.load(TN)
DAYS = 3
GROUP = ['home', 'work', 'eat', 'shop', 'leisure', 'other', 'walk', 'none']
GJA = dict(home='家', work='職場・学校', eat='飲食', shop='買い物', leisure='公園・観光・運動', other='役所・病院・駅など', walk='街を歩く', none='未定')
GCOL = dict(home='#8c7f74', work='#5b6b8c', eat='#d6704c', shop='#deaa46', leisure='#6eaa5a', other='#9a7ab0', walk='#5fb6c4', none='#dddddd')
def group(o):
    k = o['kind']
    if k in ('home', 'shelter'): return 'home'
    if k == 'work': return 'work'
    if k == 'walk': return 'walk'
    if k == 'place':
        c = vc.CAT.get(o['type'], '')
        return {'eat': 'eat', 'shop': 'shop', 'leisure': 'leisure', 'tour': 'leisure', 'learn': 'other'}.get(c, 'other')
    return 'none'

def timeline(rows):
    """住民 (aid) ごとに [(開始, 終了, 群)]。時間は 起動からの日 + 時/24"""
    dec = [o for o in rows if o['t'] == 'dec']
    d0 = min(o['d'] for o in dec)
    ev = {}
    for o in dec:
        ev.setdefault(o['aid'], []).append((o['d'] - d0 + o['h'] / 24, group(o)))
    out = {}
    for i, e in ev.items():
        out[i] = [(t, e[j + 1][0] if j + 1 < len(e) else DAYS, g) for j, (t, g) in enumerate(e)]
    return out
TLv = timeline(rV); TLn = timeline(rN)

# ── 1. 住民 16 人の 3 日 ──
# 両方の街にいて、3 日で 10 回以上行き先を選び直した人 (配達員や警官のように vec を通らない役の人を除く)
both = [i for i in sorted(set(TLv) & set(TLn)) if len(TLv[i]) >= 10 and len(TLn[i]) >= 10]
show = both[:16]
fig, ax = plt.subplots(figsize=(13, 7.4))
for n, i in enumerate(show):
    for row, TL, lab in ((n * 3, TLv, 'vec'), (n * 3 + 1, TLn, '網')):
        for t0, t1, g in TL[i]:
            ax.barh(row, t1 - t0, left=t0, height=0.9, color=GCOL[g], linewidth=0)
ax.set_yticks([n * 3 + 0.5 for n in range(len(show))]); ax.set_yticklabels([f'住民 {i}' for i in show], fontsize=8)
for n in range(len(show)):
    ax.text(-0.02, n * 3, 'vec', ha='right', va='center', fontsize=6, color='#666')
    ax.text(-0.02, n * 3 + 1, '網', ha='right', va='center', fontsize=6, color='#666')
ax.set_xlim(0, DAYS); ax.invert_yaxis()
ax.set_xticks([d + h / 24 for d in range(DAYS) for h in (0, 6, 12, 18)])
ax.set_xticklabels([f'{d + 1}日目\n{h}時' if h == 0 else f'{h}時' for d in range(DAYS) for h in (0, 6, 12, 18)], fontsize=8)
for d in range(1, DAYS): ax.axvline(d, color='#333', lw=0.8)
ax.legend(handles=[Patch(color=GCOL[g], label=GJA[g]) for g in GROUP[:-1]], ncol=7, loc='upper center', bbox_to_anchor=(0.5, -0.07), fontsize=8, frameon=False)
ax.set_title('同じ住民の 3 日間の行き先 (各住民の上の段が vec、下の段が学んだ網)')
fig.tight_layout(); fig.savefig(f'{OUT}/b_timeline.png', dpi=110); plt.close(fig)

# ── 2. 時刻ごとの内訳 (2〜3 日目、100 人) ──
def hourly(TL):
    M = np.zeros((24, len(GROUP)))
    for i, seg in TL.items():
        for d in (1, 2):
            for h in range(24):
                t = d + (h + 0.5) / 24
                g = next((g for t0, t1, g in seg if t0 <= t < t1), 'none')
                M[h, GROUP.index(g)] += 1
    return M / M.sum(1, keepdims=True)
Hv, Hn = hourly(TLv), hourly(TLn)
fig, ax = plt.subplots(1, 2, figsize=(12, 4.2), sharey=True)
for a, Hm, t in ((ax[0], Hv, 'vec (お手本)'), (ax[1], Hn, '学んだ網 (B_MODE=net)')):
    a.stackplot(np.arange(24) + 0.5, Hm.T, colors=[GCOL[g] for g in GROUP], linewidth=0)
    a.set_xlim(0, 24); a.set_ylim(0, 1); a.set_xticks(range(0, 25, 3)); a.set_title(t); a.set_xlabel('時刻')
ax[0].set_ylabel('住民の割合')
fig.legend(handles=[Patch(color=GCOL[g], label=GJA[g]) for g in GROUP[:-1]], ncol=7, loc='lower center', fontsize=8, frameon=False)
fig.tight_layout(rect=(0, 0.08, 1, 1)); fig.savefig(f'{OUT}/b_hourly.png', dpi=110); plt.close(fig)

res = {'residents': {'vec': len(TLv), 'net': len(TLn), 'few_decisions_vec': sum(len(v) < 10 for v in TLv.values()), 'few_decisions_net': sum(len(v) < 10 for v in TLn.values())},
       'hourly_l1': round(float(np.abs(Hv - Hn).sum(1).mean() / 2), 3),
       'by_group_vec': {GJA[g]: round(float(Hv[:, k].mean()), 3) for k, g in enumerate(GROUP)},
       'by_group_net': {GJA[g]: round(float(Hn[:, k].mean()), 3) for k, g in enumerate(GROUP)}}
def tagged(log, tag):
    for ln in open(log, encoding='utf8', errors='replace'):
        if ln.startswith(f'[{tag}] '): last = ln[len(tag) + 3:]
    try: return json.loads(last)
    except Exception: return None
res['bpol'] = tagged(LN, 'BPolJSON')
res['life'] = {}
for nm, lg in (('vec', LV), ('net', LN)):
    L = tagged(lg, 'LifeJSON') or {}; V = tagged(lg, 'VecJSON') or {}
    res['life'][nm] = {k: L.get(k) for k in ('starving', 'exhausted', 'nightAtHome', 'workersWorking')}
    res['life'][nm]['kinds'] = V.get('kinds')
res['decisions'] = {'vec': sum(o['t'] == 'dec' for o in rV), 'net': sum(o['t'] == 'dec' for o in rN)}
json.dump(res, open(f'{OUT}/b_stats.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(res, ensure_ascii=False))
