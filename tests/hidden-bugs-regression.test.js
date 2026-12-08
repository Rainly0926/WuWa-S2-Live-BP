const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('C3+H1: sync-security.js 拒绝 _jybSigned:2 降级伪造且支持 180KB 状态无双倍膨胀', async () => {
  const S = require('../sync-security.js');
  const roles = ['director', 'a', 'b', 'obs'];
  const keys = {};
  for (const r of roles) {
    const p = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    keys[r] = {
      publicKey: p.publicKey.export({ format: 'jwk' }),
      privateKey: p.privateKey.export({ format: 'jwk' }),
    };
  }
  const readKey = crypto.randomBytes(32).toString('base64');
  const ch = 'sec_regression_20261208';
  const cfg = role => ({
    version: 1,
    role,
    readKey,
    publicKeys: Object.fromEntries(roles.map(r => [r, keys[r].publicKey])),
    privateKey: keys[role].privateKey,
  });

  // 1. Forged _jybSigned: 2 envelope must be rejected
  const forged = JSON.stringify({
    _jybSigned: 2,
    room: ch,
    topic: ch,
    role: 'director',
    id: 'forged_1',
    time: Date.now(),
    retained: true,
    iv: crypto.randomBytes(12).toString('base64'),
    data: Buffer.from('{"step":99}').toString('base64'),
    signature: Buffer.alloc(32).toString('base64'),
  });
  await assert.rejects(() => S.open(ch, forged, cfg('obs'), ch, { retain: true }));

  // 2. 180KB legitimate broadcast payload (e.g. multiple avatars) seals < MAX_WIRE without e.fb bloat
  const bigBody = JSON.stringify({ scene: 'predict', pad: 'A'.repeat(180000) });
  const wire = await S.seal(ch + '_broadcast_v2', bigBody, { retain: true }, cfg('director'), ch);
  const env = JSON.parse(wire);
  assert.equal(env._jybSigned, 1);
  assert.equal(env.fb, undefined, 'must not attach redundant plaintext-equivalent fallback copy');
  assert.ok(wire.length < 300000, `wire should stay well under 400KB (got ${wire.length})`);
  assert.equal(await S.open(ch + '_broadcast_v2', wire, cfg('obs'), ch, { retain: true }), bigBody);
});

test('C4+C5: obs.html 权威跨局重置不死锁，且仲裁防推翻保护对迟到未仲裁消息生效', () => {
  const html = read('obs.html');
  assert.match(html, /return entry && name\(entry\) && name\(entry\) !== arb\.settledChar;/);
  assert.ok(!html.includes('name(entry.char)'), 'must pass entry, not entry.char, to name()');
  assert.ok(html.includes('function authAdvances('), 'obs.html should handle authoritative term/revision progression');
});

test('C6: control.html 权威模式 saveState 不再广播旧版 candidate', () => {
  const html = read('control.html');
  const m = html.match(/function saveState\([\s\S]*?return ok;\s*\}/);
  assert.ok(m, 'saveState found');
  assert.ok(!m[0].includes('postBpBusState(candidate)'), 'must not broadcast stale pre-commit candidate');
});

test('C7: transition.html 加载 sync-security.js、支持字符串选角且不覆写共享 BP_STATE_KEY', () => {
  const html = read('transition.html');
  assert.ok(html.includes('<script src="./sync-security.js"></script>'));
  assert.ok(html.includes('window.MQTT_BROKER'));
  assert.ok(html.includes('!Number.isInteger(state.step)'));
  assert.ok(!html.includes("localStorage.setItem((window.BP_STATE_KEY||'wuwa_bp_state')"));
});

