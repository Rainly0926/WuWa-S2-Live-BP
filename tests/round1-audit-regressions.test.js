'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '..');
const { createDesktopServer } = require(path.join(REPO, 'packaging', 'electron', 'server.js'));
const { isPrivateIp, isFakeIp, isTrustedMediaHost, rewriteManifest } = require(path.join(REPO, 'packaging', 'electron', 'live-resolver.js'));
const BPRules = require(path.join(REPO, 'bp-rules.js'));
const SyncSecurity = require(path.join(REPO, 'sync-security.js'));
const StreamSignaling = require(path.join(REPO, 'stream-signaling.js'));
const BpAuthority = require(path.join(REPO, 'bp-authority.js'));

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

test('P0 regression: Electron server.js blocks static file symlink escapes outside webRoot', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-sym-root-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-sym-out-'));
  try {
    const secretFile = path.join(tmpOutside, 'canary.txt');
    fs.writeFileSync(secretFile, 'TOP_SECRET', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'ok.txt'), 'ALLOWED', 'utf8');
    fs.symlinkSync(secretFile, path.join(tmpRoot, 'escape.txt'));
    const srv = createDesktopServer({ webRoot: tmpRoot, appDir: tmpRoot, preferredPorts: [0] });
    const handle = await srv.start();
    try {
      const okRes = await httpReq(handle.port, '/ok.txt');
      assert.equal(okRes.status, 200);
      assert.equal(okRes.body.toString('utf8'), 'ALLOWED');
      const escRes = await httpReq(handle.port, '/escape.txt');
      assert.equal(escRes.status, 403);
      assert.equal(escRes.body.toString('utf8').includes('TOP_SECRET'), false);
      // Oversized body returns 413 cleanly
      const bigBody = JSON.stringify({ url: 'https://example.com/' + 'a'.repeat(20000) });
      const bigRes = await httpReq(handle.port, '/api/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bigBody) },
        body: bigBody,
      });
      assert.equal(bigRes.status, 413);
      // /api/draw-state isolates channels and keeps event ring buffer
      const postA = JSON.stringify({ channel: 'chA', group: '16', state: { group: '16', slots: ['A1'] }, event: { type: 'rolling' } });
      await httpReq(handle.port, '/api/draw-state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: postA });
      const postA2 = JSON.stringify({ channel: 'chA', group: '16', event: { type: 'reveal', slotIdx: 0 } });
      await httpReq(handle.port, '/api/draw-state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: postA2 });
      const getA = JSON.parse((await httpReq(handle.port, '/api/draw-state?channel=chA&group=16')).body.toString('utf8'));
      const getB = JSON.parse((await httpReq(handle.port, '/api/draw-state?channel=chB&group=16')).body.toString('utf8'));
      assert.equal(getA.events.length, 2);
      assert.equal(getA.events[0].event.type, 'rolling');
      assert.equal(getA.events[1].event.type, 'reveal');
      assert.equal(getB.state, null);
      assert.equal(getB.events.length, 0);
      // /api/health does not leak local absolute externalAvatarDir path
      const h = JSON.parse((await httpReq(handle.port, '/api/health')).body.toString('utf8'));
      assert.equal('externalAvatarDir' in h, false);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
  }
});

test('P1 regression: live-resolver blocks IPv6 mapped/NAT64/link-local private IPs and unsafe data URIs', () => {
  for (const addr of [
    '::FFFF:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '0:0:0:0:0:ffff:7f00:1',
    '64:ff9b::7f00:1',
    'fe90::1',
    'febf::1',
    '::ffff:c612:1',
    '198.18.0.1',
    '198.51.100.1',
  ]) {
    assert.equal(isPrivateIp(addr), true, `expected ${addr} to be private/reserved`);
  }
  assert.equal(isFakeIp('::ffff:198.18.0.1'), true);
  assert.equal(isFakeIp('::ffff:c612:1'), true);
  assert.equal(isTrustedMediaHost('evil.example'), false);
  assert.equal(isTrustedMediaHost('pull-flv-f1.douyincdn.com'), true);
  assert.throws(() => rewriteManifest('#EXT-X-KEY:METHOD=AES-128,URI="data:text/html,<script>1</script>"', 'https://a.douyincdn.com/live.m3u8', u => u));
});

