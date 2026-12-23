const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const rules = require('../bp-rules.js');
const Security = require('../sync-security.js');
const BpAuthority = require('../bp-authority.js');

test('S2-Rule1: 跨机时钟快 1.5s 时 player.html 与 obs.html 倒计时绝不跳 61s/62s，严格封顶于 timerDuration', () => {
  // 1) player.html clock offset + upper clamp
  const pHtml = read('player.html');
  const pCode = [...pHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('const SEQ_BAN_PICK'));
  const data = new Map();
  const els = new Map();
  const el = id => {
    if (!els.has(id)) els.set(id, { value: '', textContent: '', innerHTML: '', style: {}, hidden: true, disabled: false, classList: { add(){}, remove(){}, toggle(){} }, dataset: {}, getAttribute(){ return ''; } });
    return els.get(id);
  };
  let handlers = {};
  const client = {
    connected: true,
    on(n, f) { handlers[n] = f; return this; },
    subscribe(t, o, cb) { if (typeof o === 'function') cb = o; cb?.(null); },
    publish(t, raw, o, cb) {
      const parsed = JSON.parse(String(raw));
      if (parsed._bpSyncProbe) setTimeout(() => handlers.message?.(t, Buffer.from(raw), { retain: false }), 0);
      cb?.(null);
    },
    end() { this.connected = false; },
  };
  const ch = 's2_timer_skew_test';
  const ctx = {
    window: { SYNC_CHANNEL: ch, BP_STATE_KEY: 's2_timer_key', SYNC_AUTH: { role: 'a' }, ALL_CHARACTERS: [{ name: '安娜' }], getCharInfo: name => ({ name, img: 'images/test.jpg' }), JiuyuBPRules: rules, BpAuthority, getBPPortrait: () => 'images/test.jpg', addEventListener(){} },
    document: { getElementById: el, querySelectorAll: () => [], addEventListener(){} },
    localStorage: { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) },
    sessionStorage: { getItem: () => null, setItem(){} },
    mqtt: { connect: () => client },
    setTimeout(fn) { fn(); }, clearTimeout(){}, setInterval(){}, clearInterval(){},
    Date, JSON, Math, Number, Array, Buffer, console,
  };
  vm.createContext(ctx);
  vm.runInContext(pCode, ctx);
  handlers.connect();
  ctx.choosePlayer(1);

  // Director clock is +1800ms ahead (previously fell into 2000ms deadband -> showed 62s!)
  const now = Date.now();
  const skewedState = {
    step: 4, done: false, mode: 'ban_pick', p1bans: [], p2bans: [], p1picks: [], p2picks: [],
    timerStart: now + 1800, timerDuration: 60, _sentAt: now + 1800,
    _authority: { owner: 'dir_fast', term: 1 }, _revision: 2, _bpVersion: 1, epoch: 2,
  };
  handlers.message(ch, Buffer.from(JSON.stringify(skewedState)), { retain: false });
  ctx.renderTimer();
  const shown = el('ph-timer-num').textContent;
  assert.equal(shown, '60s', `1.8s fast director clock must render 60s, not 62s (got ${shown})`);

  // Even if timerStart is artificially +5000ms ahead with zero offset, clamp must still cap at 60s
  vm.runInContext('bpClockOffset = 0; S.timerStart = Date.now() + 5000; S.timerDuration = 60; renderTimer();', ctx);
  assert.equal(el('ph-timer-num').textContent, '60s', 'timer readout must never exceed timerDuration');

  // 2) obs.html source check for deadband removal & upper clamp
  const oHtml = read('obs.html');
  assert.ok(oHtml.includes('Math.abs(diff) > 150 ? diff : 0'), 'obs.html must remove 2000ms skew deadband');
  assert.ok(oHtml.includes('Math.min(_bpTD, Math.ceil(_bpTD - elapsedSec))'), 'obs.html must clamp displayed seconds to _bpTD');
  assert.ok(oHtml.includes('Math.min(1, 1 - elapsed / (_bpTD * 1000))'), 'obs.html must clamp timer arc fraction to [0, 1]');
});

