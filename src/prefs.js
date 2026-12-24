// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class VinylPanelPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = window._settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = title => { const g = new Adw.PreferencesGroup({title}); page.add(g); return g; };
        const toggle = (g, key, title, subtitle = '') => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            g.add(row);
        };
        const choice = (g, key, title, options) => {
            const values = Object.keys(options);
            const row = new Adw.ComboRow({title, model: Gtk.StringList.new(Object.values(options)),
                selected: values.indexOf(settings.get_string(key))});
            row.connect('notify::selected', () => settings.set_string(key, values[row.selected]));
            g.add(row);
        };
        const bar = group(_('Top bar'));
        choice(bar, 'players', _('Players'), {'youtube-music': _('YouTube Music apps'), any: _('Any media player')});
        choice(bar, 'position', _('Position'), {'after-clock': _('Right of the clock'), 'before-clock': _('Left of the clock'),
            left: _('Left corner'), right: _('Right corner')});
        toggle(bar, 'show-title', _('Track title'));
        toggle(bar, 'show-artist', _('Artist'));
        toggle(bar, 'show-buttons', _('Previous, play and next buttons'));
        const width = new Adw.SpinRow({title: _('Maximum text width'), subtitle: _('In pixels'),
            adjustment: new Gtk.Adjustment({lower: 80, upper: 600, step_increment: 20, value: settings.get_int('text-width')})});
        settings.bind('text-width', width, 'value', Gio.SettingsBindFlags.DEFAULT);
        bar.add(width);
        const card = group(_('Card'));
        toggle(card, 'vinyl', _('Spinning vinyl cover'), _('When off, the cover is square and still'));
        toggle(card, 'lyrics', _('Synced lyrics'), _('Sends the track title and artist to lrclib.net'));
        window.add(page);
    }
}
