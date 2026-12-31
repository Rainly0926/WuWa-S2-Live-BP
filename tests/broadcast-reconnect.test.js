const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const M=require('../broadcast-model.js');
function fakeTimers() {
 const pending=new Map();
 let id=0;
 return {
  pending,
  setTimeout(fn){pending.set(++id,fn);return id;},
  clearTimeout(id){pending.delete(id);},
  runNext(){const [id,fn]=pending.entries().next().value;pending.delete(id);fn();}
 };
}
test('断线销毁旧MQTT客户端，由新客户端从已合并outbox重发；旧ACK失效',()=>{
 const data=new Map(),timers=fakeTimers(),transports=[],events={};
 const mqtt={connect:(url,options)=>{
  const handlers={},acks=[],sent=[];
  const client={connected:false,ended:false,on:(type,fn)=>handlers[type]=fn,end(force){this.ended=force;},subscribe(topic,opts,cb){cb(null);},publish(topic,payload,opts,cb){
   if(JSON.parse(payload)._syncProbe){handlers.message(topic,Buffer.from(payload));cb?.();return;}
   sent.push(JSON.parse(payload));acks.push(cb);
  }};
  transports.push({client,handlers,acks,sent,options});return client;
 }};
 const context={window:{BroadcastModel:M,SYNC_CHANNEL:'reconnect_audit',mqtt},mqtt,Date,JSON,Set,setTimeout:timers.setTimeout,clearTimeout:timers.clearTimeout,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},addEventListener:(n,fn)=>events[n]=fn};
 vm.runInNewContext(fs.readFileSync(require.resolve('../broadcast-session.js'),'utf8'),context);
 const session=context.window.BroadcastSession,old=transports[0];old.client.connected=true;old.handlers.connect();session.set({liveScore1:100});
 const oldAck=old.acks.at(-1);old.client.connected=false;old.handlers.close();
 assert.equal(old.client.ended,true);assert.equal(old.options.reconnectPeriod,0);assert.equal(timers.pending.size,1);
 session.set({liveScore2:222});timers.runNext();assert.equal(transports.length,2);
 const fresh=transports[1];assert.notEqual(fresh.client,old.client);fresh.client.connected=true;fresh.handlers.connect();
 assert.equal(fresh.sent.at(-1).liveScore1,100);assert.equal(fresh.sent.at(-1).liveScore2,222);
 oldAck();assert.equal(JSON.parse(data.get('jiuyu_broadcast_v2'))._sync.pending,true);
 fresh.acks.at(-1)();assert.equal(JSON.parse(data.get('jiuyu_broadcast_v2'))._sync.pending,false);
 const count=fresh.sent.length;old.handlers.connect();assert.equal(fresh.sent.length,count);
});
test('握手失败或出错时立即断开旧连接并安排重连，启用20秒短心跳',()=>{
 const data=new Map(),timers=fakeTimers(),transports=[];
 const mqtt={connect:(url,options)=>{
  const handlers={};
  const client={connected:false,ended:false,on:(type,fn)=>handlers[type]=fn,end(force){this.ended=force;},subscribe(topic,opts,cb){cb(new Error('sub fail'));},publish(){}};
  transports.push({client,handlers,options});return client;
 }};
 const context={window:{BroadcastModel:M,SYNC_CHANNEL:'reconnect_err',mqtt},mqtt,Date,JSON,Set,setTimeout:timers.setTimeout,clearTimeout:timers.clearTimeout,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},addEventListener(){}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../broadcast-session.js'),'utf8'),context);
 assert.equal(transports[0].options.keepalive,20);
 transports[0].client.connected=true;transports[0].handlers.connect();
 assert.equal(transports[0].client.ended,true);
 assert.equal(timers.pending.size,1);
 timers.runNext();
 assert.equal(transports.length,2);
 transports[1].handlers.error(new Error('net'));
 assert.equal(transports[1].client.ended,true);
 assert.equal(timers.pending.size,1);
});
