const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const BpAuthority = require(path.join(root, 'bp-authority.js'));
const JiuyuBPRules = require(path.join(root, 'bp-rules.js'));

function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    _map: m,
  };
}

function makeFakeMqtt() {
  const clients = [];
  return {
    clients,
    connect(broker, opts) {
      const handlers = {};
      const published = [];
      const c = {
        connected: false,
        opts,
        handlers,
        published,
        on(ev, fn) { handlers[ev] = fn; },
        subscribe(topics, opts2, cb) { cb?.(null); },
        publish(topic, payload, opts2, cb) {
          published.push({ topic, payload: String(payload), opts: opts2, cb });
        },
        end() { c.connected = false; },
        triggerConnect() { c.connected = true; handlers.connect?.(); },
        deliver(topic, obj, packet = { retain: false }) {
          handlers.message?.(topic, Buffer.from(JSON.stringify(obj)), packet);
        },
        ackAll() {
          for (const p of published) {
            if (p.cb && !p._acked) { p._acked = true; p.cb(null); }
          }
        },
        echoProbe(channel) {
          const probe = published.find(p => p.topic === channel && p.payload.includes('_bpSyncProbe'));
          assert.ok(probe, 'expected _bpSyncProbe publish');
          c.deliver(channel, JSON.parse(probe.payload), { retain: false });
        },
      };
      clients.push(c);
      return c;
    },
  };
}

function baseState(extra = {}) {
  return {
    mode: 'ban_pick', step: 0, done: false,
    p1bans: [], p2bans: [], p1picks: [], p2picks: [], bpTimeline: [],
    p1name: 'A', p2name: 'B', timerDuration: 60, timerStart: null,
    ...extra,
  };
}

function watchPlayerConfirmation() {
  const channel = 'confirm';
  const mqtt = makeFakeMqtt();
  const storage = makeStorage();
  const status = [];
  const results = [];
  const initial = baseState({
    _authority: { owner: 'director', term: 1 }, _revision: 1, _bpVersion: 0, epoch: 1,
  });
  const player = BpAuthority.create({
    role: 'a', channel, mqtt, storage, key: 'bp', initial,
    sequence: s => JiuyuBPRules.sequenceFor(s.mode), character: name => ({ name }),
    onStatus: (message, flags) => status.push({ message, flags }), onCommandResult: result => results.push(result),
  });
  const client = mqtt.clients[0];
  client.triggerConnect();
  client.echoProbe(channel);
  assert.equal(player.submit(1, { name: '今汐' }), true);
  const publish = client.published.at(-1);
  const command = JSON.parse(publish.payload);
  const locked = {
    ...initial, _revision: 2, _bpVersion: 1, epoch: 2, step: 1,
    p1bans: [{ name: '今汐' }],
    bpTimeline: [{ operationId: command.id, step: 0, player: 1, phase: 'ban', char: { name: '今汐' } }],
  };
  return { channel, storage, status, results, player, client, locked, command, publish };
}

test('retained BP timeline confirms an exact lock even after its one-slot response was overwritten', () => {
  const { channel, storage, results, player, client, locked, command } = watchPlayerConfirmation();
  const latestResult = { 1: { id: 'later-request', accepted: false, reason: '回合或版本已变化' } };
  const first = { ...locked, bpTimeline: [{ ...locked.bpTimeline[0], operationId: 'another-request' }], _bpResults: latestResult };
  client.deliver(channel, first, { retain: true });
  assert.equal(player.hasPendingCommand(), true, 'same character alone does not confirm this request');
  client.deliver(channel, { ...locked, _revision: 3, _bpResults: latestResult }, { retain: true });
  assert.equal(player.hasPendingCommand(), false);
  assert.equal(storage.getItem('bp__command_1'), null);
  assert.equal(results.at(-1)?.id, command.id);
  assert.equal(results.at(-1)?.accepted, true);
});

test('late publish error does not undo an already acknowledged lock on the player UI', () => {
  const { channel, status, results, player, client, locked, command, publish } = watchPlayerConfirmation();
  client.deliver(channel, { ...locked, _bpResults: { 1: { id: command.id, accepted: true } } });
  assert.equal(results.at(-1)?.accepted, true);
  assert.equal(player.hasPendingCommand(), false);
  const before = status.length;
  publish.cb(new Error('late error'));
  assert.equal(status.length, before, 'late callback must not emit a publishFailed status');
});

