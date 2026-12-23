// 源码默认离线。正式角色包由 delivery/build_handoff.py 写入新频道和本角色密钥。
// 频道是比赛分组；角色包中的签名密钥负责验证消息权限，请勿混用旧包。
window.SYNC_CHANNEL = '';
(function(){
 let safeBroker='';
 try{
  const rawBroker=new URLSearchParams(location.search).get('broker');
  if(rawBroker){
   const u=new URL(rawBroker);
   if(u.protocol==='wss:'&&u.hostname&&!u.username&&!u.password)safeBroker=u.href;
  }
 }catch(_){}
 window.MQTT_BROKER=safeBroker||window.MQTT_BROKER||'wss://broker.emqx.io:8084/mqtt';
})();

// 可选的 STUN/TURN 配置由部署方提供。
window.ICE_SERVERS = window.ICE_SERVERS || null;
(function(){
 'use strict';
 const q=new URLSearchParams(location.search),local=q.get('local')==='1';
 if(local)window.SYNC_CHANNEL='';
 else if(q.has('channel')&&/^[a-zA-Z0-9_-]{3,100}$/.test(q.get('channel')))window.SYNC_CHANNEL=q.get('channel');
 const channel=window.SYNC_CHANNEL,scope=channel?'__v3::channel::'+channel:'__v3::local';
 window.SYNC_STORAGE_SCOPE=scope;
 // 支持线上 HTTPS 邀请链接（#auth=<base64url>）：凭证仅存于浏览器本地 fragment 与存储，绝不上传服务器。
 (function loadFragmentAuth(){
  if(local||!channel||window['SYNC_AUTH'])return;
  const authKey='jyb_frag_auth::'+channel;
  function decodeBase64Url(str){
   const b64=str.replace(/-/g,'+').replace(/_/g,'/');
   const pad=b64.length%4?'='.repeat(4-(b64.length%4)):'';
   return atob(b64+pad);
  }
  function validAuth(obj){
   return !!(obj&&typeof obj==='object'&&obj.version===1&&['director','a','b','obs'].includes(obj.role)&&typeof obj.readKey==='string'&&obj.publicKeys&&typeof obj.publicKeys==='object');
  }
  try{
   const hash=typeof location!=='undefined'&&typeof location.hash==='string'?location.hash.replace(/^#/,''):'';
   const hp=new URLSearchParams(hash);
   const rawToken=hp.get('auth');
   if(rawToken&&rawToken.length<8000){
    const parsed=JSON.parse(decodeBase64Url(rawToken));
    if(validAuth(parsed)&&(!parsed.channel||parsed.channel===channel)){
     window['SYNC_AUTH']=parsed;
     let storedOk=false;
     try{
      if(typeof sessionStorage!=='undefined'){
       const curSess=JSON.parse(sessionStorage.getItem(authKey)||'null');
       if(!validAuth(curSess)||curSess.role!=='director'||parsed.role==='director'){
        sessionStorage.setItem(authKey,JSON.stringify(parsed));
       }
       storedOk=true;
      }
     }catch(_){}
     try{
      if(typeof localStorage!=='undefined'){
       const existing=JSON.parse(localStorage.getItem(authKey)||'null');
       if(!validAuth(existing)||existing.role!=='director'||parsed.role==='director'){
        localStorage.setItem(authKey,JSON.stringify(parsed));
       }
       storedOk=true;
      }
     }catch(_){}
     try{
      const isBroadcastHost=/\/broadcast\.html$/i.test(location.pathname||'');
      if(storedOk&&!isBroadcastHost&&typeof history!=='undefined'&&typeof history.replaceState==='function'){
       hp.delete('auth');
       const nextHash=hp.toString();
       history.replaceState(null,'',location.pathname+location.search+(nextHash?'#'+nextHash:''));
      }
     }catch(_){}
     return;
    }
   }
  }catch(_){}
  try{
   if(typeof sessionStorage!=='undefined'){
    const cached=JSON.parse(sessionStorage.getItem(authKey)||'null');
    if(validAuth(cached)){window['SYNC_AUTH']=cached;return;}
   }
  }catch(_){}
  try{
   if(typeof localStorage!=='undefined'){
    const persisted=JSON.parse(localStorage.getItem(authKey)||'null');
    if(validAuth(persisted))window['SYNC_AUTH']=persisted;
   }
  }catch(_){}
 })();
 const bases=['wuwa_bp_state','jiuyu_broadcast_v1','jiuyu_broadcast_v2'];
 const keys=['BP_STATE_KEY','BROADCAST_LEGACY_STATE_KEY','BROADCAST_STATE_KEY'];
 bases.forEach((base,i)=>{window[keys[i]]=base+scope;});
 // 只复制明确属于某个旧远程频道的数据，保留原值，且绝不覆盖新版已有状态。
 // 旧 __local 同时可能来自 local=1 或 channel=local，无法安全判定归属；原键留作人工恢复。
 if(channel&&channel!=='local'&&channel!=='wuwa_bp_114514'){
  try{
   bases.forEach(base=>{
    for(const extra of ['', '__conflict_snapshot','__conflict_snapshot_p1','__conflict_snapshot_p2','__conflict_backup','__conflict_id','__conflict_step']){
     const target=base+scope+extra,old=localStorage.getItem(base+'__'+channel+extra);
     if(old!==null&&localStorage.getItem(target)===null)localStorage.setItem(target,old);
    }
   });
  }catch(e){window.SYNC_MIGRATION_WARNING='旧数据保留在原位置；浏览器存储不可写，未迁移。';}
 }
 window.SyncConfig={
  url:function(file,current){
   const target=new URL(file,current||location.href),params=new URL(current||location.href).searchParams;
   for(const key of ['local','channel'])if(params.has(key))target.searchParams.set(key,params.get(key));
   if(params.has('broker')){
    try{const bu=new URL(params.get('broker'));if(bu.protocol==='wss:'&&bu.hostname&&!bu.username&&!bu.password)target.searchParams.set('broker',bu.href);}catch(_){}
   }
   if(!params.has('channel')&&channel)target.searchParams.set('channel',channel);
   return target.href;
  }
 };
})();
