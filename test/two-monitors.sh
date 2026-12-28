#!/usr/bin/env bash
# Tests the panel buttons on a second monitor, where Multi Monitor Bar mirrors the panel (~30 s, separate invisible GNOME Shell).
# Downloads that extension from extensions.gnome.org, or set MMB_ZIP to a local copy. Run ./build.sh first.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
export U=vinyl-panel@felipevideiraa.github.io M=multi-monitors-bar@frederykabryan OUT="${OUT:-$HERE/test-output}"
if [ "${1:-}" != --inside ]; then
  [ -f "$HERE/$U.shell-extension.zip" ] || { echo "Run ./build.sh first"; exit 1; }
  T="$(mktemp -d)"; trap 'sleep .5; rm -rf "$T"' EXIT; mkdir -m700 "$T/run"; mkdir -p "$OUT"
  if [ -z "${MMB_ZIP:-}" ]; then
    MMB_ZIP="$T/mmb.zip"; V="$(gnome-shell --version | grep -oE '[0-9]+' | head -1)"
    curl -fsSL "https://extensions.gnome.org/download-extension/$M.shell-extension.zip?shell_version=$V" -o "$MMB_ZIP" || exit 1
  fi
  export XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" XDG_RUNTIME_DIR="$T/run"
  unset WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS
  E="$XDG_DATA_HOME/gnome-shell/extensions"; mkdir -p "$E/$U" "$E/$M"
  python3 -m zipfile -e "$HERE/$U.shell-extension.zip" "$E/$U"; python3 -m zipfile -e "$MMB_ZIP" "$E/$M"
  for i in "$U" "$M"; do glib-compile-schemas "$E/$i/schemas"; done
  timeout 60 dbus-run-session -- "$0" --inside 2>"$OUT/two-bus.log"; r=$?
  echo "--- extension errors in the shell log"; grep -iE "vinyl|multi-monitors" "$OUT/two-shell.log" | head -20
  exit $r
fi
gsettings set org.gnome.shell welcome-dialog-last-shown-version 99
gsettings set org.gnome.shell enabled-extensions "['$U','$M']"
P=/org/gnome/shell/extensions/multi-monitors-bar
dconf write $P/show-indicator false; dconf write $P/force-workspaces-on-all-displays false; dconf write $P/show-overview-on-extended-monitors false
gnome-shell --headless --unsafe-mode --virtual-monitor 1920x1080 --virtual-monitor 1920x1080 >"$OUT/two-shell.log" 2>&1 & SH=$!
gjs -m "$HERE/test/fake-player.js" youtube-music-test 'Test Music' full >"$OUT/two-cmd.log" 2>&1 & PL=$!
trap 'kill $PL $SH 2>/dev/null' EXIT
failures=0
ok() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected [$3], got [$2]"; failures=$((failures+1)); fi; }
js() { gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "$1" 2>&1 | sed -E "s/^\((true|false), '(.*)'\)$/\2/; s/^\"(.*)\"$/\1/"; }
shot() { gdbus call --session -d org.gnome.Shell.Screenshot -o /org/gnome/Shell/Screenshot -m org.gnome.Shell.Screenshot.Screenshot false false "$OUT/$1.png" >/dev/null; }
last() { sleep .7; grep CMD "$OUT/two-cmd.log" | tail -1; }
# The pointer changes monitors below the panel (y=500): GNOME has a barrier at panel height.
for _ in $(seq 40); do [ "$(js "Main.panel.statusArea['$U']?.visible")" = true ] && break; sleep .5; done
js "Main.overview.hide(); globalThis.Clutter=imports.gi.Clutter;
globalThis.I=()=>Main.panel.statusArea['$U'];
globalThis.find=a=>a._sourceIndicator===I()?a:a.get_children().map(find).find(Boolean);
globalThis.C=()=>find(Main.layoutManager.uiGroup);
globalThis.V=Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
globalThis.T=()=>GLib.get_monotonic_time();
globalThis.go=a=>{const [x,y]=a.get_transformed_position(),o=I().get_transformed_position(),c=C().get_transformed_position();const px=c[0]+x-o[0]+a.width/2;V.notify_absolute_motion(T(),px,500);V.notify_absolute_motion(T(),px,c[1]+C().height/2)};
globalThis.click=a=>{go(a);GLib.timeout_add(0,80,()=>{V.notify_button(T(),1,1);return false});GLib.timeout_add(0,160,()=>{V.notify_button(T(),1,0);return false})};
globalThis.B=i=>I()._buttons.get_children()[i];1" >/dev/null
for _ in $(seq 16); do [ "$(js '!!C()')" = true ] && break; sleep .5; done; sleep 2
ok "copy on the second monitor" "$(js 'C().get_transformed_position()[0] >= 1920 || I().get_transformed_position()[0] >= 1920')" true
round() {
  js 'click(B(1))' >/dev/null; ok "$1: pause" "$(last)" "CMD Paused"
  js 'click(B(1))' >/dev/null; ok "$1: play" "$(last)" "CMD Playing"
  js 'click(B(2))' >/dev/null; ok "$1: next" "$(last)" "CMD next"
  js 'click(B(0))' >/dev/null; ok "$1: previous" "$(last)" "CMD previous"
  js 'go(B(1))' >/dev/null; sleep .4; ok "$1: only the button under the pointer lights up" "$(js 'I()._buttons.get_children().map(b=>b.hover).join()')" false,true,false
  js 'V.notify_absolute_motion(T(),2500,600)' >/dev/null; sleep .4; ok "$1: goes out on leave" "$(js 'I()._buttons.get_children().some(b=>b.hover)')" false
  ok "$1: buttons do not open the card" "$(js 'I().menu.isOpen')" false
}
round normal; shot two-buttons
js 'go(I()._open); V.notify_discrete_scroll(T(),Clutter.ScrollDirection.DOWN,Clutter.ScrollSource.WHEEL)' >/dev/null
ok "scrolling changes the volume" "$(last | awk '{print $2}')" volume; sleep 1.5
js 'click(I()._open)' >/dev/null; sleep 1.5; ok "clicking the track opens the card" "$(js 'I().menu.isOpen')" true; shot two-card
js 'I().menu.close()' >/dev/null; sleep 1
gnome-extensions disable $U; sleep 1; gnome-extensions enable $U; sleep 3; js 'click(B(1))' >/dev/null; sleep 1; js 'click(B(1))' >/dev/null; sleep 1
round "re-enabled"
exit $failures
