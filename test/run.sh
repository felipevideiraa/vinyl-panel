#!/usr/bin/env bash
# Tests the packaged extension in a separate, invisible GNOME Shell (~40 s). Never touches your session or settings.
# No network needed. Screenshots go to $OUT (default: test-output/). Try other languages with LANG=pt_BR.UTF-8.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
export UUID; UUID="$(sed -n 's/.*"uuid": "\(.*\)".*/\1/p' "$HERE/src/metadata.json")"
export OUT="${OUT:-$HERE/test-output}"
if [ "${1:-}" != --inside ]; then
  [ -f "$HERE/$UUID.shell-extension.zip" ] || { echo "Run ./build.sh first"; exit 1; }
  T="$(mktemp -d)"; trap 'sleep .5; rm -rf "$T"' EXIT; mkdir -m700 "$T/run"; mkdir -p "$OUT"
  export XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" XDG_RUNTIME_DIR="$T/run"
  unset WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS LANGUAGE LC_ALL
  D="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"; mkdir -p "$D"
  python3 -m zipfile -e "$HERE/$UUID.shell-extension.zip" "$D"; glib-compile-schemas "$D/schemas"
  timeout 75 dbus-run-session -- "$0" --inside 2>"$OUT/bus.log"; r=$?
  echo "--- extension errors in the shell log"; grep -iE "vinyl|JS ERROR" "$OUT/shell.log" | head -20
  exit $r
