#!/usr/bin/env bash
# Runs test/run.sh with the GNOME Shell of another Ubuntu release: test/on-ubuntu.sh noble   (noble = 24.04, GNOME 46)
# No root and nothing installed: signed packages are unpacked into ~/.cache/vinyl-panel-test (~1.5 GB each) and run with bubblewrap.
# Needs an Ubuntu host with bwrap. --prepare only unpacks. Run ./build.sh first.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; R="${1:?release name, such as noble}"
C="$HOME/.cache/vinyl-panel-test/$R"; ROOT="$C/root"
if [ ! -f "$C/ready" ]; then
  MIRROR="${MIRROR:-http://archive.ubuntu.com/ubuntu}"
  curl -fsI "$MIRROR/dists/$R/InRelease" >/dev/null || MIRROR=http://old-releases.ubuntu.com/ubuntu
  mkdir -p "$C"/{lists/partial,cache/archives/partial,etc,debs} "$ROOT"/{usr/{bin,sbin,lib,lib64},etc,var,run,tmp,proc,dev,home}; : >"$C/status"
  for d in bin sbin lib lib64; do ln -sfn "usr/$d" "$ROOT/$d"; done
  for s in "$R" "$R-updates" "$R-security"; do
    echo "deb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] $MIRROR $s main universe"; done >"$C/etc/sources.list"
  cat >"$C/apt.conf" <<A
Dir::State "$C"; Dir::State::Lists "$C/lists"; Dir::State::status "$C/status"; Dir::Cache "$C/cache";
Dir::Etc::sourcelist "$C/etc/sources.list"; Dir::Etc::sourceparts "/dev/null"; Dir::Etc::preferencesparts "/dev/null"; Dir::Etc::preferences "/dev/null";
APT::Architecture "amd64"; APT::Architectures "amd64"; APT::Install-Recommends "false"; APT::Get::AllowUnauthenticated "false"; Debug::NoLocking "true";
A
  export APT_CONFIG="$C/apt.conf"
  apt-get -qq update
  apt-get -qq -y --download-only install bash libc-bin coreutils grep sed mawk findutils procps python3 gjs dbus-daemon gnome-shell \
    gnome-shell-extension-prefs libglib2.0-bin libglib2.0-dev-bin gir1.2-soup-3.0 gir1.2-adw-1 gsettings-desktop-schemas yaru-theme-gnome-shell \
    adwaita-icon-theme fonts-ubuntu libgl1-mesa-dri libegl-mesa0 libglx-mesa0 librsvg2-common glib-networking shared-mime-info >"$C/apt.log" 2>&1
  for d in "$C"/cache/archives/*.deb; do
    case "$d" in */base-files_*) ;; *) dpkg-deb -x "$d" "$ROOT" ;; esac # base-files brings the links created above
  done
  rm -rf "$C/cache/archives"
  # What the packages' install scripts would do.
  bwrap --bind "$ROOT" / --proc /proc --dev /dev --unshare-user --uid 0 --gid 0 /bin/bash -c '
    export PATH=/usr/sbin:/usr/bin; glib-compile-schemas /usr/share/glib-2.0/schemas; update-mime-database /usr/share/mime
    L=/usr/lib/x86_64-linux-gnu; $L/gdk-pixbuf-2.0/gdk-pixbuf-query-loaders --update-cache; $L/glib-2.0/gio-querymodules $L/gio/modules
    ln -sfn mawk /usr/bin/awk; fc-cache; true' >"$C/setup.log" 2>&1
  sed -i 's|</busconfig>|<apparmor mode="disabled"/></busconfig>|' "$ROOT/usr/share/dbus-1/session.conf" # not reachable from inside
  touch "$ROOT"/etc/{passwd,group,machine-id} "$C/ready" # the first three are mount points
fi
[ "${2:-}" = --prepare ] && exit 0
export OUT="${OUT:-$HERE/test-output/$R}"; mkdir -p "$OUT"
exec bwrap --ro-bind "$ROOT" / --proc /proc --dev /dev --dev-bind-try /dev/dri /dev/dri --ro-bind /sys /sys --tmpfs /tmp --perms 1777 --dir /tmp/.X11-unix --tmpfs /run \
  --ro-bind-try /run/dbus /run/dbus --ro-bind-try /run/systemd /run/systemd --ro-bind-try /run/udev /run/udev \
  --ro-bind /etc/passwd /etc/passwd --ro-bind /etc/group /etc/group --ro-bind /etc/machine-id /etc/machine-id \
  --tmpfs /home --dir "$HOME" --ro-bind "$HERE" "$HERE" --bind "$OUT" "$OUT" --unshare-pid --unshare-net --die-with-parent \
  --setenv PATH /usr/bin:/usr/sbin --setenv LANG C.UTF-8 "$HERE/test/run.sh"
