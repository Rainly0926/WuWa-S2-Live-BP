'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const REPO = path.resolve(__dirname, '..');
const {
  createDesktopServer,
  safeResolveUnder,
  parseValidBrokerUrl,
  readExternalChannelOverride,
  readExternalBrokerOverride,
} = require('../packaging/electron/server');

function httpRequest(port, reqPath, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: reqPath,
      method: options.method || 'GET',
      headers: {
        Host: options.hostHeader || `127.0.0.1:${port}`,
        ...(options.headers || {}),
      },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test('Desktop server: health, desktop-home, Chinese paths, Range audio, external 选手头像 & security guards', async () => {
  const tmpAvatarDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-avatars-'));
  try {
    // 1x1 valid PNG in external avatar dir with Chinese filename
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    fs.writeFileSync(path.join(tmpAvatarDir, '千狐测试.png'), tinyPng);
    fs.writeFileSync(path.join(tmpAvatarDir, '.hidden.png'), tinyPng);
    fs.writeFileSync(path.join(tmpAvatarDir, 'readme.txt'), 'not an image');

    const srv = createDesktopServer({
      webRoot: REPO,
      appDir: path.join(REPO, 'packaging', 'electron'),
      externalAvatarDir: tmpAvatarDir,
      preferredPorts: [0],
    });
    const handle = await srv.start();
    try {
      // 1. /api/health
      const health = await httpRequest(handle.port, '/api/health');
      assert.equal(health.status, 200);
      const hJson = JSON.parse(health.body.toString('utf8'));
      assert.equal(hJson.ok, true);
      assert.equal(hJson.service, 'jiuyu-desktop');
      assert.equal(hJson.webRootReady, true);

      // 2. Root serves desktop-home.html
      const home = await httpRequest(handle.port, '/');
      assert.equal(home.status, 200);
      assert.match(home.body.toString('utf8'), /旧雨杯 S2 · 赛事客户端/);
      assert.match(home.body.toString('utf8'), /JIUYU-/);

      // 3. Chinese filename page (转场.html)
      const stinger = await httpRequest(handle.port, '/' + encodeURIComponent('转场.html'));
      assert.equal(stinger.status, 200);
      assert.match(stinger.headers['content-type'], /text\/html/);

      // 4. HTTP Range 206 support for character voice MP3
      const voiceRes = await httpRequest(handle.port, '/media/characters/jy/voice.mp3', {
        headers: { Range: 'bytes=0-1023' },
      });
      assert.equal(voiceRes.status, 206);
      assert.equal(voiceRes.body.length, 1024);
      assert.match(voiceRes.headers['content-range'], /^bytes 0-1023\//);

      // 5. External 选手头像 scanning & serving
      const avRes = await httpRequest(handle.port, '/api/player-avatars');
      assert.equal(avRes.status, 200);
      const avJson = JSON.parse(avRes.body.toString('utf8'));
      const found = avJson.items.find(it => it.name === '千狐测试');
      assert.ok(found, 'external Chinese avatar should be listed');
      assert.equal(found.source, 'external');
      assert.equal(avJson.items.some(it => it.file === '.hidden.png'), false, 'hidden dotfiles must be ignored');
      assert.equal(avJson.items.some(it => it.file === 'readme.txt'), false, 'non-images must be ignored');

      const imgRes = await httpRequest(handle.port, found.url);
      assert.equal(imgRes.status, 200);
      assert.equal(imgRes.headers['content-type'], 'image/png');
      assert.deepEqual(imgRes.body, tinyPng);

      // 6. Security: block dotfiles, path traversal, non-local Host, cross-site Sec-Fetch-Site
      assert.equal((await httpRequest(handle.port, '/.git/HEAD')).status, 403);
      assert.equal((await httpRequest(handle.port, '/api/external-avatar/..%2Fpackage.json')).status, 403);
      assert.equal((await httpRequest(handle.port, '/api/health', { hostHeader: 'evil.com' })).status, 403);
      assert.equal((await httpRequest(handle.port, '/api/health', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
      assert.equal(safeResolveUnder(REPO, '../etc/passwd'), null);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(tmpAvatarDir, { recursive: true, force: true });
  }
});

test('Desktop home UI: contains zero .bat/GitHub dependency and supports JIUYU invite codes for all roles', () => {
  const html = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'desktop-home.html'), 'utf8');
  assert.match(html, /JIUYU-DIR-/);
  assert.match(html, /JIUYU-\$\{kind\}-/);
  assert.match(html, /persist:player-a/);
  assert.match(html, /persist:player-b/);
  assert.doesNotMatch(html, /rainly0926\.github\.io/, 'desktop bundle must never depend on GitHub Pages');
});

test('Electron live-view-manager: allowlist, UA sanitization, zero-reload sync, and packaging WEB_FILES integrity', () => {
  const { isAllowedLiveEmbedUrl, sanitizeDesktopChromeUA, createLiveViewManager } = require(path.join(REPO, 'packaging', 'electron', 'live-view-manager.js'));
  assert.equal(isAllowedLiveEmbedUrl('https://www.douyin.com/jingxuan/search/abc?live_web_rid=615189692639'), true);
  assert.equal(isAllowedLiveEmbedUrl('https://live.douyin.com/123456'), true);
  assert.equal(isAllowedLiveEmbedUrl('https://live.kuaishou.com/u/test'), true);
  assert.equal(isAllowedLiveEmbedUrl('https://live.bilibili.com/12345'), true);
  assert.equal(isAllowedLiveEmbedUrl('https://evil.com/phish'), false);
  assert.equal(isAllowedLiveEmbedUrl('douyin://live/123'), false);
  assert.equal(isAllowedLiveEmbedUrl('javascript:alert(1)'), false);

  const ua = sanitizeDesktopChromeUA('Mozilla/5.0 Chrome/130.0.0.0 Electron/33.0.0 jiuyu-cup/1.0 Safari/537.36');
  assert.ok(!/Electron\//i.test(ua) && /Chrome\/130/.test(ua));

  // Verify zero-reload sync & auto-hide behavior on mock WebContentsView
  const loadCalls = [];
  const visibleLog = [];
  const mutedLog = [];
  class FakeWebContentsView {
    constructor() {
      this.webContents = {
        _url: '',
        isDestroyed: () => false,
        setUserAgent: () => {},
        setAudioMuted: m => mutedLog.push(m),
        setWindowOpenHandler: () => {},
        on: () => {},
        getURL: () => this.webContents._url,
        loadURL: u => { this.webContents._url = u; loadCalls.push(u); return Promise.resolve(); },
        destroy: () => {},
      };
    }
    setBounds() {}
    setVisible(v) { visibleLog.push(v); }
  }
  const fakeElectron = {
    WebContentsView: FakeWebContentsView,
    BrowserWindow: class {},
    session: { fromPartition: () => ({ getUserAgent: () => 'Mozilla/5.0 Electron/33.0 Chrome/130.0', setUserAgent: () => {}, setPermissionRequestHandler: () => {} }) },
  };
  const mgr = createLiveViewManager(fakeElectron);
  const hostWin = { isDestroyed: () => false, once: () => {}, contentView: { addChildView: () => {}, removeChildView: () => {} }, webContents: { send: () => {} } };

  mgr.sync(hostWin, { slots: { 1: { enabled: true, url: 'https://live.douyin.com/888', visible: true, muted: false, bounds: { x: 10, y: 20, width: 1280, height: 720 } } } });
  // Re-syncing same URL with hidden=true (e.g. during transition) must NOT reload URL
  mgr.sync(hostWin, { slots: { 1: { enabled: true, url: 'https://live.douyin.com/888', visible: false, muted: true, bounds: { x: 10, y: 20, width: 1280, height: 720 } } } });
  assert.deepEqual(loadCalls, ['https://live.douyin.com/888']);
  assert.equal(visibleLog[visibleLog.length - 1], false);
  assert.equal(mutedLog[mutedLog.length - 1], true);

  // Verify build_windows_client.py WEB_FILES all exist on disk and include required runtime files
  const buildPy = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'build_windows_client.py'), 'utf8');
  const m = buildPy.match(/WEB_FILES\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(m);
  const files = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  for (const rel of ['bp-arena.js', 'bp-live-layout.js', 'characters-data.js', 'console-ui.js', 'console.css', 'draw-sync.js', 'live-media.js', 'stream-signaling.js', 'sync-security.js', 'theme-wuwa-deep.css']) {
    assert.ok(files.includes(rel), `WEB_FILES must include ${rel}`);
  }
  for (const rel of files) {
    assert.ok(fs.existsSync(path.join(REPO, rel)), `WEB_FILES entry missing on disk: ${rel}`);
  }
  assert.match(buildPy, /'live-resolver\.js'/, 'ELECTRON_APP_FILES must include live-resolver.js');
});

test('Electron live-resolver: validates Douyin & Bilibili URLs, skips HEVC, blocks private IPs', () => {
  const { validateRoomUrl, pickDouyinHls, rewriteManifest, isPrivateIp } = require(path.join(REPO, 'packaging', 'electron', 'live-resolver.js'));
  assert.equal(validateRoomUrl('https://live.douyin.com/694562812381?x=1').url, 'https://live.douyin.com/694562812381');
  assert.equal(validateRoomUrl('https://www.douyin.com/jingxuan/search/abc?live_web_rid=615189692639').roomId, '615189692639');
  assert.equal(validateRoomUrl('https://live.bilibili.com/12345').platform, 'bilibili');
  assert.throws(() => validateRoomUrl('https://evil.com/123'));
  assert.throws(() => validateRoomUrl('http://127.0.0.1/123'));
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('110.242.68.66'), false);

  const hls = pickDouyinHls({
    live_core_sdk_data: {
      pull_data: {
        stream_data: JSON.stringify({
          data: {
            origin: { main: { hls: 'http://pull-q5.douyincdn.com/or.m3u8', sdk_params: '{"VCodec":"hevc"}' } },
            uhd: { main: { hls: 'http://pull-q5.douyincdn.com/uhd.m3u8', sdk_params: '{"VCodec":"h264"}' } },
          },
        }),
      },
    },
  });
  assert.equal(hls, 'http://pull-q5.douyincdn.com/uhd.m3u8');

  const out = rewriteManifest('#EXTM3U\nseg1.ts\n', 'http://pull-q5.douyincdn.com/live/index.m3u8', u => '/proxy?u=' + encodeURIComponent(u));
  assert.match(out, /\/proxy\?u=http%3A%2F%2Fpull-q5\.douyincdn\.com%2Flive%2Fseg1\.ts/);
});

test('Native live-media mode: directly embeds live webpages first, skips HLS bar, unmutes on-stage slots, and supports zoom', () => {
  const vm = require('node:vm');
  const { createLiveViewManager } = require(path.join(REPO, 'packaging', 'electron', 'live-view-manager.js'));

  // 1. Test live-view-manager zoom clamping
  let lastZoom = 1;
  class FakeZoomView {
    constructor() {
      this.webContents = {
        _url: '',
        isDestroyed: () => false,
        setUserAgent: () => {},
        setAudioMuted: () => {},
        setZoomFactor: f => { lastZoom = f; },
        setWindowOpenHandler: () => {},
        on: () => {},
        getURL: () => this.webContents._url,
        loadURL: u => { this.webContents._url = u; return Promise.resolve(); },
        destroy: () => {},
      };
    }
    setBounds() {}
    setVisible() {}
  }
  const fakeElectron = {
    WebContentsView: FakeZoomView,
    BrowserWindow: class {},
    session: { fromPartition: () => ({ getUserAgent: () => 'Mozilla/5.0 Chrome/130.0', setUserAgent: () => {}, setPermissionRequestHandler: () => {} }) },
  };
  const mgr = createLiveViewManager(fakeElectron);
  const hostWin = { isDestroyed: () => false, once: () => {}, contentView: { addChildView: () => {}, removeChildView: () => {} }, webContents: { send: () => {} } };
  mgr.sync(hostWin, { slots: { 1: { enabled: true, url: 'https://live.douyin.com/80017709309', visible: true, muted: false, bounds: { x: 0, y: 0, width: 800, height: 450 } } } });
  assert.equal(mgr.zoom(hostWin, 1, -0.1).zoomFactor, 0.9);
  assert.equal(lastZoom, 0.9);
  assert.equal(mgr.zoom(hostWin, 1, -2.0).zoomFactor, 0.5);
  assert.equal(mgr.zoom(hostWin, 1, 0).zoomFactor, 1.0);

  // 2. Test live-media.js prefers nativeLive over fetch('/api/resolve') when desktop liveView is supported
  const els = new Map();
  const makeEl = id => {
    const obj = {
      id,
      hidden: false,
      style: {},
      textContent: '',
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      addEventListener() {},
      pause() {},
      load() {},
      removeAttribute() {},
      getBoundingClientRect: () => ({ left: 10, top: 60, width: 880, height: 500 }),
    };
    els.set(id, obj);
    return obj;
  };
  makeEl('stage');
  for (const p of [1, 2]) {
    const scr = makeEl('feed-screen-' + p);
    const vid = makeEl('feed-video-' + p);
    vid.parentElement = scr;
    makeEl('feed-status-' + p);
    makeEl('feed-placeholder-' + p);
    makeEl('feed-player-bar-' + p);
    makeEl('feed-iframe-' + p);
  }
  const syncCalls = [];
  const loginCalls = [];
  let fetchCalled = false;
  let state = {
    scene: 'warmup',
    warmupCutout: false,
    activeSource: 1,
    muteLiveAudio: false,
    liveMuted1: false,
    liveMuted2: false,
    source1: { kind: 'douyin', url: 'https://live.douyin.com/80017709309', revision: 1 },
    source2: { kind: 'room', url: 'https://live.bilibili.com/22637261', revision: 1 },
  };
  let sub = null;
  const ctx = {
    document: {
      body: { classList: { add() {}, toggle() {} } },
      getElementById: id => els.get(id) || null,
      addEventListener() {},
    },
    window: {
      BroadcastSession: { get: () => state, subscribe(fn) { sub = fn; }, set() {} },
      JiuyuDesktop: {
        liveView: {
          supported: true,
          sync: payload => syncCalls.push(payload),
          reload() {},
          zoom() {},
          openLogin: plat => loginCalls.push(plat),
          onStatus() {},
        },
      },
      addEventListener() {},
    },
    fetch: () => { fetchCalled = true; throw new Error('should not call /api/resolve in native webpage mode'); },
    AbortController,
    URL,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame() {},
    location: { href: 'http://127.0.0.1:18975/broadcast.html?output=1', origin: 'http://127.0.0.1:18975' },
    addEventListener() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(REPO, 'live-media.js'), 'utf8'), ctx);
  sub(state);

  assert.equal(fetchCalled, false, 'Native webpage broadcast window must embed live webpages directly without calling HLS /api/resolve');
  const lastSync = syncCalls[syncCalls.length - 1];
  assert.equal(lastSync.slots[1].enabled, true);
  assert.equal(lastSync.slots[1].url, 'https://live.douyin.com/80017709309');
  assert.equal(lastSync.slots[1].visible, true);
  assert.equal(lastSync.slots[1].muted, false, 'On-stage A slot must allow native webpage volume control');
  assert.equal(lastSync.slots[2].enabled, true);
  assert.equal(lastSync.slots[2].url, 'https://live.bilibili.com/22637261');
  assert.equal(lastSync.slots[2].visible, true);
  assert.equal(lastSync.slots[2].muted, false, 'On-stage B slot in warmup must allow native webpage volume control');
  assert.equal(els.get('feed-player-bar-1').hidden, true, 'Custom HLS control bar must stay hidden in native webpage mode');

  // Switch to ready scene (only slot 1 active): slot 2 must hide and mute automatically
  state = { ...state, scene: 'ready', activeSource: 1 };
  sub(state);
  const readySync = syncCalls[syncCalls.length - 1];
  assert.equal(readySync.slots[1].visible, true);
  assert.equal(readySync.slots[1].muted, false);
  assert.equal(readySync.slots[2].visible, false);
  assert.equal(readySync.slots[2].muted, true);

  // Platform auto-detection on login button
  ctx.window.JiuyuNativeTools.login(1);
  ctx.window.JiuyuNativeTools.login(2);
  assert.deepEqual(loginCalls, ['douyin', 'bilibili']);
});

test('Broadcast-only packaged layout (05): resolveWebRoot & server serve broadcast.html without studio.html', async () => {
  const mainSrc = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'main.js'), 'utf8');
  assert.match(mainSrc, /existsSync\(path\.join\(bundled,\s*'broadcast\.html'\)\)/, 'resolveWebRoot must recognize bundled web/ containing broadcast.html without studio.html');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-pkg05-'));
  try {
    const appDir = path.join(tmpRoot, 'resources', 'app');
    const webDir = path.join(appDir, 'web');
    fs.mkdirSync(webDir, { recursive: true });
    fs.writeFileSync(path.join(webDir, 'broadcast.html'), '<!doctype html><div id="stage">OK</div>', 'utf8');
    fs.writeFileSync(path.join(appDir, 'app-mode.json'), JSON.stringify({ mode: 'broadcast' }), 'utf8');

    const srv = createDesktopServer({
      webRoot: webDir,
      appDir,
      preferredPorts: [0],
    });
    const handle = await srv.start();
    try {
      const health = await httpRequest(handle.port, '/api/health');
      assert.equal(health.status, 200);
      assert.equal(JSON.parse(health.body.toString('utf8')).webRootReady, true);

      const bc = await httpRequest(handle.port, '/broadcast.html?output=1');
      assert.equal(bc.status, 200);
      assert.match(bc.body.toString('utf8'), /id="stage"/);

      const rootRes = await httpRequest(handle.port, '/');
      assert.equal(rootRes.status, 200);
      assert.match(rootRes.body.toString('utf8'), /id="stage"/);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Douyin/platform login hygiene: ASCII Chrome UA, Sec-CH-UA, storage-access permission, auth popups & auto-reload after login', async () => {
  const {
    createLiveViewManager,
    sanitizeDesktopChromeUA,
    isAllowedAuthPopupUrl,
  } = require(path.join(REPO, 'packaging', 'electron', 'live-view-manager.js'));

  // 1. Must strip Chinese productName (e.g. 旧雨杯S2赛事客户端/2.0.0), Electron token, and minor build number
  const dirtyWinUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) 旧雨杯S2赛事客户端/2.0.0 Chrome/130.0.6723.191 Electron/33.4.11 Safari/537.36';
  const cleanWinUA = sanitizeDesktopChromeUA(dirtyWinUA);
  assert.equal(cleanWinUA, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36');
  assert.equal(/[^\x20-\x7E]/.test(cleanWinUA), false, 'UA must be strictly printable ASCII');

  const dirtyMacUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) 旧雨杯S2赛事客户端/2.0.0 Chrome/130.0.6723.191 Electron/33.4.11 Safari/537.36';
  assert.equal(
    sanitizeDesktopChromeUA(dirtyMacUA),
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
  );

  // 2. Auth popup URL allowlist must permit ByteDance/WeChat/QQ verification & SSO popups, while rejecting unrelated origins
  assert.equal(typeof isAllowedAuthPopupUrl, 'function');
  assert.equal(isAllowedAuthPopupUrl('https://sso.douyin.com/login/'), true);
  assert.equal(isAllowedAuthPopupUrl('https://open.weixin.qq.com/connect/qrconnect?appid=123'), true);
  assert.equal(isAllowedAuthPopupUrl('https://verify.snssdk.com/captcha'), true);
  assert.equal(isAllowedAuthPopupUrl('https://evil.example.com/phish'), false);

  // 3. Session setup must configure Sec-CH-UA + zh-CN Accept-Language + storage-access permission + auto-reload on login cookie/close
  let uaArgs = null;
  let beforeSendHandler = null;
  let permHandler = null;
  let cookieChangedHandler = null;
  let flushCount = 0;
  const loadCalls = [];
  let closedLoginHandler = null;

  class FakeLoginWin {
    constructor() {
      this._destroyed = false;
      this.webContents = {
        setUserAgent() {},
        setWindowOpenHandler() {},
        on() {},
        toggleDevTools() {},
        reload() {},
      };
    }
    isDestroyed() { return this._destroyed; }
    isMinimized() { return false; }
    restore() {}
    focus() {}
    setMenuBarVisibility() {}
    on(ev, fn) { if (ev === 'closed') closedLoginHandler = fn; }
    loadURL() { return Promise.resolve(); }
  }

  class FakeSlotView {
    constructor() {
      this.webContents = {
        _url: '',
        isDestroyed: () => false,
        setUserAgent() {},
        setAudioMuted() {},
        setZoomFactor() {},
        setWindowOpenHandler() {},
        on() {},
        getURL: () => this.webContents._url,
        loadURL: u => { this.webContents._url = u; loadCalls.push(u); return Promise.resolve(); },
        destroy() {},
      };
    }
    setBounds() {}
    setVisible() {}
  }

  const fakeSession = {
    getUserAgent: () => dirtyWinUA,
    setUserAgent: (ua, lang) => { uaArgs = { ua, lang }; },
    setPermissionRequestHandler: fn => { permHandler = fn; },
    webRequest: {
      onBeforeSendHeaders: fn => { beforeSendHandler = fn; },
    },
    cookies: {
      on: (ev, fn) => { if (ev === 'changed') cookieChangedHandler = fn; },
      flushStore: () => { flushCount++; return Promise.resolve(); },
    },
  };

  const mgr = createLiveViewManager({
    WebContentsView: FakeSlotView,
    BrowserWindow: FakeLoginWin,
    session: { fromPartition: () => fakeSession },
  });

  const hostWin = {
    isDestroyed: () => false,
    once() {},
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: { send() {} },
  };

  mgr.sync(hostWin, {
    slots: {
      1: { enabled: true, url: 'https://live.douyin.com/80017709309', visible: true, muted: false, bounds: { x: 0, y: 0, width: 800, height: 450 } },
    },
  });
  assert.equal(loadCalls.length, 1);

  // Verify session UA + Accept-Language + Sec-CH-UA header normalization
  assert.equal(uaArgs.ua, cleanWinUA);
  assert.match(String(uaArgs.lang || ''), /zh-CN/i);
  assert.equal(typeof beforeSendHandler, 'function');
  let modifiedHeaders = null;
  beforeSendHandler({
    url: 'https://live.douyin.com/passport/web/get_qrcode/',
    requestHeaders: {
      'User-Agent': 'Mozilla/5.0 ???S2?????/2.0.0 Chrome/130.0.6723.191',
      'Sec-Ch-Ua': '"Not?A_Brand";v="99", "Chromium";v="130"',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  }, res => { modifiedHeaders = res.requestHeaders; });
  assert.equal(modifiedHeaders['User-Agent'], cleanWinUA);
  assert.match(modifiedHeaders['Sec-Ch-Ua'] || '', /Google Chrome/);
  assert.match(modifiedHeaders['Accept-Language'] || '', /zh-CN/i);

  // Verify storage-access permission is granted for Douyin storage-bridge iframe
  let storageGranted = false;
  permHandler(null, 'storage-access', ok => { storageGranted = ok; });
  assert.equal(storageGranted, true);

  // Verify opening login window + closing it flushes cookies and reloads active Douyin slot
  mgr.openLoginWindow('douyin');
  assert.equal(typeof cookieChangedHandler, 'function');
  cookieChangedHandler({}, { name: 'sessionid', domain: '.douyin.com', value: 'tok123' }, 'explicit', false);
  await new Promise(r => setTimeout(r, 950));
  assert.ok(flushCount >= 1, 'Auth cookie arrival must flush cookie store');
  assert.ok(loadCalls.length >= 2, 'Auth cookie arrival must auto-reload active Douyin slot');

  const countBeforeClose = loadCalls.length;
  closedLoginHandler();
  assert.ok(flushCount >= 2, 'Closing login window must flush cookie store');
  assert.ok(loadCalls.length >= countBeforeClose, 'Closing login window completes cleanly');

  const mainSrc = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'main.js'), 'utf8');
  assert.match(mainSrc, /disable-blink-features.*AutomationControlled/, 'main.js must disable AutomationControlled blink feature');
  assert.match(mainSrc, /userAgentFallback/, 'main.js must sanitize app.userAgentFallback at startup');
  assert.match(mainSrc, /ensureLoopbackProxyBypass/, 'main.js must detect and bypass loopback proxy hijacking');
  assert.match(mainSrc, /computeInitialWindowSize/, 'main.js must clamp initial window size to DPI workArea');
  assert.match(mainSrc, /setVisualZoomLevelLimits/, 'main.js must lock broadcast window zoom to 1');
  assert.match(mainSrc, /render-process-gone/, 'main.js must auto-recover on mainWindow renderer crash');
});

