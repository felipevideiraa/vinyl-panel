// SPDX-License-Identifier: GPL-2.0-or-later
'use strict';
// MPRIS interface (org.mpris.MediaPlayer2): what GNOME uses for the panel and the media keys.
const dbus = require('@jellybrick/dbus-next');
const { Interface, ACCESS_READ, ACCESS_READWRITE } = dbus.interface;
const { Variant } = dbus;

const NAME = 'org.mpris.MediaPlayer2.vinyl-player';
const PATH = '/org/mpris/MediaPlayer2';
const NO_TRACK = '/org/mpris/MediaPlayer2/TrackList/NoTrack';

// Repeat mode of the page <-> MPRIS LoopStatus.
const REPEAT = { NONE: 'None', ALL: 'Playlist', ONE: 'Track' };

// @jellybrick/dbus-next 0.11.4 creates these fields empty on every instance, hiding what configureMembers
// registered on the prototype; unless they are removed, no method is published.
class Base extends Interface {
  constructor(name) {
    super(name);
    for (const c of ['$properties', '$methods', '$signals']) if (this[c] === undefined) delete this[c];
  }
}

class Root extends Base {
  constructor(actions) { super('org.mpris.MediaPlayer2'); this.actions = actions; }
  Raise() { this.actions.show(); }
  Quit() { this.actions.quit(); }
  get CanQuit() { return true; }
  get CanRaise() { return true; }
  get HasTrackList() { return false; }
  get Identity() { return 'Vinyl Player'; }
  get DesktopEntry() { return 'vinyl-player_vinyl-player'; }
  get SupportedUriSchemes() { return []; }
  get SupportedMimeTypes() { return []; }
}
Root.configureMembers({
  methods: { Raise: {}, Quit: {} },
  properties: {
    CanQuit: { signature: 'b', access: ACCESS_READ },
    CanRaise: { signature: 'b', access: ACCESS_READ },
    HasTrackList: { signature: 'b', access: ACCESS_READ },
    Identity: { signature: 's', access: ACCESS_READ },
    DesktopEntry: { signature: 's', access: ACCESS_READ },
    SupportedUriSchemes: { signature: 'as', access: ACCESS_READ },
    SupportedMimeTypes: { signature: 'as', access: ACCESS_READ },
  },
});

const us = (seconds) => BigInt(Math.max(0, Math.round((seconds || 0) * 1e6)));

function metadata(e) {
  if (!e.title) return { 'mpris:trackid': new Variant('o', NO_TRACK) };
  const id = Buffer.from(e.id || e.title).toString('hex').slice(0, 120);
  const m = {
    'mpris:trackid': new Variant('o', `/vinyl_player/track/${id}`),
    'mpris:length': new Variant('x', us(e.length)),
    'xesam:title': new Variant('s', e.title),
    'xesam:artist': new Variant('as', e.artist ? [e.artist] : []),
    'xesam:album': new Variant('s', e.album || ''),
  };
  m['xesam:userRating'] = new Variant('d', e.liked ? 1 : 0);
  if (e.cover) m['mpris:artUrl'] = new Variant('s', e.cover);
  if (e.id) m['xesam:url'] = new Variant('s', `https://music.youtube.com/watch?v=${e.id}`);
  return m;
}

class Player extends Base {
  constructor(actions) {
    super('org.mpris.MediaPlayer2.Player');
    this.actions = actions;
    this.e = { status: 'Stopped', position: 0, length: 0, volume: 1 };
    this.readAt = Date.now();
  }
  get currentPosition() {
    const elapsed = this.e.status === 'Playing' && !this.e.ad ? (Date.now() - this.readAt) / 1000 : 0;
    const p = this.e.position + elapsed;
    return this.e.length ? Math.min(p, this.e.length) : p;
  }
  update(next) {
    const before = this.e;
    const expected = this.currentPosition;
    this.e = next;
    this.readAt = Date.now();
    const changed = {};
    if (['id', 'title', 'artist', 'album', 'cover', 'length', 'liked'].some((k) => before[k] !== next[k])) changed.Metadata = this.Metadata;
    if (before.status !== next.status) changed.PlaybackStatus = this.PlaybackStatus;
    if (before.volume !== next.volume) changed.Volume = this.Volume;
    if (!before.shuffle !== !next.shuffle) changed.Shuffle = this.Shuffle;
    if (before.repeat !== next.repeat) changed.LoopStatus = this.LoopStatus;
    if (!before.title !== !next.title || !before.ad !== !next.ad) {
      for (const p of ['CanGoNext', 'CanGoPrevious', 'CanPlay', 'CanPause', 'CanSeek']) changed[p] = this[p];
    }
    if (Object.keys(changed).length) Interface.emitPropertiesChanged(this, changed, []);
    if (before.id === next.id && (Math.abs(expected - next.position) > 2 || !before.ad !== !next.ad)) this.Seeked(us(next.position));
  }

