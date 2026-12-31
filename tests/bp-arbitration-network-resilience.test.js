const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function inline(page) {
  const h = fs.readFileSync(require.resolve('../' + page), 'utf8');
  return [...h.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map(m => m[1])
    .find(s => s.includes('const SEQ_BAN_PICK') || s.includes('hero-banned'));
}

function bootControlOrPlayer(page, { initial = {}, characters, channel = 'bp_resilience_test', snapshot = null, conflictId = null, conflictStep = null } = {}) {
  const role = page === 'player.html' ? 'player' : 'control', key = 'test_bp_state';
  const data = new Map([[key, JSON.stringify(initial)]]);
  if (snapshot) data.set(key + '__conflict_snapshot', JSON.stringify(snapshot));
  if (conflictId) data.set(key + '__conflict_id', conflictId);
  if (Number.isInteger(conflictStep)) data.set(key + '__conflict_step', String(conflictStep));

  const els = new Map(), domEvents = {}, windowEvents = {};
  const element = id => {
    if (!els.has(id)) els.set(id, { value: '', textContent: '', style: {}, disabled: false, hidden: true, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, getAttribute() { return ''; } });
    return els.get(id);
  };
  const events = {}, published = [];
  const client = {
    connected: false,
    on(n, f) { events[n] = f; return this; },
    subscribe(topic, options, cb) { if (typeof options === 'function') cb = options; client.subscriptions = topic; if (cb) cb(null); },
    publish(topic, body, opts, cb) { published.push({ topic, body, opts, cb }); if (cb) cb(null); },
    end() { client.connected = false; }
  };
  const document = { getElementById: element, querySelectorAll: () => [], addEventListener: (n, f) => domEvents[n] = f };
  const window = {
    SYNC_CHANNEL: channel,
    BP_STATE_KEY: key,
    ALL_CHARACTERS: characters || [{ name: '安可', en: 'Encore' }, { name: '今汐', en: 'Jinhsi' }, { name: '忌炎', en: 'Jiyan' }],
    getCharInfo: name => ({ name, img: 'images/test.jpg' }),
    addEventListener(n, f) { windowEvents[n] = f; }
  };
  const intervals = [];
  const context = {
    window, document,
    localStorage: {
      getItem: k => data.get(k) || null,
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: k => data.delete(k)
    },
    mqtt: { connect() { return client; } },
    setTimeout() {}, clearTimeout() {}, setInterval(fn) { intervals.push(fn); },
    Date, JSON, Math, console,
    confirm: () => true
  };
  context.window.JiuyuBPRules = require('../bp-rules.js');
 context.window.getBPPortrait = query => query ? 'images/test.jpg' : '';
 vm.createContext(context);
  const src = [...fs.readFileSync(require.resolve('../' + page), 'utf8').matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).find(s => s.includes('const SEQ_BAN_PICK'));
  vm.runInContext(src, context);

  function connect() { client.connected = true; events.connect(); }
  function handshake(remote) {
    connect();
    if (remote) events.message(channel, Buffer.from(typeof remote === 'string' ? remote : JSON.stringify(remote)));
    const probe = published.find(x => !x.opts?.retain);
    if (probe) events.message(channel, Buffer.from(probe.body));
  }
  function message(topic, value) {
    events.message(topic, Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)));
  }

  return {
    context, data, events, windowEvents, published, client, element, channel, key, intervals,
    connect, handshake, message,
    run(s) { return vm.runInContext(s, context); }
  };
}

