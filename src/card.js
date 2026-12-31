// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {WavyProgress} from './progress.js';

const TURN_MS = 12000; // one turn of the vinyl
const clock = seconds => {
    const t = Math.max(0, Math.floor(seconds)), m = Math.floor(t / 60), h = Math.floor(m / 60);
    const ss = String(t % 60).padStart(2, '0');
    return h ? `${h}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

export const Card = GObject.registerClass({GTypeName: 'VinylPanelCard'}, class extends St.BoxLayout {
    _init(player, network, settings, dir, actions) {
        super._init({style_class: 'vp-card'});
        this.layout_manager.orientation = Clutter.Orientation.VERTICAL; // St.BoxLayout:orientation only exists since GNOME 48
        this._player = player;
        this._network = network;
        this._settings = settings;
        this._icons = Object.fromEntries(['like', 'liked'].map(n =>
            [n, Gio.icon_new_for_string(dir.get_child('icons').get_child(`${n}-symbolic.svg`).get_path())]));
        this._isOpen = false;

        const header = new St.BoxLayout({style_class: 'vp-header'});
        this._app = new St.Label({style_class: 'vp-heading', x_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        header.add_child(this._button('preferences-system-symbolic', _('Preferences'), actions.preferences, 'vp-small'));
        header.add_child(this._app);
        header.add_child(this._button('window-restore-symbolic', _('Show the player'), actions.raise, 'vp-small'));
        this.add_child(header);

        this._cover = new St.Widget({style_class: 'vp-cover', layout_manager: new Clutter.BinLayout(),
            x_align: Clutter.ActorAlign.CENTER});
        this._cover.set_pivot_point(0.5, 0.5);
        this._hole = new St.Widget({style_class: 'vp-hole', x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true});
        this._cover.add_child(this._hole);
        this.add_child(this._cover);

        this._title = this._label('vp-title');
        this._artist = this._label('vp-artist');
        this._lyricsBox = new St.BoxLayout({style_class: 'vp-lyrics'});
        this._lyricsBox.layout_manager.orientation = Clutter.Orientation.VERTICAL;
        this._lines = ['vp-line', 'vp-line-current', 'vp-line'].map(c => {
            const l = this._label(c, this._lyricsBox);
            l.clutter_text.line_wrap = c === 'vp-line-current';
            return l;
        });
        this.add_child(this._lyricsBox);

        const middle = new St.BoxLayout({style_class: 'vp-middle'});
        this._now = new St.Label({style_class: 'vp-time', y_align: Clutter.ActorAlign.CENTER});
        this._end = new St.Label({style_class: 'vp-time', y_align: Clutter.ActorAlign.CENTER});
        this._like = this._button('', _('Like'), () => player.like(), 'vp-small');
        this._lyricsButton = this._button('media-view-subtitles-symbolic', _('Show lyrics'),
            () => settings.set_boolean('lyrics', !settings.get_boolean('lyrics')), 'vp-small');
        middle.add_child(this._now);
        middle.add_child(new St.Widget({x_expand: true}));
        middle.add_child(this._like);
        middle.add_child(this._lyricsButton);
        middle.add_child(this._end);
        this.add_child(middle);

        this._progress = new WavyProgress();
        this._progress.add_style_class_name('vp-progress');
        this._progress.accessible_name = _('Position in the track');
        this._progress.connectObject(
            'drag-begin', () => { this._dragging = true; },
            'drag-end', () => { this._dragging = false; this._seek(); },
            'notify::value', () => {
                if (this._progress.following) return;
                this._now.text = clock(this._progress.value * this._length);
                if (!this._dragging) this._seekSoon();
            }, this);
        this.add_child(this._progress);

        const buttons = new St.BoxLayout({style_class: 'vp-buttons', x_align: Clutter.ActorAlign.CENTER});
        this._shuffle = this._button('media-playlist-shuffle-symbolic', _('Shuffle'), () => player.toggleShuffle());
        this._play = this._button('media-playback-start-symbolic', _('Play'), () => player.playPause(), 'vp-play');
        this._repeat = this._button('media-playlist-repeat-symbolic', _('Repeat'), () => player.cycleLoop());
        buttons.add_child(this._shuffle);
        buttons.add_child(this._button('media-skip-backward-symbolic', _('Previous'), () => player.previous()));
        buttons.add_child(this._play);
        buttons.add_child(this._button('media-skip-forward-symbolic', _('Next'), () => player.next()));
        buttons.add_child(this._repeat);
        this.add_child(buttons);

        this._spin = new Clutter.Timeline({actor: this, duration: TURN_MS, repeat_count: -1});
        this._spin.connectObject('new-frame', () => {
            const p = this._spin.get_progress();
            if (this._settings.get_boolean('vinyl')) this._cover.rotation_angle_z = p * 360;
            this._progress.phase = p * 2 * Math.PI * 8; // whole multiple: no jump when it starts over
            this._progress.queue_repaint();
        }, this);

        player.connectObject('changed', () => this._update(), 'position', () => this._tick(), this);
        settings.connectObject('changed::vinyl', () => this._paintCover(), 'changed::lyrics', () => this._update(), this);
        this.connect('destroy', () => this._cleanup());
        this._paintCover();
        this._update();
    }

    _label(styleClass, parent = this) {
        const l = new St.Label({style_class: styleClass, x_expand: true, x_align: Clutter.ActorAlign.CENTER});
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        l.clutter_text.line_alignment = Pango.Alignment.CENTER;
        l.clutter_text.x_align = Clutter.ActorAlign.CENTER;
        parent.add_child(l);
        return l;
    }

    _button(icon, name, action, styleClass = 'vp-control') {
        const b = new St.Button({style_class: `vp-button ${styleClass}`, can_focus: true, accessible_name: name,
            y_align: Clutter.ActorAlign.CENTER, child: new St.Icon({icon_name: icon})});
        b.connect('clicked', () => action());
        return b;
    }

    _setOn(button, on) {
        if (on) button.add_style_class_name('vp-on');
        else button.remove_style_class_name('vp-on');
    }

    _update() {
        const state = this._player.state;
        if (!state) { this._animate(); return; }
        this._length = state.length;
        this._app.text = state.app;
        this._title.text = state.title;
        this._artist.text = [state.artist, state.album].filter(Boolean).join(' · ');
        this._artist.visible = !!this._artist.text;
        this._end.text = clock(state.length);
        this._end.visible = this._progress.visible = state.length > 0;
        this._progress.reactive = this._progress.can_focus = state.canSeek;
        const playing = state.status === 'Playing';
        this._play.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._play.accessible_name = playing ? _('Pause') : _('Play');
        this._repeat.visible = state.loop !== undefined;
        this._repeat.child.icon_name = state.loop === 'Track' ? 'media-playlist-repeat-song-symbolic' : 'media-playlist-repeat-symbolic';
        this._repeat.accessible_name = {Playlist: _('Repeating all'), Track: _('Repeating this track')}[state.loop] ?? _('Repeat off');
        this._setOn(this._repeat, state.loop === 'Playlist' || state.loop === 'Track');
        this._shuffle.visible = state.shuffle !== undefined;
        this._setOn(this._shuffle, state.shuffle);
        this._like.visible = state.canLike;
        this._setOn(this._like, state.liked);
        this._like.accessible_name = state.liked ? _('Remove like') : _('Like');
        this._like.child.gicon = this._icons[state.liked ? 'liked' : 'like'];
        this._setOn(this._lyricsButton, this._settings.get_boolean('lyrics'));
        this._updateCover(state.cover);
        this._updateLyrics(state);
        this._animate();
        this._tick();
    }

    async _updateCover(url) {
        if (!this._isOpen || url === this._coverUrl) return;
        this._coverUrl = url;
        let result = null;
        try { result = url ? await this._network.cover(url) : null; } catch { /* offline: keep the plain background */ }
        if (this._dead || url !== this._coverUrl) return;
        this._image = result?.file ?? null;
        if (!result) this._coverUrl = undefined; // try again on the next change
        this._paintCover();
        const [r, g, b] = result?.color ?? [52, 52, 56];
        this.style = `background-gradient-direction: vertical; background-gradient-start: rgb(${r},${g},${b}); background-gradient-end: rgb(14,14,16);`;
    }

    _paintCover() {
        const vinyl = this._settings.get_boolean('vinyl');
        this._hole.visible = vinyl;
        if (!vinyl) this._cover.rotation_angle_z = 0;
        this._cover.style = `border-radius: ${vinyl ? 120 : 16}px;${this._image ? ` background-image: url("file://${this._image}");` : ''}`;
    }

    async _updateLyrics(state) {
        const wanted = this._settings.get_boolean('lyrics');
        this._lyricsBox.visible = wanted;
        if (!wanted || !this._isOpen || state.id === this._lyricsId) return;
        const id = this._lyricsId = state.id;
        this._lyrics = null;
        this._showLines('', _('Looking for lyrics…'), '');
        let lyrics = null, failed = false;
        try { lyrics = await this._network.lyrics(state); } catch { failed = true; }
        if (this._dead || id !== this._lyricsId) return;
        this._lyrics = lyrics;
        if (!lyrics) this._showLines('', failed ? _('Could not get the lyrics') : _('No synced lyrics'), '');
        this._tick();
    }

    _showLines(...texts) { texts.forEach((t, i) => { if (this._lines[i].text !== t) this._lines[i].text = t; }); }

    _tick() {
        if (!this._isOpen || this._dragging || this._seekTimer) return;
        const p = this._player.position;
        this._now.text = clock(p);
        this._progress.follow(this._length ? Math.min(1, p / this._length) : 0);
        if (this._lyrics) {
            const i = this._lyrics.findLastIndex(l => l.time <= p + 0.2);
            this._showLines(this._lyrics[i - 1]?.text ?? '', this._lyrics[i]?.text ?? '♪', this._lyrics[i + 1]?.text ?? '');
        }
    }

    _seek() { if (this._length) this._player.seek(this._progress.value * this._length); }

    // Keyboard and scrolling make many small steps: only seek once they stop.
    _seekSoon() {
        if (this._seekTimer) GLib.source_remove(this._seekTimer);
        this._seekTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._seekTimer = 0;
            this._seek();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Nothing runs while the card is closed: no animation, no timer, no network.
    setOpen(open) {
        this._isOpen = open;
        if (open) { this._player.sync(); this._update(); } else this._animate();
    }

    _animate() {
        const playing = this._isOpen && this._player.state?.status === 'Playing';
        const moving = playing && St.Settings.get().enable_animations;
        this._progress.amplitude = moving ? 1 : 0;
        this._progress.queue_repaint();
        if (moving) this._spin.start(); else this._spin.pause();
        if (playing && !this._timer) {
            this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => { this._tick(); return GLib.SOURCE_CONTINUE; });
        } else if (!playing && this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
    }

    _cleanup() {
        this._dead = true;
        this._spin.stop();
        for (const f of ['_timer', '_seekTimer']) { if (this[f]) GLib.source_remove(this[f]); this[f] = 0; }
        this._player.disconnectObject(this);
        this._settings.disconnectObject(this);
    }
});
