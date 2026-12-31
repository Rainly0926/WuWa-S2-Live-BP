'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const M = require('../broadcast-model.js');
const Sec = require('../sync-security.js');
const code = fs.readFileSync(require.resolve('../broadcast-session.js'), 'utf8');
const key = 'jiuyu_broadcast_v2';
const inline = (n, ch = 'a') => 'data:image/webp;base64,' + ch.repeat(n - 23);

function boot({ data = new Map(), channel = 'live_fast', role = 'director', autoAck = false, echoProbe = true } = {}) {
  const listeners = {}, events = {}, out = [], timers = [];
  let connectOpts = null;
  const client = {
    connected: false,
    end() { this.connected = false; },
    on: (k, f) => { listeners[k] = f; },
    subscribe(_t, _o, f) { f(null); },
    publish(topic, raw, opts, ack) {
      const parsed = JSON.parse(raw);
      if (parsed._syncProbe) {
        if (echoProbe) listeners.message(topic, Buffer.from(raw), { retain: false });
        ack?.();
        return;
      }
      out.push({ topic, body: raw, parsed, opts, ack });
      if (autoAck) ack?.();
    }
  };
  const win = { BroadcastModel: M, SYNC_CHANNEL: channel, SYNC_AUTH: { role }, mqtt: { connect: (_url, opts) => { connectOpts = opts; return client; } } };
  let tid = 0;
  vm.runInNewContext(code, {
    window: win, mqtt: win.mqtt, Date, TextEncoder, JSON, Set,
    setTimeout(fn, ms) { const id = ++tid; timers.push({ id, fn, ms, cleared: false }); return id; },
    clearTimeout(id) { const t = timers.find(x => x.id === id); if (t) t.cleared = true; },
    addEventListener: (k, f) => { events[k] = f; },
    localStorage: { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v) }
  });
  return {
    api: win.BroadcastSession, out, data, events, listeners, timers,
    getConnectOpts: () => connectOpts,
    connect() { client.connected = true; listeners.connect(); },
    receive(raw, retain = false) { listeners.message(channel + '_broadcast_v2', Buffer.from(raw), { retain }); },
  };
}

test('multi-tab director (studio + control) does not duplicate-publish on storage event, only sets delayed fallback', () => {
  const shared = new Map();
  const studio = boot({ data: shared });
  const control = boot({ data: shared });
  studio.connect();
  control.connect();
  // Drain initial empty-state publish from boot({data: empty})
  studio.out.forEach(m => m.ack?.());
  control.out.forEach(m => m.ack?.());
  studio.out.length = 0;
  control.out.length = 0;

  studio.api.set({ scene: 'bp' });
  assert.equal(studio.out.length, 1);
  // Simulate storage event fired in control.html tab
  control.events.storage({ key, newValue: shared.get(key) });
  // control.html MUST NOT immediately duplicate-publish!
  assert.equal(control.out.length, 0);
  // Once studio ACKs, control clears its fallback timer cleanly
  studio.out[0].ack();
  control.events.storage({ key, newValue: shared.get(key) });
  for (const t of control.timers) {
    if (!t.cleared) t.fn();
  }
  assert.equal(control.out.length, 0);
});

test('fast patch retry keeps the newest scene when several callbacks fail out of order', () => {
  const studio = boot();
  const obs = boot({ role: 'obs' });
  studio.connect();
  obs.connect();
  studio.out.forEach(m => m.ack?.());
  studio.out.length = 0;
  studio.api.set({ p1avatar: inline(55000, 'A') });
  obs.receive(studio.out[0].body, true);

  const clicks = ['versus', 'ready', 'result'];
  for (const scene of clicks) studio.api.set({ scene }, { force: true });
  const fast = studio.out.filter(m => m.parsed._fastPatch);
  assert.equal(fast.length, clicks.length);
  for (const i of [1, 0, 2]) fast[i].ack(new Error('delayed send failure'));
  studio.timers.find(t => !t.cleared && t.ms === 250).fn();
  const retry = studio.out.at(-1);
  obs.receive(retry.body);
  assert.equal(obs.api.get().scene, 'result');
});

test('broadcast keeps queued edits while reconnecting after a missing probe echo', () => {
  const studio = boot({ echoProbe: false });
  studio.connect();
  studio.api.set({ scene: 'ready' });
  assert.equal(studio.api.syncInfo().ready, false);
  assert.equal(studio.out.length, 0);
  const deadline = studio.timers.find(t => !t.cleared && t.ms === 5000);
  assert.ok(deadline, 'a connected socket without a probe echo has a deadline');
  deadline.fn();
  assert.ok(studio.timers.some(t => !t.cleared && t.ms === 3000));
  assert.equal(studio.api.get().scene, 'ready');
  assert.equal(studio.api.syncInfo().pending, true);
});