function bootOBS({ initial = null, channel = 'bp_resilience_test', persistedConflict = null } = {}) {
  const key = 'test_bp_state';
  const data = new Map();
  if (initial) data.set(key, JSON.stringify(initial));
  if (persistedConflict) data.set(key + '__obs_conflict', JSON.stringify(persistedConflict));

  const els = new Map(), messagesToParent = [];
  const element = id => {
    if (!els.has(id)) els.set(id, { value: '', textContent: '', style: {}, disabled: false, hidden: true, classList: { toggle() {}, add() {}, remove() {} }, dataset: {} });
    return els.get(id);
  };
  const events = [];
  const client = {
    connected: false,
    on(n, f) { events[n] = f; return this; },
    subscribe(topic) { client.subscribed = topic; }
  };
  const parent = {
    postMessage(msg, origin) { messagesToParent.push({ msg, origin }); }
  };
  const windowObj = {
    SYNC_CHANNEL: channel,
    BP_STATE_KEY: key,
    dispatchEvent() {}
  };
  const doc = {
    getElementById: element,
    createElement: id => element(id),
    body: { appendChild(el) { els.set(el.id, el); } }
  };
  const context = {
    window: windowObj, document: doc, parent, location: { origin: 'http://localhost' },
    localStorage: {
      getItem: k => data.get(k) || null,
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: k => data.delete(k)
    },
    mqtt: { connect() { return client; } },
    StorageEvent: class { constructor(t, opts) { Object.assign(this, opts); } },
    console: { log() {}, warn() {}, error() {} },
    JSON, Number, Array
  };
  vm.createContext(context);
  // Extract obs mqtt script block
  const obsHtml = fs.readFileSync(require.resolve('../obs.html'), 'utf8');
  const mqttScript = obsHtml.match(/\/\/ 远程 MQTT 同步与权威裁决保护[\s\S]*?\}\)\(\);/)[0];
  vm.runInContext(mqttScript, context);

  function connect() {
    client.connected = true;
    events.connect();
  }
  function message(topic, value) {
    events.message(topic, Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)));
  }

  return { context, data, client, element, messagesToParent, connect, message, key };
}

const timed = (overrides = {}) => ({
  step: 0, p1bans: [], p2bans: [], p1picks: [], p2picks: [],
  mode: 'ban_pick', done: false, timerStart: Date.now() - 10000, timerDuration: 5,
  epoch: 1, ...overrides
});

test('网络竞争与原子仲裁：迟到消息无法推翻导播维持本地自动禁用的裁决', () => {
  const initial = timed();
  const c = bootControlOrPlayer('control.html', { initial, characters: [{ name: '自动结果' }] });
  c.handshake(initial);

  // 1. Control times out and auto-bans "自动结果"
  c.run('checkBanTimeout()');
  assert.equal(c.run('S.step'), 1);
  assert.equal(c.run('S.p1bans[0].name'), '自动结果');

  // 2. Late player submission for the same step 0 arrives with "选手结果"
  const latePlayerState = timed({
    step: 1,
    p1bans: [{ name: '选手结果' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '选手结果' } }],
    epoch: 2
  });
  c.message(c.channel, latePlayerState);

  // Conflict is triggered
  assert.equal(c.run('bpConflict'), true);
  assert.equal(c.run('bpReady'), false);
  assert.equal(c.element('bp-enforce-local').hidden, false);
  assert.equal(c.element('bp-recover-remote').hidden, false);

  // 3. Director rules in favor of local auto-ban: calls bpEnforceLocal()
  const retainedCountBefore = c.published.filter(x => x.opts?.retain).length;
  c.run('bpEnforceLocal()');
  assert.equal(c.run('bpConflict'), false);
  assert.equal(c.run('bpReady'), true);
  assert.equal(c.run('S.p1bans[0].name'), '自动结果');
  assert.equal(c.run('S.arbitrations[0].settledChar'), '自动结果');
  const arbitratedEpoch = c.run('S.epoch');
  assert.ok(arbitratedEpoch > 2);

  // Verification: bpEnforceLocal MUST publish a retained packet to broadcast and clear pending flag
  const retainedPublishes = c.published.filter(x => x.opts?.retain);
  assert.equal(retainedPublishes.length, retainedCountBefore + 1, 'bpEnforceLocal 必须新增 retained 裁决报文');
  const publishedArbState = JSON.parse(retainedPublishes.at(-1).body);
  assert.equal(publishedArbState.conflict, false);
  assert.equal(publishedArbState.arbitrations[0].settledChar, '自动结果');
  retainedPublishes.at(-1).cb(null);
  const pendingKey = 'wuwa_bp_pending_control_' + c.channel;
  assert.equal(c.data.has(pendingKey), false, '发布确认后 pending 标记必须被清除');

  // Verify that sending this arbitrated packet to OBS successfully resolves and updates OBS
  const obs = bootOBS({ initial: latePlayerState, channel: c.channel });
  obs.connect();
  obs.message(obs.channel, publishedArbState);
  assert.equal(obs.element('obs-conflict-freeze').hidden, true);
  const obsState = JSON.parse(obs.data.get(obs.key));
  assert.equal(obsState.p1bans[0].name, '自动结果');

  // 4. Now simulate an even later in-flight retransmission of the player's message with lower epoch
  c.message(c.channel, latePlayerState);

  // The late message must be rejected; no conflict re-triggered!
  assert.equal(c.run('bpConflict'), false);
  assert.equal(c.run('S.p1bans[0].name'), '自动结果');
  assert.equal(c.run('S.step'), 1);
});