fi
gsettings set org.gnome.shell enabled-extensions "['$UUID']"; gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell welcome-dialog-last-shown-version 99; gsettings set org.gnome.desktop.interface color-scheme prefer-dark
for k in picture-uri picture-uri-dark; do gsettings set org.gnome.desktop.background $k ''; done
gsettings set org.gnome.desktop.background primary-color '#3b4252'
gnome-shell --headless --unsafe-mode --virtual-monitor 1280x800 >"$OUT/shell.log" 2>&1 & SH=$!
gjs -m "$HERE/test/fake-player.js" youtube-music-test 'Test Music' full >"$OUT/cmd.log" 2>&1 & A=$!
gjs -m "$HERE/test/fake-player.js" radio 'Test Radio' basic >"$OUT/radio.log" 2>&1 & B=$!
trap 'kill $A $B $SH 2>/dev/null' EXIT
failures=0
ok() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected [$3], got [$2]"; failures=$((failures+1)); fi; }
js() { gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "$1" 2>&1 | sed -E "s/^\((true|false), '(.*)'\)$/\2/; s/^\"(.*)\"$/\1/"; }
shot() { gdbus call --session -d org.gnome.Shell.Screenshot -o /org/gnome/Shell/Screenshot -m org.gnome.Shell.Screenshot.Screenshot false false "$OUT/$1.png" >/dev/null; }
last() { sleep .6; grep CMD "$OUT/cmd.log" | tail -1; }
case "$LANG" in pt_BR*) PAUSE=Pausar ;; *) PAUSE=Pause ;; esac
for _ in $(seq 40); do [ "$(js "Main.panel.statusArea['$UUID']?.visible")" = true ] && break; sleep .5; done
for _ in $(seq 20); do [ "$(js 'Main.layoutManager._startingUp')" = false ] && break; sleep .3; done
js "globalThis.ind=()=>Main.panel.statusArea['$UUID']; globalThis.I=ind(); Main.overview.hide(); globalThis.C=I._card; globalThis.S=I._settings;
globalThis.Clutter=imports.gi.Clutter; globalThis.clock=Main.panel.statusArea.dateMenu.container;
globalThis.centered=()=>Math.abs(clock.get_transformed_position()[0]+clock.width/2-global.stage.width/2)<=1;
globalThis.gap=()=>ind().container.get_transformed_position()[0]-clock.get_transformed_position()[0]-clock.width;
globalThis.V=Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
globalThis.click=(a,fx=0.5)=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();const T=()=>GLib.get_monotonic_time();
V.notify_absolute_motion(T(),x+w*fx,y+h/2);GLib.timeout_add(0,80,()=>{V.notify_button(T(),1,1);return false});GLib.timeout_add(0,160,()=>{V.notify_button(T(),1,0);return false})};1" >/dev/null
sleep 1
ok "track in the panel, other players ignored" "$(js 'I._text.text')" "Paper Lanterns – The Night Trams"
ok "translated" "$(js 'I._play.accessible_name')" "$PAUSE"
ok "right of the clock" "$(js 'gap()>=0 && gap()<=12')" true
ok "clock stays centered" "$(js 'centered()')" true
js "const b=Main.panel._centerBox; b.remove_child(clock); b.insert_child_at_index(clock,0); 1" >/dev/null; sleep .4
ok "order survives the clock being put back (unlock)" "$(js 'gap()>=0 && gap()<=12 && centered()')" true
js 'click(I._play)' >/dev/null; ok "pause from the panel" "$(last)" "CMD Paused"
ok "panel button does not open the card" "$(js 'I.menu.isOpen')" false
js 'click(I._play)' >/dev/null; ok "play from the panel" "$(last)" "CMD Playing"
js 'click(I._open)' >/dev/null; sleep 2; ok "clicking the track opens the card" "$(js 'I.menu.isOpen')" true
ok "cover loaded" "$(js '!!C._image')" true
ok "vinyl spins" "$(js 'C._cover.rotation_angle_z > 0')" true
shot card
js 'click(C._repeat)' >/dev/null; ok "repeat all" "$(last)" "CMD loop Playlist"
js 'click(C._repeat)' >/dev/null; ok "repeat track" "$(last)" "CMD loop Track"
js 'click(C._shuffle)' >/dev/null; ok "shuffle" "$(last)" "CMD shuffle true"
js 'click(C._like)' >/dev/null; ok "like" "$(last)" "CMD like"
js 'click(C._progress)' >/dev/null; ok "seek to the middle (~177 s)" "$(last | awk '{print $2, ($3>170 && $3<184)}')" "position 1"
js "I._network._download=async u=>{globalThis.asked=u;return new GLib.Bytes(new TextEncoder().encode(JSON.stringify([{duration:354,syncedLyrics:['[00:01.00]One light above the river','[00:02.50]Two lights along the way','[59:00.00]End'].join(String.fromCharCode(10))}])))};1" >/dev/null
js 'click(C._lyricsButton)' >/dev/null; sleep 1; ok "synced lyrics" "$(js 'C._lines[1].text')" "Two lights along the way"; shot lyrics
js "I._player.next()" >/dev/null; sleep 1; ok "next track" "$(js 'C._title.text.slice(0,16)')" "A Very Long Song"
ok "lyrics query without noise" "$(js 'asked.includes("Official")')" false
js "S.set_boolean('vinyl',false)" >/dev/null; sleep .5; shot square
js 'V.notify_absolute_motion(GLib.get_monotonic_time(),...I._open.get_transformed_position().map(v=>v+10)); I.menu.close(); 1' >/dev/null; sleep .6
ok "nothing runs while closed" "$(js 'C._spin.is_playing() || !!C._timer')" false
js 'V.notify_discrete_scroll(GLib.get_monotonic_time(),Clutter.ScrollDirection.DOWN,Clutter.ScrollSource.WHEEL)' >/dev/null
ok "scrolling changes the volume" "$(last)" "CMD volume 0.75"
gnome-extensions prefs "$UUID"; sleep 3; shot preferences
ok "preferences open" "$(js 'global.get_window_actors().some(a=>a.meta_window.title==="Vinyl Panel")')" true
js "global.get_window_actors().forEach(a=>a.meta_window.delete(global.get_current_time()));1" >/dev/null
for p in before-clock left right after-clock; do js "S.set_string('position','$p')" >/dev/null; sleep .5; ok "position $p, clock centered" "$(js 'ind().visible && centered()')" true; done
js "S.set_string('players','any')" >/dev/null; sleep .4; ok "any player: keeps the current one" "$(js 'ind()._player.state.app')" "Test Music"
js "ind()._player.playPause()" >/dev/null; sleep .8; ok "any player: follows the one playing" "$(js 'ind()._player.state.app')" "Test Radio"
js 'click(ind()._open)' >/dev/null; sleep 1; shot basic
ok "unsupported controls are hidden" "$(js '["_like","_shuffle","_repeat","_progress"].some(k=>ind()._card[k].visible)')" false
js "S.set_string('players','youtube-music')" >/dev/null; kill $A; sleep .8
ok "leaves the panel when the app closes" "$(js 'ind().visible')" false; ok "clock centered without a track" "$(js 'centered()')" true
gnome-extensions disable "$UUID"; sleep .8
ok "disabling cleans everything" "$(js "ind()===undefined && Main.panel._centerBox.get_children().length===1")" true
exit $failures
