const test = require('node:test');
const assert = require('node:assert/strict');
const media = require('../character-media.js');

test('每个配有角色语音的条目都提供对应台词字幕', () => {
  const missing = Object.values(media)
    .filter(character => character.voice && !character.voiceText?.trim())
    .map(character => character.name);
  assert.deepEqual(missing, [], `缺少语音字幕：${missing.join('、')}`);
});