test('P1 regression: sync-config rejects ws:// broker downgrade and sync-security hardens replay/retain/UTF-8 bounds', async () => {
  const configSrc = fs.readFileSync(path.join(REPO, 'sync-config.js'), 'utf8');
  const storage = new Map();
  const win = {};
  let replacedUrl = null;
  const auth = {
    version: 1,
    role: 'obs',
    channel: 'room_alpha',
    readKey: crypto.randomBytes(32).toString('base64'),
    publicKeys: {},
  };
  const frag = Buffer.from(JSON.stringify(auth)).toString('base64url');
  const ctx = {
    window: win,
    location: { search: '?channel=room_alpha&broker=ws://attacker.example/mqtt', hash: `#auth=${frag}`, pathname: '/player.html', href: `http://127.0.0.1:8765/player.html?channel=room_alpha&broker=ws://attacker.example/mqtt#auth=${frag}` },
    history: { replaceState(_s, _t, next) { replacedUrl = next; } },
    URL, URLSearchParams, atob: s => Buffer.from(s, 'base64').toString('binary'),
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    sessionStorage: { getItem: k => storage.get('s:' + k) || null, setItem: (k, v) => storage.set('s:' + k, v), removeItem: k => storage.delete('s:' + k) },
  };
  vm.runInNewContext(configSrc, ctx);
  assert.equal(win.MQTT_BROKER, 'wss://broker.emqx.io:8084/mqtt');
  assert.equal(win.SyncConfig.url('obs.html').includes('attacker.example'), false);
  assert.equal(replacedUrl, '/player.html?channel=room_alpha&broker=ws://attacker.example/mqtt');
  // broadcast.html intentionally defers #auth= stripping to broadcast.js after forwarding hash to obs.html iframe
  let bReplaced = null;
  const bWin = {};
  vm.runInNewContext(configSrc, {
    ...ctx,
    window: bWin,
    location: { search: '?channel=room_alpha&broker=ws://attacker.example/mqtt', hash: `#auth=${frag}`, pathname: '/broadcast.html', href: `http://127.0.0.1:8765/broadcast.html?channel=room_alpha&broker=ws://attacker.example/mqtt#auth=${frag}` },
    history: { replaceState(_s, _t, next) { bReplaced = next; } },
  });
  assert.equal(bReplaced, null);

  // SyncSecurity: draw event retain forbidden, empty id rejected, stale retained envelope replayed live rejected
  assert.equal(SyncSecurity.allowed('director', 'ch/draw_16/event', { type: 'reveal' }, { retain: true }, 'ch'), false);
  const roles = ['director', 'a', 'b', 'obs'];
  const keys = {};
  for (const r of roles) {
    const p = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    keys[r] = { pub: p.publicKey.export({ format: 'jwk' }), priv: p.privateKey.export({ format: 'jwk' }) };
  }
  const readKey = crypto.randomBytes(32).toString('base64');
  const cfg = r => ({ version: 1, role: r, readKey, publicKeys: Object.fromEntries(roles.map(k => [k, keys[k].pub])), privateKey: keys[r].priv });
  const origNow = Date.now;
  try {
    Date.now = () => origNow() - 2 * 3600 * 1000;
    const oldRetainedWire = await SyncSecurity.seal('ch', JSON.stringify({ step: 1 }), { retain: true }, cfg('director'), 'ch');
    Date.now = origNow;
    await assert.rejects(() => SyncSecurity.open('ch', oldRetainedWire, cfg('obs'), 'ch', { retain: false }));
    // UTF-8 byte limit enforced (75,010 CJK chars > 200,000 bytes)
    await assert.rejects(() => SyncSecurity.seal('ch', JSON.stringify({ note: '中'.repeat(75010) }), { retain: true }, cfg('director'), 'ch'));
  } finally {
    Date.now = origNow;
  }
});

test('P1 regression: stream-signaling preserves healthy receiver peer on malformed SDP offer', async () => {
  let peerSeq = 0;
  class Peer {
    constructor() { this.id = ++peerSeq; this.closed = false; this.remoteDescription = null; this.localDescription = null; }
    async setRemoteDescription(d) {
      if (d.sdp === 'BAD_SDP') throw new Error('Invalid SDP');
      this.remoteDescription = d;
    }
    async addIceCandidate() {}
    async createAnswer() { return { type: 'answer', sdp: 'ok-' + this.id }; }
    async setLocalDescription(d) { this.localDescription = d; }
    close() { this.closed = true; }
  }
  const peers = [];
  const recv = StreamSignaling.createReceiver({ createPeer: () => { const p = new Peer(); peers.push(p); return p; }, send: () => {} });
  await recv.receive({ type: 'offer', sessionId: 'good-1', sdp: 'GOOD_SDP' });
  assert.equal(peers[0].closed, false);
  await assert.rejects(() => recv.receive({ type: 'offer', sessionId: 'bad-2', sdp: 'BAD_SDP' }), /Invalid SDP/);
  assert.equal(peers[0].closed, false, 'healthy peer must stay open after bad offer');
  assert.equal(peers[1].closed, true, 'failed candidate peer must be closed');
});

