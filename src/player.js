// SPDX-License-Identifier: GPL-2.0-or-later
// Talks to media players over MPRIS. No polling: it reacts to signals and computes the position locally.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

const PREFIX = 'org.mpris.MediaPlayer2';
const PATH = '/org/mpris/MediaPlayer2';
const IFACE = 'org.mpris.MediaPlayer2.Player';
const PROPERTIES = 'org.freedesktop.DBus.Properties';
const YOUTUBE_MUSIC = /youtube[-_ ]?music|ytmusic|ytmdesktop|vinyl[-_ ]?player/i;
const NEXT_LOOP = {None: 'Playlist', Playlist: 'Track', Track: 'None'};

export class Player extends EventEmitter {
    constructor(settings) {
        super();
        this._settings = settings;
        this._bus = Gio.DBus.session;
        this._cancel = new Gio.Cancellable();
        this._found = new Map(); // bus name -> {name, proxy, identity, canLike}
        this._current = null;
        this._pos = 0;
        this._at = 0;
        this._watch = this._bus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', PREFIX, Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE, (_c, _s, _p, _i, _n, args) => {
                const [name, , owner] = args.deepUnpack();
                this._remove(name);
                if (owner) this._add(name);
                this._choose();
            });
        settings.connectObject('changed::players', () => this._choose(), this);
        this._list();
    }

    async _call(name, path, iface, method, args = null) {
        return new Promise((resolve, reject) => this._bus.call(name, path, iface, method, args, null,
            Gio.DBusCallFlags.NO_AUTO_START, 3000, this._cancel, (c, r) => {
                try { resolve(c.call_finish(r).recursiveUnpack()); } catch (e) { reject(e); }
            }));
    }

    async _list() {
        try {
            const [names] = await this._call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames');
            for (const n of names) if (n.startsWith(`${PREFIX}.`) && !this._found.has(n)) this._add(n);
        } catch (e) { this._warn(e); }
    }

    async _add(name) {
        const entry = {name, proxy: null, identity: '', canLike: false};
        this._found.set(name, entry);
        try {
            const proxy = await new Promise((resolve, reject) => Gio.DBusProxy.new(this._bus,
                Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, PATH, IFACE, this._cancel, (_o, r) => {
                    try { resolve(Gio.DBusProxy.new_finish(r)); } catch (e) { reject(e); }
                }));
            const [identity] = await this._call(name, PATH, PROPERTIES, 'Get',
                new GLib.Variant('(ss)', [PREFIX, 'Identity'])).catch(() => ['']);
            // ToggleLike is not part of MPRIS: the like button only shows up for apps that offer it.
            const [xml] = await this._call(name, PATH, 'org.freedesktop.DBus.Introspectable', 'Introspect').catch(() => ['']);
            if (this._found.get(name) !== entry) return; // closed or replaced in the meantime
            Object.assign(entry, {proxy, identity: String(identity) || name.split('.')[3], canLike: xml.includes('"ToggleLike"')});
            proxy.connectObject(
                'g-properties-changed', () => this._choose(),
                'g-signal', (_p, _sender, signal, args) => {
                    if (signal === 'Seeked' && entry === this._current) this._setPosition(args.deepUnpack()[0]);
                }, this);
            this._choose();
        } catch (e) {
            if (this._found.get(name) === entry) this._found.delete(name);
            this._warn(e);
        }
    }

    _remove(name) {
        const entry = this._found.get(name);
        entry?.proxy?.disconnectObject(this);
        this._found.delete(name);
    }

    _warn(e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) console.warn(`Vinyl Panel: ${e.message}`);
    }

    // Stays with the current player while it plays; otherwise prefers one that is playing.
    _choose() {
        const any = this._settings.get_string('players') === 'any';
        const usable = [...this._found.values()].filter(e => e.proxy && this._read(e)?.title &&
            (any || YOUTUBE_MUSIC.test(e.name) || YOUTUBE_MUSIC.test(e.identity)));
        const playing = usable.filter(e => this._read(e).status === 'Playing');
        const keep = list => list.includes(this._current) ? this._current : list[0];
        const next = keep(playing) ?? keep(usable) ?? null;
        const state = next && this._read(next);
        const switched = next !== this._current;
        const trackChanged = switched || state?.id !== this._id;
        if (trackChanged || state?.status !== this._status) {
            const now = trackChanged ? 0 : this.position;
            this._current = next;
            this._id = state?.id;
            this._status = state?.status;
            this._setPosition(now * 1e6, true);
            this.sync();
        }
        this.emit('changed');
    }

    _setPosition(us, silent = false) {
        this._pos = Number(us) / 1e6;
        this._at = GLib.get_monotonic_time();
        if (!silent) this.emit('position');
    }

    // Asks for the real position (interpolation only covers the time between questions).
    async sync() {
        const entry = this._current, id = this._id;
        if (!entry) return;
        try {
            const [us] = await this._call(entry.name, PATH, PROPERTIES, 'Get', new GLib.Variant('(ss)', [IFACE, 'Position']));
            if (entry === this._current && id === this._id) this._setPosition(us);
        } catch { /* position not supported, or the app is closing */ }
    }

    _read({proxy, identity, canLike}) {
        const get = name => proxy.get_cached_property(name)?.recursiveUnpack();
        const m = get('Metadata') ?? {};
        const title = m['xesam:title'];
        if (!title) return null;
        const trackId = m['mpris:trackid'];
        return {
            // Some players reuse the same track id for everything.
            id: [trackId, title, m['xesam:artist']].join('\n'), trackId, title: String(title),
            artist: [m['xesam:artist'] ?? []].flat().join(', '), album: String(m['xesam:album'] ?? ''),
            cover: String(m['mpris:artUrl'] ?? ''), length: Number(m['mpris:length'] ?? 0) / 1e6,
            app: identity, canLike, liked: m['xesam:userRating'] > 0,
            canSeek: get('CanSeek') !== false && typeof trackId === 'string' && trackId.startsWith('/'),
            status: get('PlaybackStatus') ?? 'Stopped',
            // Optional in MPRIS: undefined means the app does not support it.
            loop: get('LoopStatus'), shuffle: get('Shuffle'), volume: get('Volume'),
        };
    }

    get state() { return this._current && this._read(this._current); }

    // In seconds. Uses the last known status, so that pausing freezes at the right place.
    get position() {
        const elapsed = this._status === 'Playing' ? (GLib.get_monotonic_time() - this._at) / 1e6 : 0;
        return Math.min(this._pos + elapsed, this.state?.length || Infinity);
    }

    _send(method, args = null, iface = IFACE) {
        if (this._current) this._call(this._current.name, PATH, iface, method, args).catch(e => this._warn(e));
    }

    _set(property, variant) { this._send('Set', new GLib.Variant('(ssv)', [IFACE, property, variant]), PROPERTIES); }

    previous() { this._send('Previous'); }
    playPause() { this._send('PlayPause'); }
    next() { this._send('Next'); }
    like() { this._send('ToggleLike'); }
    raise() { this._send('Raise', null, PREFIX); }
    cycleLoop() { this._set('LoopStatus', GLib.Variant.new_string(NEXT_LOOP[this.state?.loop] ?? 'None')); }
    toggleShuffle() { this._set('Shuffle', GLib.Variant.new_boolean(!this.state?.shuffle)); }

    seek(seconds) {
        const state = this.state;
        if (!state?.canSeek) return;
        const us = Math.round(seconds * 1e6);
        this._setPosition(us);
        this._send('SetPosition', new GLib.Variant('(ox)', [state.trackId, us]));
    }

    // Returns the requested volume; fast scrolling adds up even before the app answers.
    changeVolume(delta) {
        const now = GLib.get_monotonic_time();
        const base = this._volumeAt && now - this._volumeAt < 1e6 ? this._volume : this.state.volume;
        this._volume = Math.min(1, Math.max(0, base + delta));
        this._volumeAt = now;
        this._set('Volume', GLib.Variant.new_double(this._volume));
        return this._volume;
    }

    destroy() {
        this._cancel.cancel();
        this._bus.signal_unsubscribe(this._watch);
        this._settings.disconnectObject(this);
        for (const name of [...this._found.keys()]) this._remove(name);
        this._current = null;
        this.disconnectAll();
    }
}