test('S2-Rule1b: 选角阶段超时在 control.html 自动随机选角（含决胜局镜像），player.html 与 bp-authority.js 拦截超时手动提交', () => {
  // 1) bp-authority rejects expired pick command
  const store = new Map();
  let dirHandlers = {};
  const published = [];
  function makeDirClient() {
    const handlers = {};
    dirHandlers = handlers;
    return {
      connected: true,
      on(n, f) { handlers[n] = f; return this; },
      subscribe(t, o, cb) { if (typeof o === 'function') cb = o; cb?.(null); },
      publish(t, raw, o, cb) {
        published.push({ t, raw, o });
        const msg = JSON.parse(String(raw));
        if (msg._bpSyncProbe) handlers.message?.(t, Buffer.from(raw), { retain: false });
        cb?.(null);
      },
      end() { this.connected = false; },
    };
  }
  const ch = 's2_pick_timeout';
  const expiredPickState = {
    step: 4, done: false, mode: 'ban_pick',
    p1bans: [{ name: '忌炎' }, { name: '今汐' }], p2bans: [{ name: '椿' }, { name: '安可' }],
    p1picks: [], p2picks: [], bpTimeline: [],
    timerStart: Date.now() - 10000, timerDuration: 5,
  };
  const session = BpAuthority.create({
    role: 'director', channel: ch, broker: 'ws://test',
    mqtt: { connect: makeDirClient },
    storage: { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    key: 'bp_pick_timeout_key',
    initial: expiredPickState,
    sequence: s => rules.sequenceFor(s.mode),
    character: name => ({ name }),
  });
  session.takeControl();
  dirHandlers.connect();
  const st = session.get();
  // Step 4 in updated ban_pick rules is player 1 pick (A1)
  assert.equal(rules.sequenceFor('ban_pick')[4].player, 1);
  assert.equal(rules.sequenceFor('ban_pick')[4].phase, 'pick');
  const cmd = {
    _bpCommand: true, id: 'op_late_pick', player: 1,
    owner: st._authority.owner, term: st._authority.term,
    expectedStep: 4, expectedBpVersion: st._bpVersion, char: '安娜',
  };
  dirHandlers.message(ch + '_bp_cmd_p1', Buffer.from(JSON.stringify(cmd)), { retain: false });
  const after = session.get();
  assert.equal(after.step, 4, 'expired pick command must not advance step');
  assert.equal(after._bpResults[1].accepted, false);
  assert.match(after._bpResults[1].reason, /选择时间已到/);

  // 2) control.html auto-random pick in decider mode allows mirror pick already picked by opponent
  const cHtml = read('control.html');
  const cCode = [...cHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('const SEQ_BAN_PICK'));
  const cData = new Map();
  const cEls = new Map();
  const cEl = id => {
    if (!cEls.has(id)) cEls.set(id, { value: '', textContent: '', innerHTML: '', style: {}, hidden: true, disabled: false, classList: { add(){}, remove(){}, toggle(){} }, dataset: {}, getAttribute(){ return ''; } });
    return cEls.get(id);
  };
  const deciderExpired = {
    step: 3, done: false, mode: 'decider_p1first',
    p1bans: [], p2bans: [], p1picks: [{ name: '安娜' }, { name: '今汐' }, { name: '守岸人' }], p2picks: [],
    bpTimeline: [], timerStart: Date.now() - 10000, timerDuration: 5,
  };
  cData.set('c_dec_key', JSON.stringify(deciderExpired));
  const cCtx = {
    window: { SYNC_CHANNEL: '', BP_STATE_KEY: 'c_dec_key', ALL_CHARACTERS: [{ name: '安娜', en: 'Anna' }], getCharInfo: name => ({ name, en: 'Anna' }), JiuyuBPRules: rules, getBPPortrait: () => 'images/test.jpg', addEventListener(){} },
    document: { getElementById: cEl, querySelectorAll: () => [], addEventListener(){} },
    localStorage: { getItem: k => cData.get(k) || null, setItem: (k, v) => cData.set(k, String(v)), removeItem: k => cData.delete(k) },
    setTimeout(){}, setInterval(){}, Date, JSON, Math, console, confirm: () => true,
  };
  vm.createContext(cCtx);
  vm.runInContext(cCode, cCtx);
  vm.runInContext('checkBanTimeout()', cCtx);
  assert.equal(vm.runInContext('S.step', cCtx), 4);
  assert.equal(vm.runInContext('S.p2picks[0].name', cCtx), '安娜', 'decider timeout auto-pick must respect mirror pool');
});

test('S2-Rule3: 仅保留常规 BP（新 4 禁 9 选）与决胜局（左侧先选），移除 24进16 仅选与决胜局后选按钮', () => {
  const seq = rules.sequenceFor('ban_pick');
  assert.equal(seq.length, 26);
  // R1 Ban: A1 B1 A1 B1
  assert.deepEqual(seq.slice(0, 4).map(t => `${t.phase}:${t.player}`), ['ban:1', 'ban:2', 'ban:1', 'ban:2']);
  // R1 Pick: A1 B2 A2 B2 A2 B1
  assert.deepEqual(seq.slice(4, 14).map(t => `${t.phase}:${t.player}`), ['pick:1', 'pick:2', 'pick:2', 'pick:1', 'pick:1', 'pick:2', 'pick:2', 'pick:1', 'pick:1', 'pick:2']);
  // R2 Ban: B1 A2 B1
  assert.deepEqual(seq.slice(14, 18).map(t => `${t.phase}:${t.player}`), ['ban:2', 'ban:1', 'ban:1', 'ban:2']);
  // R2 Pick: B1 A2 B2 A2 B1
  assert.deepEqual(seq.slice(18, 26).map(t => `${t.phase}:${t.player}`), ['pick:2', 'pick:1', 'pick:1', 'pick:2', 'pick:2', 'pick:1', 'pick:1', 'pick:2']);

  const dec = rules.sequenceFor('decider_p1first');
  assert.equal(dec.length, 18);
  assert.equal(dec.map(t => t.player).join(''), '111222111222111222');

  const cHtml = read('control.html');
  assert.ok(cHtml.includes('id="btn-mode-bp"'));
  assert.ok(cHtml.includes('id="btn-mode-decider1"'));
  assert.ok(!cHtml.includes('id="btn-mode-pick"'), 'must remove 24进16 仅选角色 button');
  assert.ok(!cHtml.includes('id="btn-mode-decider2"'), 'must remove 决胜局先办后选 button');
});

test('S2-Rule4: 独立抽签应用 draw.html / draw_obs.html 与 draw_16 权限白名单完整可用', () => {
  const drawHtml = read('draw.html');
  const drawObsHtml = read('draw_obs.html');
  assert.ok(drawHtml.includes('data-move-up') && drawHtml.includes('data-move-down') && drawHtml.includes('data-return-slot'));
  assert.ok(drawHtml.includes('ondragstart') && drawHtml.includes('swapOrMoveSlots'));
  assert.ok(drawObsHtml.includes('obs-bracket') && drawObsHtml.includes('obs-spotlight'));

  const ch = 's2_draw16_acl';
  assert.equal(Security.allowed('director', ch + '/draw_16', { group: '16', slots: [] }, { retain: true }, ch), true);
  assert.equal(Security.allowed('obs', ch + '/draw_16', { group: '16', slots: [] }, { retain: true }, ch), false);
  assert.equal(Security.allowed('obs', ch + '/draw_16', { _drawSyncProbe: 'p1' }, { retain: false }, ch), true);
  assert.equal(Security.allowed('director', ch + '/draw_16/event', { type: 'rolling' }, { retain: false }, ch), true);
  assert.equal(Security.allowed('a', ch + '/draw_16/event', { type: 'rolling' }, { retain: false }, ch), false);
});

test('S2-Rule6: BP 页与实况页均满足解说在底部中间、选手比分在顶部中间，保留螃蟹赞助条', () => {
  const oHtml = read('obs.html');
  assert.ok(oHtml.includes('id="bp-casters-bar"'), 'obs.html must include bottom-center casters bar');
  assert.ok(oHtml.includes('crab-icon.webp'), 'obs.html must retain crab sponsor logo');
  assert.ok(oHtml.includes('body.has-bp-casters #sponsor-bar'), 'obs.html must shift sponsor bar neatly when casters enabled');

  const bHtml = read('broadcast.html');
  const footerMatch = bHtml.match(/<footer class="live-footer">[\s\S]*?<\/footer>/);
  assert.ok(footerMatch && footerMatch[0].includes('id="live-casters-bar"'), 'live match casters bar must be inside .live-footer');
  const scorebarMatch = bHtml.match(/<header class="live-scorebar">[\s\S]*?<\/header>/);
  assert.ok(scorebarMatch && !scorebarMatch[0].includes('id="live-casters-bar"'), 'live match top-right header must not crowd casters bar');
});

test('S2-Rule5: 导播台已精简（移除冗余展开项、收敛高级功能、精简侧边栏）并支持手动晋级选手管理', () => {
  const studioHtml = read('studio.html');
  assert.ok(studioHtml.includes('data-console-link="draw.html"'), 'director sidebar must link directly to 16-player draw app');
  assert.ok(!studioHtml.includes('data-console-link="player.html"'), 'director sidebar should omit unused player.html link');
  assert.ok(!studioHtml.includes('data-console-link="stream.html"'), 'director sidebar should omit unused stream.html link');

  const controlsJs = read('broadcast-controls.js');
  assert.ok(!controlsJs.includes('<details open><summary>比分预测嘉宾设置'), 'prediction editor must not be expanded by default');
  assert.ok(controlsJs.includes('id="promo-manual-list"'), 'studio must include manual promotion row editor');
  assert.ok(controlsJs.includes('id="promo-add-row-btn"'), 'studio must include add promotion contestant button');
  assert.ok(controlsJs.includes('id="promo-save-manual-btn"'), 'studio must include manual promotion save button');
  assert.ok(controlsJs.includes('class="stu-legacy-hidden"'), 'legacy duplicate controls must be hidden cleanly');
  assert.ok(read('broadcast.css').includes('.stu-legacy-hidden{display:none!important}'), 'broadcast.css must hide .stu-legacy-hidden');
  assert.ok(read('broadcast-runtime.js').includes('promo-manual-list'), 'broadcast-runtime.js must be rebuilt with streamlined controls');
});

test('S2-Rule7: 转场改快（内置 0.85s / 独立 1.0s）且极简展示旧雨杯与蓝桉互娱', () => {
  const bHtml = read('broadcast.html');
  assert.ok(bHtml.includes('stinger-lockup') && bHtml.includes('旧雨杯') && bHtml.includes('guild-lananhuyu-white.png'));
  assert.ok(!bHtml.includes('WUTHERING WAVES TOURNAMENT'));
  const bJs = read('broadcast.js');
  assert.ok(bJs.includes('reduced?0:360') && bJs.includes('reduced?0:880'));
  const bRt = read('broadcast-runtime.js');
  assert.ok(bRt.includes('reduced?0:360') && bRt.includes('reduced?0:880'));
  const tHtml = read('transition.html');
  assert.ok(tHtml.includes('const TOTAL = 1000;'));
  assert.ok(tHtml.includes('brand-lockup') && tHtml.includes('guild-lananhuyu-white.png'));
  assert.ok(!tHtml.includes('WUTHERING WAVES TOURNAMENT'));
});

test('S2-Rule1c: 回合内公网延迟抖动（1.8s 迟到预览包）不污染时钟偏移且倒计时单调不回跳', () => {
  // 1) player.html: fast turn start at 40s left, then delayed preview packet (1.8s lag spike) must not rewind timer to 42s
  const pHtml = read('player.html');
  const pCode = [...pHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('const SEQ_BAN_PICK'));
  const data = new Map();
  const els = new Map();
  const el = id => {
    if (!els.has(id)) els.set(id, { value: '', textContent: '', innerHTML: '', style: {}, hidden: true, disabled: false, classList: { add(){}, remove(){}, toggle(){} }, dataset: {}, getAttribute(){ return ''; } });
    return els.get(id);
  };
  let handlers = {};
  const client = {
    connected: true,
    on(n, f) { handlers[n] = f; return this; },
    subscribe(t, o, cb) { if (typeof o === 'function') cb = o; cb?.(null); },
    publish(t, raw, o, cb) {
      const parsed = JSON.parse(String(raw));
      if (parsed._bpSyncProbe) setTimeout(() => handlers.message?.(t, Buffer.from(raw), { retain: false }), 0);
      cb?.(null);
    },
    end() { this.connected = false; },
  };
  const ch = 's2_timer_jitter_test';
  const ctx = {
    window: { SYNC_CHANNEL: ch, BP_STATE_KEY: 's2_jitter_key', SYNC_AUTH: { role: 'a' }, ALL_CHARACTERS: [{ name: '安娜' }, { name: '今汐' }], getCharInfo: name => ({ name, img: 'images/test.jpg' }), JiuyuBPRules: rules, BpAuthority, getBPPortrait: () => 'images/test.jpg', addEventListener(){} },
    document: { getElementById: el, querySelectorAll: () => [], addEventListener(){} },
    localStorage: { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) },
    sessionStorage: { getItem: () => null, setItem(){} },
    mqtt: { connect: () => client },
    setTimeout(fn) { fn(); }, clearTimeout(){}, setInterval(){}, clearInterval(){},
    Date, JSON, Math, Number, Array, Buffer, console,
  };
  vm.createContext(ctx);
  vm.runInContext(pCode, ctx);
  handlers.connect();
  ctx.choosePlayer(1);

  const t0 = Date.now();
  const turnStart = t0 - 20000; // 40s left
  const fastState = {
    step: 4, done: false, mode: 'ban_pick', p1bans: [], p2bans: [], p1picks: [], p2picks: [],
    timerStart: turnStart, timerDuration: 60, _sentAt: t0 - 40,
    _authority: { owner: 'dir_stable', term: 1 }, _revision: 2, _bpVersion: 1, epoch: 2,
  };
  handlers.message(ch, Buffer.from(JSON.stringify(fastState)), { retain: false });
  ctx.renderTimer();
  const beforeNum = parseInt(el('ph-timer-num').textContent, 10);
  assert.ok(beforeNum === 40 || beforeNum === 39, `expected ~40s before lag spike, got ${beforeNum}`);

  // Simulate a 1800ms MQTT lag spike on a mid-turn preview message from the same director
  const laggedPreview = {
    ...fastState,
    _revision: 3, epoch: 3,
    _sentAt: Date.now() - 1800,
    preview: { step: 4, player: 2, phase: 'pick', char: { name: '安娜' }, at: Date.now() - 1800 },
  };
  handlers.message(ch, Buffer.from(JSON.stringify(laggedPreview)), { retain: false });
  ctx.renderTimer();
  const afterNum = parseInt(el('ph-timer-num').textContent, 10);
  assert.ok(afterNum <= beforeNum, `lagged mid-turn preview must never rewind timer (${beforeNum}s -> ${afterNum}s)`);
  assert.equal(vm.runInContext('bpClockOffset', ctx), 0, 'single 1.8s lag spike must not poison calibrated bpClockOffset');

  // Next turn resets cleanly to 60s (never 61s/62s)
  const nextTurn = {
    ...laggedPreview,
    step: 5, _revision: 4, _bpVersion: 2, epoch: 4,
    p2picks: [{ name: '安娜' }],
    timerStart: Date.now(), _sentAt: Date.now(),
  };
  delete nextTurn.preview;
  handlers.message(ch, Buffer.from(JSON.stringify(nextTurn)), { retain: false });
  ctx.renderTimer();
  assert.equal(el('ph-timer-num').textContent, '60s', 'next turn must cleanly start at 60s');

  // 2) obs.html: same lag-spike resistance in MQTT clock skew estimator
  const obsHtml = read('obs.html');
  const mqttScript = obsHtml.match(/\/\/ 远程 MQTT 同步与权威裁决保护[\s\S]*?\}\)\(\);/)[0];
  const obsData = new Map(), obsPublished = [], obsHandlers = {};
  const obsWin = { SYNC_CHANNEL: ch, BP_STATE_KEY: 'obs_jitter_test', dispatchEvent(){} };
  const obsCtx = {
    window: obsWin, parent: { postMessage(){} }, location: { origin: 'http://localhost' },
    localStorage: { getItem: k => obsData.get(k) || null, setItem: (k, v) => obsData.set(k, String(v)), removeItem: k => obsData.delete(k) },
    document: { getElementById: () => null, createElement: () => ({ id: '', style: {}, dataset: {}, setAttribute(){} }), body: { appendChild(){} }, addEventListener(){} },
    mqtt: { connect: () => ({ connected: true, on(n, f){ obsHandlers[n] = f; }, subscribe(){}, publish(t, r, o){ obsPublished.push({ t, r, o }); } }) },
    StorageEvent: class { constructor(t, o){ Object.assign(this, o); } },
    console: { log(){}, warn(){} }, JSON, Number, Array, Date, Math,
  };
  vm.createContext(obsCtx);
  vm.runInContext(mqttScript, obsCtx);
  obsHandlers.connect();
  const probe = obsPublished.find(x => { try { return JSON.parse(x.r)._bpSyncProbe; } catch (_) { return false; } });
  obsHandlers.message(ch, Buffer.from(probe.r), { retain: false });
  obsHandlers.message(ch, Buffer.from(JSON.stringify(fastState)), { retain: false });
  assert.equal(obsWin._bpObsClockOffset, 0);
  obsHandlers.message(ch, Buffer.from(JSON.stringify(laggedPreview)), { retain: false });
  assert.equal(obsWin._bpObsClockOffset, 0, 'OBS clock offset must ignore single 1.8s MQTT lag spike');
});