test('网络竞争与原子仲裁：迟到消息无法推翻导播采纳选手锁定的裁决', () => {
  const initial = timed();
  const c = bootControlOrPlayer('control.html', { initial, characters: [{ name: '自动结果' }] });
  c.handshake(initial);

  // 1. Control times out and auto-bans "自动结果"
  c.run('checkBanTimeout()');
  const autoBanned = c.run('S.p1bans[0].name');
  assert.equal(autoBanned, '自动结果');

  // 2. Late player submission arrives with "今汐"
  const latePlayerState = timed({
    step: 1,
    p1bans: [{ name: '今汐' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '今汐' } }],
    epoch: 2
  });
  c.message(c.channel, latePlayerState);
  assert.equal(c.run('bpConflict'), true);

  // 3. Director rules in favor of remote player: calls bpAdoptRemote()
  const retainedCountBefore = c.published.filter(x => x.opts?.retain).length;
  c.run('bpAdoptRemote()');
  assert.equal(c.run('bpConflict'), false);
  assert.equal(c.run('bpReady'), true);
  assert.equal(c.run('S.p1bans[0].name'), '今汐');

  // Verification: bpAdoptRemote MUST publish a retained packet to broadcast and clear pending flag
  const retainedPublishes = c.published.filter(x => x.opts?.retain);
  assert.equal(retainedPublishes.length, retainedCountBefore + 1, 'bpAdoptRemote 必须新增 retained 裁决报文');
  const publishedArbState = JSON.parse(retainedPublishes.at(-1).body);
  assert.equal(publishedArbState.conflict, false);
  assert.equal(publishedArbState.arbitrations[0].settledChar, '今汐');
  retainedPublishes.at(-1).cb(null);
  const pendingKey = 'wuwa_bp_pending_control_' + c.channel;
  assert.equal(c.data.has(pendingKey), false, '发布确认后 pending 标记必须被清除');

  // Verify OBS resolves and updates
  const obs = bootOBS({ initial: latePlayerState, channel: c.channel });
  obs.connect();
  obs.message(obs.channel, publishedArbState);
  assert.equal(obs.element('obs-conflict-freeze').hidden, true);
  const obsState = JSON.parse(obs.data.get(obs.key));
  assert.equal(obsState.p1bans[0].name, '今汐');

  // 4. Stale auto-ban packet arrives late (e.g. from an out-of-order queue)
  const staleAutoBan = timed({
    step: 1,
    p1bans: [{ name: autoBanned }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: autoBanned }, automatic: true }],
    epoch: 1
  });
  c.message(c.channel, staleAutoBan);

  // Stale packet rejected; state remains on "今汐"
  assert.equal(c.run('bpConflict'), false);
  assert.equal(c.run('S.p1bans[0].name'), '今汐');
});

test('多后台或非超时冲突：仲裁按钮与状态提示提取实际角色与来源，不误标为超时自动禁用', () => {
  const initial = timed({ timerStart: Date.now(), timerDuration: 60 });
  const c = bootControlOrPlayer('control.html', { initial, characters: [{ name: '忌炎' }, { name: '今汐' }] });
  c.handshake(initial);

  // 1. Local director selects and confirms "忌炎" (manual action, automatic=false)
  c.run('selectChar("忌炎"); confirmAction()');
  const pub = c.published.find(x => x.opts?.retain);
  assert.ok(pub);
  pub.cb(null);
  assert.equal(c.run('S.p1bans[0].name'), '忌炎');
  assert.equal(Boolean(c.run('S.bpTimeline[0].automatic')), false);

  // 2. Incoming state arrives from another backend/tab with "今汐" (also manual action, automatic=false)
  const otherDirectorState = timed({
    step: 1,
    p1bans: [{ name: '今汐' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '今汐' }, automatic: false }],
    epoch: 2
  });
  c.message(c.channel, otherDirectorState);

  // 3. Conflict is triggered
  assert.equal(c.run('bpConflict'), true);

  // 4. Verify that buttons dynamically display the actual character names and sources without mislabeling as auto-ban
  const enforceBtn = c.element('bp-enforce-local').textContent;
  const recoverBtn = c.element('bp-recover-remote').textContent;
  const syncStatus = c.element('sync-status').textContent;

  assert.match(enforceBtn, /忌炎/);
  assert.match(enforceBtn, /主动提交|本机/);
  assert.doesNotMatch(enforceBtn, /超时自动/);

  assert.match(recoverBtn, /今汐/);
  assert.match(recoverBtn, /主动提交|远端/);
  assert.doesNotMatch(recoverBtn, /超时自动/);

  assert.match(syncStatus, /忌炎.*今汐|今汐.*忌炎/);
  assert.doesNotMatch(syncStatus, /超时自动/);
});

