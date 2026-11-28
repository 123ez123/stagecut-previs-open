#!/bin/zsh
cd "${0:A:h}" || exit 1
export PYTHONDONTWRITEBYTECODE=1
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/ffmpeg-full/bin:/usr/local/bin:/usr/bin:/bin:/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS:$PATH"
# 从既有导演工作台升级时使用原来的数据目录，保留本机作品和分镜版本。
if [[ -z "${STAGECUT_DATA_DIR:-}" && -d "../导演剪辑工作区/工作区/工程" ]]; then
  export STAGECUT_DATA_DIR="${PWD:h}/导演剪辑工作区/工作区"
  export STAGECUT_OUTPUT_DIR="${PWD:h}/导演剪辑工作区/修改版导出"
  export STAGECUT_PORT="${STAGECUT_PORT:-18836}"
fi
export STAGECUT_PORT="${STAGECUT_PORT:-18746}"
export STAGECUT_DATA_DIR="${STAGECUT_DATA_DIR:-$PWD}"
url="http://127.0.0.1:$STAGECUT_PORT"
if ! curl -fsS --max-time 2 "$url/api/library" >/dev/null 2>&1; then
  mkdir -p "$STAGECUT_DATA_DIR/工程"
  nohup python3 程序/server.py >> "$STAGECUT_DATA_DIR/工程/运行.log" 2>&1 </dev/null &
  for n in {1..35}; do
    curl -fsS --max-time 1 "$url/api/library" >/dev/null 2>&1 && break
    sleep .2
  done
fi
if curl -fsS --max-time 2 "$url/api/library" >/dev/null 2>&1; then
  open "$url/"
else
  print "启动失败，运行日志在 $STAGECUT_DATA_DIR/工程/运行.log"; read
fi
