#!/bin/zsh
cd "${0:A:h}" || exit 1
url="http://127.0.0.1:18802"
if ! curl -fsS --max-time 2 "$url/api/mm-info" >/dev/null 2>&1; then
  mkdir -p "工程/MiniMax试音"
  STAGECUT_PORT=18802 STAGECUT_DATA_DIR="$PWD/工程/MiniMax试音" nohup python3 程序/server.py >"工程/MiniMax试音/运行.log" 2>&1 </dev/null &
  for n in {1..40}; do curl -fsS --max-time 1 "$url/api/mm-info" >/dev/null 2>&1 && break; sleep .2; done
fi
if curl -fsS --max-time 2 "$url/api/mm-info" >/dev/null 2>&1; then open "$url/minimax"; else print '启动失败，请查看试音运行日志。'; read; fi
