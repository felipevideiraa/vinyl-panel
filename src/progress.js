// SPDX-License-Identifier: GPL-2.0-or-later
// Wavy progress bar. Extends GNOME's Slider: dragging, keyboard, scrolling and accessibility come for free.
import GObject from 'gi://GObject';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';

export const WavyProgress = GObject.registerClass({GTypeName: 'VinylPanelProgress'}, class extends Slider {
    _init() {
        super._init(0);
        this.phase = 0;
        this.amplitude = 0;
    }

    // Changes the value without looking like a user action.
    follow(value) {
        this.following = true;
        this.value = value;
        this._unsnappedValue = null;
        this.following = false;
    }

    vfunc_repaint() {
        const cr = this.get_context();
        const [w, h] = this.get_surface_size();
        const u = h / 24; // designed for a height of 24 px
        const margin = this._handleRadius || 6 * u;
        const y = h / 2;
        const x = margin + (w - 2 * margin) * this._value;
        cr.setLineCap(1);
        cr.setLineWidth(3 * u);
        cr.setSourceRGBA(1, 1, 1, 0.25);
        cr.moveTo(x, y);
        cr.lineTo(w - margin, y);
        cr.stroke();
        cr.setSourceRGBA(1, 1, 1, 1);
        cr.moveTo(margin, y);
        for (let i = margin; i <= x; i += 2 * u) {
            // The wave starts and ends flat.
            const edge = Math.min(1, (i - margin) / (14 * u), (x - i) / (14 * u));
            cr.lineTo(i, y + Math.sin(i / (9 * u) - this.phase) * 3.5 * u * this.amplitude * edge);
        }
        cr.lineTo(x, y);
        cr.stroke();
        cr.setLineWidth(4 * u);
        cr.moveTo(x, y - 7 * u);
        cr.lineTo(x, y + 7 * u);
        cr.stroke();
        cr.$dispose();
    }
});