test('网络健壮性：重复消息与乱序消息防护', () => {
  const initial = timed({ step: 1, p1bans: [{ name: '今汐' }], bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '今汐' } }], epoch: 10 });
  const c = bootControlOrPlayer('control.html', { initial });
  c.handshake(initial);

  // 1. Duplicate message arrives multiple times
  c.message(c.channel, initial);
  c.message(c.channel, initial);
  assert.equal(c.run('S.step'), 1);
  assert.equal(c.run('S.p1bans.length'), 1);

  // 2. Out-of-order older message (step 0, epoch 2) arrives
  const older = timed({ step: 0, epoch: 2 });
  c.message(c.channel, older);
  assert.equal(c.run('S.step'), 1, 'Older out-of-order step must not roll back current step');
});

test('网络健壮性：选手端断线重连丢弃已仲裁的过期待发状态', () => {
  const stalePending = timed({
    step: 1,
    p1bans: [{ name: '旧待发角色' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '旧待发角色' } }],
    epoch: 2
  });
  const p = bootControlOrPlayer('player.html', {
    initial: stalePending,
    snapshot: stalePending
  });
  p.data.set(p.key+'__conflict_id','case-reconnect');
  p.context.window.SYNC_CHANNEL=p.channel;
  p.run("bpConflictId='case-reconnect';bpConflictStep=0");
  p.data.set('wuwa_bp_pending_player_' + p.channel, '1');

  // Broker retains authoritative arbitrated state from director
  const arbitratedState = timed({
    step: 1,
    p1bans: [{ name: '安可' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '安可' }, automatic: true }],
    arbitrations: { '0': { settledChar: '安可', mode: 'local', conflictId:'case-reconnect' } },
    _bpResolution: {id:'case-reconnect',step:0},
    conflict: false,
    epoch: 15
  });

  p.handshake(arbitratedState);

  // Reconnected player must adopt arbitrated state and clear pending write
  assert.equal(p.run('bpConflict'), false);
  assert.equal(p.run('S.p1bans[0].name'), '安可');
  assert.equal(p.data.has('wuwa_bp_pending_player_' + p.channel), false);
  assert.equal(p.published.filter(x => x.opts?.retain).length, 0, 'Must not republish stale draft');
});

test('OBS 独立电脑端：冲突自动冻结与裁决解除完整闭环', () => {
  const initial = timed({
    step: 1,
    p1bans: [{ name: '安可' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '安可' }, automatic: true }],
    epoch: 2
  });
  const obs = bootOBS({ initial });
  obs.connect();

  // 1. Conflicting message arrives at OBS from the network (player submitted "今汐")
  const conflicting = timed({
    step: 1,
    p1bans: [{ name: '今汐' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '今汐' } }],
    epoch: 3
  });
  obs.message(obs.channel, conflicting);

  // OBS must freeze immediately, alert parent, and NOT overwrite stored state
  assert.equal(obs.element('obs-conflict-freeze').hidden, false, 'OBS freeze banner must be visible');
  assert.equal(obs.messagesToParent.some(m => m.msg.type === 'jiuyu-bp-conflict' && m.msg.active === true), true);
  const stored = JSON.parse(obs.data.get(obs.key));
  assert.equal(stored.p1bans[0].name, '安可', 'Conflicting message must not overwrite stored state during freeze');

  // 2. Director arbitrates and publishes resolved authoritative state
  const resolved = timed({
    step: 1,
    p1bans: [{ name: '安可' }],
    bpTimeline: [{ step: 0, player: 1, phase: 'ban', char: { name: '安可' }, automatic: true }],
    arbitrations: { '0': { settledChar: '安可', mode: 'local', conflictId:'case-obs' } },
    _bpResolution: {id:'case-obs',step:0},
    conflict: false,
    epoch: 20
  });
  obs.message(obs.channel, resolved);

  // OBS must unfreeze, hide banner, and post active: false to parent
  assert.equal(obs.element('obs-conflict-freeze').hidden, true, 'OBS freeze banner must hide after resolution');
  assert.equal(obs.messagesToParent.some(m => m.msg.type === 'jiuyu-bp-conflict' && m.msg.active === false), true);
  const updated = JSON.parse(obs.data.get(obs.key));
  assert.equal(updated.p1bans[0].name, '安可');
});