test('S2-Rule8: 赛前候场大屏（P1 同款倒计时 + 16 强双败淘汰对阵树 / 自定义海报）已接入播出模型与导播台', () => {
  const M = require('../broadcast-model.js');
  assert.ok(M.scenes.includes('prematch'), 'BroadcastModel.scenes must include prematch');
  const norm = M.normalize({ scene: 'prematch', prematchData: { title: '旧雨杯 S2', bracket: { r16: ['甲', '乙'], ub2: ['甲'], lb1: ['乙'] } } });
  assert.equal(norm.scene, 'prematch');
  assert.equal(norm.prematchData.format, 'double', 'prematch must default to 16-player double elimination');
  assert.equal(norm.prematchData.bracket.r16.length, 16);
  assert.equal(norm.prematchData.bracket.ub2.length, 8);
  assert.equal(norm.prematchData.bracket.lb1.length, 8);
  assert.equal(norm.prematchData.bracket.lb6.length, 2);
  assert.equal(norm.prematchData.bracket.gf.length, 2);
  assert.equal(norm.prematchData.bracket.ub2[0], '甲');
  assert.equal(norm.prematchData.bracket.lb1[0], '乙');
  assert.equal(norm.prematchData.bracket.champion, '待定冠军');

  const bHtml = read('broadcast.html');
  assert.ok(bHtml.includes('id="prematch-view"') && bHtml.includes('id="pm-countdown"') && bHtml.includes('id="pm-bracket-board"'));
  const ctrl = read('broadcast-controls.js');
  assert.ok(ctrl.includes('data-scene="prematch"') && ctrl.includes('id="pm-import-draw"') && ctrl.includes('id="pm-format-sel"'));
  assert.ok(read('broadcast-runtime.js').includes('DOUBLE ELIMINATION'), 'broadcast-runtime.js must be rebuilt with double-elim renderer');
});

