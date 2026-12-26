'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '..');
const { createDesktopServer } = require(path.join(REPO, 'packaging', 'electron', 'server.js'));
const { isPrivateIp, rewriteManifest } = require(path.join(REPO, 'packaging', 'electron', 'live-resolver.js'));
const { createLiveViewManager } = require(path.join(REPO, 'packaging', 'electron', 'live-view-manager.js'));
const SyncSecurity = require(path.join(REPO, 'sync-security.js'));

function httpReq(port, reqPath, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

test('Round2 P0: server.js blocks in-root symlink to blacklisted files, backslashes, and non-string channel', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-r2-sym-'));
  try {
    fs.writeFileSync(path.join(tmpRoot, 'live_server.py'), 'SECRET_CODE', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, '.env'), 'SECRET_ENV=1', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'ok.txt'), 'PUBLIC_OK', 'utf8');
    fs.symlinkSync(path.join(tmpRoot, 'live_server.py'), path.join(tmpRoot, 'innocent.py'));
    fs.symlinkSync(path.join(tmpRoot, '.env'), path.join(tmpRoot, 'innocent.txt'));
    const srv = createDesktopServer({ webRoot: tmpRoot, appDir: tmpRoot, preferredPorts: [0] });
    const handle = await srv.start();
    try {
      assert.equal((await httpReq(handle.port, '/ok.txt')).status, 200);
      assert.equal((await httpReq(handle.port, '/innocent.py')).status, 403);
      assert.equal((await httpReq(handle.port, '/innocent.txt')).status, 403);
      assert.equal((await httpReq(handle.port, '/ok.txt%5c..%5clive_server.py')).status, 403);
      // Non-string channel/group ignored safely without polluting buckets
      const p1 = JSON.stringify({ channel: ['evil'], group: { a: 1 }, state: { group: '16', slots: ['X'] } });
      const res1 = await httpReq(handle.port, '/api/draw-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: p1,
      });
      assert.equal(res1.status, 200);
      const getDef = JSON.parse((await httpReq(handle.port, '/api/draw-state?channel=default&group=16')).body.toString('utf8'));
      assert.deepEqual(getDef.state.slots, ['X']);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Round2 P1: live-resolver blocks NAT64/6to4/Teredo/site-local/discard IPs and strict AES-128 data URI', () => {
  for (const addr of [
    '64:ff9b::127.0.0.1',
    '64:ff9b::8.8.8.8',
    '64:ff9b:1::1',
    '2002:7f00:0001::',
    '2001::1',
    'fec0::1',
    '100::1',
    '2001:2::1',
    '2001:10::1',
    '2001:20::1',
    '192.88.99.1',
    '::127.0.0.1',
  ]) {
    assert.equal(isPrivateIp(addr), true, `expected ${addr} to be blocked`);
  }
  const base = 'https://pull-hls-f1.douyincdn.com/live/stream.m3u8';
  for (const badManifest of [
    '#EXT-X-KEY:METHOD=AES-128,URI="DATA:text/html,<script>1</script>"',
    "#EXT-X-KEY:METHOD=AES-128,URI=' data:text/plain;base64,AA=='",
    '#EXT-X-MAP:URI="data:text/html,xss"',
  ]) {
    assert.throws(() => rewriteManifest(badManifest, base, u => u), `expected rejection for ${badManifest}`);
  }
  // Valid 16-byte base64 AES-128 key passes
  const goodKey = Buffer.alloc(16, 7).toString('base64');
  const rewritten = rewriteManifest(`#EXT-X-KEY:METHOD=AES-128,URI="data:application/octet-stream;base64,${goodKey}"\nseg.ts`, base, u => '/p/' + encodeURIComponent(u));
  assert.ok(rewritten.includes('/p/'));
});

test('Round2 P0: obs.html normCanon ignores local flags and does not false-freeze on identical revision', () => {
  const obsHtml = fs.readFileSync(path.join(REPO, 'obs.html'), 'utf8');
  assert.match(obsHtml, /delete c\._bpLocalPending;/);
  assert.match(obsHtml, /delete c\._bpLocalArbitration;/);
  assert.match(obsHtml, /delete c\._sentAt;/);
  assert.match(obsHtml, /hasAuth\(s\)\{[^}]*Number\.isSafeInteger\(s\._bpVersion\)/);

  const mStrip = obsHtml.match(/const stripLocal = obj => \{[\s\S]*?\n\s*\};/);
  const mNorm = obsHtml.match(/const normCanon = v => JSON\.stringify[\s\S]*?\n\s*\}\);/);
  assert.ok(mStrip && mNorm, 'stripLocal and normCanon must exist in obs.html');
  const sandbox = {};
  vm.runInNewContext(`${mStrip[0]}\n${mNorm[0]}\nthis.stripLocal = stripLocal;\nthis.normCanon = normCanon;`, sandbox);
  const a = { step: 2, p1bans: ['A'], _bpLocalPending: false, _bpLocalArbitration: false, _sentAt: 1000, selected: 'X' };
  const b = { p1bans: ['A'], step: 2, _sentAt: 9999 };
  assert.equal(sandbox.normCanon(sandbox.stripLocal(a)), sandbox.normCanon(sandbox.stripLocal(b)));
});

