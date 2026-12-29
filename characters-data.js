// ══════════════════════════════════════════════════════════════
//  鸣潮 · 旧雨杯赛事 全角色数据库 (Unified Characters Database)
// ══════════════════════════════════════════════════════════════

window.WUWA_ELEMENTS = {
  Fusion:  { name: '热熔', color: '#ff5722', glow: 'rgba(255,87,34,0.6)', gradient: 'linear-gradient(135deg, #ff5722, #ff9800)' },
  Glacio:  { name: '冷凝', color: '#00e5ff', glow: 'rgba(0,229,255,0.6)', gradient: 'linear-gradient(135deg, #00e5ff, #2979ff)' },
  Electro: { name: '导电', color: '#b388ff', glow: 'rgba(179,136,255,0.6)', gradient: 'linear-gradient(135deg, #b388ff, #7c4dff)' },
  Aero:    { name: '气动', color: '#69f0ae', glow: 'rgba(105,240,174,0.6)', gradient: 'linear-gradient(135deg, #69f0ae, #00bfa5)' },
  Spectro: { name: '衍射', color: '#ffd700', glow: 'rgba(255,215,0,0.6)', gradient: 'linear-gradient(135deg, #ffe082, #ffb300)' },
  Havoc:   { name: '湮灭', color: '#e040fb', glow: 'rgba(224,64,251,0.6)', gradient: 'linear-gradient(135deg, #ea80fc, #aa00ff)' }
};