test('S2-Rule9: 纯网页版在线赛事中心 start.html + PWA 清单 + 同源标签页与 OBS iframe 凭证传递', () => {
  const startHtml = read('start.html');
  assert.ok(startHtml.includes('manifest.webmanifest'), 'start.html must link PWA manifest');
  assert.ok(startHtml.includes('crypto.subtle.generateKey'), 'start.html must generate keys client-side');
  assert.ok(startHtml.includes('btn-copy-obs') && startHtml.includes('btn-copy-a') && startHtml.includes('btn-copy-b'));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './start.html');
  assert.equal(manifest.display, 'standalone');
  assert.ok(read('broadcast.js').includes('if(location.hash)url.hash=location.hash;'), 'broadcast.js must forward #auth hash to obs.html iframe');
  assert.ok(read('broadcast-runtime.js').includes('if(location.hash)url.hash=location.hash;'), 'broadcast-runtime.js must include hash forwarding');

  // Verify sync-config.js: director auth persists in localStorage, while opening a player tab via #auth does not clobber director in localStorage
  const cfgSrc = read('sync-config.js');
  assert.equal(cfgSrc.includes('window.SYNC_AUTH ='), false, 'sync-config.js source must remain clean of literal window.SYNC_AUTH =');
  const sharedLocal = new Map();
  const ch = 'jiuyu_web_room_test';
  const dirAuth = { version: 1, role: 'director', readKey: 'A'.repeat(44), publicKeys: { director: { x: '1' } }, privateKey: { d: '2' } };
  const aAuth = { version: 1, role: 'a', readKey: 'A'.repeat(44), publicKeys: { a: { x: '1' } }, privateKey: { d: '3' } };
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');

  // 1) Director opens studio.html?channel=...#auth=<dirAuth>
  const dirSess = new Map();
  const dirWin = { location: { search: '?channel=' + ch, hash: '#auth=' + enc(dirAuth), href: 'https://example.com/studio.html?channel=' + ch } };
  vm.runInNewContext(cfgSrc, { window: dirWin, location: dirWin.location, URL, URLSearchParams, atob, localStorage: { getItem: k => sharedLocal.get(k) || null, setItem: (k, v) => sharedLocal.set(k, String(v)) }, sessionStorage: { getItem: k => dirSess.get(k) || null, setItem: (k, v) => dirSess.set(k, String(v)) } });
  assert.equal(dirWin.SYNC_AUTH.role, 'director');

  // 2) Same browser opens a new tab with player.html?player=1&channel=...#auth=<aAuth> -> gets role 'a' without overwriting localStorage director!
  const aSess = new Map();
  const aWin = { location: { search: '?player=1&channel=' + ch, hash: '#auth=' + enc(aAuth), href: 'https://example.com/player.html?player=1&channel=' + ch } };
  vm.runInNewContext(cfgSrc, { window: aWin, location: aWin.location, URL, URLSearchParams, atob, localStorage: { getItem: k => sharedLocal.get(k) || null, setItem: (k, v) => sharedLocal.set(k, String(v)) }, sessionStorage: { getItem: k => aSess.get(k) || null, setItem: (k, v) => aSess.set(k, String(v)) } });
  assert.equal(aWin.SYNC_AUTH.role, 'a');

  // 3) Director clicks a rel=noopener tab without hash -> recovers director role from localStorage!
  const tab2Sess = new Map();
  const tab2Win = { location: { search: '?channel=' + ch, hash: '', href: 'https://example.com/control.html?channel=' + ch } };
  vm.runInNewContext(cfgSrc, { window: tab2Win, location: tab2Win.location, URL, URLSearchParams, atob, localStorage: { getItem: k => sharedLocal.get(k) || null, setItem: (k, v) => sharedLocal.set(k, String(v)) }, sessionStorage: { getItem: k => tab2Sess.get(k) || null, setItem: (k, v) => tab2Sess.set(k, String(v)) } });
  assert.equal(tab2Win.SYNC_AUTH.role, 'director');
});