test('OBS 角色语音：在无交互（CEF/OBS 浏览器源）环境下动态就绪', async () => {
  const fs = require('node:fs');
  let contextCreated = 0;
  class FakeAudioContext {
    constructor() {
      contextCreated++;
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
    }
    resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({ duration: 5 }); }
    createBufferSource() { return { connect() {}, start() {}, stop() {} }; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
  }

  const window = { AudioContext: FakeAudioContext };
  const element = {
    hidden: true, dataset: {}, classList: { remove() {}, add() {} },
    querySelector() { return { hidden: false, pause() {}, removeAttribute() {}, load() {}, play: () => Promise.resolve() }; }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../character-reveal.js'), 'utf8'), {
    window,
    setTimeout,
    clearTimeout,
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
  });

  const reveal = window.JiuyuCharacterReveal.mount(element);
  // In OBS Browser Source, there is NO click gesture. show() is called directly.
  reveal.show({ id: 'jx', name: '今汐' }, 'pick-p1', { jx: { voice: 'media/characters/jx/voice.mp3' } });
  await new Promise(resolve => setImmediate(resolve));

  assert.ok(contextCreated > 0, 'AudioContext must be instantiated dynamically in autoplay-allowed CEF environments');
  assert.equal(element.dataset.voice, 'playing');
});

test('旧仲裁记录不能让普通待发状态覆盖远端较新进度', () => {
  const first = { step: 0, player: 1, phase: 'ban', char: {name: '安可'} };
  const old = timed({step: 1, epoch: 12, p1bans: [{name:'安可'}], bpTimeline: [first], arbitrations: {0:{settledChar:'安可'}}});
  const newer = timed({step: 2, epoch: 13, p1bans: [{name:'安可'}], p2bans: [{name:'今汐'}], bpTimeline: [first,{step:1,player:2,phase:'ban',char:{name:'今汐'}}], arbitrations:old.arbitrations});
  const c=bootControlOrPlayer('control.html',{initial:old});
  c.run('loadState()');c.data.set('wuwa_bp_pending_control_'+c.channel,'1');c.handshake(newer);
  assert.equal(c.published.filter(x=>x.opts?.retain).length,0,'旧草稿不能覆盖远端');
  assert.equal(c.run('bpConflict'),true,'应暂停并保留本机草稿');
  assert.equal(JSON.parse(c.data.get(c.key)).step,1);
});

test('重置 BP 清除上一场仲裁，新的同回合冲突仍能识别', () => {
  const previous=timed({step:1,epoch:12,bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'安可'}}],arbitrations:{0:{settledChar:'安可'}},_bpResolution:{id:'old',step:0}});
  const c=bootControlOrPlayer('control.html',{initial:previous});c.run('loadState()');c.handshake(previous);c.run('resetBP()');
  assert.equal(Object.keys(c.run('S.arbitrations || {}')).length,0);
  assert.equal(c.run('S._bpResolution'),undefined);
  assert.equal(c.run(`conflictingAutoBan({epoch:20,bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'今汐'}}],arbitrations:S.arbitrations},{epoch:20,bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'忌炎'}}]})`),true);
});

test('OBS 新冲突即使含历史仲裁也冻结，只有对应的新裁决可解冻', () => {
  const first={step:0,player:1,phase:'ban',char:{name:'安可'}};
  const second={step:1,player:2,phase:'ban',char:{name:'今汐'}};
  const base=timed({step:2,epoch:20,bpTimeline:[first,second],arbitrations:{0:{settledChar:'安可'}}});
  const obs=bootOBS({initial:base});obs.connect();
  obs.message(obs.channel,{...base,conflict:true,_bpConflictEvent:true,_bpConflictId:'case-2',_bpConflictStep:1});
  assert.equal(obs.element('obs-conflict-freeze').hidden,false,'新冲突应冻结');
  assert.equal(JSON.parse(obs.data.get(obs.key)).conflict,undefined,'冲突事件不能覆盖已播出状态');
  obs.message(obs.channel,{...base,epoch:21,conflict:false});
  assert.equal(obs.element('obs-conflict-freeze').hidden,false,'普通消息不能解除冻结');
  obs.message(obs.channel,{...base,epoch:30,conflict:false,_bpResolution:{id:'old-case',step:1},arbitrations:{...base.arbitrations,1:{settledChar:'今汐',conflictId:'old-case'}}});
  assert.equal(obs.element('obs-conflict-freeze').hidden,false,'其他争议的裁决不能解除冻结');
  const resolved={...base,epoch:31,conflict:false,_bpResolution:{id:'case-2',step:1},arbitrations:{...base.arbitrations,1:{settledChar:'今汐',conflictId:'case-2'}}};
  obs.message(obs.channel,resolved);
  assert.equal(obs.element('obs-conflict-freeze').hidden,true);
  assert.equal(JSON.parse(obs.data.get(obs.key))._bpResolution.id,'case-2');
});

