#!/bin/sh
set -eu
umask 077
: "${HAFIZE_DEDICATED_CHAT_KEY:?Configure the Space secret before startup}"
case "$HAFIZE_DEDICATED_CHAT_KEY" in *[!A-Za-z0-9_-]*) echo 'Invalid service key'; exit 1;; esac
[ "${#HAFIZE_DEDICATED_CHAT_KEY}" -ge 32 ] || exit 1
# Refuse to download 14.33 GB until the approved GPU hardware is attached.
if ! command -v nvidia-smi >/dev/null || ! nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | awk '$1>=23000 {ok=1} END{exit !ok}'; then
  echo 'Dedicated GPU with at least 24 GB VRAM required; no model download performed.'
  exit 1
fi
MODEL_DIR="${HAFIZE_MODEL_DIR:-/models}"
mkdir -p "$MODEL_DIR"
file="$MODEL_DIR/mistral-small-24b-q4.gguf"
sha=2ad86e0934a4d6f021c1dbcf12d81aac75a84edd3a929294c09cb1cb6117627c
url=https://huggingface.co/bartowski/mistralai_Mistral-Small-3.2-24B-Instruct-2506-GGUF/resolve/d94827f7c7d3d36a4f9bf97bd6323a7f6f923884/mistralai_Mistral-Small-3.2-24B-Instruct-2506-Q4_K_M.gguf
if ! printf '%s  %s\n' "$sha" "$file" | sha256sum -c --status; then
  curl --fail --location --retry 3 --output "$file.part" "$url"
  printf '%s  %s\n' "$sha" "$file.part" | sha256sum -c
  mv "$file.part" "$file"
fi
keyfile=$(mktemp)
printf '%s\n' "$HAFIZE_DEDICATED_CHAT_KEY" > "$keyfile"
unset HAFIZE_DEDICATED_CHAT_KEY
exec /app/llama-server --model "$file" --alias hafize-mistral-24b --host 0.0.0.0 --port 7860 --n-gpu-layers 99 --ctx-size 8192 --parallel 2 --api-key-file "$keyfile"
