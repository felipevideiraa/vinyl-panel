# Vinyl Player

An unofficial window for YouTube Music on Linux, controlled from the GNOME panel, the lock screen and the media keys.

- Cover, track, previous, play and next in GNOME's own media controls (MPRIS), plus position, volume, shuffle and repeat.
- Music keeps playing when you close the window. `Ctrl+Q` quits.
- Press `Alt` for the menu, or right-click the dock icon to change the repeat mode.
- Goes well with [Vinyl Panel](../README.md), which shows the track next to the clock.
- English and Brazilian Portuguese.

## Signing in

On Google's sign-in page, this app identifies itself as Firefox, because Google does not allow signing in inside embedded browsers. On
YouTube Music it uses its own name. You do not need Firefox installed.

Google may block this at any time, and it may not agree with it. If you would rather not use it, open YouTube Music in a real browser:
Vinyl Panel can control it too, with **Any media player** selected in its preferences.

Without an account, YouTube may stop a track after less than a minute ("Something went wrong").

## Build and install

Needs `npm` and `snapd`, on a 64-bit Intel or AMD computer.

```bash
./build.sh --install
```

A snap built this way does not update itself. The browser engine inside it (Electron) gets security fixes often, so rebuild from time to time.

## Development

`./build.sh && test/run.sh` plays a track, muted, in a separate and invisible GNOME Shell. It needs GNOME, and tests the app outside the
snap confinement. Without an account, the "seek" check is expected to fail.

- `app/preload.js` reads the page, `app/mpris.js` publishes the player on D-Bus, `app/main.js` handles the window and the commands.
- If the site changes, the selectors `.next-button`, `.previous-button` and `#progress-bar` are the first to break.
- To update Electron, change it in `app/package.json` and run `npm install --package-lock-only` in `app/`.
- To translate, add a language to `app/i18n.js` and `snap/gui/vinyl-player.desktop`.

## License

[GPL-2.0-or-later](LICENSE). Not affiliated with or endorsed by Google or YouTube. YouTube Music is a trademark of Google LLC.
