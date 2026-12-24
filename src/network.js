// SPDX-License-Identifier: GPL-2.0-or-later
// Album cover and lyrics. Lyrics come from lrclib.net and are only requested while the "lyrics" setting is on.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Soup from 'gi://Soup?version=3.0';

const MAX_SIZE = 8 * 1024 * 1024;
const NOISE = /\s*[([][^)\]]*\b(official|oficial|video|vídeo|clipe|lyrics?|remaster(ed)?|ao vivo|live|hd|4k)\b[^)\]]*[)\]]/gi;

export class Network {
    constructor() {
        this._session = new Soup.Session({timeout: 10, user_agent: 'gnome-shell-vinyl-panel/1.0'});
        this._cancel = new Gio.Cancellable();
        this._folder = GLib.build_filenamev([GLib.get_user_cache_dir(), 'vinyl-panel']);
        GLib.mkdir_with_parents(this._folder, 0o700);
    }

    _download(url) {
        const message = Soup.Message.new('GET', url);
        if (!message) return Promise.resolve(null);
        return new Promise((resolve, reject) => this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, this._cancel, (s, r) => {
            try {
                const bytes = s.send_and_read_finish(r);
                resolve(message.status_code === 200 && bytes.get_size() < MAX_SIZE ? bytes : null);
            } catch (e) { reject(e); }
        }));
    }

    _load(file) {
        return new Promise((resolve, reject) => file.load_bytes_async(this._cancel, (f, r) => {
            try { resolve(f.load_bytes_finish(r)[0]); } catch (e) { reject(e); }
        }));
    }

    // {file, color}: a local copy of the cover and its average color, darkened so that white text stays readable.
    async cover(url) {
        let bytes = null;
        if (url.startsWith('https://')) bytes = await this._download(url);
        else if (url.startsWith('file://')) bytes = await this._load(Gio.File.new_for_uri(url));
        if (!bytes) return null;
        const path = GLib.build_filenamev([this._folder, GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes)]);
        await new Promise((resolve, reject) => Gio.File.new_for_path(path).replace_contents_bytes_async(bytes, null, false,
            Gio.FileCreateFlags.PRIVATE, this._cancel, (f, r) => { try { resolve(f.replace_contents_finish(r)); } catch (e) { reject(e); } }));
        if (this._last && this._last !== path) {
            Gio.File.new_for_path(this._last).delete_async(GLib.PRIORITY_LOW, null, (f, r) => {
                try { f.delete_finish(r); } catch { /* already gone */ }
            });
        }
        this._last = path;
        return {file: path, color: await this._color(bytes)};
    }

    async _color(bytes) {
        try {
            const pixbuf = await new Promise((resolve, reject) => GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                Gio.MemoryInputStream.new_from_bytes(bytes), 8, 8, false, this._cancel,
                (_o, r) => { try { resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(r)); } catch (e) { reject(e); } }));
            const pixels = pixbuf.get_pixels(), channels = pixbuf.get_n_channels(), stride = pixbuf.get_rowstride();
            const sum = [0, 0, 0];
            let total = 0;
            for (let y = 0; y < pixbuf.get_height(); y++) {
                for (let x = 0; x < pixbuf.get_width(); x++) {
                    const rgb = [0, 1, 2].map(k => pixels[y * stride + x * channels + k]);
                    const weight = 8 + Math.max(...rgb) - Math.min(...rgb); // vivid colors weigh more than gray
                    rgb.forEach((v, k) => { sum[k] += v * weight; });
                    total += weight;
                }
            }
            const average = sum.map(v => v / total);
            const scale = Math.min(1, 105 / Math.max(1, ...average));
            return average.map(v => Math.round(v * scale));
        } catch { return null; }
    }

    // [{time, text}] in seconds, or null when there are no synced lyrics.
    async lyrics({title, artist, length}) {
        const clean = title.replace(NOISE, '').trim() || title;
        const query = `track_name=${encodeURIComponent(clean)}&artist_name=${encodeURIComponent(artist.split(',')[0])}`;
        const bytes = await this._download(`https://lrclib.net/api/search?${query}`);
        if (!bytes) return null;
        const off = i => Math.abs(i.duration - length);
        const best = JSON.parse(new TextDecoder().decode(bytes.get_data()))
            .filter(i => i.syncedLyrics && off(i) < 4).sort((a, b) => off(a) - off(b))[0];
        if (!best) return null;
        const lines = [];
        for (const line of best.syncedLyrics.split('\n')) {
            const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/);
            if (m) lines.push({time: Number(m[1]) * 60 + Number(m[2]), text: m[3].trim() || '♪'});
        }
        return lines.length ? lines : null;
    }

    destroy() { this._cancel.cancel(); this._session.abort(); }
}
