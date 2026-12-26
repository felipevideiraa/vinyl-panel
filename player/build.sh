#!/usr/bin/env bash
# Builds the snap without snapcraft: ./build.sh  |  ./build.sh --install   (needs npm and snapd; amd64 only)
set -euo pipefail
cd "$(dirname "$0")"
NAME=vinyl-player; VERSION="$(sed -n "s/^version: '\(.*\)'/\1/p" snap/snap.yaml)"
NPM=build/npm; PRIME=build/prime
mkdir -p $NPM; cp app/package*.json $NPM/
(cd $NPM; npm ci --no-fund --no-audit; npx electron --version) # the second command downloads Electron
rm -rf $PRIME; mkdir -p $PRIME/{app/resources/app,meta/gui,snap/command-chain,gnome-platform,gpu-2404,data-dir/{themes,icons,sounds}}
cp -a $NPM/node_modules/electron/dist/. $PRIME/app/
mv $PRIME/app/electron $PRIME/app/$NAME; rm -f $PRIME/app/chrome-sandbox $PRIME/app/resources/default_app.asar
R=$PRIME/app/resources/app
cp app/*.js app/package*.json $R/; cp snap/gui/$NAME.png $R/icon.png; cp LICENSE $R/
(cd $R; npm ci --omit=dev --omit=optional --ignore-scripts --no-fund --no-audit; rm -f package-lock.json)
cp snap/snap.yaml $PRIME/meta/; cp snap/gui/* $PRIME/meta/gui/; cp snap/command-chain/* $PRIME/snap/command-chain/
chmod 755 $PRIME/snap/command-chain/*; chmod -R u+rwX,go+rX $PRIME
snap pack $PRIME . >/dev/null
echo "Built: $PWD/${NAME}_${VERSION}_amd64.snap"
if [ "${1:-}" = --install ]; then
  sudo snap install --dangerous "${NAME}_${VERSION}_amd64.snap"
  # A snap installed from a file does not connect these by itself.
  for i in browser-support audio-playback gnome-46-2404 gpu-2404 gtk-3-themes icon-themes sound-themes; do sudo snap connect "$NAME:$i" || true; done
fi
