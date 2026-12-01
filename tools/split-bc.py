"""bc_policy.onnx を「目」と「頭」の 2 つに分ける (世界モデルモード MOVE_MODE=wm 用)。

  目 (bc_eye.onnx)  : image(n,3,64,64)            → feat(n,128)   … 重い。数 tick に 1 回だけ回す
  頭 (bc_head.onnx) : feat(n,128) + aux(n,aux_dim) → logits/speed/stop/turn … 軽い。毎 tick 回す

重みは元のモデルのまま (学習し直さない)。feat は img_fc の ReLU の出力 = 網が画像から作った潜在。
  使い方: python tools/split-bc.py [data/bc_policy.onnx]
"""
import sys, onnx
from onnx import utils, helper

src = sys.argv[1] if len(sys.argv) > 1 else 'data/bc_policy.onnx'
m = onnx.load(src)
names = [n for n in m.graph.node]
# 画像側の最後の ReLU (Concat の 1 つ目の入力) を潜在とみなす
cat = next(n for n in m.graph.node if n.op_type == 'Concat')
feat = cat.input[0]
aux = [i.name for i in m.graph.input if i.name != 'image'][0]
outs = [o.name for o in m.graph.output]
eye, head = src.replace('bc_policy', 'bc_eye'), src.replace('bc_policy', 'bc_head')
utils.extract_model(src, eye, ['image'], [feat])
utils.extract_model(src, head, [feat, aux], outs)

def rename(path, old, new):
    g = onnx.load(path)
    for n in g.graph.node:
        n.input[:] = [new if x == old else x for x in n.input]
        n.output[:] = [new if x == old else x for x in n.output]
    for v in list(g.graph.input) + list(g.graph.output):
        if v.name == old: v.name = new
    onnx.checker.check_model(g)
    onnx.save(g, path)

rename(eye, feat, 'feat'); rename(head, feat, 'feat')
print(f'{eye}: image -> feat ({feat})')
print(f'{head}: feat + {aux} -> {outs}')
