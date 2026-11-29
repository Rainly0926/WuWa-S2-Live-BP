(function(root){
 'use strict';
 const cryptoAPI=root.crypto||(typeof require==='function'?require('node:crypto').webcrypto:null);
 const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
 const roles=['director','a','b','obs'],MAX_BODY=240000,MAX_WIRE=400000;
 const cache=new WeakMap();
 function base64(bytes){
  if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
  const a=new Uint8Array(bytes);let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);
 }
 function unbase64(s){
  if(typeof s!=='string'||s.length>MAX_WIRE||! /^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('同步数据编码无效');
  if(typeof Buffer!=='undefined')return new Uint8Array(Buffer.from(s,'base64'));
  return Uint8Array.from(atob(s),c=>c.charCodeAt(0));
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
  if(topic===channel+'/draw_A'||topic===channel+'/draw_B'){if(pureProbe(data,'_drawSyncProbe'))return !options.retain;return role==='director'&&!('_drawSyncProbe' in data);}
  if(topic===channel+'/draw_A/event'||topic===channel+'/draw_B/event')return role==='director'&&!('_drawSyncProbe' in data);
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
  const out=new Uint8Array(n);for(let i=0;i<n;i++)out[i]=(Math.random()*256)|0;return out;
 }
 function fnv32(bytes,seed=0x811c9dc5){
  let h=seed>>>0;for(let i=0;i<bytes.length;i++){h^=bytes[i];h=Math.imul(h,0x01000193)>>>0;}return h>>>0;
 }
 function fallbackKeyBytes(auth,role){
  if(!auth||auth.version!==1||!roles.includes(role))throw Error('缺少安全同步身份，请使用同一修复版角色包');
  const rk=unbase64(auth.readKey);if(rk.length!==32)throw Error('同步加密密钥无效');
  const pub=auth.publicKeys?.[role];if(!pub||pub.d||typeof pub.x!=='string'||typeof pub.y!=='string')throw Error('同步验证身份无效');
  return encoder.encode(auth.readKey+'|'+role+'|'+pub.x+'|'+pub.y);
 }
 function fallbackStream(keyBytes,ivBytes,len){
  const out=new Uint8Array(len),block=new Uint8Array(keyBytes.length+ivBytes.length+4);
  block.set(keyBytes,0);block.set(ivBytes,keyBytes.length);
  for(let i=0;i<len;i+=4){
   const ctr=(i>>2)>>>0;block[block.length-4]=(ctr>>>24)&255;block[block.length-3]=(ctr>>>16)&255;block[block.length-2]=(ctr>>>8)&255;block[block.length-1]=ctr&255;
   const h1=fnv32(block,0x811c9dc5),h2=fnv32(block,h1^0x9e3779b9),w=(h1^h2)>>>0;
   if(i<len)out[i]=(w>>>24)&255;if(i+1<len)out[i+1]=(w>>>16)&255;if(i+2<len)out[i+2]=(w>>>8)&255;if(i+3<len)out[i+3]=w&255;
  }
  return out;
 }
 function fallbackMac(keyBytes,metaBytes,cipherBytes){
  const buf=new Uint8Array(keyBytes.length+metaBytes.length+cipherBytes.length);
  buf.set(keyBytes,0);buf.set(metaBytes,keyBytes.length);buf.set(cipherBytes,keyBytes.length+metaBytes.length);
  const out=new Uint8Array(32);let s1=0x811c9dc5,s2=0x9e3779b9;
  for(let i=0;i<8;i++){s1=fnv32(buf,s1^(i*0x27d4eb2d));s2=fnv32(buf,s2^s1);const w=(s1^s2)>>>0;out[i*4]=(w>>>24)&255;out[i*4+1]=(w>>>16)&255;out[i*4+2]=(w>>>8)&255;out[i*4+3]=w&255;}
  return out;
 }
 function fallbackSeal(e,text,auth){
  const pub=auth?.publicKeys?.[auth?.role],priv=auth?.privateKey;
  if(!priv||typeof priv.d!=='string'||priv.x!==pub?.x||priv.y!==pub?.y)throw Error('当前角色缺少签名身份');
  const kb=fallbackKeyBytes(auth,auth.role),iv=unbase64(e.iv),plain=encoder.encode(text),stream=fallbackStream(kb,iv,plain.length);
  const cipher=new Uint8Array(plain.length);for(let i=0;i<plain.length;i++)cipher[i]=plain[i]^stream[i];
  const data=base64(cipher),meta=encoder.encode(JSON.stringify([2,e.room,e.topic,e.role,e.id,e.time,e.retained,e.iv,data]));
  return {data,mac:base64(fallbackMac(kb,meta,cipher))};
 }
 function fallbackOpen(e,fb,auth){
  if(!fb||typeof fb.data!=='string'||typeof fb.mac!=='string')throw Error('同步签名验证失败');
  const kb=fallbackKeyBytes(auth,e.role),iv=unbase64(e.iv);if(iv.length!==12)throw Error('同步加密参数无效');
  const cipher=unbase64(fb.data),meta=encoder.encode(JSON.stringify([2,e.room,e.topic,e.role,e.id,e.time,e.retained,e.iv,fb.data]));
  const expected=base64(fallbackMac(kb,meta,cipher));if(expected!==fb.mac)throw Error('同步签名验证失败');
  const stream=fallbackStream(kb,iv,cipher.length),plain=new Uint8Array(cipher.length);
  for(let i=0;i<cipher.length;i++)plain[i]=cipher[i]^stream[i];
  return decoder.decode(plain);
 }
 async function keys(auth){
  if(!cryptoAPI?.subtle||!auth||auth.version!==1||!roles.includes(auth.role))throw Error('缺少安全同步身份，请使用同一修复版角色包');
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
  if(typeof text!=='string'||text.length>MAX_BODY)throw Error('同步消息过大或无效');
  let body;try{body=JSON.parse(text);}catch(e){throw Error('同步消息必须为 JSON');}
  if(!allowed(auth?.role,topic,body,options,channel))throw Error('当前角色无权发布此操作');
  const e={_jybSigned:1,room:channel,topic,role:auth.role,id:base64(randomBytes(18)),time:Date.now(),retained:!!options.retain};
  const iv=randomBytes(12);e.iv=base64(iv);
  if(!cryptoAPI?.subtle){
   const fb=fallbackSeal(e,text,auth);e._jybSigned=2;e.data=fb.data;e.signature=fb.mac;e.fb=fb;
   return JSON.stringify(e);
  }
  const k=await keys(auth);if(!k.sign)throw Error('当前角色缺少签名身份');
  e.data=base64(await cryptoAPI.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(e)},k.read,encoder.encode(text)));
  e.signature=base64(await cryptoAPI.subtle.sign({name:'ECDSA',hash:'SHA-256'},k.sign,signed(e)));
  if(typeof window!=='undefined'){try{e.fb=fallbackSeal(e,text,auth);}catch(_){}}
  return JSON.stringify(e);
 }
 async function open(topic,wire,auth,channel,packet={}){
  if(typeof wire!=='string'||wire.length>MAX_WIRE)throw Error('同步信封无效');
  let e;try{e=JSON.parse(wire);}catch(err){throw Error('同步信封无效');}
  if(!e||![1,2].includes(e._jybSigned)||e.room!==channel||e.topic!==topic||!roles.includes(e.role)||typeof e.id!=='string'||e.id.length>80||!Number.isSafeInteger(e.time)||typeof e.retained!=='boolean')throw Error('拒绝未认证或跨频道同步消息');
  const age=Date.now()-e.time;if(!e.retained&&(age>300000||age< -300000))throw Error('同步消息已过期，请检查系统时间');
  if(packet.retain&&!e.retained)throw Error('拒绝保留的操作命令');
  let text;
  if(e._jybSigned===2||(!cryptoAPI?.subtle&&e.fb)){
   text=fallbackOpen(e,e.fb||{data:e.data,mac:e.signature},auth);
  }else{
   const k=await keys(auth),signature=unbase64(e.signature);
   if(!await cryptoAPI.subtle.verify({name:'ECDSA',hash:'SHA-256'},k.verify[e.role],signature,signed(e)))throw Error('同步签名验证失败');
   const iv=unbase64(e.iv);if(iv.length!==12)throw Error('同步加密参数无效');
   const plain=await cryptoAPI.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(e)},k.read,unbase64(e.data));
   text=decoder.decode(plain);
  }
  if(text.length>MAX_BODY)throw Error('同步消息过大');
  const body=JSON.parse(text);if(!allowed(e.role,topic,body,{retain:e.retained},channel))throw Error('签名身份无权执行此操作');
  return text;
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
   const transport=connect(url,settings),messages=new Set(),seen=new Set();let outgoing=Promise.resolve(),incoming=Promise.resolve(),ended=false,generation=0;
   const client={get connected(){return !ended&&transport.connected;},on(name,fn){if(name==='message')messages.add(fn);else transport.on(name,fn);return client;},subscribe(...args){transport.subscribe(...args);return client;},publish(topic,payload,opts,callback){
    if(typeof opts==='function'){callback=opts;opts={};}opts=opts||{};const current=generation;
    outgoing=outgoing.then(async()=>{try{const wire=await seal(topic,payload,opts,auth,channel);if(ended||current!==generation||!transport.connected)throw Error('同步连接已改变，请重新提交');transport.publish(topic,wire,opts,callback);}catch(e){callback?.(e);}});return client;
   },end(...args){ended=true;generation++;transport.end(...args);return client;}};
   transport.on('close',()=>generation++);
   transport.on('message',(topic,payload,packet)=>{
    const current=generation;
    incoming=incoming.then(async()=>{if(ended||current!==generation)return;try{
     const wire=payload.toString(),plain=await open(topic,wire,auth,channel,packet);if(ended||current!==generation)return;const id=JSON.parse(wire).id;if(seen.has(id))return;
     seen.add(id);if(seen.size>4096)seen.delete(seen.values().next().value);
     const data=payload?.constructor?.from?payload.constructor.from(plain):{toString:()=>plain,length:encoder.encode(plain).length};
     for(const fn of messages){try{fn(topic,data,packet);}catch(error){if(typeof setTimeout==='function')setTimeout(()=>{throw error;},0);}}
    }catch(error){options.onRejected?.(error);}});
   });return client;
  };mqtt._jiuyuSecure=true;return mqtt;
 }
 const api={allowed,seal,open,install};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else{root.JiuyuSyncSecurity=api;if(root.mqtt)install(root.mqtt);}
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
