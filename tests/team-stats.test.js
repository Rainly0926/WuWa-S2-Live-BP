const {test}=require('node:test');const assert=require('node:assert/strict');const M=require('../broadcast-model.js');
test('双方六队分别有独立比分与5/2计次额度',()=>{
 const s=M.normalize({});assert.equal(s.teamStats1.length,3);assert.equal(s.teamStats2.length,3);
 for(const p of [1,2])for(const t of s['teamStats'+p])assert.deepEqual(t,{score:null,restartsRemaining:5,scoreAttemptsRemaining:2});
 assert.notEqual(s.teamStats1[0],s.teamStats1[1]);
});
test('旧单比分迁移到旧队伍，切队后当前比分跟随，原比分不丢失',()=>{
 let s=M.normalize({squad1:2,liveScore1:1234});assert.equal(s.teamStats1[1].score,1234);assert.equal(s.teamStats1[0].score,null);
 s=M.update(s,{squad1:1},10);assert.equal(s.liveScore1,null);assert.equal(s.teamStats1[1].score,1234);
 s=M.update(s,{liveScore1:500},11);assert.equal(s.teamStats1[0].score,500);assert.equal(s.teamStats1[1].score,1234);
 assert.deepEqual(M.normalize(s),s);
});
test('扣减下限为0，重置只影响指定队的指定计次，不清除比分',()=>{
 let s=M.normalize({});for(let i=0;i<7;i++)s=M.update(s,M.teamCounterPatch(s,1,2,'restarts','consume'),i);
 assert.equal(s.teamStats1[1].restartsRemaining,0);assert.equal(s.teamStats1[0].restartsRemaining,5);assert.equal(s.teamStats2[1].restartsRemaining,5);
 s=M.update(s,{teamStats1:s.teamStats1.map((t,i)=>i===1?{...t,score:222,scoreAttemptsRemaining:0}:t)},10);
 s=M.update(s,M.teamCounterPatch(s,1,2,'restarts','reset'),11);
 assert.equal(s.teamStats1[1].restartsRemaining,5);assert.equal(s.teamStats1[1].scoreAttemptsRemaining,0);assert.equal(s.teamStats1[1].score,222);
});
test('非法比分/计次归一化；普通比分计次不改变投屏配置',()=>{
 const initial=M.normalize({});const s=M.update(initial,{teamStats2:[{score:-1,restartsRemaining:-5,scoreAttemptsRemaining:99}]},1);
 assert.equal(s.teamStats2[0].score,null);assert.equal(s.teamStats2[0].restartsRemaining,0);assert.equal(s.teamStats2[0].scoreAttemptsRemaining,2);
 assert.deepEqual(s.source1,initial.source1);assert.deepEqual(s.source2,initial.source2);
});

test('比分展示不把四位小数或极小正数舍入成零',()=>{
 assert.equal(M.formatScore(null),'—');assert.equal(M.formatScore(0),'0');
 assert.equal(M.formatScore(0.0001),'0.0001');assert.equal(M.formatScore(1234.56789),'1,234.56789');
 assert.equal(M.formatScore(1e-20),'1e-20');
});
