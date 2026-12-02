"""世界モデルモードのモデルと、ブラウザのデモで再生する場面を 1 つのフォルダにまとめる (Hugging Face に置く形)。

  python tools/wm-demo-pack.py <WM_RECORD_IMG の記録フォルダ> <出力フォルダ> [--scenes 4] [--len 240] [--val-seed 99]

  出力:
    bc_eye.onnx / bc_head.onnx / wm_latent.onnx (+ meta)   … data/ からそのまま
    wm_decoder.onnx                                         … <記録>/decoder.pt (tools/wm-imagine.py train) を書き出したもの
    scenes/sNN.img  (L×64×64×3 uint8)                      … 検証の街の、1 人の住民の続いた L tick の目線
    scenes/sNN.f32  (L×(3+19+128+3) float32)               … 動き / aux / 正解の潜在 / x,y,向き
    scenes/index.json
"""
import argparse, glob, importlib.util, json, os, shutil
import numpy as np, torch

ap = argparse.ArgumentParser()
ap.add_argument('rec'); ap.add_argument('out')
ap.add_argument('--scenes', type=int, default=4)
ap.add_argument('--len', type=int, default=240)
ap.add_argument('--val-seed', type=int, default=99)
args = ap.parse_args()
os.makedirs(os.path.join(args.out, 'scenes'), exist_ok=True)

# ── モデル ──
for f in ['bc_eye.onnx', 'bc_head.onnx', 'wm_latent.onnx', 'wm_latent_meta.json', 'bc_policy_meta.json']:
    shutil.copy(os.path.join('data', f), args.out)
spec = importlib.util.spec_from_file_location('wi', os.path.join(os.path.dirname(__file__), 'wm-imagine.py'))
src = open(spec.origin).read()
ns = {}
exec(src[src.index('class Dec'):src.index('def to_t')], {'nn': torch.nn, 'torch': torch}, ns)   # 復元器の形だけ借りる
dec = ns['Dec'](); dec.load_state_dict(torch.load(os.path.join(args.rec, 'decoder.pt'), map_location='cpu')); dec.eval()
torch.onnx.export(dec, torch.zeros(1, 128), os.path.join(args.out, 'wm_decoder.onnx'), input_names=['z'], output_names=['image'],
                  dynamic_axes={'z': {0: 'n'}, 'image': {0: 'n'}}, dynamo=False)

# ── 場面 ──
f = [p for p in sorted(glob.glob(os.path.join(args.rec, '*.f32')))
     if not os.path.basename(p).startswith('._') and json.load(open(p.replace('.f32', '.json')))['seed'] == args.val_seed][0]
meta = json.load(open(f.replace('.f32', '.json'))); C, A, Z = meta['cols'], meta['aux_dim'], meta['z_dim']
d = np.fromfile(f, dtype=np.float32).reshape(-1, C)
im = np.memmap(f.replace('.f32', '.u8'), dtype=np.uint8, mode='r').reshape(-1, 64, 64, 3)
o = np.lexsort((d[:, 1], d[:, 0])); d = d[o]
same = (np.diff(d[:, 0]) == 0) & (np.diff(d[:, 1]) == 1)
dx, dy = d[1:, 2] - d[:-1, 2], d[1:, 3] - d[:-1, 3]
th = d[:-1, 4]; c, si = np.cos(th), np.sin(th)
dth = (d[1:, 4] - d[:-1, 4] + np.pi) % (2 * np.pi) - np.pi
M = np.zeros((len(d), 3), np.float32); M[1:] = np.stack([dx * c + dy * si, -dx * si + dy * c, dth], 1)
L = args.len
ok = np.concatenate([same, [False]]).astype(np.int32)
run = np.convolve(ok, np.ones(L - 1, np.int32), 'full')[L - 2:len(d) + L - 2]
starts = np.where(run == L - 1)[0]
# よく前へ歩いて、ほどほどに曲がる区間を、住民が重ならないように選ぶ (曲がりを重く見ると、壁際で向き直り続ける人ばかりになる)
fwd = np.array([M[s + 1:s + L, 0].clip(0).sum() for s in starts])
turn = np.array([np.abs(M[s + 1:s + L, 2]).sum() for s in starts])
score = np.where(turn > np.pi, fwd, -1)                               # 少なくとも半周ぶんは曲がる区間
idx, used = [], set()
for k in np.argsort(-score):
    s = starts[k]; aid = int(d[s, 0])
    if aid in used: continue
    used.add(aid); idx.append(s)
    if len(idx) == args.scenes: break
index = []
for n, s in enumerate(idx):
    rows = slice(s, s + L)
    np.ascontiguousarray(im[o[rows]]).tofile(os.path.join(args.out, 'scenes', f's{n:02d}.img'))
    np.concatenate([M[rows], d[rows, 5:5 + A], d[rows, 5 + A:], d[rows, 2:5]], 1).astype(np.float32).tofile(
        os.path.join(args.out, 'scenes', f's{n:02d}.f32'))
    index.append({'name': f's{n:02d}', 'aid': int(d[s, 0]), 'tick': int(d[s, 1]), 'len': L, 'seed': args.val_seed})
json.dump({'img': [64, 64, 3], 'cols': {'motion': 3, 'aux': A, 'z': Z, 'pose': 3}, 'scenes': index},
          open(os.path.join(args.out, 'scenes', 'index.json'), 'w'), indent=1)
print(json.dumps(index, indent=1))