test('Round2 P0: player.html adopts remote cleanly using conflictSnapshotKey and handles publishFailed/disconnect', () => {
  const playerHtml = fs.readFileSync(path.join(REPO, 'player.html'), 'utf8');
  const fnMatch = playerHtml.match(/function bpAdoptRemote\(\)\{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'bpAdoptRemote must exist');
  assert.equal(fnMatch[0].includes("key+'__conflict_snapshot'"), false, 'must not delete control.html snapshot key');
  assert.ok((fnMatch[0].match(/conflictSnapshotKey\(\)/g) || []).length >= 3, 'must read and clear conflictSnapshotKey()');
  assert.match(playerHtml, /const broken=.*publishFailed.*turnChanged|flags\.publishFailed\|\|flags\.turnChanged/);
  // discardBtn.hidden=true must be inside optimisticLock branch (not unconditionally cleared)
  const discardIdx = playerHtml.indexOf('discardBtn.hidden=true');
  assert.ok(discardIdx > 0);
  assert.match(playerHtml.slice(Math.max(0, discardIdx - 200), discardIdx + 40), /if\s*\(\s*optimisticLock\s*\)|else/);
});

test('Round2 P0: live-view-manager gates about:blank, reloads child wc on F5/Ctrl+R, and fails closed on clearLogin', async () => {
  function makeMockWebContents() {
    const wc = new EventEmitter();
    wc.destroyed = false;
    wc.reloaded = 0;
    wc.winOpenHandler = null;
    wc.isDestroyed = () => wc.destroyed;
    wc.destroy = () => { wc.destroyed = true; };
    wc.setUserAgent = () => {};
    wc.setAudioMuted = () => {};
    wc.setZoomFactor = () => {};
    wc.getURL = () => 'https://live.douyin.com/123';
    wc.loadURL = async () => {};
    wc.reload = () => { wc.reloaded += 1; };
    wc.setWindowOpenHandler = fn => { wc.winOpenHandler = fn; };
    return wc;
  }

  class MockBrowserWindow extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      this.destroyed = false;
      this.webContents = makeMockWebContents();
      this.contentView = { addChildView() {}, removeChildView() {} };
    }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit('closed'); }
    setMenuBarVisibility() {}
    setFullScreen() {}
    isFullScreen() { return false; }
    isMinimized() { return false; }
    restore() {}
    focus() {}
    async loadURL() {}
  }

  class MockWebContentsView {
    constructor() { this.webContents = makeMockWebContents(); }
    setBounds() {}
    setVisible() {}
  }

  let cleared = 0;
  let dialogThrow = false;
  let dialogChoice = 0;
  const mockSession = {
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
    cookies: { on() {}, flushStore: async () => {} },
    clearStorageData: async () => { cleared += 1; },
    clearCache: async () => {},
    getUserAgent: () => 'Mozilla/5.0 Electron/33.4.11 Chrome/130.0.0.0 Safari/537.36',
  };
  const electronMod = {
    BrowserWindow: MockBrowserWindow,
    WebContentsView: MockWebContentsView,
    session: { fromPartition: () => mockSession },
    dialog: {
      showMessageBox: async () => {
        if (dialogThrow) throw new Error('dialog boom');
        return { response: dialogChoice };
      },
    },
  };

  const mgr = createLiveViewManager(electronMod, { resolveIconPath: () => null });
  const hostWin = new MockBrowserWindow({});
  mgr.sync(hostWin, {
    slots: { 1: { enabled: true, visible: true, url: 'https://live.douyin.com/123', bounds: { x: 0, y: 0, width: 640, height: 360 } } },
  });
  // Access slot webContents indirectly by checking F5 reload & windowOpenHandler
  const hostReloadBefore = hostWin.webContents.reloaded;
  const slotsMap = hostWin.contentView;
  assert.ok(slotsMap);

  // Use clearLogin fail-closed checks
  dialogChoice = 0;
  assert.deepEqual(await mgr.confirmAndClearLoginData(hostWin), { ok: false, cancelled: true });
  assert.equal(cleared, 0);
  dialogThrow = true;
  assert.deepEqual(await mgr.confirmAndClearLoginData(hostWin), { ok: false, cancelled: true });
  assert.equal(cleared, 0);
  dialogThrow = false;
  dialogChoice = 1;
  assert.deepEqual(await mgr.confirmAndClearLoginData(hostWin), { ok: true });
  assert.equal(cleared, 1);

  // Verify about:blank denied when login window is not open, popups cleaned on close/clear, & F5 hits child wc only
  const src = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'live-view-manager.js'), 'utf8');
  assert.match(src, /if \(!url \|\| url === 'about:blank'\) \{\s*if \(!loginWindow \|\| loginWindow\.isDestroyed\?\.\(\)\) return \{ action: 'deny' \};/);
  assert.match(src, /loginWindow\.on\('closed',[\s\S]*?destroyAuthPopups\(\);/);
  assert.match(src, /async function clearLoginData\(\) \{[\s\S]*?destroyAuthPopups\(\);/);
  assert.match(src, /if \(keyStr === 'F5' \|\| \(\(input\.control \|\| input\.meta\) && !input\.alt && keyLow === 'r'\)\) \{[\s\S]{0,120}try \{ wc\.reload\(\); \}/);
  assert.equal(hostWin.webContents.reloaded, hostReloadBefore);
  mgr.closeAll();
});

test('Round2 P1: draw-sync validates group 16 shape and raw length before save; sync-config migrates p1/p2 snapshots', () => {
  const drawSyncSrc = fs.readFileSync(path.join(REPO, 'draw-sync.js'), 'utf8');
  const saved = [];
  const listeners = new Map();
  const fakeClient = {
    connected: true,
    on(ev, fn) { listeners.set(ev, fn); },
    subscribe(_t, _o, cb) { cb && cb(null); },
    publish() {},
    end() {},
  };
  const win = {
    SYNC_CHANNEL: 'room1',
    MQTT_BROKER: 'wss://broker.emqx.io:8084/mqtt',
    mqtt: { connect: () => fakeClient },
    localStorage: { getItem: () => null, setItem: (k, v) => saved.push([k, v]) },
  };
  vm.runInNewContext(drawSyncSrc, { window: win, globalThis: win, localStorage: win.localStorage, setTimeout, clearTimeout });
  win.DrawSync.connect('16', {});
  const onMsg = listeners.get('message');
  // Wrong shape for group '16' (missing slots) must NOT save
  onMsg('room1/draw_16', Buffer.from(JSON.stringify({ group: '16', players: [], drawn: [] })));
  assert.equal(saved.length, 0);
  // Oversized payload must NOT save
  onMsg('room1/draw_16', Buffer.from(JSON.stringify({ group: '16', slots: ['x'.repeat(100001)] })));
  assert.equal(saved.length, 0);
  // Valid shape saves
  onMsg('room1/draw_16', Buffer.from(JSON.stringify({ group: '16', slots: ['A'] })));
  assert.equal(saved.length, 1);

  // sync-config migrates __conflict_snapshot_p1 & _p2
  const cfgSrc = fs.readFileSync(path.join(REPO, 'sync-config.js'), 'utf8');
  assert.match(cfgSrc, /'__conflict_snapshot_p1'\s*,\s*'__conflict_snapshot_p2'/);

  // broadcast.js strips #auth= after assigning bp.src
  const bjs = fs.readFileSync(path.join(REPO, 'broadcast.js'), 'utf8');
  assert.ok(bjs.includes('if(location.hash)url.hash=location.hash;bp.src=url.href;'));
  assert.ok(bjs.includes("hp.delete('auth')"));
  assert.ok(bjs.includes("if(tip){tip.hidden=true;notifyStageLayout();}"));

  // start.html draw-host link carries director room auth
  const startHtml = fs.readFileSync(path.join(REPO, 'start.html'), 'utf8');
  assert.match(startHtml, /btn-copy-draw-host[\s\S]{0,120}buildPageUrl\('draw\.html', \{\}, 'director'\)/);
});

test('Round2 P1: sync-security pruneSeen clears expired entries after clock rollback and handles Uint8Array', async () => {
  const src = fs.readFileSync(path.join(REPO, 'sync-security.js'), 'utf8');
  assert.equal(src.includes('else break;'), false, 'pruneSeen must scan entire map without early break');
  assert.ok(src.includes('payload instanceof Uint8Array?decoder.decode(payload)'));

  const roles = ['director', 'a', 'b', 'obs'];
  const keys = {};
  for (const r of roles) {
    const p = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    keys[r] = { pub: p.publicKey.export({ format: 'jwk' }), priv: p.privateKey.export({ format: 'jwk' }) };
  }
  const readKey = crypto.randomBytes(32).toString('base64');
  const auth = r => ({ version: 1, role: r, readKey, publicKeys: Object.fromEntries(roles.map(k => [k, keys[k].pub])), privateKey: keys[r].priv });
  const wire = await SyncSecurity.seal('ch', JSON.stringify({ ok: 1 }), { retain: false }, auth('director'), 'ch');
  const plain = await SyncSecurity.open('ch', wire, auth('obs'), 'ch', { retain: false });
  assert.deepEqual(JSON.parse(plain), { ok: 1 });
});

test('Round3 Audit: standalone draw fallback, obs.html co-organizer label, 05 slot will-navigate guard, IPC senderFrame check & resolve refresh', () => {
  // 1. draw.html btn-sync-prematch must check SyncConfig / BROADCAST_STATE_KEY instead of protocol !== file:
  const drawHtml = fs.readFileSync(path.join(REPO, 'draw.html'), 'utf8');
  assert.match(drawHtml, /hasIntegratedStudio\s*=\s*Boolean\(window\.SyncConfig\s*\|\|\s*window\.BROADCAST_STATE_KEY\)/);
  assert.doesNotMatch(drawHtml, /if\s*\(\s*!isLocalFile\s*\|\|\s*raw\s*\)/);

  // 2. draw_obs.html scheduleHighlightClear re-renders to clear .just-updated
  const drawObsHtml = fs.readFileSync(path.join(REPO, 'draw_obs.html'), 'utf8');
  assert.match(drawObsHtml, /scheduleHighlightClear[\s\S]{0,220}render\(currentState,\s*true\)/);

  // 3. obs.html labels 蓝桉互娱 as 主办支持 (sole commercial sponsor is 螃蟹账号)
  const obsHtml = fs.readFileSync(path.join(REPO, 'obs.html'), 'utf8');
  assert.match(obsHtml, /蓝桉互娱<\/span><span class="sp-sub">主办支持<\/span>/);
  assert.doesNotMatch(obsHtml, /蓝桉互娱<\/span><span class="sp-sub">赞助支持<\/span>/);

  // 4. live-view-manager blocks untrusted top-level navigation inside embedded live slots
  const lvmEvents = {};
  class NavMockView {
    constructor() {
      this.webContents = {
        isDestroyed: () => false,
        setUserAgent() {},
        setAudioMuted() {},
        setZoomFactor() {},
        setWindowOpenHandler() {},
        on(ev, fn) { lvmEvents[ev] = fn; },
        getURL: () => 'https://live.douyin.com/123',
        loadURL: async () => {},
        destroy() {},
      };
    }
    setBounds() {}
    setVisible() {}
  }
  const mgr = createLiveViewManager({
    WebContentsView: NavMockView,
    BrowserWindow: class {},
    session: { fromPartition: () => ({ getUserAgent: () => 'Chrome/130.0', setUserAgent() {}, setPermissionRequestHandler() {} }) },
  });
  const hostWin = { isDestroyed: () => false, once() {}, contentView: { addChildView() {}, removeChildView() {} }, webContents: { send() {} } };
  mgr.sync(hostWin, { slots: { 1: { enabled: true, visible: true, url: 'https://live.douyin.com/123', bounds: { x: 0, y: 0, width: 640, height: 360 } } } });
  assert.equal(typeof lvmEvents['will-navigate'], 'function');
  let prevented = 0;
  lvmEvents['will-navigate']({ preventDefault() { prevented++; } }, 'douyin://live/room/123');
  assert.equal(prevented, 1, 'custom scheme navigation must be blocked');
  lvmEvents['will-navigate']({ preventDefault() { prevented++; } }, 'https://evil.example.com/phish');
  assert.equal(prevented, 2, 'untrusted external navigation must be blocked');
  lvmEvents['will-navigate']({ preventDefault() { prevented++; } }, 'https://live.douyin.com/456');
  assert.equal(prevented, 2, 'trusted live platform navigation must be allowed');
  mgr.closeAll();

  // 5. main.js checks senderFrame URL across all IPC handlers & server.js forwards refresh flag
  const mainSrc = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'main.js'), 'utf8');
  const handles = [...mainSrc.matchAll(/ipcMain\.handle\('([^']+)',[\s\S]{0,160}/g)];
  assert.ok(handles.length >= 12);
  for (const h of handles) {
    assert.match(h[0], /isAllowedLocalUrl\(event\.senderFrame\?\.url/, `IPC ${h[1]} must validate senderFrame URL`);
  }
  const srvSrc = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'server.js'), 'utf8');
  assert.match(srvSrc, /liveResolver\.resolveRoom\(payload\?\.url\s*\|\|\s*'',\s*Boolean\(payload\?\.refresh\)\)/);
});
