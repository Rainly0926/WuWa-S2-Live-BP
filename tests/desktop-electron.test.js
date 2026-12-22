'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const REPO = path.resolve(__dirname, '..');
const { createDesktopServer, safeResolveUnder } = require('../packaging/electron/server');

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
