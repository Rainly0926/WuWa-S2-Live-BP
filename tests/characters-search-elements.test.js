'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '..');

test('尤诺在气动(Aero)、达妮娅在热熔(Fusion)，且全角色库维持 62 人无露希尔', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(REPO, 'characters-data.js'), 'utf8'), ctx);
  const chars = ctx.window.ALL_CHARACTERS;
  assert.equal(chars.length, 62);
  assert.equal(chars.some(c => c.name === '露希尔' || c.id === 'lucielle'), false);

  const iuno = ctx.window.CHAR_BY_ID.yn;
  assert.ok(iuno);
  assert.equal(iuno.name, '尤诺');
  assert.equal(iuno.el, 'Aero', '尤诺必须是气动(Aero)');

  const denia = ctx.window.CHAR_BY_ID.dly;
  assert.ok(denia);
  assert.equal(denia.name, '达妮娅');
  assert.equal(denia.el, 'Fusion', '达妮娅必须是热熔(Fusion)');

  // 常见别称/错别字/缩写/去间隔号搜索都能准确命中
  const match = ctx.window.matchCharSearch;
  assert.equal(match(iuno, '尤诺'), true);
  assert.equal(match(iuno, '优诺'), true);
  assert.equal(match(iuno, 'yn'), true);
  assert.equal(match(iuno, 'Iuno'), true);
  assert.equal(match(iuno, 'younuo'), true);
  assert.equal(match(denia, '达尼亚'), true);
  assert.equal(match(ctx.window.CHAR_BY_ID.lh, '陆赫斯'), true);
  assert.equal(match(ctx.window.CHAR_BY_ID.mandd, '漂泊者气动'), true);
  assert.equal(match(iuno, '今汐'), false);
});

test('player.html 与 control.html 均接入 matchCharSearch 且输入关键词时跨属性全局检索', () => {
  for (const file of ['player.html', 'control.html']) {
    const src = fs.readFileSync(path.join(REPO, file), 'utf8');
    assert.ok(src.includes('window.matchCharSearch'), `${file} must use window.matchCharSearch`);
    assert.match(src, /if\(!matchSearch\) return false;\s*if\(search\) return true;/, `${file} must search globally across tabs when search input is non-empty`);
  }
});
