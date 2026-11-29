const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const modelPath = path.join(__dirname, '../broadcast-model.js');

test('播出模型已实现', () => assert.ok(fs.existsSync(modelPath), '缺少三屏播出模型'));
if (fs.existsSync(modelPath)) {
  const M = require(modelPath);
  test('默认 BP；允许 VS 和准备，拒绝无效场景', () => {
    assert.equal(M.normalize({}).scene, 'bp');
    for (const scene of ['bp', 'versus', 'warmup', 'predict', 'ready', 'result', 'schedule_today', 'schedule_future', 'promotion']) assert.equal(M.normalize({scene}).scene, scene);
    assert.equal(M.normalize({scene:'javascript:bad'}).scene, 'bp');
  });
  test('解说头像圈、多平台直播切换、赛程与晋级归一化保持幂等并支持同步合并', () => {
    const sample = M.normalize({
      scene: 'schedule_today',
      casters: [
        { enabled: true, name: 'HHH', handle: '抖音：hhh01', avatar: './aw.jpg' },
        { enabled: true, name: '好地方', handle: '抖音：hdf', avatar: 'javascript:bad' }
      ],
      platformUrls1: { douyin: 'https://live.douyin.com/111', kuaishou: 'https://live.kuaishou.com/222', bilibili: 'javascript:bad' },
      activePlatform: '1:kuaishou',
      matchScore1: 2,
      matchScore2: 1,
      resultWinner: 1,
      scheduleData: {
        todayMatches: [{ time: '19:30', round: '第1场', p1: '粉白', p2: '绯雪', caster: 'HHH 好地方', bo: 'BO3' }],
        futureMatches: [{ time: '明日 20:00', round: '第2场', p1: '甲', p2: '乙', caster: '傲格', bo: 'BO5' }]
      },
      promotionData: { stageTitle: '八强晋级', slots: [{ group: '1组', player: '粉白', scoreText: '2:1', status: '已晋级', avatar: './aw.jpg' }] }
    });
    assert.deepEqual(M.normalize(sample), sample);
    assert.equal(sample.casters.length, 3);
    assert.equal(sample.casters[0].avatar, './aw.jpg');
    assert.equal(sample.casters[1].avatar, '');
    assert.equal(sample.platformUrls1.kuaishou, 'https://live.kuaishou.com/222');
    assert.equal(sample.platformUrls1.bilibili, '');
    assert.equal(sample.activePlatform, '1:kuaishou');
    assert.equal(sample.matchScore1, 2);
    assert.equal(sample.scheduleData.todayMatches[0].caster, 'HHH 好地方');
    const a = M.sync.decode(M.normalize({}));
    const b = M.sync.edit(a, { scene: 'promotion', activePlatform: '2:douyin', casters: sample.casters, matchScore2: 3 }, 'dir1', 1000);
    const merged = M.sync.merge(a, b);
    assert.equal(merged.state.scene, 'promotion');
    assert.equal(merged.state.activePlatform, '2:douyin');
    assert.equal(merged.state.matchScore2, 3);
    assert.equal(merged.state.casters[0].name, 'HHH');
  });
  test('切屏保留头像、设置、音量与修订号', () => {
    const first = M.normalize({p1avatar:'./aw.jpg', volume:0.25, revision:12});
    const next = M.update(first, {scene:'versus'}, 30);
    assert.equal(next.p1avatar, './aw.jpg');
    assert.equal(next.scene, 'versus');
    assert.equal(next.volume, 0.25);
    assert.equal(next.revision, 30);
  });
  test('拒绝脚本、SVG、外部 HTTP、过大头像；保留本地路径与压缩图片', () => {
    for(const src of ['javascript:alert(1)', 'data:image/svg+xml,xxx', 'http://example.com/a.jpg', '//evil.com/x', 'data:image/jpeg;base64,'+'a'.repeat(80000)]) assert.equal(M.safeAvatar(src), '');
    for(const src of ['./aw.jpg','images/a.jpg', 'https://example.com/a.png','data:image/jpeg;base64,YQ==']) assert.equal(M.safeAvatar(src), src);
  });
  test('空值和恶意数据不会破坏默认值；音量受限', () => {
    for(const src of [null, [], 'bad']) assert.equal(M.normalize(src).scene, 'bp');
    assert.equal(M.normalize({volume:99}).volume, 0.7);
    assert.equal(M.normalize({volume:-1}).volume, 0);
    assert.equal(M.normalize({volume:'bad'}).volume, 0.3);
    assert.equal(M.normalize({revision:NaN}).revision, 0);
  });
}

test('归一化保持幂等，切换场景不应改变来源配置触发投屏重启',()=>{
 const M=require(modelPath);
 const initial=M.normalize({});
 assert.deepEqual(M.normalize(initial),initial);
 const next=M.update(initial,{scene:'ready'},123);
 assert.deepEqual(next.source1,initial.source1);assert.deepEqual(next.source2,initial.source2);
});

test('broadcast.js 与 broadcast-runtime.js 均包含 jiuyu-bp-conflict 争议状态响应与 stage 告警', () => {
  const broadcastSrc = fs.readFileSync(path.join(__dirname, '../broadcast.js'), 'utf8');
  const runtimeSrc = fs.readFileSync(path.join(__dirname, '../broadcast-runtime.js'), 'utf8');
  for (const [name, src] of [['broadcast.js', broadcastSrc], ['broadcast-runtime.js', runtimeSrc]]) {
    assert.ok(src.includes('jiuyu-bp-conflict'), `${name} 必须包含 jiuyu-bp-conflict 处理`);
    assert.ok(src.includes('bp-stage-conflict-alert'), `${name} 必须创建并控制 bp-stage-conflict-alert`);
    assert.ok(src.includes('reveal.stop()'), `${name} 争议激活时必须立即停止角色出场动效与台词`);
  }
});

test('实况两侧9人阵容栏不按每3人亮起主体背景，且 matchScoreTouched 可同步覆盖 0:0', () => {
  const M = require(modelPath);
  const broadcastSrc = fs.readFileSync(path.join(__dirname, '../broadcast.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '../broadcast.css'), 'utf8');
  assert.ok(!broadcastSrc.includes("querySelectorAll('#roster-'"), 'broadcast.js 不应按每3人高亮阵容栏');
  assert.ok(!cssSrc.includes('.roster-item.is-current'), 'broadcast.css 不应高亮前3个阵容项');
  const a = M.sync.decode(M.normalize({}));
  const b = M.sync.edit(a, { matchScore1: 0, matchScore2: 0, matchScoreTouched: true }, 'dir1', 2000);
  const merged = M.sync.merge(a, b);
  assert.equal(merged.state.matchScoreTouched, true);
});
