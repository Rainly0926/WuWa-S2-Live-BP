const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),M=require('../broadcast-model.js');
const code=fs.readFileSync(require.resolve('../broadcast-session.js'),'utf8');
const key='jiuyu_broadcast_v2';
function boot({data=new Map(),channel='',now=1000,fail=()=>false,autoAck=true,holdProbe=false}={}){
 const events={},network={},published=[],acks=[],order=[];let pendingProbe;
 const client={connected:false,on:(n,fn)=>network[n]=fn,subscribe(topic,options,cb){order.push('subscribe');cb?.(null,[{topic,qos:1}]);},publish(topic,payload,opts,cb){if(JSON.parse(payload)._syncProbe){order.push('probe');cb?.();pendingProbe=payload;if(!holdProbe)network.message(topic,Buffer.from(payload));return;}order.push('publish');published.push({topic,payload,opts});acks.push(cb);if(autoAck)cb?.();}};
 const mqtt={connect:()=>client};
 const ctx={window:{BroadcastModel:M,SYNC_CHANNEL:channel,mqtt},mqtt,Date:{now:()=>now},JSON,Set,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>{if(fail(k,v))throw Error('quota');data.set(k,v);},removeItem:k=>data.delete(k)},addEventListener:(n,fn)=>events[n]=fn};
 vm.runInNewContext(code,ctx);
 return {session:ctx.window.BroadcastSession,data,events,network,client,published,acks,order,connect(){client.connected=true;network.connect();},receive(raw){network.message('',Buffer.from(raw));},releaseProbe(){if(pendingProbe)network.message('',Buffer.from(pendingProbe));}};
}
function latest(a){return a.published.at(-1).payload;}
test('同毫秒两个本机操作台修改不同比分，延迟storage事件也保留两方修改',()=>{
 const data=new Map(),a=boot({data}),b=boot({data});
 a.session.set({liveScore1:100});const first=data.get(key);
 b.session.set({liveScore2:200});const second=data.get(key);
 a.events.storage({key,newValue:second});b.events.storage({key,newValue:first});
 assert.equal(a.session.get().liveScore1,100);assert.equal(a.session.get().liveScore2,200);
 assert.equal(b.session.get().liveScore1,100);assert.equal(b.session.get().liveScore2,200);
 const restored=boot({data});assert.equal(restored.session.get().liveScore1,100);assert.equal(restored.session.get().liveScore2,200);
});
test('两个独立浏览器并发不同队比分，交换消息后收敛，不整包丢弃',()=>{
 const a=boot({channel:'audit'}),b=boot({channel:'audit'});a.connect();b.connect();
 a.session.set({liveScore1:666});b.session.set({liveScore2:777});const ar=latest(a),br=latest(b);
 a.receive(br);b.receive(ar);
 for(const peer of [a,b]){assert.equal(peer.session.get().liveScore1,666);assert.equal(peer.session.get().liveScore2,777);}
});
test('同一比分同版本冲突确定性收敛，重复及乱序消息不会反复翻转',()=>{
 const a=boot({channel:'audit'}),b=boot({channel:'audit'});a.connect();b.connect();
 a.session.set({liveScore1:100});b.session.set({liveScore1:200});const ar=latest(a),br=latest(b);
 a.receive(br);b.receive(ar);assert.equal(a.session.get().liveScore1,b.session.get().liveScore1);
 const winner=a.session.get().liveScore1;a.receive(ar);b.receive(br);a.receive(br);
 assert.equal(a.session.get().liveScore1,winner);assert.equal(b.session.get().liveScore1,winner);
});
test('失败保存不污染内存、订阅者、重连发布或之后成功保存的其他字段',()=>{
 let failed=false;const a=boot({channel:'audit',fail:k=>failed&&k===key});a.session.set({liveScore1:111});
 const before=a.data.get(key);let observed;a.session.subscribe(s=>observed=s);
 failed=true;assert.equal(a.session.set({liveScore2:222}),false);
 assert.equal(a.session.get().liveScore2,null);assert.equal(observed.liveScore2,null);assert.equal(a.data.get(key),before);
 failed=false;a.connect();assert.equal(JSON.parse(latest(a)).liveScore2,null);
 a.session.set({scene:'ready'});assert.equal(a.session.get().liveScore2,null);
});
test('比分与待发状态只原子写入主记录，不依赖额外pending标记',()=>{
 const a=boot({channel:'audit',fail:k=>k!==key});a.connect();
 assert.doesNotThrow(()=>assert.equal(a.session.set({liveScore1:333}),true));
 assert.equal(JSON.parse(latest(a)).liveScore1,333);
});
test('旧ACK不能清掉另一个操作台的新待发内容，重连先订阅再发布',()=>{
 const data=new Map(),a=boot({data,channel:'audit',autoAck:false}),b=boot({data,channel:'audit'});a.connect();
 a.session.set({liveScore1:444});const oldAck=a.acks.at(-1);
 b.events.storage({key,newValue:data.get(key)});b.session.set({liveScore2:555});oldAck();
 b.connect();assert.ok(b.order.indexOf('subscribe')<b.order.indexOf('publish'));
 assert.equal(JSON.parse(latest(b)).liveScore2,555);
});
test('离线更新与重连收到的远端保留状态合并，新播出页能读到双方分数',()=>{
 const a=boot({channel:'audit',now:1000}),b=boot({channel:'audit',now:2000});
 a.session.set({liveScore1:666});b.connect();b.session.set({liveScore2:777});const retained=latest(b);
 a.connect();a.receive(retained);b.receive(latest(a));
 const fresh=boot({channel:'audit'});fresh.connect();fresh.receive(latest(a));
 assert.equal(fresh.session.get().liveScore1,666);assert.equal(fresh.session.get().liveScore2,777);
});
test('两个浏览器同时消耗同队两次，合并为两次消耗，重放不重复扣次',()=>{
 const a=boot({channel:'audit'}),b=boot({channel:'audit'});a.connect();b.connect();
 a.session.counter('restarts','consume');b.session.counter('restarts','consume');const ar=latest(a),br=latest(b);
 a.receive(br);b.receive(ar);a.receive(br);
 assert.equal(a.session.get().teamStats1[0].restartsRemaining,3);assert.equal(b.session.get().teamStats1[0].restartsRemaining,3);
 a.session.counter('restarts','reset');b.receive(latest(a));b.receive(ar);
 assert.equal(b.session.get().teamStats1[0].restartsRemaining,5);
});
test('get返回独立副本，外部修改数组不会绕过保存直接改变状态',()=>{
 const a=boot(),copy=a.session.get();copy.teamStats1[0].score=999;
 assert.equal(a.session.get().teamStats1[0].score,null);
});