test('OBS 已读到同机写入的裁决时，收到相同的远端裁决仍解除冻结', () => {
  const base=timed({epoch:20,_authority:{owner:'director',term:2},_revision:7,_bpVersion:0});
  const resolved={...base,epoch:21,_revision:8,conflict:false,_bpResolution:{id:'case-1',step:0}};
  const obs=bootOBS({initial:base,persistedConflict:{id:'case-1',step:0,epoch:20}});
  obs.connect();
  obs.data.set(obs.key,JSON.stringify({...resolved,_bpLocalPending:true,_bpLocalArbitration:true}));

  obs.message(obs.channel,{...resolved,_bpResolution:{id:'different-case',step:0}});
  assert.equal(obs.element('obs-conflict-freeze').hidden,false);
  obs.message(obs.channel,resolved);

  assert.equal(obs.element('obs-conflict-freeze').hidden,true);
  assert.equal(obs.data.has(obs.key+'__obs_conflict'),false);
  assert.equal(obs.messagesToParent.at(-1).msg.active,false);
  assert.equal(JSON.parse(obs.data.get(obs.key))._bpLocalPending,true);
});

test('OBS 已跟随主导播后忽略旧版状态，但同一权威版本禁选分歧仍冻结', () => {
  const turn={step:0,player:1,phase:'ban',char:{name:'安可'}};
  const base=timed({step:1,epoch:20,p1bans:[turn.char],bpTimeline:[turn]});
  const authority={_authority:{owner:'director',term:2},_revision:7,_bpVersion:1};
  const obs=bootOBS({initial:{...base,...authority}});
  obs.connect();
  const different={...turn,char:{name:'今汐'}};
  const incoming={...base,p1bans:[different.char],bpTimeline:[different]};

  obs.message(obs.channel,{...incoming,epoch:21});
  assert.equal(obs.element('obs-conflict-freeze').hidden,true);
  assert.equal(JSON.parse(obs.data.get(obs.key)).p1bans[0].name,'安可');
  obs.message(obs.channel,{...incoming,...authority});
  assert.equal(obs.element('obs-conflict-freeze').hidden,false);
});

test('选手端冲突时不会因历史仲裁或普通新状态解除保护', () => {
  const initial=timed({step:1,epoch:20,bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'安可'}}],arbitrations:{0:{settledChar:'安可'}}});
  const p=bootControlOrPlayer('player.html',{initial});p.run('loadState()');p.handshake(initial);
  p.message(p.channel,{...initial,conflict:true,_bpConflictEvent:true,_bpConflictId:'player-case',_bpConflictStep:1});
  assert.equal(p.run('bpConflict'),true);
  p.message(p.channel,{...initial,epoch:21,conflict:false});
  assert.equal(p.run('bpConflict'),true);
  const resolved={...initial,epoch:30,conflict:false,_bpResolution:{id:'player-case',step:1},arbitrations:{...initial.arbitrations,1:{settledChar:'今汐',conflictId:'player-case'}}};
  p.message(p.channel,resolved);
  assert.equal(p.run('bpConflict'),false);
  assert.equal(p.element('bp-recover-remote').hidden,true,'裁决后应隐藏冲突恢复按钮');
  assert.match(p.element('sync-dot').textContent,/远程同步已连接/,'裁决后界面应显示已恢复同步');
});

test('选手本机版本较新时仍接收同回合争议编号并跟随裁决', () => {
  const draft=timed({step:1,epoch:8,bpTimeline:[{step:0,player:1,phase:'pick',char:{name:'相里要'}}]});
  const p=bootControlOrPlayer('player.html',{initial:draft});p.run('loadState()');p.handshake(draft);
  const event={...draft,epoch:7,conflict:true,_bpConflictEvent:true,_bpConflictId:'concurrent-pick',_bpConflictStep:0};
  p.message(p.channel,event);
  assert.equal(p.run('bpConflict'),true);
  assert.equal(p.run('bpConflictId'),'concurrent-pick');
  const resolved={...draft,epoch:20,conflict:false,_bpResolution:{id:'concurrent-pick',step:0},arbitrations:{0:{settledChar:'今汐',conflictId:'concurrent-pick'}}};
  p.message(p.channel,resolved);
  assert.equal(p.run('bpConflict'),false);
  p.message(p.channel,event);
  assert.equal(p.run('bpConflict'),false,'已裁决后的迟到事件不能再次冻结');
});

