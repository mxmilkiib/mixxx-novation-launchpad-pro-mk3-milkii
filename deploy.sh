#!/bin/bash
# deploy the working copy to the flat preset files Mixxx actually loads
# writes are atomic (temp + mv) so the Mixxx file watcher never reads a partial file
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DST_DIR="$(dirname "$SRC_DIR")"
STAMP="$(date +%Y%m%d_%H%M)"

deploy_file() {
  local name="$1"
  local src="$SRC_DIR/$name"
  local dst="$DST_DIR/$name"
  local tmp="$DST_DIR/.${name}.deploy-tmp"

  if [[ -f "$dst" ]] && cmp -s "$src" "$dst"; then
    echo "unchanged: $name"
    return
  fi

  if [[ -f "$dst" ]]; then
    cp -p "$dst" "$DST_DIR/${name}.bak_${STAMP}"
    echo "backup:   ${name}.bak_${STAMP}"
  fi

  cp "$src" "$tmp"
  mv "$tmp" "$dst"
  echo "deployed: $name"
}

deploy_file "LaunchpadProMK3.js"
deploy_file "LaunchpadProMK3.midi.xml"
