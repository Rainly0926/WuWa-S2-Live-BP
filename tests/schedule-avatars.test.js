'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const M = require('../broadcast-model.js');
const C = require('../broadcast-capacity.js');
const sessionCode = fs.readFileSync(require.resolve('../broadcast-session.js'), 'utf8');
const key = 'jiuyu_broadcast_v2';
const inline = (n, tag = 'a') => 'data:image/webp;base64,' + tag.repeat(n - 23);

function openSession(data = new Map()) {
  const listeners = {};
  const out = [];
  const client = {
    connected: false,
    on: (k, f) => { listeners[k] = f; },
    subscribe(_t, _o, f) { f(null); },
    publish(topic, raw, _opt, ack) {
      if (JSON.parse(raw)._syncProbe) { listeners.message(topic, Buffer.from(raw)); ack?.(); return; }
      out.push({ body: raw, ack });
    }
  };
  const win = { BroadcastModel: M, SYNC_CHANNEL: 'rehearsal', SYNC_AUTH: { role: 'director' }, mqtt: { connect: () => client } };
  vm.runInNewContext(sessionCode, {
    window: win, mqtt: win.mqtt, Date, TextEncoder, JSON, Set,
    addEventListener() {},
    localStorage: { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v) }
  });
  return { api: win.BroadcastSession, out, connect() { client.connected = true; listeners.connect(); } };
}

test('scheduleData retains safe p1avatar/p2avatar and sanitizes unsafe paths', () => {
  const s = M.normalize({
    scheduleData: {
      todayMatches: [
        { time: '19:00', round: '第1场', p1: 'An', p2: '千江', caster: '待定', bo: 'BO1', p1avatar: inline(600, 'A'), p2avatar: './images/pk-headshots/ag.webp' },
        { time: '20:00', round: '第2场', p1: '千江', p2: 'の三葉', p1avatar: '/api/external-avatar/secret.png', p2avatar: 'javascript:alert(1)' }
      ],
      futureMatches: [
        { time: '明日 19:00', round: '第3场', p1: 'の三葉', p2: 'An', p1avatar: '../escape.png', p2avatar: 'https://example.com/a.png' }
      ]
    }
  });
  assert.equal(s.scheduleData.todayMatches[0].p1avatar.length, 600);
  assert.equal(s.scheduleData.todayMatches[0].p2avatar, './images/pk-headshots/ag.webp');
  assert.equal(s.scheduleData.todayMatches[1].p1avatar, '');
  assert.equal(s.scheduleData.todayMatches[1].p2avatar, '');
  assert.equal(s.scheduleData.futureMatches[0].p1avatar, '');
  assert.equal(s.scheduleData.futureMatches[0].p2avatar, 'https://example.com/a.png');
});

test('schedule avatars are counted in groups.schedule and enforced by 200 KB limit', () => {
  const d = openSession();
  d.connect();
  const av1 = inline(3200, 'A');
  const av2 = inline(2400, 'B');
  const ok = d.api.set({
    scheduleData: {
      todayMatches: [{ time: '19:00', round: '第1场', p1: 'An', p2: '千江', bo: 'BO1', p1avatar: av1, p2avatar: './images/ag.webp' }],
      futureMatches: [{ time: '明日', round: '第2场', p1: '千江', p2: 'の三葉', bo: 'BO1', p1avatar: '', p2avatar: av2 }]
    }
  });
  assert.equal(ok, true);
  const info = d.api.syncInfo();
  const body = d.out.at(-1).body;
  assert.equal(info.bytes, Buffer.byteLength(body));
  assert.equal(info.groups.schedule, 5600);
  assert.equal(info.groups.other, info.bytes - 5600);

  // Fill remaining headroom close to 190 KB, then reject oversize schedule image cleanly
  assert.equal(d.api.set({
    p1avatar: inline(68000, '1'),
    p2avatar: inline(68000, '2'),
    prematchData: { poster: inline(60000, 'P') }
  }), false);
  assert.equal(d.api.get().scheduleData.todayMatches[0].p1avatar.length, 3200);
});

test('DirectorCapacity.imagePatch compresses schedule avatars while preserving match metadata', () => {
  const av1 = inline(4200, 'A');
  const av2 = inline(4100, 'B');
  const av1Small = inline(2100, 'a');
  const av2Small = inline(2000, 'b');
  const before = M.normalize({
    scheduleData: {
      todayMatches: [{ time: '19:00', round: '第1场', p1: 'An', p2: '千江', caster: '解说甲', bo: 'BO1', note: '揭幕战', p1avatar: av1, p2avatar: '' }],
      futureMatches: [{ time: '明日', round: '第2场', p1: '千江', p2: 'の三葉', bo: 'BO3', p1avatar: '', p2avatar: av2 }]
    }
  });
  const now = M.normalize({
    ...before,
    matchScore1: 1,
    scheduleData: {
      todayMatches: [{ ...before.scheduleData.todayMatches[0], note: '已开赛' }],
      futureMatches: before.scheduleData.futureMatches
    }
  });
  const edits = new Map([[av1, av1Small], [av2, av2Small]]);
  const patch = C.imagePatch(before, now, edits);
  assert.ok(patch && patch.scheduleData);
  const next = M.normalize({ ...now, ...patch });
  assert.equal(next.matchScore1, 1);
  assert.equal(next.scheduleData.todayMatches[0].note, '已开赛');
  assert.equal(next.scheduleData.todayMatches[0].p1avatar, av1Small);
  assert.equal(next.scheduleData.futureMatches[0].p2avatar, av2Small);
  // Changing a schedule avatar invalidates stale compression preview
  const stale = M.normalize({
    ...now,
    scheduleData: {
      ...now.scheduleData,
      todayMatches: [{ ...now.scheduleData.todayMatches[0], p1avatar: inline(3999, 'X') }]
    }
  });
  assert.equal(C.imagePatch(before, stale, edits), null);
});

test('broadcast.js reuses same-name schedule avatars across today/future without duplicating bytes', () => {
  const bJs = fs.readFileSync(require.resolve('../broadcast.js'), 'utf8');
  assert.ok(bJs.includes('matchAvatar(it.p1,it.p1avatar)'));
  assert.ok(bJs.includes('matchAvatar(it.p2,it.p2avatar)'));
  assert.ok(bJs.includes('schedAvatarMap'));
  assert.ok(bJs.includes('isPlaceholderName'));
});
