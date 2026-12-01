"""世界モデルモード (MOVE_MODE=wm) の潜在の世界モデルを学習して data/wm_latent.onnx に書き出す。

  z_t = relu( z_{t-1} + f(z_{t-1}, 自分の動き_t, aux_t) )

  z      … 目 (data/bc_eye.onnx) が目線の画像から作る 128 次元の潜在
  動き   … 前の tick の向きで見た 前/横 の変位と向きの変化 (server.js の wmMotion と同じ)
  aux    … 地図から作る毎 tick の観測 (目的地の向き・近くの人・障害物のレイなど)。見なくても手に入る

学習は「見た直後の潜在から H tick ぶん自分で進めて、正解の潜在と比べる」(誤差がたまる形で学ばせる)。
潜在が合っていても行動が変わるなら意味がないので、凍結した頭 (data/bc_head.onnx の重み) に通した
操作どうしも合わせる。データは server.js の WM_RECORD=1 (WM_LOOK=1) が書く .f32。

  使い方: python tools/train-wm.py <記録のフォルダ> [--val-seed 99] [--horizon 16] [--epochs 30]
"""
import argparse, glob, json, os, sys, time
import numpy as np, onnx, torch, torch.nn as nn, torch.nn.functional as F
from onnx import numpy_helper

ap = argparse.ArgumentParser()
ap.add_argument('dir')
ap.add_argument('--val-seed', type=int, default=99)
ap.add_argument('--horizon', type=int, default=16)
ap.add_argument('--epochs', type=int, default=30)
ap.add_argument('--hidden', type=int, default=256)
ap.add_argument('--batch', type=int, default=512)
ap.add_argument('--per-epoch', type=int, default=200000)   # 1 epoch に使う窓の数 (全部だと 1 epoch が長い)
ap.add_argument('--act-w', type=float, default=1.0)   # 頭の操作を合わせる損失の重み
ap.add_argument('--head', default='data/bc_head.onnx')
ap.add_argument('--out', default='data/wm_latent.onnx')
args = ap.parse_args()
torch.manual_seed(0); np.random.seed(0)
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'

# ── データ: 住民ごとに tick が続いている区間を列にする。窓は「始まりの行番号」だけ持ち、使うときに切り出す
#    (窓ごとに写すと 17 行 × 128 次元が数十万個 = 数 GB になる)
def load(paths):
    Zs, Xs, Ms, starts, off = [], [], [], [], 0
    for p in paths:
        meta = json.load(open(p.replace('.f32', '.json')))
        C, A, Z = meta['cols'], meta['aux_dim'], meta['z_dim']
        d = np.fromfile(p, dtype=np.float32).reshape(-1, C)
        d = d[np.lexsort((d[:, 1], d[:, 0]))]
        same = (np.diff(d[:, 0]) == 0) & (np.diff(d[:, 1]) == 1)       # 行 i+1 は行 i の次の tick
        dx, dy = d[1:, 2] - d[:-1, 2], d[1:, 3] - d[:-1, 3]
        th = d[:-1, 4]; c, si = np.cos(th), np.sin(th)
        dth = (d[1:, 4] - d[:-1, 4] + np.pi) % (2 * np.pi) - np.pi
        m = np.zeros((len(d), 3), np.float32)                           # 行 i の動き = 行 i-1 からの変位
        m[1:] = np.stack([dx * c + dy * si, -dx * si + dy * c, dth], 1)
        # 窓 [i, i+H] がすべて続いている i だけを始まりにする
        ok = np.concatenate([same, [False]]).astype(np.int32)
        run = np.convolve(ok, np.ones(args.horizon, np.int32), 'full')[args.horizon - 1:len(d) + args.horizon - 1]
        st = np.where(run == args.horizon)[0]
        Zs.append(d[:, 5 + A:]); Xs.append(d[:, 5:5 + A]); Ms.append(m); starts.append(st + off); off += len(d)
    return (torch.tensor(np.concatenate(Zs)), torch.tensor(np.concatenate(Xs)), torch.tensor(np.concatenate(Ms)),
            torch.tensor(np.concatenate(starts)), A, Z)