test('S2-Rule10: 比赛全流程逐页完整展示螃蟹账号官方赞助（同时保持转场纯净与外链广告槽兼容）', () => {
  const bHtml = read('broadcast.html');
  const sectionIds = [
    'prematch-view',
    'versus-view',
    'warmup-view',
    'predict-view',
    'ready-view',
    'result-view',
    'schedule_today-view',
    'schedule_future-view',
    'promotion-view',
  ];
  for (const id of sectionIds) {
    const startIdx = bHtml.indexOf(`<section id="${id}"`);
    assert.ok(startIdx >= 0, `broadcast.html must contain section #${id}`);
    const endIdx = bHtml.indexOf('\n    </section>', startIdx);
    assert.ok(endIdx > startIdx, `broadcast.html must close top-level section #${id}`);
    const block = bHtml.slice(startIdx, endIdx);
    assert.ok(block.includes('crab-icon.webp'), `#${id} must render crab-icon.webp`);
    assert.ok(block.includes('螃蟹账号'), `#${id} must render 螃蟹账号 brand text`);
  }
  // Transition cover remains clean per S2-Rule7
  const cover = bHtml.match(/<div id="scene-cover"[\s\S]*?<\/div>\s*<\/div>/);
  assert.ok(cover && !cover[0].includes('螃蟹账号'), 'scene-cover transition must remain clean 旧雨杯 | 蓝桉互娱');

  // Standalone & broadcast/draw/player pages keep sponsor branding
  for (const rel of ['obs.html', 'draw_obs.html', 'draw.html', 'player.html']) {
    const html = read(rel);
    assert.ok(html.includes('crab-icon.webp') && html.includes('螃蟹账号'), `${rel} must include 螃蟹账号 sponsor branding`);
  }
  // Director console & player stream pages remain ad-free per client request
  for (const rel of ['studio.html', 'control.html', 'stream.html']) {
    const html = read(rel);
    assert.ok(!html.includes('crab-icon.webp') && !html.includes('螃蟹账号'), `${rel} must not contain 螃蟹账号 ads`);
  }
  assert.ok(!read('stream.html').includes('fonts.googleapis.com'), 'stream.html must not block on Google Fonts');

  // Predict default Crab guest includes official crab avatar
  const M = require('../broadcast-model.js');
  const norm = M.normalize({});
  const crabGuest = norm.predictions.find(p => p.name.includes('螃蟹'));
  assert.ok(crabGuest && crabGuest.avatar.includes('crab-icon.webp'), 'default 螃蟹 prediction guest must carry crab-icon.webp avatar');

  // Standalone Draw Go server serves sponsor logos offline
  const goSrc = read('packaging/jiuyu-draw-standalone/main.go');
  assert.ok(goSrc.includes('/images/crab-icon.webp') && goSrc.includes('/guide.png'), 'standalone draw Go server must embed sponsor & guild logos');
});

