"""世界モデルモードの「頭の中のイメージ」を絵で見る。

  潜在 (data/bc_eye.onnx が目線の絵から作る 128 次元) は歩くための要約で、そのままでは絵に戻らない。
  そこで「潜在 → 目線の絵」の復元器を別に学習し、見るためだけに使う (住民の頭には入れない)。
  データは server.js の WM_RECORD=1 WM_RECORD_IMG=N (WM_LOOK=1) が書く .f32 (潜在) と .u8 (絵) の組。

  python tools/wm-imagine.py train <記録のフォルダ> [--val-seed 99]     … 復元器を学習して <フォルダ>/decoder.pt
  python tools/wm-imagine.py figure <記録のフォルダ> <出力フォルダ>     … 検証の街で 本物 / 本物の潜在を戻した絵 /
                                                                          世界モデルの想像 / 古い潜在のまま を並べた HTML と数字
"""
import argparse, base64, glob, json, os, struct, sys, zlib
import numpy as np, onnx, torch, torch.nn as nn, torch.nn.functional as F
from onnx import numpy_helper

ap = argparse.ArgumentParser()
ap.add_argument('cmd', choices=['train', 'figure'])
ap.add_argument('dir')
ap.add_argument('out', nargs='?')
ap.add_argument('--val-seed', type=int, default=99)
ap.add_argument('--epochs', type=int, default=20)
ap.add_argument('--wm', default='data/wm_latent.onnx')
ap.add_argument('--ks', default='0,1,5,10,16')
ap.add_argument('--n-show', type=int, default=4)
args = ap.parse_args()
torch.manual_seed(0); np.random.seed(0)
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
ok_file = lambda f: not os.path.basename(f).startswith('._')       # exFAT の ._* を除く

def load(f):
    meta = json.load(open(f.replace('.f32', '.json')))
    C, A, Z = meta['cols'], meta['aux_dim'], meta['z_dim']
    d = np.fromfile(f, dtype=np.float32).reshape(-1, C)
    im = np.memmap(f.replace('.f32', '.u8'), dtype=np.uint8, mode='r').reshape(-1, *meta['img'])[:len(d)]
    o = np.lexsort((d[:, 1], d[:, 0]))                                # 住民ごと・tick 順
    return meta, d[o], im, o

files = sorted(f for f in glob.glob(os.path.join(args.dir, '*.f32')) if ok_file(f) and os.path.exists(f.replace('.f32', '.u8')))
seed_of = lambda f: json.load(open(f.replace('.f32', '.json')))['seed']

class Dec(nn.Module):
    """128 → 64×64×3。4×4 から 2 倍ずつ広げる"""
    def __init__(s, Z=128):
        super().__init__()
        s.fc = nn.Linear(Z, 256 * 4 * 4)
        ch = [256, 192, 128, 64, 32]
        s.up = nn.ModuleList(nn.Sequential(nn.Upsample(scale_factor=2, mode='nearest'), nn.Conv2d(a, b, 3, 1, 1),
                                           nn.GroupNorm(8, b), nn.SiLU(), nn.Conv2d(b, b, 3, 1, 1), nn.GroupNorm(8, b), nn.SiLU())
                             for a, b in zip(ch[:-1], ch[1:]))
        s.out = nn.Conv2d(ch[-1], 3, 3, 1, 1)
    def forward(s, z):
        h = s.fc(z).view(-1, 256, 4, 4)
        for u in s.up: h = u(h)
        return torch.sigmoid(s.out(h))

def to_t(im):  # (N,64,64,3) uint8 → (N,3,64,64) float
    return torch.tensor(np.ascontiguousarray(im)).permute(0, 3, 1, 2).float() / 255