  Next() { this.actions.command('next'); }
  Previous() { this.actions.command('previous'); }
  Pause() { this.actions.command('pause'); }
  Play() { this.actions.command('play'); }
  PlayPause() { this.actions.command(this.e.status === 'Playing' ? 'pause' : 'play'); }
  Stop() { this.actions.command('pause'); }
  Seek(delta) { this.actions.command('position', Math.max(0, this.currentPosition + Number(delta) / 1e6)); }
  SetPosition(track, pos) {
    if (track === this.Metadata['mpris:trackid'].value) this.actions.command('position', Number(pos) / 1e6);
  }
  OpenUri() {}
  // Not part of MPRIS: used by the Vinyl Panel extension for its like button.
  ToggleLike() { this.actions.command('like'); }
  Seeked(pos) { return pos; }

  get PlaybackStatus() { return this.e.status; }
  get Shuffle() { return !!this.e.shuffle; }
  set Shuffle(v) { this.actions.command('shuffle', !!v); }
  get LoopStatus() { return REPEAT[this.e.repeat] || 'None'; }
  set LoopStatus(v) { const m = Object.keys(REPEAT).find((k) => REPEAT[k] === v); if (m) this.actions.repeat(m); }
  get Metadata() { return metadata(this.e); }
  get Position() { return us(this.currentPosition); }
  get Rate() { return 1; }
  set Rate(_) {}
  get MinimumRate() { return 1; }
  get MaximumRate() { return 1; }
  get Volume() { return this.e.volume; }
  set Volume(v) { this.actions.command('volume', Math.min(1, Math.max(0, v))); }
  get CanGoNext() { return !!this.e.title; }
  get CanGoPrevious() { return !!this.e.title; }
  get CanPlay() { return !!this.e.title; }
  get CanPause() { return !!this.e.title; }
  get CanSeek() { return !!this.e.title && !this.e.ad; }
  get CanControl() { return true; }
}
const L = (signature) => ({ signature, access: ACCESS_READ });
const LE = (signature) => ({ signature, access: ACCESS_READWRITE });
Player.configureMembers({
  methods: {
    Next: {}, Previous: {}, Pause: {}, Play: {}, PlayPause: {}, Stop: {},
    Seek: { inSignature: 'x' }, SetPosition: { inSignature: 'ox' }, OpenUri: { inSignature: 's' }, ToggleLike: {},
  },
  signals: { Seeked: { signature: 'x' } },
  properties: {
    PlaybackStatus: L('s'), LoopStatus: LE('s'), Shuffle: LE('b'), Metadata: L('a{sv}'), Position: L('x'), Rate: LE('d'), MinimumRate: L('d'),
    MaximumRate: L('d'), Volume: LE('d'), CanGoNext: L('b'), CanGoPrevious: L('b'), CanPlay: L('b'),
    CanPause: L('b'), CanSeek: L('b'), CanControl: L('b'),
  },
});

async function start(actions) {
  const bus = dbus.sessionBus();
  bus.on('error', (err) => console.error('D-Bus:', err.message));
  const player = new Player(actions);
  // Export before asking for the name: once GNOME sees the player, the objects already answer.
  bus.export(PATH, new Root(actions));
  bus.export(PATH, player);
  await bus.requestName(NAME, 0);
  return player;
}
module.exports = { start };
