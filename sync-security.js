(function(root){
 'use strict';
 const cryptoAPI=root.crypto||(typeof require==='function'?require('node:crypto').webcrypto:null);
 const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
 const roles=['director','a','b','obs'],MAX_BODY=200000,MAX_WIRE=400000,MAX_SEEN=4096,MAX_INCOMING_QUEUE=64,MAX_CLOCK_SKEW_MS=300000;
 const cache=new WeakMap();
 function base64(bytes){
  if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
  const a=new Uint8Array(bytes);let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);
 }
 function unbase64(s){
  if(typeof s!=='string'||s.length>MAX_WIRE||! /^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('同步数据编码无效');
  if(typeof Buffer!=='undefined')return new Uint8Array(Buffer.from(s,'base64'));
  const bin=atob(s),len=bin.length,out=new Uint8Array(len);
  for(let i=0;i<len;i++)out[i]=bin.charCodeAt(i);
  return out;
 }
 function pureProbe(data,key){return data&&typeof data[key]==='string'&&data[key].length>0&&data[key].length<180&&Object.keys(data).length===1;}
 function allowed(role,topic,data,options={},channel){
  if(!roles.includes(role)||!channel||typeof topic!=='string'||!data||typeof data!=='object'||Array.isArray(data))return false;
  if(topic===channel){
   if(pureProbe(data,'_bpSyncProbe'))return !options.retain;
   return role==='director'&&!('_bpSyncProbe' in data)&&!('_syncProbe' in data);
  }
  if(topic===channel+'_broadcast_v2'){
   if(pureProbe(data,'_syncProbe'))return !options.retain;
   return role==='director'&&!('_syncProbe' in data)&&!('_bpSyncProbe' in data);
  }
  const p1=topic===channel+'_bp_cmd_p1',p2=topic===channel+'_bp_cmd_p2';
  if(p1||p2)return !options.retain&&(data._bpCommand===true||data._bpPreview===true)&&data.player===(p1?1:2)&&(role==='director'||role===(p1?'a':'b'))&&typeof data.id==='string'&&data.id.length>0&&data.id.length<160;
  if(topic===channel+'/draw_A'||topic===channel+'/draw_B'||topic===channel+'/draw_16'){if(pureProbe(data,'_drawSyncProbe'))return !options.retain;return role==='director'&&!('_drawSyncProbe' in data);}
  if(topic===channel+'/draw_A/event'||topic===channel+'/draw_B/event'||topic===channel+'/draw_16/event')return !options.retain&&role==='director'&&!('_drawSyncProbe' in data);
  const sender=topic===channel+'_stream_p1'?1:topic===channel+'_stream_p2'?2:0;
  const receiver=topic===channel+'_stream_obs_p1'?1:topic===channel+'_stream_obs_p2'?2:0;
  if(options.retain&&(sender||receiver))return false;
  const session=typeof data.sessionId==='string'&&data.sessionId.length>0&&data.sessionId.length<160;
  if(sender)return (role==='director'||role===(sender===1?'a':'b'))&&session&&['offer','ice','stop'].includes(data.type);
  if(receiver)return ['director','obs'].includes(role)&&(data.type==='receiver-ready'||(session&&['answer','ice'].includes(data.type)));
  return false;
 }
 function randomBytes(n){
  if(cryptoAPI?.getRandomValues)return cryptoAPI.getRandomValues(new Uint8Array(n));
  throw Error('当前运行环境缺少安全随机数生成器，请通过本机 http://127.0.0.1 启动');
 }
 async function keys(auth){
  if(!cryptoAPI?.subtle||!auth||auth.version!==1||!roles.includes(auth.role))throw Error('缺少安全同步身份或非安全上下文，请通过本机 http://127.0.0.1 使用同一角色包');
  if(cache.has(auth))return cache.get(auth);
  const pending=(async()=>{
   const bytes=unbase64(auth.readKey);if(bytes.length!==32)throw Error('同步加密密钥无效');
   const read=await cryptoAPI.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
   const verify={};for(const role of roles){const jwk=auth.publicKeys?.[role];if(!jwk||jwk.d)throw Error('同步验证身份无效');verify[role]=await cryptoAPI.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);}
   let sign=null;if(auth.privateKey)sign=await cryptoAPI.subtle.importKey('jwk',auth.privateKey,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
   return {read,verify,sign};
  })();cache.set(auth,pending);try{return await pending;}catch(e){cache.delete(auth);throw e;}
 }
 const aad=e=>encoder.encode(JSON.stringify([1,e.room,e.topic,e.role,e.id,e.time,e.retained]));
 const signed=e=>encoder.encode(JSON.stringify([1,e.room,e.topic,e.role,e.id,e.time,e.retained,e.iv,e.data]));
 async function seal(topic,payload,options={},auth,channel){
  const text=typeof payload==='string'?payload:payload?.toString?.();
  if(typeof text!=='string'||encoder.encode(text).length>MAX_BODY)throw Error('同步消息过大或无效');
  let body;try{body=JSON.parse(text);}catch(e){throw Error('同步消息必须为 JSON');}
  if(!allowed(auth?.role,topic,body,options,channel))throw Error('当前角色无权发布此操作');
  const e={_jybSigned:1,room:channel,topic,role:auth.role,id:base64(randomBytes(18)),time:Date.now(),retained:!!options.retain};
  const iv=randomBytes(12);e.iv=base64(iv);
  const k=await keys(auth);if(!k.sign)throw Error('当前角色缺少签名身份');
  e.data=base64(await cryptoAPI.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(e)},k.read,encoder.encode(text)));
  e.signature=base64(await cryptoAPI.subtle.sign({name:'ECDSA',hash:'SHA-256'},k.sign,signed(e)));
  const wire=JSON.stringify(e);
  if(wire.length>MAX_WIRE)throw Error('同步信封过大，请减少或压缩头像后重试');
  return wire;
 }
 async function openParsed(topic,e,auth,channel,packet={}){
  if(!e||e._jybSigned!==1||e.room!==channel||e.topic!==topic||!roles.includes(e.role)||typeof e.id!=='string'||e.id.length===0||e.id.length>80||!Number.isSafeInteger(e.time)||typeof e.retained!=='boolean')throw Error('拒绝未认证或跨频道同步消息');
  const age=Date.now()-e.time;if((!e.retained||!packet.retain)&&(age>MAX_CLOCK_SKEW_MS||age<-MAX_CLOCK_SKEW_MS))throw Error('同步消息已过期，请检查系统时间');
  if(packet.retain&&!e.retained)throw Error('拒绝保留的操作命令');
  const k=await keys(auth),signature=unbase64(e.signature);
  if(!await cryptoAPI.subtle.verify({name:'ECDSA',hash:'SHA-256'},k.verify[e.role],signature,signed(e)))throw Error('同步签名验证失败');
  const iv=unbase64(e.iv);if(iv.length!==12)throw Error('同步加密参数无效');
  const plain=await cryptoAPI.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(e)},k.read,unbase64(e.data));
  const text=decoder.decode(plain);
  if(plain.byteLength>MAX_BODY)throw Error('同步消息过大');
  const body=JSON.parse(text);if(!allowed(e.role,topic,body,{retain:e.retained},channel))throw Error('签名身份无权执行此操作');
  return {text,byteLength:plain.byteLength};
 }
 async function open(topic,wire,auth,channel,packet={}){
  if(typeof wire!=='string'||wire.length>MAX_WIRE)throw Error('同步信封无效');
  let e;try{e=JSON.parse(wire);}catch(err){throw Error('同步信封无效');}
  return (await openParsed(topic,e,auth,channel,packet)).text;
 }
 function install(mqtt,options={}){
  if(!mqtt?.connect||mqtt._jiuyuSecure)return mqtt;
  const connect=mqtt.connect.bind(mqtt),getAuth=options.auth||(()=>root.SYNC_AUTH),getChannel=options.channel||(()=>root.SYNC_CHANNEL);
  mqtt.connect=function(url,settings){
   const auth=getAuth(),channel=getChannel();
   if(!auth||auth.version!==1||!roles.includes(auth.role)){
    const handlers=new Map();let ended=false;const error=Error('请使用已配置安全身份的修复版角色包');
    const failed={connected:false,on(n,f){if(!handlers.has(n))handlers.set(n,[]);handlers.get(n).push(f);return failed;},subscribe(t,o,cb){(typeof o==='function'?o:cb)?.(error);return failed;},publish(t,p,o,cb){(typeof o==='function'?o:cb)?.(error);return failed;},end(){ended=true;return failed;}};
    if(typeof setTimeout==='function')setTimeout(()=>{if(!ended)for(const fn of handlers.get('error')||[])fn(error);},0);return failed;
   }
   const transport=connect(url,settings),messages=new Set(),seen=new Map();
   const outgoingQueues=new Map(),incomingQueues=new Map();
   let pendingIncoming=0,ended=false,generation=0,lastPruneNow=0,lastSweepAt=0;
   function enqueue(queues,queueKey,task){
    const prev=queues.get(queueKey)||Promise.resolve();
    const next=prev.then(task);
    const tail=next.catch(()=>{});
    queues.set(queueKey,tail);
    tail.finally(()=>{if(queues.get(queueKey)===tail)queues.delete(queueKey);});
    return next;
   }
   function pruneSeen(now){
    const fullScan=now<lastPruneNow||seen.size>=MAX_SEEN||(now-lastSweepAt)>=2000;
    lastPruneNow=now;
    if(fullScan){
     lastSweepAt=now;
     for(const [id,ts] of seen.entries()){if(now-ts>MAX_CLOCK_SKEW_MS)seen.delete(id);}
    }
    while(seen.size>MAX_SEEN)seen.delete(seen.keys().next().value);
   }
   const client={get connected(){return !ended&&transport.connected;},on(name,fn){if(name==='message')messages.add(fn);else transport.on(name,fn);return client;},subscribe(...args){transport.subscribe(...args);return client;},ping(){if(!ended&&transport.connected&&typeof transport._sendPacket==='function'){try{transport._sendPacket({cmd:'pingreq'});}catch(_){}}return client;},publish(topic,payload,opts,callback){
    if(typeof opts==='function'){callback=opts;opts={};}opts=opts||{};const current=generation;
    enqueue(outgoingQueues,topic,async()=>{try{const wire=await seal(topic,payload,opts,auth,channel);if(ended||current!==generation||!transport.connected)throw Error('同步连接已改变，请重新提交');transport.publish(topic,wire,opts,callback);}catch(e){callback?.(e);}});return client;
   },end(...args){ended=true;generation++;outgoingQueues.clear();incomingQueues.clear();transport.end(...args);return client;}};
   transport.on('close',()=>{generation++;outgoingQueues.clear();incomingQueues.clear();pruneSeen(Date.now());});
   transport.on('message',(topic,payload,packet)=>{
    if(ended)return;
    const rawLen=typeof payload==='string'?encoder.encode(payload).length:(payload?.byteLength??payload?.length??0);
    if(!rawLen||rawLen>MAX_WIRE||pendingIncoming>=MAX_INCOMING_QUEUE){options.onRejected?.(Error('同步消息过大或接收队列已满'));return;}
    const current=generation;
    pendingIncoming++;
    enqueue(incomingQueues,topic,async()=>{try{
     if(ended||current!==generation)return;
     const wire=typeof payload==='string'?payload:(payload instanceof Uint8Array?decoder.decode(payload):String(payload));
     if(wire.length>MAX_WIRE)throw Error('同步信封过大');
     let env;try{env=JSON.parse(wire);}catch(err){throw Error('同步信封无效');}
     const id=env?.id;
     const now=Date.now();
     pruneSeen(now);
     if(typeof id==='string'&&seen.has(id))return;
     const opened=await openParsed(topic,env,auth,channel,packet);
     if(ended||current!==generation)return;
     const doneNow=Date.now();
     pruneSeen(doneNow);
     if(seen.has(id))return;
     seen.set(id,doneNow);
     const data=(typeof Buffer!=='undefined'&&payload instanceof Buffer)?Buffer.from(opened.text):{toString:()=>opened.text,length:opened.byteLength};
     for(const fn of messages){try{fn(topic,data,packet);}catch(error){if(typeof setTimeout==='function')setTimeout(()=>{throw error;},0);}}
    }catch(error){options.onRejected?.(error);}finally{pendingIncoming--;}});
   });return client;
  };mqtt._jiuyuSecure=true;return mqtt;
 }
 const api={allowed,seal,open,install};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else{
  root.JiuyuSyncSecurity=api;
  if(root.mqtt)install(root.mqtt,{onRejected(error){
   try{
    if(typeof root.CustomEvent==='function'&&typeof root.dispatchEvent==='function'){
     root.dispatchEvent(new root.CustomEvent('jiuyu-sync-rejected',{detail:{message:error?.message||String(error)}}));
    }
   }catch(_){}
  }});
 }
})(typeof window!=='undefined'?window:globalThis);

/* 同步配置脚本偶发未执行时自动恢复：页面加载完发现 SyncConfig 不存在，就自动刷新一次（只一次，防止死循环），
   避免页面悄悄退回“本机模式”、现场表现为“点了没反应”。 */
(function(){
 try{
  if(typeof window==='undefined'||typeof document==='undefined'||typeof location==='undefined')return;
  document.addEventListener('DOMContentLoaded',function(){
   if(!document.querySelector('script[src*="sync-config.js"]'))return;      // 本页不使用同步配置
   var key='jiuyu_cfg_retry_'+(location.pathname.split('/').pop()||'index');
   if(window.SyncConfig){try{sessionStorage.removeItem(key);}catch(e){}return;}
   try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1');}catch(e){return;}
   location.reload();
  });
 }catch(e){}
})();