if args.cmd == 'train':
    trn = [f for f in files if seed_of(f) != args.val_seed]; val = [f for f in files if seed_of(f) == args.val_seed]
    if not trn or not val: sys.exit(f'学習 {len(trn)} / 検証 {len(val)} ファイル (WM_RECORD_IMG で撮った記録が要る)')
    def gather(fs):
        Zs, Is = [], []
        for f in fs:
            meta, d, im, o = load(f); A = meta['aux_dim']
            Zs.append(d[:, 5 + A:]); Is.append(np.asarray(im)[o])
        return torch.tensor(np.concatenate(Zs)), np.concatenate(Is)
    trZ, trI = gather(trn); vaZ, vaI = gather(val)
    print(f'学習 {len(trZ)} 枚 / 検証 {len(vaZ)} 枚')
    dec = Dec(trZ.shape[1]).to(dev)
    opt = torch.optim.AdamW(dec.parameters(), 2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=args.epochs * ((len(trZ) + 255) // 256))
    for ep in range(args.epochs):
        dec.train(); perm = torch.randperm(len(trZ)); tl = 0
        for i in range(0, len(perm), 256):
            ix = perm[i:i + 256]
            z, x = trZ[ix].to(dev), to_t(trI[ix.numpy()]).to(dev)
            y = dec(z); loss = F.l1_loss(y, x) + F.mse_loss(y, x)
            opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tl += loss.item() * len(ix)
        dec.eval()
        with torch.no_grad():
            vl = np.mean([F.l1_loss(dec(vaZ[i:i + 512].to(dev)), to_t(vaI[i:i + 512]).to(dev)).item() for i in range(0, len(vaZ), 512)])
        print(f'epoch {ep+1} 学習 {tl/len(perm):.4f}  検証の L1 {vl:.4f}', flush=True)
    torch.save(dec.state_dict(), os.path.join(args.dir, 'decoder.pt'))
    print('→', os.path.join(args.dir, 'decoder.pt'))
    sys.exit()

# ── figure ──────────────────────────────────────────────────────────────────
W = {i.name: torch.tensor(numpy_helper.to_array(i).copy()) for i in onnx.load(args.wm).graph.initializer}
def wm_step(z, m, x):   # tools/train-wm.py の WM.forward と同じ
    h = torch.cat([z, (m * W['m_scale']).clamp(-5, 5), x], -1)
    h = F.relu(h @ W['f.0.weight'].T + W['f.0.bias']); h = F.relu(h @ W['f.2.weight'].T + W['f.2.bias'])
    return F.relu(z + h @ W['f.4.weight'].T + W['f.4.bias'])

dec = Dec(); dec.load_state_dict(torch.load(os.path.join(args.dir, 'decoder.pt'), map_location='cpu')); dec.eval()
ks = [int(k) for k in args.ks.split(',')]; H = max(ks)
val = [f for f in files if seed_of(f) == args.val_seed][0]
meta, d, im, o = load(val); A = meta['aux_dim']
Zt, X = torch.tensor(d[:, 5 + A:]), torch.tensor(d[:, 5:5 + A])
same = (np.diff(d[:, 0]) == 0) & (np.diff(d[:, 1]) == 1)
dx, dy = d[1:, 2] - d[:-1, 2], d[1:, 3] - d[:-1, 3]
th = d[:-1, 4]; c, si = np.cos(th), np.sin(th)
dth = (d[1:, 4] - d[:-1, 4] + np.pi) % (2 * np.pi) - np.pi
M = np.zeros((len(d), 3), np.float32); M[1:] = np.stack([dx * c + dy * si, -dx * si + dy * c, dth], 1); M = torch.tensor(M)
ok = np.concatenate([same, [False]]).astype(np.int32)
run = np.convolve(ok, np.ones(H, np.int32), 'full')[H - 1:len(d) + H - 1]
starts = np.where(run == H)[0][::H]                                   # 重ならない窓 (train-wm.py の検証と同じ)

@torch.no_grad()
def rollout(s):
    z, out = Zt[s], [Zt[s]]
    for k in range(1, H + 1): z = wm_step(z[None], M[s + k][None], X[s + k][None])[0]; out.append(z)
    return torch.stack(out)
S = torch.tensor(starts)
with torch.no_grad():
    zp = torch.stack([rollout(int(s)) for s in starts])                # (n, H+1, Z)
    ix = S[:, None] + torch.arange(H + 1)
    zt = Zt[ix]
    real = to_t(np.asarray(im)[o[ix.numpy().reshape(-1)]]).view(len(S), H + 1, 3, 64, 64)
    dt = torch.stack([dec(zt[:, k]) for k in range(H + 1)], 1)
    dp = torch.stack([dec(zp[:, k]) for k in range(H + 1)], 1)
    ds = dt[:, :1].expand_as(dt)
# 絵の誤差 (本物の目線との平均絶対誤差、0〜1)
err = lambda a: [(a[:, k] - real[:, k]).abs().mean().item() for k in ks]
nums = {'windows': len(S), 'ks': ks, 'decode_true': err(dt), 'world_model': err(dp), 'stale': err(ds),
        'real_vs_first': [(real[:, k] - real[:, 0]).abs().mean().item() for k in ks]}
print(json.dumps(nums, indent=1, ensure_ascii=False))
# 見せる窓: 景色が大きく変わったもの (本物の 16 tick 後と見た瞬間の差が大きい順)。世界モデルの出来では選ばない
chg = (real[:, H] - real[:, 0]).abs().mean((1, 2, 3))
mv = M[ix[:, 1:]].abs().sum((1,))[:, 0]                              # 前へ進んだ量
cand = [int(i) for i in torch.argsort(chg, descending=True) if mv[i] > 0.3]
pick, seen = [], set()
for i in cand:
    aid = int(d[starts[i], 0])
    if aid in seen: continue
    seen.add(aid); pick.append(i)
    if len(pick) == args.n_show: break

def png(a):  # (3,64,64) float → PNG の base64 (Pillow 無しで書く)
    x = (a.permute(1, 2, 0).clamp(0, 1).numpy() * 255).round().astype(np.uint8)
    raw = b''.join(b'\x00' + x[r].tobytes() for r in range(x.shape[0]))
    ch = lambda t, b: struct.pack('>I', len(b)) + t + b + struct.pack('>I', zlib.crc32(t + b) & 0xffffffff)
    p = b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', x.shape[1], x.shape[0], 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 9)) + ch(b'IEND', b'')
    return base64.b64encode(p).decode()
os.makedirs(args.out, exist_ok=True)
rows = [('本物の目線', real), ('本物の潜在を絵に戻す', dt), ('世界モデルの想像', dp), ('古い潜在のまま', ds)]
for n, i in enumerate(pick):
    info = {'aid': int(d[starts[i], 0]), 'tick': int(d[starts[i], 1])}
    json.dump({'window': i, **info, 'change': chg[i].item()}, open(os.path.join(args.out, f'ex{n}.json'), 'w'))
    with open(os.path.join(args.out, f'ex{n}.tiles.json'), 'w') as fp:
        json.dump({'ks': ks, 'rows': [[name, [png(t[i, k]) for k in ks]] for name, t in rows]}, fp)
json.dump(nums, open(os.path.join(args.out, 'numbers.json'), 'w'), indent=1, ensure_ascii=False)
print('見せる窓', pick)
