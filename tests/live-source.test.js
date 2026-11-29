const {test}=require('node:test');
const assert=require('node:assert/strict');
const M=require('../broadcast-model.js');
test('默认来源A，切换B不重置场景和头像',()=>{
  assert.equal(M.normalize({}).activeSource,1);
  const s=M.update(M.normalize({scene:'ready',p1avatar:'./aw.jpg'}),{activeSource:2},5);
  assert.equal(s.activeSource,2);assert.equal(s.scene,'ready');assert.equal(s.p1avatar,'./aw.jpg');
  assert.equal(M.normalize({activeSource:9}).activeSource,1);
});
test('两路来源配置独立保存，兼容旧状态',()=>{
  const s=M.normalize({source1:{kind:'room',url:'https://live.bilibili.com/12345'},source2:{kind:'media',url:'https://example.com/live.m3u8'}});
  assert.equal(s.source1.kind,'room');assert.equal(s.source1.url,'https://live.bilibili.com/12345');
  const next=M.update(s,{activeSource:2},9);assert.equal(next.source2.url,'https://example.com/live.m3u8');
  assert.equal(M.normalize({}).source1.kind,'webrtc');
});
test('拒绝脚本伪协议和不支持的直播间地址',()=>{
  for(const url of ['javascript:alert(1)','file:///etc/passwd','https://live.bilibili.com.evil.com/123','https://example.com/room']){
    assert.equal(M.normalize({source1:{kind:'room',url}}).source1.kind,'webrtc');
  }
  assert.equal(M.normalize({source1:{kind:'media',url:'./tests/demo.mp4'}}).source1.url,'./tests/demo.mp4');
  assert.equal(M.normalize({source2:{kind:'media',url:'http://127.0.0.1:8765/demo.m3u8'}}).source2.kind,'media');
});
test('直播声音默认开启，导播可一键静音',()=>{
  assert.equal(M.normalize({}).sourceAudio,true);
  assert.equal(M.normalize({}).muteLiveAudio,false);
  assert.equal(M.normalize({muteLiveAudio:true}).sourceAudio,false);
  assert.equal(M.normalize({muteLiveAudio:true}).muteLiveAudio,true);
});