test('missing BP handshake echo reconnects watchers without reacquiring the director', () => {
  const timers = new Map();
  let nextTimer = 0;
  const mqtt = makeFakeMqtt();
  const ctx = {
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'bp-authority.js'), 'utf8'), ctx);
  const session = ctx.BpAuthority.create({
    role: 'director', channel: 'handshake', mqtt, storage: makeStorage(), key: 'bp', initial: baseState(),
    sequence: s => JiuyuBPRules.sequenceFor(s.mode), character: name => ({ name }),
  });
  function expire(ms) {
    const timer = [...timers].find(([, t]) => t.ms === ms);
    assert.ok(timer, 'missing timer at ' + ms);
    timers.delete(timer[0]);
    timer[1].fn();
  }
  const watcher = mqtt.clients.at(-1);
  watcher.triggerConnect();
  expire(5000);
  assert.equal(watcher.connected, false);
  expire(3000);
  assert.equal(mqtt.clients.length, 2);
  session.takeControl();
  const owner = mqtt.clients.at(-1);
  owner.triggerConnect();
  expire(5000);
  owner.echoProbe('handshake');
  assert.equal(session.canEdit(), false, 'late echo cannot claim ownership after timeout');
  assert.equal(timers.size, 0, 'a director must explicitly resume control');
});

test('authority distinguishes selection previews from committed BP turns for director rendering', () => {
  const key = 'state';
  const channel = 'preview_render';
  const mqtt = makeFakeMqtt();
  const updates = [];
  const session = BpAuthority.create({
    role: 'director', channel, mqtt, storage: makeStorage(), key, initial: baseState(),
    sequence: s => JiuyuBPRules.sequenceFor(s.mode), character: name => ({ name }),
    onState: (state, flags) => updates.push({ state, flags }),
  });
  session.takeControl();
  const owner = mqtt.clients.at(-1);
  owner.triggerConnect();
  owner.echoProbe(channel);
  assert.equal(session.preview(1, { name: '今汐' }), true);
  const preview = updates.at(-1);
  assert.equal(preview.flags.previewOnly, true);
  assert.equal(preview.state.step, 0);
  assert.equal(preview.state.preview.char.name, '今汐');
  assert.equal(session.commit({ ...preview.state, p1name: '选手 A' }), true);
  assert.notEqual(updates.at(-1).flags.previewOnly, true);
});

test('bp-authority: 导播仅预览 pending 时重连或收到同进度新版本不会误冻结', () => {
  const key = 'wuwa_bp_state_test_preview';
  const ch = 'ch_preview_no_freeze';
  const prevState = baseState({
    _authority: { owner: 'dir_old', term: 3 },
    _revision: 10, _bpVersion: 2, epoch: 10,
    preview: { step: 0, player: 1, phase: 'ban', char: { name: '尤诺' } },
    _bpLocalPending: true,
  });
  const storage = makeStorage({ [key]: JSON.stringify(prevState) });
  const fakeMqtt = makeFakeMqtt();
  let conflicts = 0;

  const session = BpAuthority.create({
    role: 'director', channel: ch, broker: 'wss://example/mqtt',
    mqtt: fakeMqtt, storage, key, initial: baseState(),
    sequence: s => JiuyuBPRules.sequenceFor(s.mode),
    character: name => ({ name }),
    onConflict: () => { conflicts++; },
  });

  // 1) Initial watcher connect receives remote with SAME BP progress (higher revision/term, different preview)
  const c0 = fakeMqtt.clients.at(-1);
  c0.triggerConnect();
  const remoteSameBp = baseState({
    _authority: { owner: 'dir_other', term: 4 },
    _revision: 12, _bpVersion: 2, epoch: 12,
    preview: { step: 0, player: 1, phase: 'ban', char: { name: '达妮娅' } },
  });
  c0.deliver(ch, remoteSameBp, { retain: true });
  c0.echoProbe(ch);
  assert.equal(conflicts, 0, '仅预览差异不得误触发冲突冻结');

  // 2) Take control with pending identical BP rev -> must NOT freeze
  session.takeControl();
  const c1 = fakeMqtt.clients.at(-1);
  c1.triggerConnect();
  c1.deliver(ch, remoteSameBp, { retain: true });
  c1.echoProbe(ch);
  assert.equal(conflicts, 0, '接管主导播时同进度状态不得误冻结');
  assert.equal(session.canEdit(), true, '接管后应立即可编辑');
});

