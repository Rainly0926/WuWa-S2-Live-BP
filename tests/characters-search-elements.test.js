const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadCharacters() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'characters-data.js'), 'utf8'), ctx);
  return ctx.window;
}

// 全部 62 名角色的官方属性 (el)、版本世代 (gen) 与星级 (star) 真值表
const FULL_ROSTER_EXPECTATIONS = {
  // 1.x (gen: 1) — 26人
  jy:      { name: '忌炎',        el: 'Aero',    gen: 1, star: 5 },
  jx:      { name: '今汐',        el: 'Spectro', gen: 1, star: 5 },
  xly:     { name: '相里要',      el: 'Electro', gen: 1, star: 5 },
  c:       { name: '椿',          el: 'Havoc',   gen: 1, star: 5 },
  kkl:     { name: '卡卡罗',      el: 'Electro', gen: 1, star: 5 },
  ly:      { name: '凌阳',        el: 'Glacio',  gen: 1, star: 5 },
  ak:      { name: '安可',        el: 'Fusion',  gen: 1, star: 5 },
  manys:   { name: '漂泊者·衍射', el: 'Spectro', gen: 1, star: 5 },
  manym:   { name: '漂泊者·湮灭', el: 'Havoc',   gen: 1, star: 5 },
  ys:      { name: '吟霖',        el: 'Electro', gen: 1, star: 5 },
  cl:      { name: '长离',        el: 'Fusion',  gen: 1, star: 5 },
  zz:      { name: '折枝',        el: 'Glacio',  gen: 1, star: 5 },
  jx1:     { name: '鉴心',        el: 'Aero',    gen: 1, star: 5 },
  sar:     { name: '守岸人',      el: 'Spectro', gen: 1, star: 5 },
  wln:     { name: '维里奈',      el: 'Spectro', gen: 1, star: 5 },
  mtf:     { name: '莫特斐',      el: 'Fusion',  gen: 1, star: 4 },
  sh:      { name: '散华',        el: 'Glacio',  gen: 1, star: 4 },
  yy:      { name: '秧秧',        el: 'Aero',    gen: 1, star: 4 },
  bz:      { name: '白芷',        el: 'Glacio',  gen: 1, star: 4 },
  cx:      { name: '炽霞',        el: 'Fusion',  gen: 1, star: 4 },
  dj:      { name: '丹瑾',        el: 'Havoc',   gen: 1, star: 4 },
  qs:      { name: '秋水',        el: 'Aero',    gen: 1, star: 4 },
  yw:      { name: '渊武',        el: 'Electro', gen: 1, star: 4 },
  tq:      { name: '桃祈',        el: 'Havoc',   gen: 1, star: 4 },
  dd:      { name: '灯灯',        el: 'Electro', gen: 1, star: 4 },
  yh:      { name: '釉瑚',        el: 'Glacio',  gen: 1, star: 4 },

  // 2.x (gen: 2) — 17人
  klt:     { name: '珂莱塔',      el: 'Glacio',  gen: 2, star: 5 },
  lkk:     { name: '洛可可',      el: 'Havoc',   gen: 2, star: 5 },
  fb:      { name: '菲比',        el: 'Spectro', gen: 2, star: 5 },
  blt:     { name: '布兰特',      el: 'Fusion',  gen: 2, star: 5 },
  ll:      { name: '坎特蕾拉',    el: 'Havoc',   gen: 2, star: 5 },
  mandd:   { name: '漂泊者·气动', el: 'Aero',    gen: 2, star: 5 },
  zn:      { name: '赞妮',        el: 'Spectro', gen: 2, star: 5 },
  xk:      { name: '夏空',        el: 'Aero',    gen: 2, star: 5 },
  kt:      { name: '卡提希娅',    el: 'Aero',    gen: 2, star: 5 },
  lp:      { name: '露帕',        el: 'Fusion',  gen: 2, star: 5 },
  fll:     { name: '弗洛洛',      el: 'Havoc',   gen: 2, star: 5 },
  ag:      { name: '奥古斯塔',    el: 'Electro', gen: 2, star: 5 },
  yn:      { name: '尤诺',        el: 'Aero',    gen: 2, star: 5 },
  jb:      { name: '嘉贝莉娜',    el: 'Fusion',  gen: 2, star: 5 },
  cy:      { name: '仇远',        el: 'Aero',    gen: 2, star: 5 },
  qx:      { name: '千咲',        el: 'Havoc',   gen: 2, star: 5 },
  bl:      { name: '卜灵',        el: 'Electro', gen: 2, star: 4 },

  // 3.x (gen: 3) — 18人
  ln:      { name: '琳奈',        el: 'Spectro', gen: 3, star: 5 },
  mn:      { name: '莫宁',        el: 'Fusion',  gen: 3, star: 5 },
  lh:      { name: '陆·赫斯',     el: 'Spectro', gen: 3, star: 5 },
  am:      { name: '爱弥斯',      el: 'Fusion',  gen: 3, star: 5 },
  SG:      { name: '西格莉卡',    el: 'Aero',    gen: 3, star: 5 },
  lsl:     { name: '洛瑟菈',      el: 'Glacio',  gen: 3, star: 5 },
  fx:      { name: '绯雪',        el: 'Glacio',  gen: 3, star: 5 },
  dly:     { name: '达妮娅',      el: 'Fusion',  gen: 3, star: 5 },
  lucy:    { name: '露西',        el: 'Spectro', gen: 3, star: 5 },
  lbk:     { name: '丽贝卡',      el: 'Electro', gen: 3, star: 5 },
  xl:      { name: '秧秧·玄翎',   el: 'Havoc',   gen: 3, star: 5 },
  qingx:   { name: '清宵',        el: 'Aero',    gen: 3, star: 5 },
  jingran: { name: '景燃',        el: 'Fusion',  gen: 3, star: 5 },
  xyh:     { name: '心',          el: 'Electro', gen: 3, star: 5 },
  suoming: { name: '锁暝',        el: 'Electro', gen: 3, star: 5 },
  ss:      { name: '穗穗',        el: 'Glacio',  gen: 3, star: 5 },
  lily:    { name: '莉莉',        el: 'Spectro', gen: 3, star: 5 },
  mandl:   { name: '漂泊者·导电', el: 'Electro', gen: 3, star: 5 },

  // 4.x (gen: 4) — 1人
  anna:    { name: '安娜',        el: 'Fusion',  gen: 4, star: 5 },
};

