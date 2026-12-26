// SPDX-License-Identifier: GPL-2.0-or-later
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } = require('electron');
const fs = require('fs');
const path = require('path');
const mpris = require('./mpris');
const { t } = require('./i18n');

const HOME = 'https://music.youtube.com/';
const TEST = process.env.VINYL_TEST === '1'; // muted, used by test/run.sh

// Chromium's own MPRIS would add a second player with the wrong name.
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');
app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
if (TEST) app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// The snap's common folder: data survives updates and the cache is not copied for every revision.
if (process.env.SNAP_USER_COMMON) app.setPath('userData', path.join(process.env.SNAP_USER_COMMON, 'profile'));

let win = null;
let player = null;
let quitting = false;

const hostOf = (url) => { try { const u = new URL(url); return u.protocol === 'https:' ? u.hostname : ''; } catch { return ''; } };
const isSignIn = (url) => /^accounts\.google(\.[a-z]{2,3}){1,2}$/.test(hostOf(url));
const isInternal = (url) => {
  const h = hostOf(url);
  return ['music.youtube.com', 'www.youtube.com', 'youtube.com', 'consent.youtube.com', 'accounts.youtube.com', 'myaccount.google.com'].includes(h)
    || /^consent\.google(\.[a-z]{2,3}){1,2}$/.test(h) || isSignIn(url);
};
const openOutside = (url) => { if (/^https?:/.test(url)) shell.openExternal(url); };
// Google refuses to sign in inside embedded browsers. Only on its sign-in pages, the app identifies itself as Firefox;
// everywhere else it uses its own name. If sign-in stops working, update the Firefox version first.
const SIGN_IN_AGENT = 'Mozilla/5.0 (X11; Linux x86_64; rv:161.0) Gecko/20100101 Firefox/161.0';
let ownAgent = '';
// The agent the page needs, or '' when the current one will do (the steps in between do not switch).
function agentFor(wc, url) {
  const wanted = isSignIn(url) ? SIGN_IN_AGENT : hostOf(url) === 'music.youtube.com' ? ownAgent : '';
  return wanted && wanted !== wc.getUserAgent() ? wanted : '';
}
function load(url) {
  const wc = win?.webContents;
  if (!wc) return;
  const agent = agentFor(wc, url);
  if (agent) wc.setUserAgent(agent);
  wc.loadURL(url).catch(() => {});
}

// Repeat mode is saved and applied again when the page loads; after that the page is in charge,
// so that its own button, the menu and MPRIS stay in step.
const MODES = { NONE: 'Repeat off', ALL: 'Repeat all', ONE: 'Repeat this track' };
const repeatFile = () => path.join(app.getPath('userData'), 'repeat.json');
let repeat = 'NONE';
let repeatApplied = false;
function readRepeat() { try { const m = JSON.parse(fs.readFileSync(repeatFile(), 'utf8')); if (Object.hasOwn(MODES, m)) repeat = m; } catch { /* first run */ } }
function saveRepeat(mode) {
  repeat = mode;
  try { fs.writeFileSync(repeatFile(), JSON.stringify(mode)); } catch { /* only for this session */ }
  const item = Menu.getApplicationMenu()?.getMenuItemById('repeat-' + mode);
  if (item) item.checked = true;
}
function repeatFromPage(mode) {
  if (!Object.hasOwn(MODES, mode)) return;
  if (mode === repeat) repeatApplied = true;
  else if (repeatApplied) saveRepeat(mode);
  else actions.command('repeat', repeat);
}
const repeatFromArgs = (argv) => {
  const m = (argv.find((a) => a.startsWith('--repeat=')) || '').slice(9);
  return Object.hasOwn(MODES, m) ? m : '';
};

const windowFile = () => path.join(app.getPath('userData'), 'window.json');
function readWindow() { try { return JSON.parse(fs.readFileSync(windowFile(), 'utf8')); } catch { return { width: 1280, height: 820 }; } }
function saveWindow() {
  if (!win) return;
  try { fs.writeFileSync(windowFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* not remembered */ }
}

// Runs in the page. Uses the buttons of the player bar (they respect the queue) and the player API.
async function inPage(action, value) {
  const v = document.querySelector('video');
  const p = document.querySelector('#movie_player');
  const bar = () => document.querySelector('ytmusic-player-bar');
  const click = (s) => { const b = document.querySelector('ytmusic-player-bar ' + s); if (b) b.click(); };
  if (action === 'next') click('.next-button');
  else if (action === 'previous') click('.previous-button');
  else if (action === 'repeat') {
    // The button cycles through off, all and one.
    const mode = () => bar()?.getAttribute('repeat-mode');
    for (let i = 0; i < 3 && mode() && mode() !== value; i++) { click('.repeat'); await new Promise((r) => setTimeout(r, 150)); }
  } else if (action === 'shuffle') { if (bar()?.hasAttribute('shuffle-on') !== value) click('.shuffle'); }
  else if (action === 'like') click('ytmusic-like-button-renderer .like button');
  else if (action === 'play') { if (p && p.playVideo) p.playVideo(); else if (v) v.play(); }
  else if (action === 'pause') { if (p && p.pauseVideo) p.pauseVideo(); else if (v) v.pause(); }
  else if (action === 'position') { if (p && p.seekTo) p.seekTo(value, true); else if (v) v.currentTime = value; }
  else if (action === 'volume') { if (p && p.setVolume) { if (value > 0) p.unMute(); p.setVolume(Math.round(value * 100)); } else if (v) v.volume = value; }
}
const actions = {
  show() { if (!win) createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); },
  quit() { app.quit(); },
  repeat(mode) { repeatApplied = false; saveRepeat(mode); actions.command('repeat', mode); },
  command(action, value) {
    win?.webContents.executeJavaScript(`(${inPage})(${JSON.stringify(action)}, ${JSON.stringify(value ?? null)})`, true)
      .catch((e) => console.error('command', action, e.message));
  },
};

