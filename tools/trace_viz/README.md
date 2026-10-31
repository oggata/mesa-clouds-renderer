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

## b_town.py — 100 人の街の意思決定 (型・流れ・決め手・ホテリング)

TRACE_FILE があると dec に選択の決め手 (`why`: 項ごとの点と「その項が無ければ行き先が変わったか」) が付き、
10 分ごとの居場所 (`loc`)・住民の属性 (`who`)・日ごとの店 (`day`) も書かれる。素材は外付けに置く (内蔵ディスクが少ない)。

```
O=/Volumes/so101/mesa-data/analysis-b
common="SIM_FAST=1 SIM_FAST_REPORT_DAYS=9999 NO_STREAM=1 GRID=32 POP_MAX=0"
# 100 人・3 日 (既定と、住民の評価の集積なし AGGLO_MAX=0 を同じ種で)
env $common SIM_FAST_DAYS=3 NUM_AGENTS=100 START_VILLAGE=0 SIM_SEED=4242 CITY_SEED=4242 CITY_STATE_FILE=$O/st/town_4242.json TRACE_FILE=$O/town_4242.jsonl TRACE_N=100 TRACE_FPV=-1 TRACE_EVERY=20 node server.js
env $common SIM_FAST_DAYS=3 NUM_AGENTS=100 START_VILLAGE=0 SIM_SEED=4242 CITY_SEED=4242 AGGLO_MAX=0 CITY_STATE_FILE=$O/st/tctl_4242.json TRACE_FILE=$O/tctl_4242.jsonl TRACE_N=100 TRACE_FPV=-1 TRACE_EVERY=20 node server.js
# 村から 40 日 (h_<条件>_<種>.log / .jsonl。条件 ctl: AGGLO_MAX=0 SITE_AGGLO=0 / bonly: SITE_AGGLO=0 / def: 既定)
env $common SIM_FAST_DAYS=40 NUM_AGENTS=150 START_VILLAGE=1 CITY_EVOLVE=1 SIM_SEED=1001 CITY_SEED=1001 AGGLO_MAX=0 SITE_AGGLO=0 CITY_STATE_FILE=$O/st/h_ctl_1001.json TRACE_FILE=$O/h_ctl_1001.jsonl TRACE_N=0 TRACE_WHY=0 TRACE_FPV=-1 node server.js > $O/h_ctl_1001.log

python b_town.py $O/fig $O/town_4242.jsonl $O/town_7.jsonl --ctl $O/tctl_4242.jsonl,$O/tctl_7.jsonl --h $O
```

★ 街の日付 (`d`) は 0 時ではなく朝 5 時ごろに繰り上がる。時刻は `vc.clock` の通しの時刻 `T` で並べること (d + h/24 だと深夜が 1 日前にずれる)。
★ dec の行き先 (`lastVecKey`) は「最後に選んだ行き先」で、寝に帰るなど vec を通らない動きでは書き換わらない。居場所は `loc` で見る。
