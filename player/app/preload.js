// SPDX-License-Identifier: GPL-2.0-or-later
'use strict';
// Only reads what the page already publishes (mediaSession and player) and tells the main process.
const { ipcRenderer } = require('electron');
let last = '';
let scheduled = null;

function read() {
  const v = document.querySelector('video');
  const s = navigator.mediaSession && navigator.mediaSession.metadata;
  if (!v || !s || !s.title) return { status: 'Stopped', position: 0, length: 0, volume: 1 };
  // The bar has the seconds of the track; <video> may join two tracks in gapless playback.
  const bar = document.querySelector('ytmusic-player-bar #progress-bar');
  const num = (a) => { const n = bar ? Number(bar.getAttribute(a)) : NaN; return Number.isFinite(n) ? n : 0; };
  const covers = Array.from(s.artwork || []);
  const cover = covers.length ? covers[covers.length - 1].src : '';
  const link = document.querySelector('a.ytp-title-link');
  let id = '';
  try { id = new URL(link ? link.href : location.href).searchParams.get('v') || ''; } catch { /* no id */ }
  return {
    id, title: s.title, artist: s.artist, album: s.album,
    cover: cover.startsWith('https://') ? cover : '',
    status: v.paused ? 'Paused' : 'Playing',
    length: num('aria-valuemax') || (Number.isFinite(v.duration) ? v.duration : 0),
    position: bar ? num('aria-valuenow') : v.currentTime,
    ad: !!document.querySelector('#movie_player.ad-showing'), // the track itself has not started
    volume: v.muted ? 0 : v.volume,
    repeat: document.querySelector('ytmusic-player-bar')?.getAttribute('repeat-mode') || '',
    shuffle: !!document.querySelector('ytmusic-player-bar')?.hasAttribute('shuffle-on'),
    liked: document.querySelector('ytmusic-player-bar ytmusic-like-button-renderer')?.getAttribute('like-status') === 'LIKE',
  };
}
function send() {
  scheduled = null;
  const e = read();
  const key = JSON.stringify(e);
  if (key === last) return;
  last = key;
  ipcRenderer.send('state', e);
}
const schedule = () => { if (!scheduled) scheduled = setTimeout(send, 120); };

window.addEventListener('DOMContentLoaded', () => {
  for (const ev of ['play', 'playing', 'pause', 'seeked', 'volumechange', 'durationchange', 'loadedmetadata', 'emptied']) {
    document.addEventListener(ev, schedule, true);
  }
  setInterval(send, 1000);
});
