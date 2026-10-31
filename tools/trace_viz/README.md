# trace_viz — B・C・D の動作テストの図と GIF

`TRACE_FILE=…` を付けて早送りした記録 (src/trace.js) から、俯瞰図・GIF・数字を作る。Pillow と matplotlib が要る。

```
# 素材 (同じ種で、お手本と学習したものを 1 本ずつ)。★ CITY_STATE_FILE は毎回消すこと。
#   残っていると前の run の続きから始まり、同じ種でも比べられなくなる (実際に一度やった)
common="SIM_FAST=1 SIM_FAST_REPORT_DAYS=9999 NO_STREAM=1 NUM_AGENTS=100 GRID=32 START_VILLAGE=0 POP_MAX=0 SIM_SEED=4242 CITY_SEED=4242 BC_RECORD=0 FAST_CARS=0 WALK_EVAL=1"
env $common SIM_FAST_DAYS=2 MOVE_MODE=pursuit CITY_STATE_FILE=/tmp/t/d_exp.json TRACE_FILE=/tmp/t/d_exp.jsonl TRACE_N=60 node server.js > /tmp/t/d_exp.log
env $common SIM_FAST_DAYS=2 MOVE_MODE=bc      CITY_STATE_FILE=/tmp/t/d_bc.json  TRACE_FILE=/tmp/t/d_bc.jsonl  TRACE_N=60 node server.js > /tmp/t/d_bc.log
env $common SIM_FAST_DAYS=3 B_MODE=vec CITY_STATE_FILE=/tmp/t/b_vec.json TRACE_FILE=/tmp/t/b_vec.jsonl TRACE_N=100 TRACE_FPV=-1 TRACE_H0=12 TRACE_H1=12.2 node server.js > /tmp/t/b_vec.log
env $common SIM_FAST_DAYS=3 B_MODE=net CITY_STATE_FILE=/tmp/t/b_net.json TRACE_FILE=/tmp/t/b_net.jsonl TRACE_N=100 TRACE_FPV=-1 TRACE_H0=12 TRACE_H1=12.2 node server.js > /tmp/t/b_net.log

python c_figs.py /tmp/t/d_exp.jsonl out                                  # 経路: 俯瞰図 / A* と Dijkstra の GIF / 経路をたどる GIF / 最安かの検算
python d_figs.py /tmp/t/d_exp.jsonl /tmp/t/d_bc.jsonl /tmp/t/d_exp.log /tmp/t/d_bc.log out   # 歩く: 並べた GIF / 目線 GIF / 濃淡 / 壁への踏み出しの場所
python b_figs.py /tmp/t/b_vec.jsonl /tmp/t/b_net.jsonl /tmp/t/b_vec.log /tmp/t/b_net.log out # 意思決定: 3 日の行き先 / 時刻ごとの内訳
```
