#!/bin/sh
set -eu
umask 077
profile="${HAFIZE_GPU_PROFILE:-gemma26}"
mtp="${HAFIZE_MTP_ENABLED:-false}"
case "$mtp" in true|false) ;; *) echo 'Invalid MTP configuration'; exit 1;; esac
case "$profile" in
  gemma4)
    alias=hafize-gemma-e4b; repo=ggml-org/gemma-4-E4B-it-GGUF
    rev=8903cb408c7df39cde2ed15fac397e6d7be92951
    main=gemma-4-E4B-it-Q4_0.gguf; hash=a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2
    folder=gemma4; gpu_mib=11000; free_mib=10000; disk_kb=5500000; ctx=4096; parallel=2 ;;
  gemma26)
    alias=hafize-gemma-26b; repo=ggml-org/gemma-4-26B-A4B-it-GGUF
    rev=1ca99aae748b4b01f609fa51eb23682ee5f00b85
    main=gemma-4-26B-A4B-it-Q4_0.gguf; hash=d208665ab1cd3a69f7a9a4bc59430e8448c8093d9b06334f566ac59d6d504a03
    folder=gemma4; gpu_mib=23000; free_mib=21000; disk_kb=16000000; ctx=8192; parallel=2 ;;
  gemma31)
    alias=hafize-gemma-31b; repo=ggml-org/gemma-4-31B-it-GGUF
    rev=f39d380138390ea246513ff0f087352f3cfc3a1b
    main=gemma-4-31B-it-Q4_0.gguf; hash=031dc1c5fa9c5a0abbf3c39c5173fb2af65f5ac2dc2a090268561d3c72dcd834
    folder=gemma4; gpu_mib=31000; free_mib=28000; disk_kb=20000000; ctx=8192; parallel=2 ;;
  qwen80)
    alias=hafize-qwen-80b; repo=unsloth/Qwen3-Next-80B-A3B-Instruct-GGUF
    rev=82deff9b2835905bf54935b91e71ea071803af81
    main=Qwen3-Next-80B-A3B-Instruct-Q4_K_M.gguf; hash=f73551b55e3796526c37772c96227151fa11af328802b8f9865d635104e280fd
    folder=qwen3-next; gpu_mib=76000; free_mib=70000; disk_kb=54000000; ctx=8192; parallel=1 ;;
  *) echo 'Invalid GPU profile'; exit 1 ;;
esac
[ "$mtp" = false ] || [ "$profile" = gemma26 ] || { echo 'MTP only supported by the Gemma 26B profile'; exit 1; }
source="${HAFIZE_MODEL_SOURCE:-public}"
case "$source" in public|bucket) ;; *) echo 'Invalid model source'; exit 1;; esac
if [ "${1:-}" = --profile-info ] && [ "$#" -eq 1 ]; then
  printf '%s|%s|%s|%s|%s|%s|%s|%s\n' "$profile" "$alias" "$folder/$main" "$hash" "$gpu_mib" "$ctx" "$parallel" "$source"
  exit 0
fi
# Preflight is deliberately non-downloading: it checks the approved host before
# a 48.5 GB transfer and does not require or print service credentials.
preflight=false
if [ "${1:-}" = --preflight ] && [ "$#" -eq 1 ]; then preflight=true
else [ "$#" -eq 0 ] || exit 1; fi
if [ "$preflight" = false ]; then
: "${HAFIZE_DEDICATED_CHAT_KEY:?Configure the Space secret before startup}"
case "$HAFIZE_DEDICATED_CHAT_KEY" in *[!A-Za-z0-9_-]*) echo 'Invalid service key'; exit 1;; esac
[ "${#HAFIZE_DEDICATED_CHAT_KEY}" -ge 32 ] && [ "${#HAFIZE_DEDICATED_CHAT_KEY}" -le 256 ] || exit 1
fi
if ! command -v nvidia-smi >/dev/null || ! nvidia-smi --query-gpu=memory.total,memory.free --format=csv,noheader,nounits | awk -F, -v t="$gpu_mib" -v f="$free_mib" '$1+0>=t && $2+0>=f {ok=1} END{exit !ok}'; then
  echo "Insufficient GPU memory for $profile; no model download performed."
  exit 1
fi
MODEL_DIR="${HAFIZE_MODEL_DIR:-/models}"
mkdir -p "$MODEL_DIR"
server=/app/llama-server
test -x "$server"
if [ "$preflight" = true ]; then
  dest="$MODEL_DIR/$main"
  if [ -f "$dest" ] && printf '%s  %s\n' "$hash" "$dest" | sha256sum -c --status; then
    echo "PREFLIGHT_OK profile=$profile model_cached=true"
  else
    avail=$(df -Pk "$MODEL_DIR" | awk 'END{print $4}')
    [ "$avail" -ge "$disk_kb" ] || { echo 'Insufficient free model disk'; exit 1; }
    if [ "$source" = bucket ]; then
      [ -r "/hafize-archive/$folder/$main" ] || { echo 'Required archive object missing'; exit 1; }
    fi
    echo "PREFLIGHT_OK profile=$profile model_cached=false"
  fi
  exit 0
fi
base="https://huggingface.co/$repo/resolve/$rev"
download_verified() {
  name="$1"; expected="$2"; minimum_kb="$3"
  dest="$MODEL_DIR/$name"
  if [ -f "$dest" ] && printf '%s  %s\n' "$expected" "$dest" | sha256sum -c --status; then return; fi
  avail=$(df -Pk "$MODEL_DIR" | awk 'END{print $4}')
  [ "$avail" -ge "$minimum_kb" ] || { echo 'Insufficient free model disk'; exit 1; }
  rm -f "$dest.part"
  if [ "$source" = bucket ]; then
    # Read-only owner-mounted volume; no broad write token needed at runtime.
    origin="/hafize-archive/$folder/$name"
    [ -f "$origin" ] || { echo 'Required archive object missing'; exit 1; }
    cp "$origin" "$dest.part"
  else
    curl --fail --location --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 20 --output "$dest.part" "$base/$name"
  fi
  if ! printf '%s  %s\n' "$expected" "$dest.part" | sha256sum -c; then rm -f "$dest.part"; exit 1; fi
  mv "$dest.part" "$dest"
}
download_verified "$main" "$hash" "$disk_kb"
set -- --model "$MODEL_DIR/$main" --alias "$alias" --host 0.0.0.0 --port 7860 --n-gpu-layers all --ctx-size "$ctx" --parallel "$parallel" --reasoning off
if [ "$mtp" = true ]; then
  "$server" --help 2>&1 | grep -q 'draft-mtp' || { echo 'MTP unsupported by this image'; exit 1; }
  draft=mtp-gemma-4-26B-A4B-it-Q4_0.gguf
  download_verified "$draft" e00b0ce326d03d8f6f6972ad2320fe90b6ff25a3da5fc51bec15efe283052aa2 500000
  set -- "$@" --spec-type draft-mtp --spec-draft-model "$MODEL_DIR/$draft" --spec-draft-n-max 4
fi
keyfile=$(mktemp)
printf '%s\n' "$HAFIZE_DEDICATED_CHAT_KEY" > "$keyfile"
unset HAFIZE_DEDICATED_CHAT_KEY
echo "Starting $alias; MTP=$mtp; source=$source"
exec "$server" "$@" --api-key-file "$keyfile"