window.ALL_CHARACTERS = [
  // ── 主 C (一代) ──
  { id: 'jy',      name: '忌炎',         en: 'Jiyan',         el: 'Aero',    role: 'mainDPS', gen: 1, star: 5, img: './images/jy.jpg',     facePos: 'center 20%' },
  { id: 'jx',      name: '今汐',         en: 'Jinhsi',        el: 'Spectro', role: 'mainDPS', gen: 1, star: 5, img: './images/jx.jpg',     facePos: 'center 22%' },
  { id: 'xly',     name: '相里要',       en: 'Xiangli Yao',   el: 'Electro', role: 'mainDPS', gen: 1, star: 5, img: './images/xly.jpg',    facePos: 'center 22%' },
  { id: 'c',       name: '椿',           en: 'Camellya',      el: 'Havoc',   role: 'mainDPS', gen: 1, star: 5, img: './images/c.jpg',      facePos: 'center 22%' },
  { id: 'kkl',     name: '卡卡罗',       en: 'Calcharo',      el: 'Electro', role: 'mainDPS', gen: 1, star: 5, img: './images/kkl.jpg',    facePos: 'center 20%' },
  { id: 'ly',      name: '凌阳',         en: 'Lingyang',      el: 'Glacio',  role: 'mainDPS', gen: 1, star: 5, img: './images/ly.jpg',     facePos: 'center 22%' },
  { id: 'ak',      name: '安可',         en: 'Encore',        el: 'Fusion',  role: 'mainDPS', gen: 1, star: 5, img: './images/ak.jpg',     facePos: 'center 32%' },
  { id: 'manys',   name: '漂泊者·衍射',  en: 'Rover·Spectro', el: 'Spectro', role: 'mainDPS', gen: 1, star: 5, img: './images/manys.jpg',  facePos: 'center 22%' },
  { id: 'manym',   name: '漂泊者·湮灭',  en: 'Rover·Havoc',   el: 'Havoc',   role: 'mainDPS', gen: 1, star: 5, img: './images/manym.jpg',  facePos: 'center 22%' },
  { id: 'mandd',   name: '漂泊者·气动',  en: 'Rover·Aero',    el: 'Aero',    role: 'mainDPS', gen: 2, star: 5, img: './images/mandd.jpg',  facePos: 'center 22%' },
  { id: 'mandl',   name: '漂泊者·导电',  en: 'Rover·Electro', el: 'Electro', role: 'mainDPS', gen: 3, star: 5, img: './images/mandl.jpg',  facePos: 'center 22%' },

  // ── 主 C (二代) ──
  { id: 'klt',     name: '珂莱塔',       en: 'Carlotta',      el: 'Glacio',  role: 'mainDPS', gen: 2, star: 5, img: './images/klt.jpg',    facePos: 'center 22%' },
  { id: 'jb',      name: '嘉贝莉娜',     en: 'Galbrena',      el: 'Fusion',  role: 'mainDPS', gen: 2, star: 5, img: './images/jb.jpg',     facePos: 'center 24%' },
  { id: 'ag',      name: '奥古斯塔',     en: 'Augusta',       el: 'Electro', role: 'mainDPS', gen: 2, star: 5, img: './images/ag.jpg',     facePos: 'center 24%' },
  { id: 'fll',     name: '弗洛洛',       en: 'Phrolova',      el: 'Havoc',   role: 'mainDPS', gen: 2, star: 5, img: './images/fll.jpg',    facePos: 'center 22%' },
  { id: 'kt',      name: '卡提希娅',     en: 'Cartethyia',    el: 'Aero',    role: 'mainDPS', gen: 2, star: 5, img: './images/kt.jpg',     facePos: 'center 24%' },
  { id: 'zn',      name: '赞妮',         en: 'Zani',          el: 'Spectro', role: 'mainDPS', gen: 2, star: 5, img: './images/zn.jpg',     facePos: 'center 22%' },
  { id: 'blt',     name: '布兰特',       en: 'Brant',         el: 'Fusion',  role: 'mainDPS', gen: 2, star: 5, img: './images/blt.jpg',    facePos: 'center 24%' },

  // ── 主 C (三代) ──
  { id: 'lh',      name: '陆·赫斯',      en: 'Luuk Herssen',  el: 'Spectro', role: 'mainDPS', gen: 3, star: 5, img: './images/lh.jpg',     facePos: 'center 22%' },
  { id: 'am',      name: '爱弥斯',       en: 'Aemeath',       el: 'Fusion',  role: 'mainDPS', gen: 3, star: 5, img: './images/am.jpg',     facePos: 'center 24%' },
  { id: 'SG',      name: '西格莉卡',     en: 'Sigrika',       el: 'Aero',    role: 'mainDPS', gen: 3, star: 5, img: './images/SG.jpg',     facePos: 'center 24%' },
  { id: 'fx',      name: '绯雪',         en: 'Hiyuki',        el: 'Glacio',  role: 'mainDPS', gen: 3, star: 5, img: './images/fx.jpg',     facePos: 'center 20%' },
  { id: 'lucy',    name: '露西',         en: 'Lucy',          el: 'Spectro', role: 'mainDPS', gen: 3, star: 5, img: './images/lucy.jpg',   facePos: 'center 18%' },
  { id: 'xl',      name: '秧秧·玄翎',    en: 'Xuanling',      el: 'Havoc',   role: 'mainDPS', gen: 3, star: 5, img: './images/xl.jpg',     facePos: 'center 18%' },
  { id: 'qingx',   name: '清宵',         en: 'Qingxiao',      el: 'Aero',    role: 'mainDPS', gen: 3, star: 5, img: './images/qingx.jpg',  facePos: 'center 20%' },
  { id: 'jingran', name: '景燃',         en: 'Jingran',       el: 'Fusion',  role: 'mainDPS', gen: 3, star: 5, img: './images/jingran.jpg',facePos: 'center 20%' },
  { id: 'xyh',     name: '心',           en: 'Hsin',          el: 'Electro', role: 'mainDPS', gen: 3, star: 5, img: './images/xyh.jpg',    facePos: 'center 20%' },

  // ── 副 C (5星 & 4星) ──
  { id: 'ys',      name: '吟霖',         en: 'Yinlin',        el: 'Electro', role: 'subDPS',  gen: 1, star: 5, img: './images/ys.jpg',     facePos: 'center 22%' },
  { id: 'cl',      name: '长离',         en: 'Changli',       el: 'Fusion',  role: 'subDPS',  gen: 1, star: 5, img: './images/cl.jpg',     facePos: 'center 22%' },
  { id: 'zz',      name: '折枝',         en: 'Zhezhi',        el: 'Glacio',  role: 'subDPS',  gen: 1, star: 5, img: './images/zz.jpg',     facePos: 'center 22%' },
  { id: 'lkk',     name: '洛可可',       en: 'Roccia',        el: 'Havoc',   role: 'subDPS',  gen: 2, star: 5, img: './images/lkk.jpg',    facePos: 'center 22%' },
  { id: 'jx1',     name: '鉴心',         en: 'Jianxin',       el: 'Aero',    role: 'subDPS',  gen: 1, star: 5, img: './images/jx1.jpg',    facePos: 'center 22%' },
  { id: 'll',      name: '坎特蕾拉',     en: 'Cantarella',    el: 'Havoc',   role: 'subDPS',  gen: 2, star: 5, img: './images/ll.jpg',     facePos: 'center 22%' },
  { id: 'yn',      name: '尤诺',         en: 'Iuno',          el: 'Aero',    role: 'subDPS',  gen: 2, star: 5, img: './images/yn.jpg',     facePos: 'center 22%' },
  { id: 'ln',      name: '琳奈',         en: 'Lynae',         el: 'Spectro', role: 'subDPS',  gen: 3, star: 5, img: './images/ln.jpg',     facePos: 'center 22%' },
  { id: 'cy',      name: '仇远',         en: 'Qiuyuan',       el: 'Aero',    role: 'subDPS',  gen: 2, star: 5, img: './images/cy.jpg',     facePos: 'center 30%' },
  { id: 'lp',      name: '露帕',         en: 'Lupa',          el: 'Fusion',  role: 'subDPS',  gen: 2, star: 5, img: './images/lp.jpg',     facePos: 'center 34%' },
  { id: 'xk',      name: '夏空',         en: 'Ciaccona',      el: 'Aero',    role: 'subDPS',  gen: 2, star: 5, img: './images/xk.jpg',     facePos: 'center 22%' },
  { id: 'fb',      name: '菲比',         en: 'Phoebe',        el: 'Spectro', role: 'subDPS',  gen: 2, star: 5, img: './images/fb.jpg',     facePos: 'center 22%' },
  { id: 'lsl',     name: '洛瑟菈',       en: 'Lucilla',       el: 'Glacio',  role: 'subDPS',  gen: 3, star: 5, img: './images/lsl.jpg',    facePos: 'center 22%' },
  { id: 'lbk',     name: '丽贝卡',       en: 'Rebecca',       el: 'Electro', role: 'subDPS',  gen: 3, star: 5, img: './images/lbk.jpg',    facePos: 'center 22%' },
  { id: 'dly',     name: '达妮娅',       en: 'Denia',         el: 'Fusion',  role: 'subDPS',  gen: 3, star: 5, img: './images/dly.jpg',    facePos: 'center 22%' },
  { id: 'qx',      name: '千咲',         en: 'Chisa',         el: 'Havoc',   role: 'subDPS',  gen: 2, star: 5, img: './images/qx.jpg',     facePos: 'center 30%' },
  { id: 'suoming', name: '锁暝',         en: 'Suoming',       el: 'Electro', role: 'subDPS',  gen: 3, star: 5, img: './images/suoming.jpg',facePos: 'center 22%' },
  { id: 'anna',    name: '安娜',         en: 'Anna',          el: 'Fusion',  role: 'subDPS',  gen: 4, star: 5, img: './images/anna.jpg',   facePos: 'center 22%' },
  { id: 'mtf',     name: '莫特斐',       en: 'Mortefi',       el: 'Fusion',  role: 'subDPS',  gen: 1, star: 4, img: './images/mtf.jpg',    facePos: 'center 22%' },
  { id: 'sh',      name: '散华',         en: 'Sanhua',        el: 'Glacio',  role: 'subDPS',  gen: 1, star: 4, img: './images/sh.jpg',     facePos: 'center 22%' },
  { id: 'yy',      name: '秧秧',         en: 'Yangyang',      el: 'Aero',    role: 'subDPS',  gen: 1, star: 4, img: './images/yy.jpg',     facePos: 'center 30%' },

  // ── 奶 妈 (5星 & 4星) ──
  { id: 'sar',     name: '守岸人',       en: 'Shorekeeper',   el: 'Spectro', role: 'healer',  gen: 1, star: 5, img: './images/sar.jpg',    facePos: 'center 22%' },
  { id: 'ss',      name: '穗穗',         en: 'Suisui',        el: 'Glacio',  role: 'healer',  gen: 3, star: 5, img: './images/ss.jpg',     facePos: 'center 26%' },
  { id: 'lily',    name: '莉莉',         en: 'Lily',          el: 'Spectro', role: 'healer',  gen: 3, star: 5, img: './images/lily.jpg',   facePos: 'center 22%' },
  { id: 'wln',     name: '维里奈',       en: 'Verina',        el: 'Spectro', role: 'healer',  gen: 1, star: 5, img: './images/wln.jpg',    facePos: 'center 36%' },
  { id: 'mn',      name: '莫宁',         en: 'Mornye',        el: 'Fusion',  role: 'healer',  gen: 3, star: 5, img: './images/mn.jpg',     facePos: 'center 22%' },
  { id: 'bz',      name: '白芷',         en: 'Baizhi',        el: 'Glacio',  role: 'healer',  gen: 1, star: 4, img: './images/bz.jpg',     facePos: 'center 28%' },
  { id: 'bl',      name: '卜灵',         en: 'Buling',        el: 'Electro', role: 'healer',  gen: 2, star: 4, img: './images/bl.jpg',     facePos: 'center 30%' },

  // ── 四 星 专 属 ──
  { id: 'cx',      name: '炽霞',         en: 'Chixia',        el: 'Fusion',  role: 'fourStar',gen: 1, star: 4, img: './images/cx.jpg',     facePos: 'center 22%' },
  { id: 'dj',      name: '丹瑾',         en: 'Danjin',        el: 'Havoc',   role: 'fourStar',gen: 1, star: 4, img: './images/dj.jpg',     facePos: 'center 34%' },
  { id: 'qs',      name: '秋水',         en: 'Aalto',         el: 'Aero',    role: 'fourStar',gen: 1, star: 4, img: './images/qs.jpg',     facePos: 'center 22%' },
  { id: 'yw',      name: '渊武',         en: 'Yuanwu',        el: 'Electro', role: 'fourStar',gen: 1, star: 4, img: './images/yw.jpg',     facePos: 'center 22%' },
  { id: 'tq',      name: '桃祈',         en: 'Taoqi',         el: 'Havoc',   role: 'fourStar',gen: 1, star: 4, img: './images/tq.jpg',     facePos: 'center 28%' },
  { id: 'dd',      name: '灯灯',         en: 'Lumi',          el: 'Electro', role: 'fourStar',gen: 1, star: 4, img: './images/dd.jpg',     facePos: 'center 28%' },
  { id: 'yh',      name: '釉瑚',         en: 'Youhu',         el: 'Glacio',  role: 'fourStar',gen: 1, star: 4, img: './images/yh.jpg',     facePos: 'center 30%' }
];