test('bp-authority: 同机只读导播窗检测到 localStorage 领先(cache_ahead)不会误冻结', () => {
  const key = 'wuwa_bp_state_test_ro';
  const ch = 'ch_ro_cache_ahead';
  const s1 = baseState({ _authority: { owner: 'dir_main', term: 2 }, _revision: 5, _bpVersion: 1, epoch: 5 });
  const s2 = baseState({ _authority: { owner: 'dir_main', term: 2 }, _revision: 6, _bpVersion: 2, epoch: 6, step: 1, p1bans: [{ name: '今汐' }] });
  const storage = makeStorage({ [key]: JSON.stringify(s1) });
  const fakeMqtt = makeFakeMqtt();
  let conflicts = 0;

  BpAuthority.create({
    role: 'director', channel: ch, broker: 'wss://example/mqtt',
    mqtt: fakeMqtt, storage, key, initial: s1,
    sequence: s => JiuyuBPRules.sequenceFor(s.mode),
    character: name => ({ name }),
    onConflict: () => { conflicts++; },
  });

  const c0 = fakeMqtt.clients.at(-1);
  c0.triggerConnect();
  // Simulate obs.html on same 127.0.0.1 writing s2 into localStorage before control.html receives s1/s2
  storage.setItem(key, JSON.stringify(s2));
  c0.deliver(ch, s1, { retain: true });
  assert.equal(conflicts, 0, '只读导播页遇到同机缓存领先不应误冻结');
});

test('bp-authority: 真正的异手禁选分歧(split-brain)依然严格冻结保护', () => {
  const key = 'wuwa_bp_state_test_real_conflict';
  const ch = 'ch_real_conflict';
  const localDraft = baseState({
    _authority: { owner: 'dir_a', term: 2 },
    _revision: 5, _bpVersion: 1, epoch: 5, step: 1,
    p1bans: [{ name: '今汐' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '今汐' } }],
    _bpLocalPending: true,
  });
  const remoteConflict = baseState({
    _authority: { owner: 'dir_b', term: 3 },
    _revision: 6, _bpVersion: 1, epoch: 6, step: 1,
    p1bans: [{ name: '忌炎' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '忌炎' } }],
  });
  const storage = makeStorage({ [key]: JSON.stringify(localDraft) });
  const fakeMqtt = makeFakeMqtt();
  let conflicts = 0;

  BpAuthority.create({
    role: 'director', channel: ch, broker: 'wss://example/mqtt',
    mqtt: fakeMqtt, storage, key, initial: baseState(),
    sequence: s => JiuyuBPRules.sequenceFor(s.mode),
    character: name => ({ name }),
    onConflict: () => { conflicts++; },
  });

  const c0 = fakeMqtt.clients.at(-1);
  c0.triggerConnect();
  c0.deliver(ch, remoteConflict, { retain: true });
  assert.equal(conflicts, 1, '真正的禁选角色冲突必须严格冻结');
});

