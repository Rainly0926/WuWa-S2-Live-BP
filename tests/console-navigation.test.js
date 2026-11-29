const test=require('node:test'),assert=require('node:assert/strict');
const {consoleLink}=require('../console-ui.js');
test('不同角色入口保留同一频道与本机彩排范围，不携带纯净输出参数',()=>{
 const next=new URL(consoleLink('player.html','http://127.0.0.1:8767/control.html?local=1&channel=test_room&output=1'));
 assert.equal(next.pathname,'/player.html');assert.equal(next.searchParams.get('local'),'1');assert.equal(next.searchParams.get('channel'),'test_room');assert.equal(next.searchParams.has('output'),false);
});
test('帮助页保留定位与频道，特殊频道字符不会污染其他参数',()=>{
 const next=new URL(consoleLink('使用说明.html#rehearsal','http://127.0.0.1:8765/studio.html?channel=room%26x%3D1'));
 assert.equal(next.hash,'#rehearsal');assert.equal(next.searchParams.get('channel'),'room&x=1');assert.equal(next.searchParams.has('x'),false);
});