ok_file = lambda f: not os.path.basename(f).startswith('._')        # exFAT の ._* (macOS の付属ファイル) は除く
files = sorted(f for f in glob.glob(os.path.join(args.dir, '*.f32')) if ok_file(f))
seed_of = lambda f: json.load(open(f.replace('.f32', '.json')))['seed']
val = [f for f in files if seed_of(f) == args.val_seed]
trn = [f for f in files if f not in val]
if not trn or not val: sys.exit(f'学習 {len(trn)} / 検証 {len(val)} ファイル。検証の種 {args.val_seed} の記録が要る')
H = args.horizon
trZ, trX, trM, trS, A, Z = load(trn)
vaZ, vaX, vaM, vaS, _, _ = load(val)
vaS = vaS[::H]                                                       # 検証は重ならない窓
m_std = trM[trS].std(0).clamp_min(1e-4)
print(f'学習 {len(trn)} ファイル {len(trZ)} 行 窓 {len(trS)} / 検証 {len(vaZ)} 行 窓 {len(vaS)}  aux={A} z={Z}  動きの標準偏差 {m_std.numpy().round(4)}')
OFS = torch.arange(H + 1)
def batch(Zt, Xt, Mt, starts):
    ix = starts[:, None] + OFS                                       # (B, H+1)
    return Zt[ix], Mt[ix[:, 1:]], Xt[ix[:, 1:]]

# ── 凍結した頭 (bc_head.onnx の重みをそのまま torch に写す) ──
W = {i.name: torch.tensor(numpy_helper.to_array(i).copy()) for i in onnx.load(args.head).graph.initializer}
turn_max = float(json.load(open('data/bc_policy_meta.json')).get('turn_max', 4.0))
class Head(nn.Module):
    def __init__(s):
        super().__init__()
        for k, v in W.items():
            if v.ndim >= 1: s.register_buffer(k.replace('.', '_'), v.float())
    def forward(s, z, aux):
        g = lambda k: getattr(s, k.replace('.', '_'))
        a = F.relu(aux @ g('m.aux_fc.0.weight').T + g('m.aux_fc.0.bias'))
        h = F.relu(torch.cat([z, a], -1) @ g('m.trunk.0.weight').T + g('m.trunk.0.bias'))
        return (h @ g('m.act.weight').T + g('m.act.bias'), h @ g('m.spd.weight').T + g('m.spd.bias'),
                h @ g('m.stp.weight').T + g('m.stp.bias'), h @ g('m.trn.weight').T + g('m.trn.bias'))
head = Head().to(dev).eval()

class WM(nn.Module):
    def __init__(s, Z, A, Hd, m_std):
        super().__init__()
        s.register_buffer('m_scale', 1.0 / m_std)
        s.f = nn.Sequential(nn.Linear(Z + 3 + A, Hd), nn.ReLU(), nn.Linear(Hd, Hd), nn.ReLU(), nn.Linear(Hd, Z))
        nn.init.zeros_(s.f[-1].weight); nn.init.zeros_(s.f[-1].bias)   # 最初は「古い潜在のまま」から始める
    def forward(s, z, motion, aux):
        # 外から押された・出入りした瞬間などの大きな変位は丸める (学習を外れ値に引っぱらせない)
        return F.relu(z + s.f(torch.cat([z, (motion * s.m_scale).clamp(-5, 5), aux], -1)))

wm = WM(Z, A, args.hidden, m_std).to(dev)
opt = torch.optim.AdamW(wm.parameters(), 1e-3, weight_decay=1e-4)
sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.epochs)

def act_loss(zp, zt, aux):
    lp, sp, pp, tp = head(zp, aux)
    with torch.no_grad(): lt, st, pt, tt = head(zt, aux)
    return (F.kl_div(F.log_softmax(lp, -1), F.softmax(lt, -1), reduction='batchmean')
            + F.binary_cross_entropy_with_logits(pp, torch.sigmoid(pt))
            + F.mse_loss(torch.sigmoid(sp), torch.sigmoid(st)) + F.mse_loss(torch.sigmoid(tp), torch.sigmoid(tt)))

def rollout(z0, M, X, model):
    z, out = z0, []
    for k in range(M.shape[1]):
        z = model(z, M[:, k], X[:, k]) if model is not None else z
        out.append(z)
    return torch.stack(out, 1)

