// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {Card} from './card.js';
import {Network} from './network.js';
import {Player} from './player.js';

export const Indicator = GObject.registerClass({GTypeName: 'VinylPanelIndicator'}, class extends PanelMenu.Button {
    _init(settings, dir, openPreferences) {
        super._init(0.5, 'Vinyl Panel');
        // By default, a press anywhere opens the menu and would swallow the buttons; only the text opens the card.
        this._clickGesture?.set_enabled(false); // GNOME 50; before that, see vfunc_event
        this.can_focus = false;
        this._settings = settings;
        this._player = new Player(settings);
        this._network = new Network();

        const box = new St.BoxLayout({style_class: 'vp-panel'});
        this._text = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        this._text.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._icon = new St.Icon({icon_name: 'audio-x-generic-symbolic', style_class: 'system-status-icon'});
        const content = new St.BoxLayout();
        content.add_child(this._icon);
        content.add_child(this._text);
        this._open = new St.Button({child: content, style_class: 'vp-track', can_focus: true, accessible_name: 'Vinyl Panel'});
        this._open.connect('clicked', () => this.menu.toggle());
        box.add_child(this._open);

        this._buttons = new St.BoxLayout();
        const button = (icon, name, action) => {
            const b = new St.Button({style_class: 'vp-panel-button', can_focus: true, accessible_name: name,
                child: new St.Icon({icon_name: icon, style_class: 'system-status-icon'})});
            b.connect('clicked', action);
            this._buttons.add_child(b);
            return b;
        };
        button('media-skip-backward-symbolic', _('Previous'), () => this._player.previous());
        this._play = button('media-playback-start-symbolic', _('Play'), () => this._player.playPause());
        button('media-skip-forward-symbolic', _('Next'), () => this._player.next());
        box.add_child(this._buttons);
        this.add_child(box);

        this._card = new Card(this._player, this._network, settings, dir, {
            preferences: () => { this.menu.close(); openPreferences(); },
            raise: () => { this.menu.close(); this._player.raise(); },
        });
        this.menu.box.add_style_class_name('vp-menu');
        this.menu.box.add_child(this._card);
        this.menu.connectObject('open-state-changed', (_m, open) => this._card.setOpen(open), this);

        this._player.connectObject('changed', () => this._update(), this);
        settings.connectObject('changed', () => this._update(), this);
        this._update();
    }

    _update() {
        const state = this._player.state;
        this.visible = !!state; // nothing to show: leave the panel
        if (!state) { this.menu.close(); return; }
        const s = this._settings;
        const playing = state.status === 'Playing';
        this._play.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._play.accessible_name = playing ? _('Pause') : _('Play');
        this._buttons.visible = s.get_boolean('show-buttons');
        this._track = [s.get_boolean('show-title') && state.title, s.get_boolean('show-artist') && state.artist].filter(Boolean).join(' – ');
        this._text.style = `max-width: ${s.get_int('text-width')}px;`;
        if (!this._notice) this._write(this._track);
    }

    _write(text) {
        this._text.text = text;
        this._text.visible = !!text;
        this._icon.visible = !text; // without text, an icon remains to be clicked
    }

    // On extra monitors, Multi Monitor Bar shows only a picture of this indicator and opens the card on any click.
    // Each copy connects to our 'destroy' signal passing itself: that is where it gets working buttons and volume.
    connectObject(...args) {
        const copy = args.at(-1);
        if (copy instanceof Clutter.Actor && copy !== this && copy._sourceIndicator === this)
            this._connectCopy(copy);
        return super.connectObject(...args);
    }

    _connectCopy(copy) {
        copy.connect('captured-event', (_c, event) => this._onCopyEvent(copy, event));
        copy.connect('notify::hover', () => { if (!copy.hover) this._highlight(null); });
    }

    // The copy is a picture: lighting up the original button makes the highlight show there.
    _highlight(button) {
        for (const b of this._buttons.get_children()) b.hover = b === button;
    }

    _buttonInCopy(copy, event) {
        if (!this._buttons.visible) return null;
        const box = this._buttons.get_parent();
        const find = a => a instanceof Clutter.Clone && a.source === box ? a : a.get_children().map(find).find(Boolean);
        const picture = find(copy);
        const [ok, px] = picture?.transform_stage_point(...event.get_coords()) ?? [false, 0];
        if (!ok || !picture.width) return null;
        const x = px * box.width / picture.width - this._buttons.x;
        return this._buttons.get_children().find(b => x >= b.x && x < b.x + b.width) ?? null;
    }

    _onCopyEvent(copy, event) {
        const type = event.type();
        if (type === Clutter.EventType.SCROLL) return this.vfunc_scroll_event(event);
        if (type === Clutter.EventType.MOTION) this._highlight(this._buttonInCopy(copy, event));
        if (type !== Clutter.EventType.BUTTON_PRESS || event.get_button() !== Clutter.BUTTON_PRIMARY) return Clutter.EVENT_PROPAGATE;
        const button = this._buttonInCopy(copy, event);
        if (!button) return Clutter.EVENT_PROPAGATE; // on the text: open the card
        button.emit('clicked', 1);
        return Clutter.EVENT_STOP;
    }

    // Up to GNOME 49, the panel button opens its menu here.
    vfunc_event() { return Clutter.EVENT_PROPAGATE; }

    // Scrolling over the track changes the volume.
    vfunc_scroll_event(event) {
        if (event.get_flags() & Clutter.EventFlags.FLAG_POINTER_EMULATED) return Clutter.EVENT_PROPAGATE;
        const direction = event.get_scroll_direction();
        let step = 0;
        if (direction === Clutter.ScrollDirection.UP) step = 1;
        else if (direction === Clutter.ScrollDirection.DOWN) step = -1;
        else if (direction === Clutter.ScrollDirection.SMOOTH) step = -event.get_scroll_delta()[1];
        if (!step || this._player.state?.volume === undefined) return Clutter.EVENT_PROPAGATE;
        this._write(_('Volume %d%%').format(Math.round(this._player.changeVolume(step * 0.05) * 100)));
        if (this._notice) GLib.source_remove(this._notice);
        this._notice = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
            this._notice = 0;
            this._write(this._track);
            return GLib.SOURCE_REMOVE;
        });
        return Clutter.EVENT_STOP;
    }

    _onDestroy() {
        if (this._notice) GLib.source_remove(this._notice);
        this._notice = 0;
        this._player.disconnectObject(this);
        this._settings.disconnectObject(this);
        super._onDestroy(); // destroys the menu and the card before the player
        this._player.destroy();
        this._network.destroy();
    }
});
