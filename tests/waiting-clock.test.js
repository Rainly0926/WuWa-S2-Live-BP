const {test}=require('node:test'),assert=require('node:assert/strict'),M=require('../broadcast-model.js');
test('候场计时默认静止，非法和超限输入可归一化',()=>{
 assert.deepEqual(M.waitingClock(),{duration:300,remaining:300,startedAt:null});
 assert.equal(M.waitingClock({duration:-5,remaining:Infinity,startedAt:'bad'}).duration,0);
 assert.equal(M.waitingClock({duration:99999}).duration,7200);
});
test('开始、暂停、续播和刷新均按时间戳计算，归零不变负数',()=>{
 let c=M.waitingAction(M.waitingClock(), 'configure',1000,60);c=M.waitingAction(c,'start',1000);
 assert.equal(M.waitingRemaining(c,12000),49);c=M.waitingAction(c,'pause',12000);
 assert.equal(M.waitingRemaining(c,99999),49);c=M.waitingAction(c,'start',100000);
 assert.equal(M.waitingRemaining(JSON.parse(JSON.stringify(c)),105000),44);assert.equal(M.waitingRemaining(c,999999),0);
 assert.equal(M.waitingAction(c,'reset',200000).remaining,60);
});
test('候场时钟和分数、来源、场景的并发修改独立合并',()=>{
 const base=M.sync.decode({});const clock=M.waitingAction(base.state.waitingClock,'start',1000);
 const a=M.sync.edit(base,{waitingClock:clock},'a',1000),b=M.sync.edit(base,{liveScore1:1234,scene:'versus',activeSource:2},'b',1001);
 const merged=M.sync.merge(a,b);assert.equal(merged.state.waitingClock.startedAt,1000);assert.equal(merged.state.liveScore1,1234);assert.equal(merged.state.scene,'versus');assert.equal(merged.state.activeSource,2);
 assert.deepEqual(M.normalize(M.sync.encode(merged)).waitingClock,clock);
});
test('零时长和过期计时不自动切换场景',()=>{
 const clock=M.waitingAction({duration:0,remaining:0,startedAt:null},'start',1000);
 assert.equal(M.waitingRemaining(clock,1001),0);assert.equal(M.normalize({scene:'versus',waitingClock:clock}).scene,'versus');
});
