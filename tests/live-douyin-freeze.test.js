'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const path = require('node:path');
const { createLiveViewManager } = require(path.join(__dirname, '..', 'packaging', 'electron', 'live-view-manager.js'));

test('05 catches up a stalled live playback using the last usable buffer range without repeated seeking', () => {
  const vm = require('node:vm');
  const { buildLiveSlotInitScript } = require('../packaging/electron/live-preload.js');
  const hooks = {};
  const video = {
    src: 'blob:live', currentTime: 4, seeking: true, paused: false, ended: false,
    buffered: { length: 2, start: i => [0, 20][i], end: i => [6, 20.4][i] }
  };
  const context = {
    window: { addEventListener: (name, fn) => { hooks[name] = fn; } },
    document: { addEventListener() {}, querySelectorAll: () => [video] },
    location: { hostname: 'live.bilibili.com' }, setInterval() {},
  };
  vm.runInNewContext(buildLiveSlotInitScript(), context);
  const wake = context.window.__jiuyuWakeVideo;
  wake(true);
  assert.equal(video.currentTime, 4, 'wait for the in-progress seek');
  video.seeking = false;
  wake(true);
  assert.equal(video.currentTime, 4, 'do not jump to a tiny disconnected range');
  video.buffered.end = i => [6, 27][i];
  hooks.pointerdown();
  wake(false);
  assert.equal(video.currentTime, 4, 'respect recent player controls');
  wake(true);
  assert.ok(video.currentTime >= 20 && video.currentTime <= 26.5, 'leave playable buffer after catching up');
});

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

test('live-view-manager injects Page Visibility keep-alive on load and wakes/catches up video immediately when switching slots onto stage', () => {
  const fs = require('node:fs');
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'packaging', 'electron', 'main.js'), 'utf8');
  assert.ok(mainJs.includes("'disable-background-media-suspend'"));
  assert.ok(mainJs.includes("'resume-background-video'"));
  assert.ok(mainJs.includes("'PlatformHEVCDecoderSupport'"));

  const executed = [];
  const wc = Object.assign(new EventEmitter(), {
    _url: 'about:blank',
    isDestroyed: () => false,
    getURL() { return this._url; },
    setUserAgent() {},
    setAudioMuted() {},
    setWindowOpenHandler() {},
    setZoomFactor() {},
    loadURL(u) { this._url = u; return Promise.resolve(); },
    executeJavaScript(code) { executed.push(code); return Promise.resolve(); },
    destroy() {},
  });
  class FakeView {
    constructor() { this.webContents = wc; }
    setBackgroundColor() {}
    setVisible() {}
    setBounds() {}
  }
  const mgr = createLiveViewManager({
    BrowserWindow: class {},
    WebContentsView: FakeView,
    session: { fromPartition: () => ({ getUserAgent: () => 'Chrome/130.0', setUserAgent() {}, setPermissionRequestHandler() {} }) },
    Menu: null,
  });
  const hostWin = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: { send() {} },
  });

  // Load slot 2 in background (visible: false) while slot 1 is active
  mgr.sync(hostWin, {
    slots: { 2: { enabled: true, url: 'https://live.douyin.com/909697444788', visible: false, muted: true, bounds: { x: 0, y: 0, width: 1280, height: 720 } } },
  });
  wc.emit('dom-ready');
  assert.ok(executed.some(c => c.includes('__jiuyuLiveKeepAlive') && c.includes('visibilityState')), 'must inject background visibility keep-alive');

  const countBeforeSwitch = executed.length;
  // Switch slot 2 onto stage (visible: false -> true)
  mgr.sync(hostWin, {
    slots: { 2: { enabled: true, url: 'https://live.douyin.com/909697444788', visible: true, muted: false, bounds: { x: 0, y: 0, width: 1280, height: 720 } } },
  });
  assert.ok(executed.length > countBeforeSwitch, 'switching slot onto stage must immediately wake video and catch up live buffer');
  assert.ok(executed[executed.length - 1].includes('__jiuyuWakeVideo(true)'));
});