window.CHAR_BY_NAME = {};
window.CHAR_BY_ID = {};
window.ALL_CHARACTERS.forEach(function(c) {
  window.CHAR_BY_NAME[c.name] = c;
  window.CHAR_BY_ID[c.id] = c;
});

window.getCharInfo = function(query) {
  if (!query) return null;
  if (typeof query === 'object') {
    if (query.name && window.CHAR_BY_NAME[query.name]) return window.CHAR_BY_NAME[query.name];
    if (query.id && window.CHAR_BY_ID[query.id]) return window.CHAR_BY_ID[query.id];
    return query;
  }
  return window.CHAR_BY_NAME[query] || window.CHAR_BY_ID[query] || null;
};

window.CHAR_SEARCH_ALIASES = {
  jy:      ['季炎', '纪炎', '将军'],
  jx:      ['今夕', '金汐', '金夕', '令尹'],
  xly:     ['相理要', '要子'],
  c:       ['春'],
  kkl:     ['卡卡洛'],
  ly:      ['陵阳', '灵阳', '雪豹'],
  ak:      ['安克'],
  manys:   ['光主', '衍射主', '主角', '漂子', '男主', '女主'],
  manym:   ['暗主', '湮灭主', '主角', '漂子', '男主', '女主'],
  mandd:   ['风主', '气动主', '主角', '漂子', '男主', '女主'],
  mandl:   ['雷主', '电主', '导电主', '主角', '漂子', '男主', '女主'],
  klt:     ['科莱塔', '柯莱塔', '珂来塔', '二小姐'],
  jb:      ['嘉贝丽娜', '加贝莉娜', '加贝丽娜'],
  ag:      ['奥古丝塔', '奥古'],
  fll:     ['芙洛洛', '弗罗洛', '福洛洛'],
  kt:      ['卡提西亚', '卡提希亚', '卡提西娅', '卡提', '大卡', '小卡'],
  zn:      ['赞尼', '暂妮'],
  blt:     ['布兰德', '船长'],
  lh:      ['陆赫斯', '陆游', '赫斯'],
  am:      ['爱米斯', '艾弥斯', '艾米斯'],
  SG:      ['西格丽卡', '西格利卡', '西格力卡'],
  fx:      ['飞雪', '菲雪', '非雪'],
  lucy:    ['路西', '卢西'],
  xl:      ['秧秧sp', 'sp秧秧', '暗秧秧', '玄翎', '央央玄翎'],
  qingx:   ['清霄', '青宵', '青霄'],
  jingran: ['井燃', '京燃'],
  xyh:     ['心月狐', '月狐'],
  ys:      ['银霖', '吟林', '银林'],
  cl:      ['长梨', '常离'],
  zz:      ['折之', '哲枝'],
  lkk:     ['洛可', '罗可可'],
  jx1:     ['剑心', '建心'],
  ll:      ['坎特雷拉', '坎特莱拉', '坎姐'],
  yn:      ['优诺', '游诺', 'younuo'],
  ln:      ['林奈', '琳耐', '林耐'],
  cy:      ['秋远', '求远'],
  lp:      ['路帕', '卢帕'],
  xk:      ['下空', '吓空'],
  fb:      ['飞比', '绯比', '菲碧'],
  lsl:     ['洛瑟拉', '露瑟菈', '露瑟拉', '洛色菈', '洛色拉'],
  lbk:     ['蕾贝卡', '利贝卡'],
  dly:     ['达尼亚', '达妮亚', '达尼娅'],
  qx:      ['千笑', '千关'],
  suoming: ['锁冥', '索暝', '锁明'],
  anna:    ['安那'],
  mtf:     ['莫特飞', '莫特菲'],
  sh:      ['三华', '伞华'],
  yy:      ['央央'],
  sar:     ['守岸', '岸宝'],
  ss:      ['岁岁', '碎碎'],
  lily:    ['丽丽', '利利'],
  wln:     ['维丽奈', '维利奈', '小维'],
  mn:      ['莫凝', '墨宁'],
  bz:      ['白纸', '白芝'],
  bl:      ['补灵', '布灵', '不灵'],
  cx:      ['赤霞', '吃虾'],
  dj:      ['单瑾', '丹锦', '丹谨'],
  qs:      ['秋谁'],
  yw:      ['元武', '源武'],
  tq:      ['陶祈', '桃奇', '桃棋'],
  dd:      ['等等'],
  yh:      ['釉湖', '油瑚', '柚瑚', '尤瑚'],
};

