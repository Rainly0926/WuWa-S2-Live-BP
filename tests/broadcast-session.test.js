const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const M=require('../broadcast-model.js');
const code=fs.readFileSync(path.join(__dirname,'../broadcast-session.js'),'utf8');
function boot(channel='',data=new Map(),storageFailure=false){
  const events={},mqttEvents={},published=[];
  const client={connected:false,on:(type,fn)=>mqttEvents[type]=fn,subscribe:(_,opts,cb)=>cb?.(null),publish:(topic,payload,opts,cb)=>{if(JSON.parse(payload)._syncProbe){cb?.();mqttEvents.message(topic,Buffer.from(payload));return;}published.push({topic,payload,opts});cb?.();}};
  const context={window:{BroadcastModel:M,SYNC_CHANNEL:channel,mqtt:{connect:()=>client}},mqtt:{connect:()=>client},localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>{if(storageFailure)throw Error('quota');data.set(k,v);},removeItem:k=>data.delete(k)},addEventListener:(type,fn)=>events[type]=fn,Date,JSON,Set};
  vm.runInNewContext(code,context);
  return {session:context.window.BroadcastSession,events,mqttEvents,published,client,data};
}
test('本机切屏可持久化，刷新恢复，监听存储事件更新',()=>{
  const a=boot();a.session.set({scene:'versus',p1avatar:'./aw.jpg'});
  const b=boot('',a.data);assert.equal(b.session.get().scene,'versus');
  a.session.set({scene:'ready'});
  b.events.storage({key:'jiuyu_broadcast_v2',newValue:a.data.get('jiuyu_broadcast_v2')});
  assert.equal(b.session.get().scene,'ready');assert.equal(b.session.get().p1avatar,'./aw.jpg');
});
test('旧消息、坏 JSON、无效场景不会覆盖新状态',()=>{
  const a=boot();a.session.set({scene:'ready'});const revision=a.session.get().revision;
  for(const raw of ['{',JSON.stringify({scene:'bp',revision:1}),JSON.stringify({scene:'evil',revision:revision+5})])a.events.storage({key:'jiuyu_broadcast_v2',newValue:raw});
  assert.equal(a.session.get().scene,'ready');
});
test('离线变更重连补送到独立主题，QoS1 保留状态',()=>{
  const a=boot('test_channel');a.session.set({scene:'versus'});assert.equal(a.published.length,0);
  a.client.connected=true;a.mqttEvents.connect();assert.equal(a.published.length,1);
  const p=a.published[0];assert.equal(p.topic,'test_channel_broadcast_v2');assert.equal(p.opts.qos,1);assert.equal(p.opts.retain,true);assert.equal(JSON.parse(p.payload).scene,'versus');
});
test('远端新切屏更新本地并通知订阅者',()=>{
  const a=boot('test_channel');let observed;
  a.session.subscribe(s=>observed=s.scene);
  a.mqttEvents.message('',Buffer.from(JSON.stringify({scene:'ready',revision:42})));
  assert.equal(observed,'ready');assert.equal(a.session.get().scene,'ready');
});

test('双方三队比分与剩余次数刷新恢复，并传到同频道播出页',()=>{
 const a=boot();const s=a.session.get();s.teamStats1[2]={score:321,restartsRemaining:1,scoreAttemptsRemaining:0};
 a.session.set({teamStats1:s.teamStats1,squad1:3});const b=boot('',a.data);
 assert.equal(b.session.get().liveScore1,321);assert.equal(b.session.get().teamStats1[2].restartsRemaining,1);
 a.session.set({activeSource:2});b.events.storage({key:'jiuyu_broadcast_v2',newValue:a.data.get('jiuyu_broadcast_v2')});
 assert.equal(b.session.get().teamStats1[2].scoreAttemptsRemaining,0);assert.equal(b.session.get().activeSource,2);
});

test('实时输入能确认保存结果，存储失败返回false且不发布到远程',()=>{
 const a=boot();assert.equal(a.session.set({liveScore1:900}),true);
 assert.equal(boot('',a.data).session.get().liveScore1,900);
 const b=boot('test_channel',new Map(),true);let status;b.session.subscribe((_,s)=>status=s);b.client.connected=true;
 assert.equal(b.session.set({liveScore1:1000}),false);assert.equal(b.published.length,0);assert.match(status,/保存失败/);
});