test('05 checkout regression: no cookie reload loop, no cross-platform huya/douyu reload, no close-race double reload, crash recovery & orphan login cleanup', async () => {
  const {
    createLiveViewManager,
    detectPlatformFromUrl,
    isAllowedAuthPopupUrl,
  } = require(path.join(REPO, 'packaging', 'electron', 'live-view-manager.js'));

  assert.equal(detectPlatformFromUrl('https://www.huya.com/660000'), 'huya');
  assert.equal(detectPlatformFromUrl('https://www.douyu.com/9999'), 'douyu');
  assert.equal(isAllowedAuthPopupUrl('https://udblogin.yy.com/login'), true);
  assert.equal(isAllowedAuthPopupUrl('https://api.weibo.com/oauth2/authorize'), true);
  assert.equal(isAllowedAuthPopupUrl('https://static.geetest.com/verify'), true);
  assert.equal(isAllowedAuthPopupUrl('https://passport.bytedance.net/login'), true);
  assert.equal(isAllowedAuthPopupUrl('https://open.amemv.com/connect'), true);

  let cookieChangedHandler = null;
  let flushCount = 0;
  const loadCalls = [];
  const loginOpenUrls = [];
  let closedLoginHandler = null;
  let lastLoginWin = null;
  let loginPopupHandler = null;
  const slotEvents = new Map();

  class FakeLoginWin {
    constructor() {
      this._destroyed = false;
      this.webContents = {
        setUserAgent() {},
        setWindowOpenHandler: fn => { loginPopupHandler = fn; },
        on() {},
        toggleDevTools() {},
        reload() {},
      };
      lastLoginWin = this;
    }
    isDestroyed() { return this._destroyed; }
    destroy() { this._destroyed = true; }
    isMinimized() { return false; }
    restore() {}
    focus() {}
    setMenuBarVisibility() {}
    on(ev, fn) { if (ev === 'closed') closedLoginHandler = fn; }
    loadURL(u) { loginOpenUrls.push(u); return Promise.resolve(); }
  }

  let slotSeq = 0;
  class FakeSlotView {
    constructor() {
      const id = ++slotSeq;
      const listeners = {};
      slotEvents.set(id, listeners);
      this.webContents = {
        _url: '',
        isDestroyed: () => false,
        setUserAgent() {},
        setAudioMuted() {},
        setZoomFactor() {},
        setWindowOpenHandler() {},
        on(ev, fn) { listeners[ev] = fn; },
        getURL: () => this.webContents._url,
        loadURL: u => { this.webContents._url = u; loadCalls.push({ id, u }); return Promise.resolve(); },
        destroy() {},
      };
    }
    setBounds() {}
    setVisible() {}
  }

  const fakeSession = {
    getUserAgent: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.191 Electron/33.4.11 Safari/537.36',
    setUserAgent() {},
    setPermissionRequestHandler() {},
    webRequest: { onBeforeSendHeaders() {} },
    cookies: {
      on: (ev, fn) => { if (ev === 'changed') cookieChangedHandler = fn; },
      flushStore: () => { flushCount++; return Promise.resolve(); },
    },
  };

  const mgr = createLiveViewManager({
    WebContentsView: FakeSlotView,
    BrowserWindow: FakeLoginWin,
    session: { fromPartition: () => fakeSession },
  });

  const hostWin = {
    isDestroyed: () => false,
    once() {},
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: { send() {} },
  };

  // Mount slot 1 = Douyin, slot 2 = Huya
  mgr.sync(hostWin, {
    slots: {
      1: { enabled: true, url: 'https://live.douyin.com/80017709309', visible: true, muted: false, bounds: { x: 0, y: 0, width: 800, height: 450 } },
      2: { enabled: true, url: 'https://www.huya.com/660000', visible: true, muted: false, bounds: { x: 820, y: 0, width: 800, height: 450 } },
    },
  });
  assert.equal(loadCalls.length, 2);

  // P0: Background cookie heartbeat when login window is NOT open must NOT reload any slot (no reload loop!)
  cookieChangedHandler({}, { name: 'passport_auth_status', domain: '.douyin.com', value: 'heartbeat_1' }, 'explicit', false);
  cookieChangedHandler({}, { name: 'passport_auth_status', domain: '.douyin.com', value: 'heartbeat_1' }, 'explicit', false);
  cookieChangedHandler({}, { name: 'passport_auth_status', domain: '.douyin.com', value: '0' }, 'explicit', false);
  await new Promise(r => setTimeout(r, 900));
  assert.equal(loadCalls.length, 2, 'Background cookies outside login window must never reload live slots');
  assert.ok(flushCount >= 1, 'Background cookie change still flushes quietly');

  // P1: Opening huya/douyu login targets real platform URLs and allows about:blank popup
  mgr.openLoginWindow('huya');
  assert.equal(loginOpenUrls.at(-1), 'https://www.huya.com/');
  assert.equal(loginPopupHandler({ url: 'about:blank' }).action, 'allow');
  mgr.openLoginWindow('douyu');
  assert.equal(loginOpenUrls.at(-1), 'https://www.douyu.com/');

  // P0 + P1: Douyin login cookie + immediate close within 800ms triggers EXACTLY 1 reload on Douyin slot only (never Huya)
  mgr.openLoginWindow('douyin');
  cookieChangedHandler({}, { name: 'sessionid', domain: '.douyin.com', value: 'real_token_1' }, 'explicit', false);
  await new Promise(r => setTimeout(r, 150));
  closedLoginHandler();
  await new Promise(r => setTimeout(r, 850));
  const afterLoginLoads = loadCalls.slice(2);
  assert.equal(afterLoginLoads.length, 1, 'Close during 800ms debounce must consolidate into a single reload');
  assert.equal(afterLoginLoads[0].u, 'https://live.douyin.com/80017709309', 'Douyin login must never reload Huya slot');

  // P1: Single slot render-process-gone auto-recovers
  const beforeCrash = loadCalls.length;
  slotEvents.get(1)['render-process-gone']({}, { reason: 'oom' });
  await new Promise(r => setTimeout(r, 1650));
  assert.equal(loadCalls.length, beforeCrash + 1, 'Crashed live slot must auto-recover');

  // P2: Closing host window destroys orphan loginWindow
  mgr.openLoginWindow('douyin');
  assert.equal(lastLoginWin.isDestroyed(), false);
  mgr.destroyForWindow(hostWin);
  assert.equal(lastLoginWin.isDestroyed(), true, 'Closing last host window must destroy orphan login window');
});