test('P1 regression: bp-rules normalizeMode/isDeciderMode and bp-authority reject prototype op ids & decider_custom bypass', () => {
  assert.equal(BPRules.normalizeMode('decider'), 'decider_p1first');
  assert.equal(BPRules.normalizeMode('decider_custom'), 'ban_pick');
  assert.equal(BPRules.isDeciderMode('decider'), true);
  assert.equal(BPRules.isDeciderMode('decider_custom'), false);
  assert.equal(BPRules.isDeciderMode('decider_p1first'), true);

  const { EventEmitter } = require('node:events');
  const sock = new EventEmitter();
  sock.connected = true;
  sock.subscribe = (_t, _o, cb) => cb && cb(null);
  sock.publish = (t, payload, _o, cb) => {
    const obj = JSON.parse(payload);
    if (obj._bpSyncProbe) sock.emit('message', t, Buffer.from(payload), { retain: false });
    cb && cb(null);
  };
  sock.end = () => sock.removeAllListeners();
  const map = new Map();
  const storage = { getItem: k => map.get(k) || null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  const chars = { 忌炎: { id: 'jy', name: '忌炎' }, 今汐: { id: 'jx', name: '今汐' } };
  const auth = BpAuthority.create({
    role: 'director', channel: 'r1', broker: 'ws://x', mqtt: { connect: () => sock }, storage, key: 'k',
    initial: { step: 0, mode: 'decider_custom', p1bans: [], p2bans: [], p1picks: [], p2picks: [], done: false, bpTimeline: [] },
    sequence: s => BPRules.sequenceFor(s.mode),
    character: n => chars[n] || Object.values(chars).find(c => c.id === n) || null,
  });
  auth.takeControl();
  sock.emit('connect');
  const cur = auth.get();
  // Step 0: P1 bans 忌炎
  sock.emit('message', 'r1_bp_cmd_p1', Buffer.from(JSON.stringify({
    _bpCommand: true, id: 'cmd_0', player: 1, owner: cur._authority.owner, term: cur._authority.term,
    expectedStep: 0, expectedBpVersion: cur._bpVersion, char: '忌炎',
  })), { retain: false });
  const after0 = auth.get();
  assert.deepEqual(after0.p1bans.map(c => c.name), ['忌炎']);
  // Step 1: P2 tries banning 忌炎 by id 'jy' in decider_custom — must be rejected (treated as ban_pick!)
  sock.emit('message', 'r1_bp_cmd_p2', Buffer.from(JSON.stringify({
    _bpCommand: true, id: 'valueOf', player: 2, owner: after0._authority.owner, term: after0._authority.term,
    expectedStep: 1, expectedBpVersion: after0._bpVersion, char: 'jy',
  })), { retain: false });
  const after1 = auth.get();
  assert.equal(after1.step, 1, 'duplicate ban with prototype id valueOf must be rejected');
  assert.equal(after1.p2bans.length, 0);
  assert.equal(after1._bpResults[2].accepted, false);
});

test('P1 regression: broadcast ready bans have no diagonal slash, draw.html resets real bracket fields, draw_obs has rolling failsafe', () => {
  const bcss = fs.readFileSync(path.join(REPO, 'broadcast.css'), 'utf8');
  assert.doesNotMatch(bcss, /\.live-roster\s+\.roster-ban-group\s+\.roster-portrait::after\{[^}]*linear-gradient/);
  const drawHtml = fs.readFileSync(path.join(REPO, 'draw.html'), 'utf8');
  assert.match(drawHtml, /br\.ub2\s*=\s*Array\(8\)\.fill\('TBD'\)/);
  assert.match(drawHtml, /(?:cur\._sync|prevSync)\.schema\s*=\s*2/);
  const drawObs = fs.readFileSync(path.join(REPO, 'draw_obs.html'), 'utf8');
  assert.match(drawObs, /rollingFailSafeTimer/);
  const obsHtml = fs.readFileSync(path.join(REPO, 'obs.html'), 'utf8');
  assert.doesNotMatch(obsHtml, /fonts\.googleapis\.com/);
  const playerHtml = fs.readFileSync(path.join(REPO, 'player.html'), 'utf8');
  assert.doesNotMatch(playerHtml, /fonts\.googleapis\.com/);
  assert.match(playerHtml, /flags\.publishFailed\|\|flags\.turnChanged/);
  const indexHtml = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com/);
});