test('player.html: 选中卡片原地显示确认按钮、连选支持无缝预选并在回包后毫秒级自动就绪', () => {
  const html = fs.readFileSync(path.join(root, 'player.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>\s*<script src="build-info\.js">/)[1];
  const makeEl = () => ({
    textContent: '', innerHTML: '', value: '', disabled: false, hidden: false, style: {},
    classList: {
      _set: new Set(),
      add(...xs) { xs.forEach(x => this._set.add(x)); },
      remove(...xs) { xs.forEach(x => this._set.delete(x)); },
      toggle(x, f) { if (f === undefined) { this._set.has(x) ? this._set.delete(x) : this._set.add(x); } else if (f) this._set.add(x); else this._set.delete(x); },
      contains(x) { return this._set.has(x); },
    },
    focus() {},
  });
  const els = new Map();
  const el = id => { if (!els.has(id)) els.set(id, makeEl()); return els.get(id); };

  // Start at decider step 0 (P1 triple-pick: steps 0, 1, 2 are ALL player 1!)
  const startState = baseState({
    mode: 'decider_p1first', step: 0,
    _authority: { owner: 'dir1', term: 1 }, _revision: 1, _bpVersion: 0,
  });
  const storage = makeStorage({ player_fast_key: JSON.stringify(startState) });
  let pending = false, cfgRef = null;
  const previews = [];

  const ctx = {
    window: {
      SYNC_CHANNEL: 'fast_ch',
      SYNC_AUTH: { role: 'a' },
      BP_STATE_KEY: 'player_fast_key',
      WUWA_ELEMENTS: { Aero: { name: '气动', color: '#69f0ae' }, Fusion: { name: '热熔', color: '#ff5722' } },
      ALL_CHARACTERS: [
        { id: 'yn', name: '尤诺', en: 'Iuno', el: 'Aero', gen: 2, star: 5 },
        { id: 'dly', name: '达妮娅', en: 'Denia', el: 'Fusion', gen: 3, star: 5 },
      ],
      getCharInfo: q => ctx.window.ALL_CHARACTERS.find(c => c.name === q || c.id === q) || null,
      getBPPortrait: c => c ? `./images/bp-portraits/${c.id}.webp` : '',
      JiuyuBPRules,
      BpAuthority: {
        create(cfg) {
          cfgRef = cfg;
          return {
            canEdit: () => true,
            hasPendingCommand: () => pending,
            setPlayer() {},
            preview: (p, c) => { previews.push({ p, name: c.name }); return true; },
            submit: () => {
              pending = true;
              cfg.onStatus('● 已锁定，正在同步场内', { ready: true, pendingCommand: true, connected: true });
              return true;
            },
            send() {},
          };
        },
      },
      addEventListener() {},
    },
    mqtt: {},
    document: { getElementById: el, querySelectorAll: () => [], addEventListener() {} },
    localStorage: storage,
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    Date, JSON, Math, console,
  };
  vm.createContext(ctx);
  vm.runInContext(script, ctx);

  vm.runInContext("choosePlayer(1); selectHero('尤诺');", ctx);
  assert.ok(el('char-grid').innerHTML.includes('cs-card-quick-lock'), '选中角色卡片应直接浮现原地确认按钮');
  assert.equal(el('lock-btn').disabled, false);

  // Confirm Hero 1 (尤诺) -> optimisticLock advances to step 1 (still P1 turn!)
  vm.runInContext('confirmLock();', ctx);
  assert.equal(pending, true);
  const previewsAfterLock1 = previews.length;

  // Immediately click Hero 2 (达妮娅) WHILE Hero 1 is still in-flight!
  vm.runInContext("selectHero('达妮娅');", ctx);
  assert.equal(previews.length, previewsAfterLock1, '同步中预选不得发过期 preview');
  assert.equal(el('lock-btn').disabled, true, '上一步未回包前锁定按钮保持禁用防乱序');
  assert.ok(el('char-grid').innerHTML.includes('已预选'), '卡片应明确显示已预选状态而非吞掉点击');

  // Now director confirms Hero 1 -> Hero 2 auto-promotes to selectedHero and enables lock-btn!
  pending = false;
  const afterStep1 = baseState({
    mode: 'decider_p1first', step: 1,
    p1picks: [ctx.window.ALL_CHARACTERS[0]],
    bpTimeline: [{ step: 0, player: 1, phase: 'pick', char: ctx.window.ALL_CHARACTERS[0] }],
    _authority: { owner: 'dir1', term: 1 }, _revision: 2, _bpVersion: 1,
  });
  cfgRef.onState(afterStep1, { live: true });
  cfgRef.onCommandResult({ accepted: true, reason: '已锁定' });

  assert.equal(vm.runInContext('selectedHero?.name', ctx), '达妮娅', '回包后预选角色应自动转为当前已选角色');
  assert.equal(el('lock-btn').disabled, false, '回包后确认按钮应立即点亮可一击锁定');
  assert.ok(el('char-grid').innerHTML.includes('cs-card-quick-lock'), '自动就绪后卡片原地确认按钮应立即可点');
});
