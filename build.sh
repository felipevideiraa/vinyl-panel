#!/usr/bin/env bash
# Builds the installable package: ./build.sh  |  ./build.sh --install
set -euo pipefail
cd "$(dirname "$0")"
UUID="$(sed -n 's/.*"uuid": "\(.*\)".*/\1/p' src/metadata.json)"
extra=(--extra-source=icons)
for f in src/*.js; do f="${f#src/}"; case "$f" in extension.js|prefs.js) ;; *) extra+=("--extra-source=$f") ;; esac; done
gnome-extensions pack src --force --out-dir=. --podir=../po --extra-source=../LICENSE "${extra[@]}"
echo "Built: $PWD/$UUID.shell-extension.zip"
if [ "${1:-}" = --install ]; then
  gnome-extensions install --force "$UUID.shell-extension.zip"
  echo "Installed. Log out and back in, then run: gnome-extensions enable $UUID"
fi