@torch.no_grad()
def evaluate(model):
    """検証の街で、見た直後から k tick 先までの (潜在の誤差, 頭の操作が正解の潜在と同じ割合, 止まる判断の一致)。"""
    agree = np.zeros(H); stopag = np.zeros(H); err = np.zeros(H); n = 0
    thr = float(json.load(open('data/bc_policy_meta.json')).get('stop_threshold', 0.5))
    for i in range(0, len(vaS), 2048):
        Zb, Mb, Xb = (t.to(dev) for t in batch(vaZ, vaX, vaM, vaS[i:i + 2048]))
        zp = rollout(Zb[:, 0], Mb, Xb, model); zt = Zb[:, 1:]
        lp, _, pp, _ = head(zp, Xb); lt, _, pt, _ = head(zt, Xb)
        agree += (lp.argmax(-1) == lt.argmax(-1)).float().sum(0).cpu().numpy()
        stopag += ((torch.sigmoid(pp) >= thr) == (torch.sigmoid(pt) >= thr)).float().sum((0, 2)).cpu().numpy()
        err += ((zp - zt) ** 2).mean(-1).sum(0).cpu().numpy(); n += len(Zb)
    return err / n, agree / n, stopag / n

def show(tag, r):
    e, a, s = r
    ks = [0, 3, 7, 15] if H >= 16 else list(range(H))
    print(f'{tag:10s} ' + '  '.join(f'{k+1}tick後: 操作一致 {a[k]*100:5.1f}% 止まる一致 {s[k]*100:5.1f}% 誤差 {e[k]:.4f}' for k in ks if k < H))

base = evaluate(None)
show('古い潜在', base)
t0 = time.time()
for ep in range(args.epochs):
    wm.train(); perm = trS[torch.randperm(len(trS))][:args.per_epoch]; tl = 0
    for i in range(0, len(perm), args.batch):
        idx = perm[i:i + args.batch]
        Zb, Mb, Xb = (t.to(dev) for t in batch(trZ, trX, trM, idx))
        zp = rollout(Zb[:, 0], Mb, Xb, wm); zt = Zb[:, 1:]
        loss = F.mse_loss(zp, zt) + args.act_w * act_loss(zp.reshape(-1, Z), zt.reshape(-1, Z), Xb.reshape(-1, A))
        opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(wm.parameters(), 1.0); opt.step(); tl += loss.item() * len(idx)
    sched.step()
    if ep % 5 == 4 or ep == args.epochs - 1:
        wm.eval(); print(f'epoch {ep+1} loss {tl/len(perm):.4f}  ({time.time()-t0:.0f}s)'); show('世界モデル', evaluate(wm))

# ── 書き出し (1 ファイル。server.js の wmPrefetch が z/motion/aux → z_next で呼ぶ) ──
wm = wm.cpu().eval()
torch.onnx.export(wm, (torch.zeros(1, Z), torch.zeros(1, 3), torch.zeros(1, A)), args.out,
                  input_names=['z', 'motion', 'aux'], output_names=['z_next'],
                  dynamic_axes={'z': {0: 'n'}, 'motion': {0: 'n'}, 'aux': {0: 'n'}, 'z_next': {0: 'n'}}, dynamo=False)
m = onnx.load(args.out); onnx.save(m, args.out, save_as_external_data=False)
e, a, s = evaluate(wm.to(dev))
json.dump({'model_type': 'wm_latent', 'z_dim': Z, 'aux_dim': A, 'hidden': args.hidden, 'horizon': H,
           'train_files': [os.path.basename(f) for f in trn], 'val_files': [os.path.basename(f) for f in val],
           'val_act_agree': [round(float(x), 4) for x in a], 'val_act_agree_stale': [round(float(x), 4) for x in base[1]],
           'val_stop_agree': [round(float(x), 4) for x in s], 'val_stop_agree_stale': [round(float(x), 4) for x in base[2]],
           'trained_at': time.strftime('%Y-%m-%dT%H:%M:%S')},
          open(args.out.replace('.onnx', '_meta.json'), 'w'), indent=1)
print(f'→ {args.out}')