test('选手漏收争议通知时只接受与本机实际差异一致的明确裁决', () => {
  const draft=timed({step:1,epoch:8,bpTimeline:[{step:0,player:2,phase:'pick',char:{name:'相里要'}}]});
  const p=bootControlOrPlayer('player.html',{initial:draft});p.run('loadState()');p.handshake(draft);
  p.run('markBPConflict()');
  const resolved=timed({step:1,epoch:20,bpTimeline:[{step:0,player:2,phase:'pick',char:{name:'今汐'}}],_bpResolution:{id:'missed-event',step:0},arbitrations:{0:{settledChar:'今汐',conflictId:'missed-event'}}});
  p.message(p.channel,{...resolved,_bpResolution:{id:'unrelated',step:1}});
  assert.equal(p.run('bpConflict'),true);
  p.message(p.channel,resolved);
  assert.equal(p.run('bpConflict'),false);
});

test('OBS 刷新后仍冻结，迟到的普通消息不能解除保护', () => {
  const initial=timed({step:1,epoch:4,bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'安可'}}]});
  const obs=bootOBS({initial,persistedConflict:{id:'restore-case',step:0,epoch:4}});obs.connect();
  assert.equal(obs.element('obs-conflict-freeze').hidden,false);
  obs.message(obs.channel,{...initial,epoch:5});
  assert.equal(obs.element('obs-conflict-freeze').hidden,false);
  obs.message(obs.channel,{...initial,epoch:12,conflict:false,_bpResolution:{id:'restore-case',step:0},arbitrations:{0:{settledChar:'安可',conflictId:'restore-case'}}});
  assert.equal(obs.element('obs-conflict-freeze').hidden,true);
  assert.equal(obs.data.has(obs.key+'__obs_conflict'),false);
});

test('导播回收到自己的冲突事件不会覆盖远端草稿或再次冻结已裁决状态', () => {
  const initial=timed();const c=bootControlOrPlayer('control.html',{initial,characters:[{name:'自动结果'}]});c.handshake(initial);
  c.run('checkBanTimeout()');
  const late=timed({step:1,epoch:2,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});
  c.message(c.channel,late);
  const event=JSON.parse(c.published.find(x=>{try{return JSON.parse(x.body)._bpConflictEvent;}catch(e){return false;}}).body);
  c.message(c.channel,event);
  assert.equal(JSON.parse(c.run('bpRemote')).p1bans[0].name,'选手结果');
  c.run('bpAdoptRemote()');
  assert.equal(c.run('bpConflict'),false);
  c.message(c.channel,event);
  assert.equal(c.run('bpConflict'),false);
});

test('明确的待发裁决也不能覆盖版本更高的远端状态', () => {
  const old=timed({step:1,epoch:12,_bpResolution:{id:'case',step:0},arbitrations:{0:{settledChar:'安可',conflictId:'case'}}});
  const newer=timed({step:2,epoch:13,bpTimeline:[{step:1,player:2,phase:'ban',char:{name:'今汐'}}]});
  const c=bootControlOrPlayer('control.html',{initial:old});c.run('loadState()');
  c.data.set('wuwa_bp_pending_control_'+c.channel,'1');
  c.data.set('wuwa_bp_pending_control_'+c.channel+'_arbitration',c.data.get(c.key));
  c.handshake(newer);
  assert.equal(c.published.filter(x=>x.opts?.retain).length,0);
  assert.equal(c.run('bpConflict'),true);
});

test('待确认的本次裁决可在确认远端较旧后重发', () => {
  const local=timed({step:1,epoch:20,_bpResolution:{id:'case',step:0},arbitrations:{0:{settledChar:'安可',conflictId:'case'}}});
  const remote=timed({step:1,epoch:4});
  const c=bootControlOrPlayer('control.html',{initial:local});c.run('loadState()');
  c.data.set('wuwa_bp_pending_control_'+c.channel,'1');
  c.data.set('wuwa_bp_pending_control_'+c.channel+'_arbitration',c.data.get(c.key));
  c.handshake(remote);
  const sent=c.published.filter(x=>x.opts?.retain);
  assert.equal(sent.length,1);
  assert.equal(JSON.parse(sent[0].body)._bpResolution.id,'case');
});