test('S2-Rule11: 12/22 全部 7 项客户端与 BP/抽签/赛程/直播链接/画质/露希尔修复回归验证', () => {
  // 1. 选手端 BP 禁角色：无叉号、不发黑、放大到 52×52
  const pHtml = read('player.html');
  assert.ok(!pHtml.includes("content: '✕'"), 'player.html must remove X overlay on banned avatars');
  assert.ok(pHtml.includes('width: 52px; height: 52px;'), 'player.html banned avatar must be enlarged to 52x52');
  assert.ok(!pHtml.includes('opacity: 0.22;'), 'player.html disabled cards must not be overly dark (0.22)');

  // 2. 直播间 BP 禁角色：去掉斜线并改成 72×72 正方形，obs-raincourt.css 同步
  const oHtml = read('obs.html');
  const rCss = read('obs-raincourt.css');
  assert.ok(oHtml.includes('width:72px!important;flex:0 0 72px!important;height:72px!important'), 'obs.html ban slot must be 72x72 square');
  assert.ok(!oHtml.includes('<div class="es-ban-slash"></div>'), 'obs.html renderBanCards must not emit slash element');
  assert.ok(oHtml.includes('.es-ban-slash{display:none!important}'), 'obs.html must hide ban slash');
  assert.ok(rCss.includes('width:72px!important;flex:0 0 72px!important;height:72px!important'), 'obs-raincourt.css must stay synced with obs.html');
  assert.ok(read('broadcast.css').includes('#bp-character-reveal[data-kind^="ban"] .reveal-ban-slash{display:none!important}'), 'broadcast.css reveal ban slash must be hidden');

  // 3. 未来赛程可视化编辑区 + note 字段 + 悬浮栏联动
  const ctrlJs = read('broadcast-controls.js');
  const bJs = read('broadcast.js');
  assert.ok(ctrlJs.includes('id="stu-schedule-fold"') && ctrlJs.includes('data-sched-tab="future"'), 'studio must expose dedicated visual future schedule editor');
  assert.ok(bJs.includes('sched-future-note') && bJs.includes("it.bo?' · '+it.bo:''"), 'broadcast.js future schedule must render bo and note');
  const M = require('../broadcast-model.js');
  const sn = M.normalize({ scheduleData: { todayMatches: [], futureMatches: [{ time: '12月25日 20:00', round: '半决赛', p1: '甲', p2: '乙', caster: '解说A', bo: 'BO5', note: '淘汰赛' }] } });
  assert.equal(sn.scheduleData.todayMatches.length, 0, 'explicit empty todayMatches must stay empty');
  assert.equal(sn.scheduleData.futureMatches[0].note, '淘汰赛');

  // 4. 抽签默认自由填写（不再默认灌死固定名单），保留同组回避与同步大屏
  const dHtml = read('draw.html');
  assert.ok(dHtml.includes('id="roster-form-grid"') && dHtml.includes('return makeEmptyState();'), 'draw.html must default to free-editable empty slots');
  assert.ok(dHtml.includes('id="avoid-same-group"') && dHtml.includes('solveAvoidancePlacement'), 'draw.html must support deadlock-free same-group avoidance');
  assert.ok(dHtml.includes('id="btn-sync-prematch"'), 'draw.html must support one-click sync to prematch');
  assert.ok(!ctrlJs.includes("localStorage.getItem('jiuyu_draw16_state_v1')"), 'broadcast-controls.js must not rely exclusively on broken draw key');

  // 5. 切比赛实况不自动跳直播间 + 链接可清除 + 链接可直达 + 原画内嵌 + 真 1080p 采集
  assert.ok(!ctrlJs.includes('id="quick-auto-open" checked'), 'quick-auto-open must NOT be checked by default');
  assert.ok(ctrlJs.includes('data-plat-clear=') && ctrlJs.includes('data-plat-open=') && ctrlJs.includes('clearLinkState('), 'studio must support explicit open and clear link controls');
  assert.ok(read('stream-signaling.js').includes("degradationPreference='maintain-resolution'"), 'stream-signaling.js must preserve resolution and configure bitrate');
  assert.ok(read('stream.html').includes('bitrate:8000000') && read('stream.html').includes("contentHint='detail'"), 'stream.html must configure 8Mbps 1080p detail stream');

  // 6. 露希尔已移除
  assert.ok(!read('characters-data.js').includes('露希尔') && !read('character-media.js').includes('lucielle'), '露希尔 must be removed from roster and media registry');
});
