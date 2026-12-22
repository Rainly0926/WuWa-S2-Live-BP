const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'characters-data.js'), 'utf8');
const context = { window: {} };
vm.runInNewContext(source, context);

const characters = context.window.ALL_CHARACTERS;
const expected = new Map([
  ['漂泊者·导电', 'Electro'],
  ['心', 'Electro'],
  ['锁暝', 'Electro'],
  ['秧秧·玄翎', 'Havoc'],
  ['穗穗', 'Glacio'],
  ['清宵', 'Aero'],
  ['露西', 'Spectro'],
  ['丽贝卡', 'Electro'],
  ['洛瑟菈', 'Glacio'],
  ['莉莉', 'Spectro'],
  ['安娜', 'Fusion'],
]);

assert.equal(characters.length, 62, '角色/漂泊者形态总数应为 62');
assert.equal(characters.some((character) => character.name === '心月狐'), false, '角色表不应再包含心月狐');
assert.equal(characters.some((character) => character.name === '露希尔'), false, '角色表不应包含露希尔');

for (const [name, element] of expected) {
  const character = characters.find((item) => item.name === name);
  assert.ok(character, `缺少角色：${name}`);
  assert.equal(character.el, element, `${name} 的属性应为 ${element}`);
}

const ids = characters.map((character) => character.id);
assert.equal(new Set(ids).size, ids.length, '角色 id 不应重复');

for (const character of characters) {
  const imagePath = path.resolve(root, character.img.replace(/^\.\//, ''));
  assert.ok(fs.existsSync(imagePath), `${character.name} 缺少图片：${character.img}`);
}

console.log(`PASS: ${characters.length} 条角色资料及图片引用均有效`);