test('首次迁移旧版比分与次数，之后旧页面写旧key不覆盖v2',()=>{
 const old=M.normalize({liveScore1:800,squad1:2,revision:900});old.teamStats1[1].restartsRemaining=3;
 const data=new Map([['jiuyu_broadcast_v1',JSON.stringify(old)]]),a=boot({data});
 assert.equal(a.session.get().liveScore1,800);assert.equal(a.session.get().teamStats1[1].restartsRemaining,3);
 a.session.set({liveScore2:600});const legacy=JSON.stringify({...old,liveScore1:1,revision:9000});data.set('jiuyu_broadcast_v1',legacy);
 a.events.storage({key:'jiuyu_broadcast_v1',newValue:legacy});
 const restored=boot({data});assert.equal(restored.session.get().liveScore1,800);assert.equal(restored.session.get().liveScore2,600);
});

test('三方交叉修改与计次合并满足交换、结合与重放幂等',()=>{
 const S=M.sync,start=S.decode({});
 let a=S.edit(start,{liveScore1:100},'actor_a',1000),b=S.edit(start,{liveScore2:200},'actor_b',1000),c=S.edit(start,{squad1:2},'actor_c',1000);
 a=S.consume(a,'restarts','consume','actor_a',1001);b=S.consume(b,'restarts','consume','actor_b',1001);
 const ab=S.merge(a,b),ba=S.merge(b,a);assert.equal(S.fingerprint(ab),S.fingerprint(ba));
 assert.equal(S.fingerprint(S.merge(ab,c)),S.fingerprint(S.merge(a,S.merge(b,c))));
 assert.equal(S.fingerprint(S.merge(ab,ab)),S.fingerprint(ab));
 assert.equal(ab.state.teamStats1[0].restartsRemaining,3);
});

test('SUBACK后暂不发布，保留状态在订阅屏障回显前合并',()=>{
 const a=boot({channel:'audit',holdProbe:true}),b=boot({channel:'audit'});a.session.set({liveScore1:666});
 b.connect();b.session.set({liveScore2:777});a.connect();assert.equal(a.published.length,0);
 a.receive(latest(b));a.releaseProbe();assert.equal(JSON.parse(latest(a)).liveScore1,666);assert.equal(JSON.parse(latest(a)).liveScore2,777);
});
test('订阅屏障前断线或无法保存retained，不发布未合并的旧快照',()=>{
 let failed=false;const a=boot({channel:'audit',holdProbe:true,fail:()=>failed}),b=boot({channel:'audit'});
 a.session.set({liveScore1:666});b.connect();b.session.set({liveScore2:777});
 a.connect();failed=true;a.receive(latest(b));a.releaseProbe();assert.equal(a.published.length,0);
 const c=boot({channel:'audit',holdProbe:true});c.session.set({liveScore1:1});c.connect();c.network.close();c.releaseProbe();assert.equal(c.published.length,0);
});

test('别的标签切队但事件尚未到达时，扣次仍作用于点击时显示的队伍',()=>{
 const data=new Map(),a=boot({data}),b=boot({data});
 b.session.set({activeSource:2,squad2:3});
 a.session.counter('restarts','consume',1,1);
 assert.equal(a.session.get().teamStats1[0].restartsRemaining,4);
 assert.equal(a.session.get().teamStats2[2].restartsRemaining,5);
});