test('H2+H3: broadcast.css 锁定条不裁切赞助条、实况比分栏流内居中', () => {
  const css = read('broadcast.css');
  const toastLine = css.match(/#bp-lock-toast\{[^}]+\}/)?.[0] || '';
  const topMatch = toastLine.match(/top:(\d+)px/);
  const hMatch = toastLine.match(/height:(\d+)px/);
  assert.ok(topMatch && hMatch, '#bp-lock-toast coordinates present');
  assert.ok(Number(topMatch[1]) + Number(hMatch[1]) <= 968, 'lock toast must stay above #arena-divider (972px) and #sponsor-bar (1002px)');
  assert.ok(css.includes('.team-selectors,.attempt-tools{display:none!important}'), 'keep streamlined studio UI without extra attempt buttons');
  assert.match(css, /\.live-scoreboard-mid\{[\s\S]*?position:static !important/);
});

test('H5: bp-live-layout.js 切场搬移视频容器后自动恢复播放', () => {
  const L = require('../bp-live-layout.js');
  let played = 0;
  const video = { src: 'x.m3u8', style: { display: 'block' }, ended: false, play() { played++; return Promise.resolve(); } };
  const home = {
    children: [],
    appendChild(n) { n.parentNode = this; this.children.push(n); },
    insertBefore(n) { n.parentNode = this; this.children.push(n); },
  };
  const warmupHost = { hidden: true, children: [], appendChild(n) { n.parentNode = this; this.children.push(n); } };
  const host = { hidden: true };
  const stack = { parentNode: home, nextSibling: null, querySelectorAll() { return [video]; } };
  const layout = L.create(stack, host, warmupHost);
  layout.setScene('warmup');
  assert.equal(played, 1);
  layout.setScene('ready');
  assert.equal(played, 2);
});

test('H6: broadcast.js 与 broadcast-runtime.js 切场门闸期间忽略同目标重复触发', () => {
  for (const file of ['broadcast.js', 'broadcast-runtime.js']) {
    const src = read(file);
    assert.ok(src.includes('if(scene===desired&&(timer||swapTimer))return;'), `${file} must guard in-flight switchScene`);
  }
});

test('H8: character-reveal.js 预览后快速锁定（异步语音尚未解码完）仍正常播放语音', async () => {
  let resolveFetch;
  const sources = [];
  const timers = new Map();
  let timerId = 0;
  const parts = new Map();
  const element = {
    hidden: true,
    dataset: {},
    classList: { remove() {}, add() {} },
    querySelector(sel) {
      if (!parts.has(sel)) parts.set(sel, { hidden: false, pause() {}, removeAttribute() {}, load() {}, play: () => Promise.resolve() });
      return parts.get(sel);
    },
  };
  class AudioContext {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
    resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({ duration: 6 }); }
    createBufferSource() { const s = { connect() {}, start() {}, stop() {} }; sources.push(s); return s; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
  }
  const window = { AudioContext };
  vm.runInNewContext(read('character-reveal.js'), {
    window,
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: () => new Promise(res => { resolveFetch = res; }),
  });
  const reveal = window.JiuyuCharacterReveal.mount(element, { volume: () => 0.5 });
  await reveal.unlock();
  const hero = { id: 'jx', name: '今汐' };
  const media = { jx: { voice: 'media/characters/jx/voice.mp3', voiceText: '台词' } };

  // Preview starts async fetch, then user locks immediately before fetch completes
  reveal.preview(hero, 'pick-p1', media);
  reveal.show(hero, 'pick-p1', media);
  assert.equal(sources.length, 0);
  resolveFetch({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(sources.length, 1, 'quick lock must not silence in-flight voice');
  assert.equal(element.dataset.voice, 'playing');
});

test('H9: stream-signaling.js 单条 ICE 候选失败不中断 WebRTC 应答握手', async () => {
  const Sig = require('../stream-signaling.js');
  const sent = [];
  let badCalls = 0;
  const receiver = Sig.createReceiver({
    createPeer() {
      return {
        remoteDescription: null,
        localDescription: null,
        async setRemoteDescription(d) { this.remoteDescription = d; },
        async addIceCandidate(c) {
          if (c.bad) { badCalls++; throw new Error('invalid mDNS candidate'); }
        },
        async createAnswer() { return { type: 'answer', sdp: 'v=0-ans' }; },
        async setLocalDescription(d) { this.localDescription = d; },
        close() {},
      };
    },
    send(d) { sent.push(d); },
  });

  await receiver.receive({ type: 'ice', sessionId: 's1', candidate: { bad: true } });
  await receiver.receive({ type: 'offer', sessionId: 's1', sdp: 'v=0-off' });
  assert.equal(badCalls, 1);
  assert.ok(sent.some(m => m.type === 'answer' && m.sessionId === 's1'), 'receiver must still send answer despite one bad ICE candidate');
});

test('M1: 63 名角色语音字幕均不含原始 HTML 标签（如 <br/>）', () => {
  const media = require('../character-media.js');
  for (const [id, entry] of Object.entries(media)) {
    const vt = entry?.voiceText || '';
    assert.ok(!/<[^>]+>/.test(vt), `${id} voiceText must not contain raw HTML tags: ${vt}`);
  }
});

test('M2: bp-authority.js 导播只读观察态断线后会自动调度重连', () => {
  const { EventEmitter } = require('node:events');
  const BpAuthority = require('../bp-authority.js');
  const transports = [];
  const mqtt = {
    connect() {
      const t = new EventEmitter();
      t.connected = true;
      t.subscribe = (topics, opts, cb) => cb?.(null);
      t.publish = (topic, payload, opts, cb) => cb?.(null);
      t.end = () => { t.connected = false; };
      transports.push(t);
      return t;
    },
  };
  const timers = [];
  const origSetTimeout = global.setTimeout;
  const origClearTimeout = global.clearTimeout;
  global.setTimeout = fn => { timers.push(fn); return timers.length; };
  global.clearTimeout = () => {};
  try {
    const store = new Map();
    const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
    BpAuthority.create({
      role: 'director',
      channel: 'watch_reconnect_test',
      broker: 'ws://test',
      mqtt,
      storage,
      key: 'k',
      initial: { step: 0, mode: 'ban_pick', done: false, p1bans: [], p2bans: [], p1picks: [], p2picks: [], bpTimeline: [] },
      sequence: () => [{ player: 1, phase: 'ban' }],
      character: () => null,
    });
    assert.equal(transports.length, 1);
    transports[0].emit('close');
    assert.equal(timers.length, 1, 'read-only director should schedule reconnect');
    timers[0]();
    assert.equal(transports.length, 2, 'read-only director should create new watch connection');
  } finally {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
  }
});

test('M3: broadcast-model.js 与后端一致，拒绝不受支持的 .flv 直链', () => {
  const M = require('../broadcast-model.js');
  assert.equal(M.sourceConfig({ kind: 'media', url: 'https://cdn.example.com/live.flv' }).kind, 'webrtc');
  assert.equal(M.sourceConfig({ kind: 'media', url: 'https://cdn.example.com/live.m3u8' }).kind, 'media');
});

test('M8: replay/stats/vote 修复项静态与语法校验', () => {
  const replay = read('replay.html');
  assert.ok(replay.includes("el.classList.remove('future','current','done')"));
  const stats = read('stats.html');
  assert.ok(stats.includes('new Set(picks'));
  const vote = read('vote.html');
  assert.ok(vote.includes("e.code==='Digit1'"));
  assert.ok(vote.includes("tag==='INPUT'"));
});