window.matchCharSearch = function(character, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  if (!character) return false;
  const qCompact = q.replace(/[\s·.・\-_]+/g, '');
  const name = String(character.name || '').toLowerCase();
  const nameCompact = name.replace(/[\s·.・\-_]+/g, '');
  if (name.includes(q) || (qCompact && nameCompact.includes(qCompact))) return true;
  const en = String(character.en || '').toLowerCase();
  if (en && (en.includes(q) || (qCompact && en.replace(/[\s·.・\-_]+/g, '').includes(qCompact)))) return true;
  const id = String(character.id || '').toLowerCase();
  if (id && id.includes(qCompact || q)) return true;
  const elMeta = window.WUWA_ELEMENTS && character.el ? window.WUWA_ELEMENTS[character.el] : null;
  if (elMeta && elMeta.name && (elMeta.name.includes(q) || (qCompact && elMeta.name.includes(qCompact)))) return true;
  const aliases = window.CHAR_SEARCH_ALIASES[character.id];
  if (Array.isArray(aliases)) {
    for (let i = 0; i < aliases.length; i++) {
      const a = String(aliases[i] || '').toLowerCase();
      const aCompact = a.replace(/[\s·.・\-_]+/g, '');
      if (a.includes(q) || (qCompact && aCompact.includes(qCompact))) return true;
    }
  }
  return false;
};

// BP 的阵容和选角列表使用同一批人像；出场动画仍从角色媒体读取立绘。
window.getBPPortrait = function(query) {
  const character = window.getCharInfo(query);
  if (!character || window.CHAR_BY_ID[character.id] !== character) return '';
  return './images/bp-portraits/' + character.id + '.webp';
};