test('选手接收新一场重置后不会保留上一场裁决标记', () => {
  const previous=timed({step:1,epoch:12,arbitrations:{0:{settledChar:'安可'}},_bpResolution:{id:'old',step:0}});
  const p=bootControlOrPlayer('player.html',{initial:previous});p.run('loadState()');p.handshake(previous);
  const next=timed({step:0,epoch:13,bpTimeline:[],arbitrations:{}});p.message(p.channel,next);
  assert.equal(p.run('S._bpResolution'),undefined);
  assert.equal(Object.keys(p.run('S.arbitrations')).length,0);
});

test('导播冲突事件和裁决串联选手与 OBS，普通消息不能提前解锁', () => {
  const initial=timed();const c=bootControlOrPlayer('control.html',{initial,characters:[{name:'自动结果'}]});
  const p=bootControlOrPlayer('player.html',{initial});const obs=bootOBS({initial});
  c.handshake(initial);p.handshake(initial);obs.connect();c.run('checkBanTimeout()');
  const automatic=JSON.parse(c.published.find(x=>x.opts?.retain).body);p.message(p.channel,automatic);obs.message(obs.channel,automatic);
  const late=timed({step:1,epoch:automatic.epoch,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});
  c.message(c.channel,late);
  const event=JSON.parse(c.published.find(x=>{try{return JSON.parse(x.body)._bpConflictEvent;}catch(e){return false;}}).body);
  p.message(p.channel,event);obs.message(obs.channel,event);
  assert.equal(p.run('bpConflict'),true);assert.equal(obs.element('obs-conflict-freeze').hidden,false);
  p.message(p.channel,automatic);obs.message(obs.channel,automatic);
  assert.equal(p.run('bpConflict'),true);assert.equal(obs.element('obs-conflict-freeze').hidden,false);
  c.run('bpEnforceLocal()');const resolution=JSON.parse(c.published.filter(x=>x.opts?.retain).at(-1).body);
  assert.equal(resolution._bpResolution.id,event._bpConflictId);assert.equal(resolution._bpResolution.step,event._bpConflictStep);
  p.message(p.channel,resolution);obs.message(obs.channel,resolution);
  assert.equal(p.run('bpConflict'),false);assert.equal(obs.element('obs-conflict-freeze').hidden,true);
});

test('选手刷新后保留争议编号，仅对应裁决可恢复', () => {
  const draft=timed({step:1,epoch:4,bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'安可'}}]});
  const p=bootControlOrPlayer('player.html',{initial:draft,snapshot:draft,conflictId:'reload-case',conflictStep:0});
  p.connect();
  p.message(p.channel,{...draft,epoch:12,_bpResolution:{id:'wrong-case',step:0},arbitrations:{0:{settledChar:'安可',conflictId:'wrong-case'}}});
  assert.equal(p.run('bpConflict'),true);
  p.message(p.channel,{...draft,epoch:13,_bpResolution:{id:'reload-case',step:0},arbitrations:{0:{settledChar:'安可',conflictId:'reload-case'}}});
  assert.equal(p.run('bpConflict'),false);
  assert.equal(p.data.has(p.key+'__conflict_id'),false);
});

test('没有冲突草稿时不复用残留的旧争议编号', () => {
  for(const page of ['control.html','player.html']){
    const b=bootControlOrPlayer(page,{initial:timed(),conflictId:'old-case',conflictStep:0});
    assert.equal(b.run('bpConflict'),false);
    assert.equal(b.run('bpConflictId'),null);
    assert.equal(b.run('bpConflictStep'),null);
  }
});

test('导播定位新冲突时跳过已经裁决的历史回合', () => {
  const a={step:0,player:1,phase:'ban',char:{name:'安可'}};
  const local=timed({step:2,epoch:8,bpTimeline:[a,{step:1,player:2,phase:'ban',char:{name:'今汐'}}],arbitrations:{0:{settledChar:'安可'}}});
  const remote=timed({step:2,epoch:9,bpTimeline:[{...a,char:{name:'旧结果'}},{step:1,player:2,phase:'ban',char:{name:'忌炎'}}]});
  const c=bootControlOrPlayer('control.html',{initial:local});c.run('loadState()');c.handshake(local);c.message(c.channel,remote);
  assert.equal(c.run('bpConflict'),true);
  assert.equal(c.run('getConflictDetails().step'),1);
  const event=JSON.parse(c.published.find(x=>{try{return JSON.parse(x.body)._bpConflictEvent;}catch(e){return false;}}).body);
  assert.equal(event._bpConflictStep,1);
});