function createWindow() {
  const { maximized, ...bounds } = readWindow();
  win = new BrowserWindow({
    ...bounds, minWidth: 480, minHeight: 400, title: 'Vinyl Player', backgroundColor: '#030303',
    icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  if (maximized) win.maximize();
  const wc = win.webContents;
  if (TEST) wc.setAudioMuted(true);
  const switchAgent = (ev) => { if (agentFor(wc, ev.url)) { ev.preventDefault(); load(ev.url); } };
  wc.setWindowOpenHandler(({ url }) => {
    if (isInternal(url)) load(url); else openOutside(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (ev) => { if (!isInternal(ev.url)) { ev.preventDefault(); openOutside(ev.url); } else switchAgent(ev); });
  wc.on('will-redirect', (ev) => { if (ev.isMainFrame) switchAgent(ev); });
  wc.on('did-navigate', () => { repeatApplied = false; });
  wc.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) setTimeout(() => load(HOME), 5000); });
  // The page's beforeunload would silently cancel quitting (and hold the logout for 90 s).
  wc.on('will-prevent-unload', (ev) => ev.preventDefault());
  // Closing while music plays keeps it playing; the media controls bring the window back.
  win.on('close', (ev) => {
    saveWindow();
    if (!quitting && player && player.PlaybackStatus === 'Playing') { ev.preventDefault(); win.hide(); }
  });
  win.on('page-title-updated', (ev) => ev.preventDefault());
  win.on('closed', () => { win = null; });
  load(TEST && process.env.VINYL_URL ? process.env.VINYL_URL : HOME);
}

function buildMenu() {
  const nav = (f) => () => win && f(win.webContents);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Vinyl Player', submenu: [
      { label: t('Home'), accelerator: 'Alt+Home', click: () => load(HOME) },
      { label: t('Back'), accelerator: 'Alt+Left', click: nav((w) => w.navigationHistory.goBack()) },
      { label: t('Forward'), accelerator: 'Alt+Right', click: nav((w) => w.navigationHistory.goForward()) },
      { label: t('Reload'), accelerator: 'Ctrl+R', click: nav((w) => w.reload()) },
      { type: 'separator' },
      { label: t('About'), click: () => dialog.showMessageBox(win, { message: `Vinyl Player ${app.getVersion()}`,
        detail: t('Unofficial app, not affiliated with or endorsed by Google or YouTube. Free software under GPL-2.0-or-later.') }) },
      { label: t('Quit'), accelerator: 'Ctrl+Q', click: () => app.quit() },
    ] },
    { label: t('Repeat'), submenu: Object.entries(MODES).map(([mode, label]) => (
      { id: 'repeat-' + mode, label: t(label), type: 'radio', checked: mode === repeat, click: () => actions.repeat(mode) })) },
    { label: t('Edit'), submenu: [{ role: 'cut', label: t('Cut') }, { role: 'copy', label: t('Copy') }, { role: 'paste', label: t('Paste') }, { role: 'selectAll', label: t('Select all') }] },
    { label: t('View'), submenu: [{ role: 'zoomIn', label: t('Zoom in') }, { role: 'zoomOut', label: t('Zoom out') }, { role: 'resetZoom', label: t('Normal size') }, { role: 'togglefullscreen', label: t('Full screen') }] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => { const m = repeatFromArgs(argv); if (m) actions.repeat(m); else actions.show(); });
  app.on('before-quit', () => { quitting = true; saveWindow(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    const ses = session.defaultSession;
    ownAgent = ses.getUserAgent();
    // Firefox does not send the sec-ch-ua hints.
    ses.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*', 'https://accounts.google.com.br/*'] }, (d, cb) => {
      const h = d.requestHeaders;
      if (d.webContents?.getUserAgent() === SIGN_IN_AGENT) for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
      cb({ requestHeaders: h });
    });
    ses.setPermissionRequestHandler((_w, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write', 'persistent-storage'].includes(perm)));
    ipcMain.on('state', (ev, s) => {
      if (!player || !win || ev.sender !== win.webContents || hostOf(ev.senderFrame?.url) !== 'music.youtube.com') return;
      player.update(s);
      repeatFromPage(s.repeat);
    });
    try { player = await mpris.start(actions); } catch (e) { console.error('MPRIS unavailable:', e.message); }
    readRepeat();
    const wanted = repeatFromArgs(process.argv);
    if (wanted) saveRepeat(wanted);
    buildMenu();
    createWindow();
  });
}
