# Vinyl Panel

**English** | [Português (Brasil)](README.pt-BR.md)

A GNOME Shell extension that puts YouTube Music next to the clock: current track, controls and a card with a spinning vinyl cover.

![The track next to the clock, and the open card with and without lyrics](docs/screenshot.png)

- Current track and previous / play / next buttons in the top bar. The clock stays centered.
- Click the track to open the card: spinning cover, wavy progress bar, shuffle and repeat.
- Scroll over the track to change the volume.
- Optional synced lyrics.
- Leaves the panel when the player closes. Nothing runs in the background while the card is closed.
- English and Brazilian Portuguese.

## Which players work

Any app that exposes the standard Linux media controls (MPRIS). By default only Vinyl Player and apps with "YouTube Music" in
their name are shown.
Using it in a browser, or with another app? Choose **Any media player** in the preferences.

Shuffle, repeat, volume and seeking only appear or work when the player offers them. The like button needs a `ToggleLike` method on the
player's `org.mpris.MediaPlayer2.Player` interface, which is not part of the MPRIS standard, so most players will not show it.

## Install

Requires GNOME 46 to 50 (Ubuntu 24.04 to 26.04), plus `git` and `gettext`.

```bash
git clone https://github.com/felipevideiraa/vinyl-panel.git
cd vinyl-panel
./build.sh --install
```

Log out and back in, then turn on **Vinyl Panel** in the Extensions app.

## Vinyl Player, the companion app

[`player/`](player/) has the source of Vinyl Player, an unofficial YouTube Music window that supports every control of the card, including like,
shuffle and repeat. It is optional: the extension works without it.

- **Snap:** `vinyl-player` was sent to the Snap Store and is waiting for review, so it cannot be installed from there yet. Until then,
  build it with `cd player && ./build.sh --install`.
- **Signing in:** on Google's sign-in page, the app identifies itself as Firefox, because Google does not allow signing in inside embedded
  browsers. You do not need Firefox installed. Google may block this at any time.
- **Without an account**, YouTube may stop a track after less than a minute.

## Privacy

There is no telemetry. The extension downloads the cover from the address given by the player. When you turn on lyrics (off by default),
it sends the track title and artist to [lrclib.net](https://lrclib.net).

## Contributing

```bash
./build.sh && test/run.sh
test/on-ubuntu.sh noble  # same tests on another Ubuntu's GNOME (noble = 24.04); unpacks ~1.5 GB, needs bubblewrap
test/two-monitors.sh   # panel buttons on a second monitor; downloads Multi Monitor Bar
```

The tests run in a separate, invisible GNOME Shell with a fake player, without touching your session. They need `gjs`, `python3` and
`glib-compile-schemas`. To support another GNOME version, add it to `shell-version` in `src/metadata.json` once the tests pass on it.

To translate, copy `po/vinyl-panel.pot` to `po/<language>.po` and fill it in.

## Credits and license

Inspired by [Spotify Controller](https://extensions.gnome.org/extension/9315/spotify-controller/). Many thanks to its author,
[Narkagni](https://github.com/NarkAgni/spotify-controller), for such a good, beautiful and functional extension.

[GPL-2.0-or-later](LICENSE). Unofficial project, not affiliated with or endorsed by Google or YouTube.
YouTube Music is a trademark of Google LLC.
