const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shouldContain, TO_CONTAIN, TO_COVER } = require('../broadcast-fit.js');

// 舞台上两种画面面板：实况页中间面板 1430×834，热身页单路面板 914×514
const PANELS = { 实况: [1430, 834], 热身: [914, 514] };

test('16:9、16:10、2:1 等接近面板比例的来源铺满，不留黑边', () => {
  for (const [name, [bw, bh]] of Object.entries(PANELS)) {
    for (const [vw, vh] of [[1920, 1080], [1280, 720], [960, 540], [1920, 1200], [2000, 1000]]) {
      assert.equal(shouldContain(vw, vh, bw, bh, false), false, `${name} ${vw}x${vh} 应铺满`);
    }
  }
});

test('竖屏、4:3、超宽屏来源改为完整显示（垫模糊底），避免裁掉大半画面', () => {
  for (const [name, [bw, bh]] of Object.entries(PANELS)) {
    for (const [vw, vh] of [[720, 1280], [1080, 1920], [1440, 1080], [1680, 720], [2560, 1080]]) {
      assert.equal(shouldContain(vw, vh, bw, bh, false), true, `${name} ${vw}x${vh} 应完整显示`);
    }
  }
});

test('临界比例有迟滞：已是完整显示时需要明显接近面板比例才回到铺满', () => {
  const [bw, bh] = PANELS.热身;                       // 面板比例 1.779
  const vw = 1000, vhIn = Math.round(vw / (bw / bh) * 1.15);   // 来源比面板窄 15%：处于两个阈值之间
  assert.ok(1.15 > TO_COVER && 1.15 < TO_CONTAIN);
  assert.equal(shouldContain(vw, vhIn, bw, bh, false), false, '原本铺满则继续铺满');
  assert.equal(shouldContain(vw, vhIn, bw, bh, true), true, '原本完整显示则保持完整显示');
});

test('尺寸未知或面板被隐藏（宽高为 0）时保持原状态，不抖动', () => {
  assert.equal(shouldContain(0, 0, 914, 514, true), true);
  assert.equal(shouldContain(1280, 720, 0, 0, false), false);
});
