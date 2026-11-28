#!/bin/zsh
set -e
cd "${0:A:h}/程序"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"
export PYTHONDONTWRITEBYTECODE=1

if [[ "$(uname -m)" != arm64 ]] || ! command -v uv >/dev/null; then
  print "本地千问配音需要 Apple 芯片的 Mac 和 uv。"
  exit 1
fi

runtime_dir="${STAGECUT_LOCAL_VOICE_DIR:-$HOME/Library/Application Support/StageCut/Voice}"
mkdir -p "$runtime_dir"
[[ -x "$runtime_dir/venv/bin/python" ]] || uv venv --python 3.12 "$runtime_dir/venv"
UV_NATIVE_TLS=1 uv pip install --python "$runtime_dir/venv/bin/python" 'mlx-audio==0.6.8'
revision=$("$runtime_dir/venv/bin/python" -c 'from qwen_local_voice import MODEL_REVISION;print(MODEL_REVISION)')
if ! "$runtime_dir/venv/bin/python" -c 'from qwen_local_voice import local_available;raise SystemExit(0 if local_available() else 1)'; then
  download=(download mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-6bit --revision "$revision" --local-dir "$runtime_dir/model")
  "$runtime_dir/venv/bin/hf" "${download[@]}" || HF_HUB_DISABLE_XET=1 "$runtime_dir/venv/bin/hf" "${download[@]}"
fi
print "本地配音已安装。重开工作台后，新对白会优先使用本地千问。"