test('External 比赛频道.txt & 同步服务器.txt overrides: supports BOM/comments, parent folder inheritance for 05, and rejects insecure ws:// or credentials', () => {
  assert.equal(parseValidBrokerUrl('\uFEFF# 备用节点\r\nwss://broker.hivemq.com:8884/mqtt\r\n'), 'wss://broker.hivemq.com:8884/mqtt');
  assert.equal(parseValidBrokerUrl('ws://broker.emqx.io:8083/mqtt'), '', 'insecure ws:// must be rejected');
  assert.equal(parseValidBrokerUrl('wss://user:pass@broker.emqx.io:8084/mqtt'), '', 'embedded credentials must be rejected');
  assert.equal(parseValidBrokerUrl('https://broker.emqx.io/mqtt'), '', 'non-wss scheme must be rejected');

  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-5end-'));
  const sub05Dir = path.join(rootDir, '05-导播原画网页播出窗');
  fs.mkdirSync(sub05Dir, { recursive: true });
  try {
    fs.writeFileSync(path.join(rootDir, '比赛频道.txt'), '\uFEFF# 正式赛频道\njiuyu_final_room_01\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '同步服务器.txt'), '\uFEFF# 容灾同步服务器\nwss://backup-mqtt.example.com:8084/mqtt\n', 'utf8');

    assert.equal(readExternalChannelOverride(sub05Dir), 'jiuyu_final_room_01', '05 subdir must inherit parent 比赛频道.txt');
    assert.equal(readExternalBrokerOverride(sub05Dir), 'wss://backup-mqtt.example.com:8084/mqtt', '05 subdir must inherit parent 同步服务器.txt');

    // Subdir local override takes priority over parent dir
    fs.writeFileSync(path.join(sub05Dir, '同步服务器.txt'), 'wss://local05-mqtt.example.com:8084/mqtt\n', 'utf8');
    assert.equal(readExternalBrokerOverride(sub05Dir), 'wss://local05-mqtt.example.com:8084/mqtt');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