test('stale non-retained MQTT echo while in-flight or recently ACKed does NOT cause re-publish ping-pong loop', () => {
  const studio = boot();
  studio.connect();
  studio.out.forEach(m => m.ack?.());
  studio.out.length = 0;

  // First click: scene = versus
  studio.api.set({ scene: 'versus' });
  const v1Body = studio.out[0].body;
  studio.out[0].ack();
  assert.equal(studio.api.syncInfo().phase, 'sent');

  // Second click: scene = bp
  studio.api.set({ scene: 'bp' });
  assert.equal(studio.out.length, 2);
  assert.equal(studio.api.syncInfo().phase, 'sending');

  // Stale non-retained echo of v1 arrives while v2 is in-flight -> MUST NOT re-publish v2
  studio.receive(v1Body, false);
  assert.equal(studio.out.length, 2);

  // Now v2 ACKs -> phase = sent
  studio.out[1].ack();
  assert.equal(studio.api.syncInfo().phase, 'sent');

  // Another late non-retained echo of v1 arrives after ACK -> MUST NOT flip back to sending!
  studio.receive(v1Body, false);
  assert.equal(studio.api.syncInfo().phase, 'sent');
  assert.equal(studio.out.length, 2);
});

test('heavy avatar state sends ~300B _fastPatch immediately so OBS switches scene without waiting for 150KB snapshot, and coalesces rapid clicks', () => {
  const studio = boot({ autoAck: false });
  const obs = boot({ role: 'obs' });
  studio.connect();
  obs.connect();
  studio.out.forEach(m => m.ack?.());
  studio.out.length = 0;

  // Load heavy avatars (>12 KB) and sync initial snapshot to OBS
  assert.equal(studio.api.set({ p1avatar: inline(55000, 'A'), p2avatar: inline(55000, 'B'), scene: 'versus' }), true);
  assert.equal(studio.out.length, 1); // image edit -> full snapshot only, no _fastPatch
  const initFull = studio.out[0].body;
  studio.out[0].ack();
  obs.receive(initFull, true);
  assert.equal(obs.api.get().scene, 'versus');
  assert.equal(obs.api.get().p1avatar.length, 55000);

  // Now director switches scene to 'bp' -> tiny _fastPatch (qos:0, retain:false) sent FIRST + 1 full retained snapshot
  assert.equal(studio.api.set({ scene: 'bp' }), true);
  assert.equal(studio.out.length, 3);
  const fast1 = studio.out[1];
  const full1 = studio.out[2];
  assert.equal(fast1.parsed._fastPatch, 1);
  assert.equal(fast1.opts.qos, 1);
  assert.equal(fast1.opts.retain, false);
  assert.ok(fast1.body.length < 1000, 'fast patch must stay tiny (<1KB), got ' + fast1.body.length);
  assert.equal(full1.opts.qos, 1);
  assert.equal(full1.opts.retain, true);

  // Verify sync-security allows director to publish _fastPatch (non-retained) and rejects obs/retain
  assert.equal(Sec.allowed('director', 'live_fast_broadcast_v2', fast1.parsed, { retain: false }, 'live_fast'), true);
  assert.equal(Sec.allowed('obs', 'live_fast_broadcast_v2', fast1.parsed, { retain: false }, 'live_fast'), false);

  // OBS receives ONLY the tiny _fastPatch -> switches scene INSTANTLY while keeping both 55KB avatars intact!
  obs.receive(fast1.body, false);
  assert.equal(obs.api.get().scene, 'bp');
  assert.equal(obs.api.get().p1avatar.length, 55000);
  assert.equal(obs.api.get().p2avatar.length, 55000);

  // Director clicks rapidly AGAIN while full1 (~115KB) is STILL in-flight:
  // -> tiny _fastPatch #2 sends immediately, heavy full snapshot #2 coalesces (does NOT pile up!)
  assert.equal(studio.api.set({ scene: 'ready', matchScore1: 2 }), true);
  assert.equal(studio.out.length, 4);
  const fast2 = studio.out[3];
  assert.equal(fast2.parsed._fastPatch, 1);
  obs.receive(fast2.body, false);
  assert.equal(obs.api.get().scene, 'ready');
  assert.equal(obs.api.get().matchScore1, 2);

  // Once full1 finally ACKs, studio automatically sends ONE coalesced full retained snapshot for 'ready'
  full1.ack();
  assert.equal(studio.out.length, 5);
  assert.equal(studio.out[4].opts.retain, true);
  assert.equal(studio.out[4].parsed.scene, 'ready');
  assert.equal(studio.out[4].parsed.matchScore1, 2);
  studio.out[4].ack();
  assert.equal(studio.api.syncInfo().phase, 'sent');
});