test('standby pre-sizing sets non-zero bounds BEFORE loadURL, attaches live-preload.js, and shows incoming slot before hiding outgoing slot', () => {
  const fs = require('node:fs');
  const preloadPath = path.join(__dirname, '..', 'packaging', 'electron', 'live-preload.js');
  assert.equal(fs.existsSync(preloadPath), true, 'live-preload.js must exist');
  const clientBuildPy = fs.readFileSync(path.join(__dirname, '..', 'packaging', 'electron', 'build_windows_client.py'), 'utf8');
  const sfxBuildPy = fs.readFileSync(path.join(__dirname, '..', 'packaging', 'build_windows_sfx_exes.py'), 'utf8');
  assert.ok(clientBuildPy.includes("'live-preload.js'"), 'build_windows_client.py must package live-preload.js');
  assert.ok(sfxBuildPy.includes("'live-preload.js'"), 'build_windows_sfx_exes.py must package live-preload.js');

  const events = [];
  const viewOpts = [];
  let seq = 0;
  class TrackingView {
    constructor(opts) {
      this._id = ++seq;
      viewOpts.push(opts);
      const id = this._id;
      this.webContents = Object.assign(new EventEmitter(), {
        _url: 'about:blank',
        isDestroyed: () => false,
        getURL() { return this._url; },
        setUserAgent() {},
        setAudioMuted() {},
        setWindowOpenHandler() {},
        setZoomFactor() {},
        executeJavaScript() { return Promise.resolve(); },
        loadURL(u) { this._url = u; events.push({ id, op: 'loadURL', u }); return Promise.resolve(); },
        destroy() {},
      });
    }
    setBackgroundColor() {}
    setVisible(v) { events.push({ id: this._id, op: 'setVisible', v }); }
    setBounds(b) { events.push({ id: this._id, op: 'setBounds', b }); }
  }

  const mgr = createLiveViewManager({
    BrowserWindow: class {},
    WebContentsView: TrackingView,
    session: { fromPartition: () => ({ getUserAgent: () => 'Chrome/130.0', setUserAgent() {}, setPermissionRequestHandler() {} }) },
    Menu: null,
  });
  const hostWin = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    getContentBounds: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: { send() {} },
  });

  // Load slot 1 visible (1400x780) and slot 2 hidden standby with 0x0 bounds (like during BP / hidden feed)
  mgr.sync(hostWin, {
    slots: {
      1: { enabled: true, url: 'https://live.douyin.com/111111', visible: true, muted: false, bounds: { x: 100, y: 80, width: 1400, height: 780 } },
      2: { enabled: true, url: 'https://live.douyin.com/222222', visible: false, muted: true, bounds: { x: 0, y: 0, width: 0, height: 0 } },
    },
  });

  assert.equal(viewOpts.length, 2);
  assert.equal(viewOpts[0].webPreferences.preload, preloadPath);
  assert.equal(viewOpts[1].webPreferences.preload, preloadPath);

  // Slot 2 MUST receive non-zero stage bounds (inherited from active slot 1: 1400x780) BEFORE loadURL even while visible=false
  const slot2BoundsIdx = events.findIndex(e => e.id === 2 && e.op === 'setBounds' && e.b.width === 1400 && e.b.height === 780);
  const slot2LoadIdx = events.findIndex(e => e.id === 2 && e.op === 'loadURL');
  assert.ok(slot2BoundsIdx >= 0, 'hidden standby slot must receive real stage bounds');
  assert.ok(slot2LoadIdx > slot2BoundsIdx, 'standby setBounds must run BEFORE loadURL so player mounts video immediately');

  // Switch A (slot 1) -> B (slot 2): slot 2 setVisible(true) must fire BEFORE slot 1 setVisible(false)
  events.length = 0;
  mgr.sync(hostWin, {
    slots: {
      1: { enabled: true, url: 'https://live.douyin.com/111111', visible: false, muted: true, bounds: { x: 100, y: 80, width: 1400, height: 780 } },
      2: { enabled: true, url: 'https://live.douyin.com/222222', visible: true, muted: false, bounds: { x: 100, y: 80, width: 1400, height: 780 } },
    },
  });
  const show2 = events.findIndex(e => e.id === 2 && e.op === 'setVisible' && e.v === true);
  const hide1 = events.findIndex(e => e.id === 1 && e.op === 'setVisible' && e.v === false);
  assert.ok(show2 >= 0 && hide1 >= 0 && show2 < hide1, 'incoming slot must become visible before outgoing slot hides');
});

