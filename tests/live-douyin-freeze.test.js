'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const path = require('node:path');
const { createLiveViewManager } = require(path.join(__dirname, '..', 'packaging', 'electron', 'live-view-manager.js'));

test('live-view-manager blocks Douyin webcodecs-flv-player, sets dark WebContentsView background, ignores about:blank ready, and logs blocked nav', () => {
  let reqFilter = null;
  let reqHandler = null;
  let bgColor = '';
  const statuses = [];
  const logs = [];
  const wc = Object.assign(new EventEmitter(), {
    _url: 'about:blank',
    isDestroyed: () => false,
    getURL() { return this._url; },
    setUserAgent() {},
    setAudioMuted() {},
    setWindowOpenHandler() {},
    setZoomFactor() {},
    loadURL(u) { this._url = u; return Promise.resolve(); },
    destroy() {},
  });
  class FakeView {
    constructor() { this.webContents = wc; }
    setBackgroundColor(c) { bgColor = c; }
    setVisible() {}
    setBounds() {}
  }
  const fakeSession = {
    getUserAgent: () => 'Mozilla/5.0 Chrome/130.0.6723.191 Electron/33.4.11 Safari/537.36',
    setUserAgent() {},
    setPermissionRequestHandler() {},
    webRequest: {
      onBeforeRequest(filter, handler) { reqFilter = filter; reqHandler = handler; },
      onBeforeSendHeaders() {},
    },
    cookies: { on() {}, flushStore: async () => {} },
  };
  const fakeElectron = {
    BrowserWindow: class {},
    WebContentsView: FakeView,
    session: { fromPartition: () => fakeSession },
    Menu: null,
  };
  const hostWin = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: { send: (ch, payload) => { if (ch === 'jiuyu:live-view-status') statuses.push(payload); } },
  });
  const mgr = createLiveViewManager(fakeElectron, { onLog: (tag, detail) => logs.push({ tag, detail }) });
  mgr.sync(hostWin, {
    slots: { 2: { enabled: true, url: 'https://live.douyin.com/363530064103', visible: true, muted: true, bounds: { x: 0, y: 0, width: 1280, height: 720 } } },
  });

  // 1. Dark background avoids pure white WebContentsView flash
  assert.equal(bgColor, '#06101c');
  // 2. Douyin webcodecs-flv-player filter registered and cancels cleanly
  assert.ok(reqFilter && Array.isArray(reqFilter.urls));
  assert.ok(reqFilter.urls.some(u => u.includes('bytetos.com') && u.includes('webcodecs-flv-player')));
  let cbRes = null;
  reqHandler({ url: 'https://lf-webcast-platform.bytetos.com/obj/webcast-platform-cdn/webcast/douyin_live//libs/webcodecs-flv-player-0.0.2-alpha.95.js' }, r => { cbRes = r; });
  assert.deepEqual(cbRes, { cancel: true });
  assert.ok(logs.some(l => l.tag === 'live-block-webcodecs'));
  // 3. about:blank does not emit false 'ready'
  const beforeReady = statuses.filter(s => s.state === 'ready').length;
  wc._url = 'about:blank';
  wc.emit('dom-ready');
  wc.emit('did-finish-load');
  assert.equal(statuses.filter(s => s.state === 'ready').length, beforeReady);
  // 4. Real URL emits 'ready'
  wc._url = 'https://live.douyin.com/363530064103';
  wc.emit('did-finish-load');
  assert.equal(statuses.filter(s => s.state === 'ready').length, beforeReady + 1);
  // 5. Blocked navigation logs entry
  let prevented = false;
  wc.emit('will-navigate', { preventDefault() { prevented = true; } }, 'https://evil.example.com/');
  assert.equal(prevented, true);
  assert.ok(logs.some(l => l.tag === 'live-nav-blocked' && l.detail.includes('evil.example.com')));
});