test('force scene re-click bumps version and rebroadcasts QoS1 fastPatch even when already on predict; offline fastPatch replays FIRST on reconnect; stalled heavy inFlight triggers watchdog reconnect', () => {
  const studio = boot({ autoAck: false });
  const obs = boot({ role: 'obs' });
  studio.connect();
  obs.connect();
  studio.out.forEach(m => m.ack?.());
  studio.out.length = 0;

  // Heavy room with avatars
  assert.equal(studio.api.set({ p1avatar: inline(55000, 'A'), p2avatar: inline(55000, 'B'), scene: 'predict' }), true);
  const initFull = studio.out[0];
  initFull.ack();
  obs.receive(initFull.body, true);
  assert.equal(obs.api.get().scene, 'predict');

  // Suppose OBS somehow fell back or missed an earlier switch (simulate older scene on another client)
  const lagObs = boot({ role: 'obs' });
  lagObs.connect();
  lagObs.receive(JSON.stringify({ scene: 'warmup', revision: 1 }), true);
  assert.equal(lagObs.api.get().scene, 'warmup');

  // Director clicks "4 · 比分预测" AGAIN while already on 'predict' with { force: true }
  const prevRev = studio.api.get().revision;
  assert.equal(studio.api.set({ scene: 'predict' }, { force: true }), true);
  assert.ok(studio.api.get().revision > prevRev, 'force scene click must strictly bump revision');
  const resentFast = studio.out.find((m, idx) => idx >= 1 && m.parsed._fastPatch === 1);
  assert.ok(resentFast, 're-clicking current scene with force:true must immediately emit QoS1 _fastPatch');
  assert.equal(resentFast.opts.qos, 1);
  assert.equal(resentFast.parsed.values.scene, 'predict');

  // Lagging OBS receives the re-sent QoS1 fastPatch -> switches to 'predict' immediately!
  lagObs.receive(resentFast.body, false);
  assert.equal(lagObs.api.get().scene, 'predict');

  // Verify heavy inFlight stall watchdog (>15s timer armed)
  const watchdog = studio.timers.find(t => !t.cleared && t.ms === 15000);
  assert.ok(watchdog, 'heavy (>12KB) inFlight publish must arm 15s stall watchdog');

  // Simulate director clicking scene while offline -> fastPatch queued and flushed FIRST after reconnect
  const offlineStudio = boot({ autoAck: false });
  offlineStudio.connect();
  offlineStudio.out.forEach(m => m.ack?.());
  offlineStudio.out.length = 0;
  offlineStudio.api.set({ p1avatar: inline(55000, 'C'), p2avatar: inline(55000, 'D'), scene: 'warmup' });
  offlineStudio.out.forEach(m => m.ack?.());
  offlineStudio.out.length = 0;
  // Drop connection
  offlineStudio.listeners.close();
  // Director clicks 4 · 比分预测 while reconnecting
  offlineStudio.api.set({ scene: 'predict' }, { force: true });
  assert.equal(offlineStudio.out.length, 0);
  // Trigger reconnect timer and reconnect
  for (const t of offlineStudio.timers) {
    if (!t.cleared && t.ms === 3000) t.fn();
  }
  offlineStudio.connect();
  // FIRST message sent on reconnect MUST be tiny QoS1 _fastPatch for 'predict', BEFORE heavy full snapshot!
  assert.ok(offlineStudio.out.length >= 2);
  assert.equal(offlineStudio.out[0].parsed._fastPatch, 1);
  assert.equal(offlineStudio.out[0].opts.qos, 1);
  assert.equal(offlineStudio.out[0].parsed.values.scene, 'predict');
  assert.equal(offlineStudio.out[1].opts.retain, true);
});

test('a failed scene fast patch retries before an unacknowledged heavy snapshot', () => {
  const studio = boot();
  const obs = boot({ role: 'obs' });
  studio.connect();
  obs.connect();
  studio.out.forEach(m => m.ack?.());
  studio.out.length = 0;
  studio.api.set({ p1avatar: inline(55000, 'A') });
  const full = studio.out.find(m=>m.opts.retain);
  assert.ok(full, 'a heavy snapshot must still be awaiting acknowledgement');
  obs.receive(full.body, true);
  assert.equal(studio.api.set({ scene: 'ready' }, { force: true }), true);
  const first = studio.out.at(-1);
  assert.equal(first.parsed._fastPatch, 1);
  first.ack(new Error('temporary send failure'));

  const retryTimer = studio.timers.find(t => !t.cleared && t.ms <= 1000);
  assert.ok(retryTimer, 'retry must be scheduled without waiting on the full snapshot');
  retryTimer.fn();
  const retry = studio.out.at(-1);
  assert.notEqual(retry, first);
  assert.equal(retry.parsed._fastPatch, 1);
  obs.receive(retry.body);
  assert.equal(obs.api.get().scene, 'ready');
  assert.equal(obs.api.get().p1avatar.length, 55000);
  retry.ack(new Error('still offline'));
  assert.equal(studio.timers.filter(t => t.ms <= 1000).length, 1);
});

