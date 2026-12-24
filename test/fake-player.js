// SPDX-License-Identifier: GPL-2.0-or-later
// Pretends to be a media player. Usage: gjs -m fake-player.js <bus name suffix> <identity> <full|basic>
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const [suffix, identity, kind] = System.programArgs;
const full = kind === 'full';
const cover = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('cover.png').get_uri();
const tracks = full
    ? [['Paper Lanterns', 'The Night Trams', 'Last Stop', 354], ['A Very Long Song Title That Never Seems to End (Official Video)', 'The Night Trams', 'Last Stop', 209]]
    : [['Local Radio', 'Some Station', '', 0]];
const s = {i: 0, status: 'Playing', loop: 'None', shuffle: false, volume: 0.8, liked: false, pos: full ? 60 : 0, at: Date.now()};
const position = () => s.pos + (s.status === 'Playing' ? (Date.now() - s.at) / 1000 : 0);
const V = (t, v) => new GLib.Variant(t, v);

const root = `<node><interface name="org.mpris.MediaPlayer2"><method name="Raise"/><property name="Identity" type="s" access="read"/></interface></node>`;
const player = `<node><interface name="org.mpris.MediaPlayer2.Player">
<method name="Previous"/><method name="Next"/><method name="PlayPause"/>
<method name="SetPosition"><arg type="o" direction="in"/><arg type="x" direction="in"/></method>
${full ? `<method name="ToggleLike"/><property name="LoopStatus" type="s" access="readwrite"/>
<property name="Shuffle" type="b" access="readwrite"/><property name="Volume" type="d" access="readwrite"/>` : ''}
<signal name="Seeked"><arg type="x"/></signal>
<property name="Metadata" type="a{sv}" access="read"/><property name="PlaybackStatus" type="s" access="read"/>
<property name="Position" type="x" access="read"/><property name="CanSeek" type="b" access="read"/></interface></node>`;

let exported;
const values = () => ({
    Metadata: V('a{sv}', impl.Metadata), PlaybackStatus: V('s', s.status),
    ...full ? {LoopStatus: V('s', s.loop), Shuffle: V('b', s.shuffle), Volume: V('d', s.volume)} : {},
});
const change = (what, changes) => {
    s.pos = position(); s.at = Date.now(); Object.assign(s, changes);
    print(`CMD ${what}`);
    for (const [k, v] of Object.entries(values())) exported.emit_property_changed(k, v);
};
const go = d => change(d > 0 ? 'next' : 'previous', {i: (s.i + d + tracks.length) % tracks.length, liked: false, pos: 0, at: Date.now()});
const impl = {
    Raise() { print('CMD raise'); }, Identity: identity,
    Previous() { go(-1); }, Next() { go(1); },
    PlayPause() { const status = s.status === 'Playing' ? 'Paused' : 'Playing'; change(status, {status}); },
    ToggleLike() { change('like', {liked: !s.liked}); },
    SetPosition(_id, us) { change(`position ${Math.round(us / 1e6)}`, {pos: us / 1e6}); exported.emit_signal('Seeked', V('(x)', [us])); },
    get Metadata() {
        const [title, artist, album, length] = tracks[s.i];
        return {'xesam:title': V('s', title), 'xesam:artist': V('as', [artist]), 'xesam:album': V('s', album),
            ...full ? {'mpris:trackid': V('o', `/track/${s.i}`), 'mpris:length': V('x', length * 1e6),
                'mpris:artUrl': V('s', cover), 'xesam:userRating': V('d', s.liked ? 1 : 0)} : {}};
    },
    get PlaybackStatus() { return s.status; }, get Position() { return Math.round(position() * 1e6); }, CanSeek: full,
    get LoopStatus() { return s.loop; }, set LoopStatus(v) { change(`loop ${v}`, {loop: v}); },
    get Shuffle() { return s.shuffle; }, set Shuffle(v) { change(`shuffle ${v}`, {shuffle: v}); },
    get Volume() { return s.volume; }, set Volume(v) { change(`volume ${v.toFixed(2)}`, {volume: v}); },
};
const app = Gio.DBusExportedObject.wrapJSObject(root, impl); // the reference keeps it from being collected
app.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
exported = Gio.DBusExportedObject.wrapJSObject(player, impl);
exported.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
Gio.bus_own_name_on_connection(Gio.DBus.session, `org.mpris.MediaPlayer2.${suffix}`, 0, null, null);
new GLib.MainLoop(null, false).run();