test('latency regression: server.js caches static media/images/vendor with ETag/304 while keeping API & HTML no-store', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-cache-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'images'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'images', 'avatar.png'), Buffer.from('PNGDATA12345'));
    fs.writeFileSync(path.join(tmpRoot, 'ok.html'), '<h1>ok</h1>', 'utf8');
    const srv = createDesktopServer({ webRoot: tmpRoot, appDir: tmpRoot, preferredPorts: [0] });
    const handle = await srv.start();
    try {
      const imgRes = await httpReq(handle.port, '/images/avatar.png');
      assert.equal(imgRes.status, 200);
      assert.equal(imgRes.headers['cache-control'], 'private, max-age=3600');
      assert.ok(imgRes.headers.etag);

      const res304 = await httpReq(handle.port, '/images/avatar.png', {
        headers: { 'If-None-Match': imgRes.headers.etag },
      });
      assert.equal(res304.status, 304);
      assert.equal(res304.body.length, 0);

      const rangeRes = await httpReq(handle.port, '/images/avatar.png', {
        headers: { 'If-None-Match': imgRes.headers.etag, Range: 'bytes=0-3' },
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.body.toString('utf8'), 'PNGD');

      const htmlRes = await httpReq(handle.port, '/ok.html');
      assert.equal(htmlRes.headers['cache-control'], 'no-store');
      const healthRes = await httpReq(handle.port, '/api/health');
      assert.equal(healthRes.headers['cache-control'], 'no-store');
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('latency regression: sync-security isolates per-topic queues and handles clock rollback in pruneSeen', async () => {
  const { EventEmitter } = require('node:events');
  const roles = ['director', 'a', 'b', 'obs'];
  const keys = {};
  for (const r of roles) {
    const p = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    keys[r] = { pub: p.publicKey.export({ format: 'jwk' }), priv: p.privateKey.export({ format: 'jwk' }) };
  }
  const readKey = crypto.randomBytes(32).toString('base64');
  const cfg = r => ({ version: 1, role: r, readKey, publicKeys: Object.fromEntries(roles.map(k => [k, keys[k].pub])), privateKey: keys[r].priv });
  const sock = new EventEmitter();
  sock.connected = true;
  sock.subscribe = (_t, _o, cb) => cb && cb(null);
  sock.publish = (_t, _p, _o, cb) => cb && cb(null);
  sock.end = () => sock.removeAllListeners();
  const rejected = [];
  const secure = SyncSecurity.install({ connect: () => sock }, { auth: () => cfg('obs'), channel: () => 'room_q', onRejected: e => rejected.push(e) });
  const client = secure.connect('wss://broker.emqx.io:8084/mqtt', {});
  const got = [];
  client.on('message', (topic, data) => got.push({ topic, text: data.toString() }));

  const validWire = await SyncSecurity.seal('room_q_bp_cmd_p1', JSON.stringify({ _bpPreview: true, id: 'prev_1', player: 1, char: '忌炎' }), { retain: false }, cfg('a'), 'room_q');
  const origNow = Date.now;
  try {
    // Topic A gets invalid JSON, Topic B gets valid signed preview concurrently; clock rolls back between messages
    sock.emit('message', 'room_q_broadcast_v2', Buffer.from('not-json'), { retain: false });
    sock.emit('message', 'room_q_bp_cmd_p1', Buffer.from(validWire), { retain: false });
    await new Promise(r => setTimeout(r, 80));
    assert.equal(got.length, 1);
    assert.equal(got[0].topic, 'room_q_bp_cmd_p1');
    assert.equal(rejected.length, 1);
    // Simulate clock rollback and replay same valid wire -> must still be deduplicated by seen cache
    Date.now = () => origNow() - 10000;
    sock.emit('message', 'room_q_bp_cmd_p1', Buffer.from(validWire), { retain: false });
    await new Promise(r => setTimeout(r, 50));
    assert.equal(got.length, 1, 'replayed message after clock rollback must remain rejected');
  } finally {
    Date.now = origNow;
    client.end();
  }
});