test('a small retained update without echo or ACK times out without losing the edit', () => {
  const studio = boot();
  studio.connect();
  studio.out.forEach(m=>m.ack?.());
  studio.api.set({ scene:'ready' },{force:true});
  const watchdog=studio.timers.find(t=>!t.cleared&&t.ms===15000);
  assert.ok(watchdog);
  watchdog.fn();
  assert.equal(studio.api.syncInfo().ready,false);
  assert.equal(studio.api.syncInfo().pending,true);
  assert.equal(studio.api.get().scene,'ready');
});

test('a matching broker echo releases the heavy queue even if MQTT PUBACK is missing', () => {
  const studio=boot();
  studio.connect();
  studio.out.forEach(m=>m.ack?.());
  studio.out.length=0;
  studio.api.set({p1avatar:inline(55000,'A')});
  const first=studio.out[0];
  studio.api.set({p1avatar:inline(55000,'B')});
  assert.equal(studio.out.length,1);
  studio.receive(first.body);
  assert.equal(studio.out.length,2);
  const latest=studio.out[1];
  assert.equal(latest.parsed.p1avatar,inline(55000,'B'));
  studio.receive(latest.body);
  assert.equal(studio.api.syncInfo().phase,'sent');
  assert.ok(!studio.timers.some(t=>!t.cleared&&t.ms===15000));
});

test('broadcast-session sets bounded connectTimeout/keepalive and invalidates read cache on external storage change', () => {
  const shared = new Map();
  const studio = boot({ data: shared, autoAck: true });
  assert.equal(studio.getConnectOpts().connectTimeout, 10000);
  assert.equal(studio.getConnectOpts().keepalive, 20);
  studio.connect();
  studio.api.set({ scene: 'versus' });
  assert.equal(studio.api.get().scene, 'versus');
  const nextEnv = JSON.parse(shared.get(key));
  nextEnv.scene = 'result';
  nextEnv.revision = (nextEnv.revision || 0) + 10;
  nextEnv._sync.versions.scene = [nextEnv.revision, 'ext_tab'];
  const nextRaw = JSON.stringify(nextEnv);
  shared.set(key, nextRaw);
  studio.events.storage({ key, newValue: nextRaw });
  assert.equal(studio.api.get().scene, 'result');
});

test('debouncePublish coalesces rapid matrix score keystrokes into 1 fastPatch + 1 snapshot while keeping local state synchronous', () => {
  const studio = boot({ autoAck: true });
  studio.connect();
  studio.api.set({ p1avatar: inline(55000, 'A'), p2avatar: inline(55000, 'B') });
  studio.out.length = 0;

  for (const val of [4, 49, 499, 4996]) {
    assert.equal(studio.api.set(cur => ({
      teamStats1: cur.teamStats1.map((t, i) => i === 0 ? { ...t, score: val } : t),
    }), { debouncePublish: 350 }), true);
    assert.equal(studio.api.get().teamStats1[0].score, val);
  }
  // Zero MQTT publishes burst during rapid typing
  assert.equal(studio.out.length, 0);
  // Fire the single active 350ms debounce timer
  const debTimers = studio.timers.filter(t => !t.cleared && t.ms === 350);
  assert.equal(debTimers.length, 1);
  debTimers[0].fn();
  assert.equal(studio.out.length, 2);
  assert.equal(studio.out[0].parsed._fastPatch, 1);
  assert.equal(studio.out[0].parsed.values['teamStats1.0.score'], 4996);
  assert.equal(studio.out[1].opts.retain, true);
  assert.equal(studio.out[1].parsed.teamStats1[0].score, 4996);

  // Explicit flushPublish triggers immediately before timer expires
  studio.out.length = 0;
  studio.api.set(cur => ({
    teamStats1: cur.teamStats1.map((t, i) => i === 1 ? { ...t, score: 3346 } : t),
  }), { debouncePublish: 350 });
  assert.equal(studio.out.length, 0);
  assert.equal(studio.api.flushPublish(), true);
  assert.equal(studio.out.length, 2);
  assert.equal(studio.out[0].parsed.values['teamStats1.1.score'], 3346);
  assert.equal(studio.out[1].parsed.teamStats1[1].score, 3346);
});
