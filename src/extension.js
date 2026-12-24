// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Indicator} from './indicator.js';

export default class VinylPanel extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._settings.connectObject('changed::position', () => this._build(), this);
        this._build();
    }

    _build() {
        this._teardown();
        this._indicator = new Indicator(this._settings, this.dir, () => this.openPreferences());
        const position = this._settings.get_string('position');
        if (position === 'left' || position === 'right') {
            Main.panel.addToStatusArea(this.uuid, this._indicator, position === 'left' ? -1 : 0, position);
            return;
        }
        Main.panel.addToStatusArea(this.uuid, this._indicator, -1, 'center');
        // An empty spacer of the same width on the other side keeps the clock centered on the screen.
        this._spacer = new St.Widget({reactive: false});
        this._spacer.add_constraint(new Clutter.BindConstraint({
            source: this._indicator.container, coordinate: Clutter.BindCoordinate.WIDTH}));
        const box = Main.panel._centerBox;
        box.add_child(this._spacer);
        this._sort(position);
        // GNOME Shell moves the clock back to the start of the box when the screen is unlocked.
        box.connectObject('child-added', () => this._sort(position), this);
    }

    _sort(position) {
        const clock = Main.panel.statusArea.dateMenu?.container;
        const box = Main.panel._centerBox;
        if (this._sorting || clock?.get_parent() !== box) return;
        const track = this._indicator.container;
        const [before, after] = position === 'after-clock' ? [this._spacer, track] : [track, this._spacer];
        if (clock.get_previous_sibling() === before && clock.get_next_sibling() === after) return;
        this._sorting = true;
        box.set_child_below_sibling(before, clock);
        box.set_child_above_sibling(after, clock);
        this._sorting = false;
    }

    _teardown() {
        Main.panel._centerBox.disconnectObject(this);
        this._spacer?.destroy();
        this._spacer = null;
        this._indicator?.destroy();
        this._indicator = null;
    }

    disable() {
        this._settings.disconnectObject(this);
        this._teardown();
        this._settings = null;
    }
}