test('live-preload.js disables VideoDecoder & HEVC on Douyin (preserving H.264 & login data) while leaving non-Douyin codecs intact', async () => {
  const vm = require('node:vm');
  const { buildLiveSlotInitScript } = require(path.join(__dirname, '..', 'packaging', 'electron', 'live-preload.js'));
  const script = buildLiveSlotInitScript();

  function runOnHost(hostname) {
    const store = new Map([
      ['IS_SUPPORT_HEVC_TEST_1', '1'],
      ['live_h265_error_num_v2', '0'],
      ['playRoom', '7724663734202813235'],
      ['login_token_keep', 'abc'],
    ]);
    const localStorage = {
      get length() { return store.size; },
      key: i => Array.from(store.keys())[i] ?? null,
      getItem: k => store.has(k) ? store.get(k) : null,
      removeItem: k => store.delete(k),
    };
    class FakeHTMLMediaElement {}
    FakeHTMLMediaElement.prototype.canPlayType = mime => /hvc1|avc1/i.test(mime) ? 'probably' : '';
    const ctx = {
      location: { hostname },
      document: {
        hidden: true,
        webkitHidden: true,
        visibilityState: 'hidden',
        addEventListener() {},
        querySelectorAll: () => [],
        body: { innerText: '' },
      },
      navigator: {
        mediaCapabilities: {
          decodingInfo: async () => ({ supported: true, smooth: true, powerEfficient: true }),
        },
      },
      MediaSource: {
        isTypeSupported: mime => /hvc1|hev1|avc1/i.test(mime),
      },
      HTMLMediaElement: FakeHTMLMediaElement,
      VideoDecoder: function FakeVideoDecoder() {},
      localStorage,
      addEventListener() {},
      setInterval: () => 1,
      Date,
      Number,
      Math,
      Object,
      String,
      Promise,
    };
    ctx.window = ctx;
    vm.runInNewContext(script, ctx);
    return { ctx, store };
  }

  // 1. On live.douyin.com: VideoDecoder undefined, HEVC false, H.264 true, stale HEVC localStorage cleared, non-HEVC keys preserved
  const dy = runOnHost('live.douyin.com');
  assert.equal(dy.ctx.document.hidden, false);
  assert.equal(dy.ctx.document.visibilityState, 'visible');
  assert.equal(dy.ctx.VideoDecoder, undefined);
  assert.equal(dy.ctx.MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.90"'), false);
  assert.equal(dy.ctx.MediaSource.isTypeSupported('video/mp4; codecs="avc1.64002a"'), true);
  assert.equal(new dy.ctx.HTMLMediaElement().canPlayType('video/mp4; codecs="hev1.1.6.L120.90"'), '');
  assert.equal(new dy.ctx.HTMLMediaElement().canPlayType('video/mp4; codecs="avc1.64002a"'), 'probably');
  assert.equal((await dy.ctx.navigator.mediaCapabilities.decodingInfo({ video: { contentType: 'video/mp4; codecs="hvc1.1.6.L120.90"' } })).supported, false);
  assert.equal((await dy.ctx.navigator.mediaCapabilities.decodingInfo({ video: { contentType: 'video/mp4; codecs="avc1.64002a"' } })).supported, true);
  assert.equal(dy.store.has('IS_SUPPORT_HEVC_TEST_1'), false);
  assert.equal(dy.store.has('live_h265_error_num_v2'), false);
  assert.equal(dy.store.get('playRoom'), '7724663734202813235');
  assert.equal(dy.store.get('login_token_keep'), 'abc');

  // 2. On live.bilibili.com: Page Visibility still visible, but VideoDecoder & HEVC MSE untouched
  const bili = runOnHost('live.bilibili.com');
  assert.equal(bili.ctx.document.hidden, false);
  assert.equal(typeof bili.ctx.VideoDecoder, 'function');
  assert.equal(bili.ctx.MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.90"'), true);
  assert.equal(bili.store.has('IS_SUPPORT_HEVC_TEST_1'), true);
});

test('live-preload leaves healthy live buffers alone and live-view-manager skips header rewriting for media/static assets', () => {
  const vm = require('node:vm');
  const { buildLiveSlotInitScript } = require('../packaging/electron/live-preload.js');
  const video = {
    src: 'blob:live', currentTime: 7.5, seeking: false, paused: false, ended: false,
    buffered: { length: 1, start: () => 0, end: () => 10 }
  };
  const ctx = {
    window: { __jiuyuSlotVisible: true, addEventListener() {} },
    document: { addEventListener() {}, querySelectorAll: () => [video] },
    location: { hostname: 'live.douyin.com' }, setInterval() {},
  };
  vm.runInNewContext(buildLiveSlotInitScript(), ctx);
  ctx.window.__jiuyuWakeVideo(false);
  assert.equal(video.currentTime, 7.5, 'healthy 2.5s live buffer must not be hard-seeked');
  video.currentTime = 4.0;
  ctx.window.__jiuyuWakeVideo(false);
  assert.ok(video.currentTime >= 8.0 && video.currentTime <= 9.5, 'stalled 6s lag must catch up gently');

  let headerHandler = null;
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
    setBackgroundColor() {}
    setVisible() {}
    setBounds() {}
  }
  const fakeSession = {
    getUserAgent: () => 'Mozilla/5.0 Chrome/130.0.6723.191 Electron/33.4.11 Safari/537.36',
    setUserAgent() {},
    setPermissionRequestHandler() {},
    webRequest: {
      onBeforeRequest() {},
      onBeforeSendHeaders(fn) { headerHandler = fn; },
    },
    cookies: { on() {}, flushStore: async () => {} },
  };
  const mgr = createLiveViewManager({
    BrowserWindow: class {},
    WebContentsView: FakeView,
    session: { fromPartition: () => fakeSession },
    Menu: null,
  });
  const hostWin = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: { send() {} },
  });
  mgr.sync(hostWin, {
    slots: { 1: { enabled: true, url: 'https://live.bilibili.com/12345', visible: true, muted: true, bounds: { x: 0, y: 0, width: 1280, height: 720 } } },
  });
  assert.equal(typeof headerHandler, 'function');
  for (const rt of ['media', 'image', 'font', 'stylesheet']) {
    let out = null;
    headerHandler({ resourceType: rt, requestHeaders: { 'User-Agent': 'x' } }, r => { out = r; });
    assert.deepEqual(out, {}, `${rt} requests should skip header rewriting`);
  }
  let docOut = null;
  headerHandler({ resourceType: 'mainFrame', requestHeaders: {} }, r => { docOut = r; });
  assert.equal(docOut.requestHeaders['Accept-Language'], 'zh-CN,zh;q=0.9');
});
