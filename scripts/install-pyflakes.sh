#!/usr/bin/env bash
# Installs python3 + pyflakes for the static checker steps.
# A third-party apt list on the runner image (for example packages.microsoft.com answering 403)
# makes "apt-get update" exit non-zero even though the Ubuntu indexes were refreshed. That used to
# fail the whole quality job before any Hafize test ran. Here a failed update is only a warning,
# the install is retried, and the step still fails if pyflakes is really missing afterwards.
set -u
if python3 -m pyflakes --version >/dev/null 2>&1; then
  echo "pyflakes already installed"; exit 0
fi
for attempt in 1 2 3; do
  if ! sudo apt-get update; then
    echo "::warning::apt-get update reported an error (attempt $attempt); trying the install with the indexes that did refresh"
  fi
  if sudo apt-get install -y --no-install-recommends python3 python3-pyflakes; then
    break
  fi
  sleep $((attempt * 10))
done
python3 -m pyflakes --version