test('全部 62 名角色的属性(el)、世代(gen)、星级(star)与资源文件均准确无误', () => {
  const w = loadCharacters();
  const chars = w.ALL_CHARACTERS;
  assert.equal(chars.length, 62);
  assert.equal(Object.keys(FULL_ROSTER_EXPECTATIONS).length, 62);
  assert.equal(chars.some(c => c.name === '露希尔' || c.id === 'lucielle'), false);

  for (const [id, exp] of Object.entries(FULL_ROSTER_EXPECTATIONS)) {
    const c = w.CHAR_BY_ID[id];
    assert.ok(c, `缺少角色 ${id} (${exp.name})`);
    assert.equal(c.name, exp.name, `${id} 名称不匹配`);
    assert.equal(c.el, exp.el, `${c.name}(${id}) 属性应为 ${exp.el}，实际为 ${c.el}`);
    assert.equal(c.gen, exp.gen, `${c.name}(${id}) 世代应为 ${exp.gen}，实际为 ${c.gen}`);
    assert.equal(c.star, exp.star, `${c.name}(${id}) 星级应为 ${exp.star}，实际为 ${c.star}`);
    assert.ok(fs.existsSync(path.join(root, 'images', 'bp-portraits', `${id}.webp`)), `${c.name} 缺少 bp-portrait`);
    assert.ok(fs.existsSync(path.join(root, 'images', 'pk-headshots', `${id}.webp`)), `${c.name} 缺少 pk-headshot`);
  }
});

test('matchCharSearch 支持高频别名、同音错字、俗称与中文属性名搜索', () => {
  const w = loadCharacters();
  const cases = [
    ['yn', '尤诺'],
    ['yn', '优诺'],
    ['yn', 'Iuno'],
    ['dly', '达妮娅'],
    ['dly', '达尼亚'],
    ['dly', '达妮亚'],
    ['dly', '达尼娅'],
    ['dly', 'Denia'],
    ['xyh', '心月狐'],
    ['manys', '光主'],
    ['manym', '暗主'],
    ['mandd', '风主'],
    ['mandl', '雷主'],
    ['xl', '秧秧sp'],
    ['lbk', '蕾贝卡'],
    ['lsl', '洛瑟拉'],
    ['lsl', '露瑟菈'],
    ['fx', '飞雪'],
    ['qingx', '清霄'],
    ['suoming', '锁冥'],
    ['ss', '岁岁'],
    ['lily', '丽丽'],
    ['lh', '陆赫斯'],
    ['mandd', '漂泊者气动'],
    ['klt', '科莱塔'],
    ['klt', '二小姐'],
    ['kt', '卡提'],
    ['blt', '船长'],
    ['yn', '气动'],
    ['dly', '热熔'],
  ];
  for (const [id, query] of cases) {
    assert.equal(w.matchCharSearch(w.CHAR_BY_ID[id], query), true, `搜 "${query}" 应命中 ${id}`);
  }
  assert.equal(w.matchCharSearch(w.CHAR_BY_ID.yn, '热熔'), false);
  assert.equal(w.matchCharSearch(w.CHAR_BY_ID.dly, '冷凝'), false);
});

test('player.html、control.html、index.html 具备全局别名搜索、切换标签自动清空搜索、空态提示与属性标签', () => {
  for (const fn of ['player.html', 'control.html']) {
    const html = fs.readFileSync(path.join(root, fn), 'utf8');
    assert.ok(html.includes('window.matchCharSearch'), `${fn} 应使用 window.matchCharSearch`);
    assert.ok(html.includes('if(search) return true;'), `${fn} 搜索时应忽略当前属性/世代标签全局检索`);
    assert.ok(html.includes('if(inp && inp.value) inp.value = \'\';'), `${fn} 切换筛选标签时应自动清空搜索框`);
    assert.ok(html.includes('clearCharSearch()'), `${fn} 搜索无结果时应提供清空搜索按钮`);
    assert.ok(html.includes('window.WUWA_ELEMENTS?.[c.el]'), `${fn} 选角卡片应展示属性角标`);
  }
  const idxHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(idxHtml.includes('window.matchCharSearch'), 'index.html 应使用 window.matchCharSearch');
  assert.ok(idxHtml.includes('if(inp && inp.value) inp.value = \'\';'), 'index.html 切换筛选标签应清空搜索框');
});
