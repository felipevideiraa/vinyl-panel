#!/usr/bin/env bash
# Runs the built app in a separate, invisible GNOME Shell and drives it over MPRIS, like GNOME does (~1 min, plus ads).
# Muted, with a throwaway profile. Needs the network. Tests the app unpacked, outside the snap confinement.
# EXTENSION=<vinyl-panel zip> also loads the Vinyl Panel extension.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; export OUT="${OUT:-$HERE/test-output}" X=vinyl-panel@felipevideiraa.github.io
if [ "${1:-}" != --inside ]; then
  T="$(mktemp -d)"; trap 'sleep .5; rm -rf "$T"' EXIT; mkdir -m700 "$T/run"; mkdir -p "$OUT"
  export XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" XDG_RUNTIME_DIR="$T/run" SNAP_USER_COMMON="$T/common"
  mkdir -p "$SNAP_USER_COMMON"; unset WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS LANGUAGE LC_ALL
  if [ -n "${EXTENSION:-}" ]; then D="$XDG_DATA_HOME/gnome-shell/extensions/$X"; mkdir -p "$D"; python3 -m zipfile -e "$EXTENSION" "$D"; glib-compile-schemas "$D/schemas"; fi
  timeout 125 dbus-run-session -- "$0" --inside 2>"$OUT/bus.log"; exit $?
fi
D=org.mpris.MediaPlayer2.vinyl-player; O=/org/mpris/MediaPlayer2; P=org.mpris.MediaPlayer2.Player
gsettings set org.gnome.shell enabled-extensions "['$X']"; gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell welcome-dialog-last-shown-version 99
gnome-shell --headless --unsafe-mode --virtual-monitor 1280x800 >"$OUT/shell.log" 2>&1 & SH=$!
for _ in $(seq 40); do gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval 'Main.overview.hide()' >/dev/null 2>&1 && break; sleep .3; done
export WAYLAND_DISPLAY="$(cd "$XDG_RUNTIME_DIR"; ls -d wayland-? | head -1)"
VINYL_TEST=1 VINYL_URL="${VINYL_URL:-https://music.youtube.com/watch?v=fJ9rUzIMcZQ}" "$HERE/build/prime/app/vinyl-player" --no-sandbox --ozone-platform=wayland >"$OUT/app.log" 2>&1 & A=$!
trap 'kill $A $SH 2>/dev/null' EXIT
failures=0
prop() { gdbus call --session -d $D -o $O -m org.freedesktop.DBus.Properties.Get "${2:-$P}" "$1" 2>&1; }
setp() { gdbus call --session -d $D -o $O -m org.freedesktop.DBus.Properties.Set $P "$1" "$2" >/dev/null 2>&1; }
cmd() { gdbus call --session -d $D -o $O -m "$P.$1" -- "${@:2}" >/dev/null 2>&1; }
js() { gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "$1" 2>&1; }
shot() { gdbus call --session -d org.gnome.Shell.Screenshot -o /org/gnome/Shell/Screenshot -m org.gnome.Shell.Screenshot.Screenshot false false "$OUT/$1.png" >/dev/null; }
wait_for() { local d=$1; shift; local end=$((SECONDS+${MAX:-6})); until "$@"; do if [ $SECONDS -ge $end ]; then echo "FAIL  $d"; failures=$((failures+1)); return 1; fi; sleep .3; done; echo "ok    $d"; }
has() { prop "$1" "${3:-$P}" | grep -q "$2"; }
title() { prop Metadata | grep -oP "'xesam:title': <\K.*?(?=>)"; }
changed() { local t; t="$(title)"; [ -n "$t" ] && [ "$t" != "$1" ]; }
song() { [ "$(prop Metadata | grep -oP "'mpris:length': <int64 \K[0-9]+")" -gt 60000000 ] 2>/dev/null; }
MAX=15 wait_for "appears as Vinyl Player" has Identity "Vinyl Player" org.mpris.MediaPlayer2 || { tail -5 "$OUT/app.log"; exit 1; }
MAX=20 wait_for "plays" has PlaybackStatus Playing || { shot window; tail -5 "$OUT/app.log"; exit 1; }
# Without an account an ad may play first, and the position of the track stays at zero until it ends.
started() { song && has CanSeek true && [ "$(prop Position | grep -oE '[0-9]{4,}')" -gt 3000000 ] 2>/dev/null; }
MAX=70 wait_for "track playing (after any ads)" started; title
cmd Pause; wait_for "pause" has PlaybackStatus Paused; cmd PlayPause; wait_for "play" has PlaybackStatus Playing
cmd Seek 60000000; far() { [ "$(prop Position | grep -oE '[0-9]{4,}')" -gt 55000000 ] 2>/dev/null; }; wait_for "seek" far
for m in Track Playlist None; do setp LoopStatus "<'$m'>"; wait_for "repeat $m" has LoopStatus "$m"; done
for v in true false; do setp Shuffle "<$v>"; wait_for "shuffle $v" has Shuffle $v; done
setp Volume "<0.5>"; wait_for "volume" has Volume "0.5"
if [ -n "${EXTENSION:-}" ]; then
  I="Main.panel.statusArea['$X']"
  shown() { js "$I?.visible && $I._player.state.app" | grep -q "Vinyl Player"; }; wait_for "shown by the extension, by default" shown
  js "$I.menu.open(); 1" >/dev/null; sleep 2; liked() { js "$I._card._like.visible" | grep -q "(true, 'true')"; }; wait_for "like button offered" liked
fi
shot window; [ -n "${EXTENSION:-}" ] && js "$I.menu.close(); 1" >/dev/null
t=$(title); cmd Next; wait_for "next" changed "$t"; t=$(title); sleep 1; cmd Previous; wait_for "previous" changed "$t"
n=$(gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus -m org.freedesktop.DBus.ListNames | grep -o "org.mpris.MediaPlayer2[^']*" | wc -l)
one() { [ "$n" = 1 ]; }; MAX=0 wait_for "a single player on the bus" one
gdbus call --session -d $D -o $O -m org.mpris.MediaPlayer2.Quit >/dev/null 2>&1; gone() { ! kill -0 $A 2>/dev/null; }; wait_for "quits" gone
exit $failures
