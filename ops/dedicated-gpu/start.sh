#!/bin/sh
set -eu
umask 077
: "${HAFIZE_DEDICATED_CHAT_KEY:?Configure the Space secret before startup}"
case "$HAFIZE_DEDICATED_CHAT_KEY" in *[!A-Za-z0-9_-]*) echo 'Invalid service key'; exit 1;; esac
[ "${#HAFIZE_DEDICATED_CHAT_KEY}" -ge 32 ] && [ "${#HAFIZE_DEDICATED_CHAT_KEY}" -le 256 ] || exit 1
mtp="${HAFIZE_MTP_ENABLED:-false}"
case "$mtp" in true|false) ;; *) echo 'Invalid MTP configuration'; exit 1;; esac
if ! command -v nvidia-smi >/dev/null || ! nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | awk '$1>=23000 {ok=1} END{exit !ok}'; then
  echo 'Dedicated GPU with at least 24 GB VRAM required; no model download performed.'
  exit 1
fi
MODEL_DIR="${HAFIZE_MODEL_DIR:-/models}"
mkdir -p "$MODEL_DIR"
server=/app/llama-server
test -x "$server"
rev=1ca99aae748b4b01f609fa51eb23682ee5f00b85
base="https://huggingface.co/ggml-org/gemma-4-26B-A4B-it-GGUF/resolve/$rev"
download_verified() {
  name="$1"; expected="$2"; minimum_kb="$3"
  dest="$MODEL_DIR/$name"
  if printf '%s  %s\n' "$expected" "$dest" | sha256sum -c --status; then return; fi
  avail=$(df -Pk "$MODEL_DIR" | awk 'END{print $4}')
  [ "$avail" -ge "$minimum_kb" ] || { echo 'Insufficient free model disk'; exit 1; }
  rm -f "$dest.part"
  curl --fail --location --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 20 --output "$dest.part" "$base/$name"
  if ! printf '%s  %s\n' "$expected" "$dest.part" | sha256sum -c; then rm -f "$dest.part"; exit 1; fi
  mv "$dest.part" "$dest"
}
main=gemma-4-26B-A4B-it-Q4_0.gguf
draft=mtp-gemma-4-26B-A4B-it-Q4_0.gguf
download_verified "$main" d208665ab1cd3a69f7a9a4bc59430e8448c8093d9b06334f566ac59d6d504a03 16000000
keyfile=$(mktemp)
printf '%s\n' "$HAFIZE_DEDICATED_CHAT_KEY" > "$keyfile"
unset HAFIZE_DEDICATED_CHAT_KEY
set -- --model "$MODEL_DIR/$main" --alias hafize-gemma-26b --host 0.0.0.0 --port 7860 --n-gpu-layers 99 --ctx-size 8192 --parallel 2 --api-key-file "$keyfile" --reasoning off
if [ "$mtp" = true ]; then
  "$server" --help 2>&1 | grep -q 'draft-mtp' || { echo 'MTP unsupported by this image'; exit 1; }
  download_verified "$draft" e00b0ce326d03d8f6f6972ad2320fe90b6ff25a3da5fc51bec15efe283052aa2 500000
  set -- "$@" --spec-type draft-mtp --spec-draft-model "$MODEL_DIR/$draft" --spec-draft-n-max 4
fi
echo "Starting Gemma 4 26B-A4B; MTP=$mtp"
exec "$server" "$@"
