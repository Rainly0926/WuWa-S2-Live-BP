(function(){
  'use strict';
  const M=window.BroadcastModel,S=M.sync,key=window.BROADCAST_STATE_KEY||'jiuyu_broadcast_v2';
  const legacyKey=window.BROADCAST_LEGACY_STATE_KEY||key.replace('jiuyu_broadcast_v2','jiuyu_broadcast_v1');
  const topic=window.SYNC_CHANNEL?window.SYNC_CHANNEL+'_broadcast_v2':'';
  const actor=Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);
  let env=S.decode({}),client=null,ready=false,probe=null,syncBlocked=false;
  const writable=!window.SYNC_AUTH||window.SYNC_AUTH.role==='director';
  const listeners=new Set();
  let netStatus=topic?'远程同步连接中':'本机同步模式',status=netStatus;
  function read(){try{const raw=localStorage.getItem(key);return raw?S.decode(JSON.parse(raw)):null;}catch(e){return null;}}
  env=read()||(()=>{try{return S.decode(JSON.parse(localStorage.getItem(legacyKey)||'{}'));}catch(e){return env;}})();
  let blocked=null,writeFailed=false,sendFailed=false,confirmed=false;
  const measured=new WeakMap();
  function sizeOf(value){
    if(!measured.has(value))measured.set(value,S.measure(value));
    return measured.get(value);
  }
  function inspect(base,next){
    const info=sizeOf(next);
    if(!topic||info.bytes<=info.imageLimit)return {...info,blocked:null};
    const old=sizeOf(base);
    // Reserve room for score/scene changes. An already oversized older setup
    // must be able to recover incrementally without losing any other field.
    const hard=info.bytes>info.limit&&info.bytes>=old.bytes;
    const reserve=info.images>old.images&&info.bytes>=old.bytes;
    const reason=hard||reserve?{bytes:info.bytes,allowed:hard?info.limit:info.imageLimit,kind:hard?'limit':'reserve'}:null;
    return {...info,blocked:reason};
  }
  function syncInfo(){
    const info=sizeOf(env);
    const phase=writeFailed?'storage':!topic?'local':info.bytes>info.limit?'oversize':
      !ready||!client?.connected?'offline':env.pending&&writable?(sendFailed?'failed':'sending'):confirmed?'sent':'connected';
    return {...info,groups:{...info.groups},blocked:blocked&&{...blocked},phase,remote:!!topic,
      pending:!!(topic&&writable&&env.pending),ready:!!(ready&&client?.connected)};
  }
  function notify(){listeners.forEach(fn=>fn(M.normalize(env.state),status));}
  function persist(next){
    try{localStorage.setItem(key,JSON.stringify(S.encode(next,true)));writeFailed=false;return true;}
    catch(e){writeFailed=true;status='保存失败：本地空间不足或存储不可用';notify();return false;}
  }
  function send(){
    if(!writable||!ready||!client?.connected||!env.pending)return;
    if(sizeOf(env).bytes>sizeOf(env).limit)return;
    const payload=S.fingerprint(env),transport=client;
    try{transport.publish(topic,payload,{qos:1,retain:true},error=>{
      if(transport!==client)return;
      const stored=read();
      if(!stored||S.fingerprint(stored)!==payload||S.fingerprint(env)!==payload)return;
      if(!env.pending){
        // Another tab can have persisted the ACK before this callback.
        if(!error&&!confirmed&&!stored.pending){confirmed=true;notify();}
        return;
      }
      if(error){sendFailed=true;status='本机已保存，发送失败，可手动重试';notify();return;}
      const acked={...env,pending:false};
      if(persist(acked)){env=acked;confirmed=true;sendFailed=false;status=netStatus;notify();}
    });}catch(e){sendFailed=true;status='本机已保存，发送失败，可手动重试';notify();}
  }
  function accept(raw,fromStorage=false){
    if(typeof raw!=='string'||raw.length>260000)return;
    let data;try{data=JSON.parse(raw);}catch(e){return;}
    if(!data||!M.scenes.includes(data.scene)||!Number.isSafeInteger(data.revision)||data.revision<0)return;
    const incoming=S.decode(data),stored=read(),base=stored?S.merge(env,stored):env;
    const next=S.merge(base,incoming),wire=S.fingerprint(next),remoteWire=S.fingerprint(incoming);
    next.pending=writable&&(wire===remoteWire?(fromStorage?incoming.pending:false):true);
    if(wire===S.fingerprint(env)&&next.pending===env.pending){
      // Matching retained data after a reload confirms this exact snapshot
      // even if no local content changed. Local storage alone proves no delivery.
      if(!fromStorage&&!confirmed&&!next.pending&&wire===remoteWire){confirmed=true;notify();}
      return;
    }
    sendFailed=false;
    confirmed=!fromStorage&&!next.pending&&wire===remoteWire;
    if(fromStorage&&stored&&wire===S.fingerprint(stored)){env={...next,pending:writable&&stored.pending};status=netStatus;notify();send();return;}
    if(persist(next)){env=next;status=netStatus;notify();send();}
    else if(!fromStorage){syncBlocked=true;ready=false;netStatus='本地保存失败，暂停远程发布；修复存储后请刷新';status=netStatus;notify();}
  }
  function currentBase(){
    const stored=read();return stored?S.merge(env,stored):env;
  }
  function edited(base,patch){
    const changes=typeof patch==='function'?patch(M.normalize(base.state)):patch;
    return changes===null?null:S.edit(base,changes,actor,Date.now());
  }
  function commit(makeNext){
    if(!writable){status='只读身份：比分与场景由主导播控制';notify();return false;}
    const base=currentBase(),next=makeNext(base);
    if(next===null)return false;
    blocked=inspect(base,next).blocked;
    if(blocked){
      status='本次未保存，请先优化图片或换用更小的素材';
      notify();return false;
    }
    if(!persist(next))return false;
    env=next;sendFailed=false;status=netStatus;notify();send();return true;
  }
  window.BroadcastSession={
    get:()=>M.normalize(env.state),
    subscribe(fn){listeners.add(fn);fn(M.normalize(env.state),status);return ()=>listeners.delete(fn);},
    syncInfo,
    preview(patch){
      const base=currentBase(),result=inspect(base,edited(base,patch)||base);
      return {...result,groups:{...result.groups}};
    },
    retry(){
      if(!writable||syncInfo().phase!=='failed')return false;
      // Never replay an older tab's failed write over a more recent edit.
      const latest=read();
      if(!latest||S.fingerprint(latest)!==S.fingerprint(env)||!latest.pending)return false;
      sendFailed=false;status=netStatus;notify();send();return true;
    },
    set(patch){return commit(base=>edited(base,patch));},
    counter(kind,action,player=env.state.activeSource,team=env.state['squad'+player]){return commit(base=>S.consume(base,kind,action,actor,Date.now(),player,team));}
  };
  addEventListener('storage',e=>{if(e.key===key)accept(e.newValue,true);});
  if(topic&&window.mqtt){
    let retryTimer=null;
    function scheduleReconnect(){
      if(retryTimer||client)return;
      if(typeof setTimeout==='function')retryTimer=setTimeout(()=>{retryTimer=null;if(!client)connect();},3000);
    }
    function dropAndRetry(transport,msgText){
      if(transport!==client)return;
      ready=false;probe=null;client=null;confirmed=false;sendFailed=false;
      // Never let mqtt.js replay its old retained outgoingStore before our
      // application-level handshake on a reused connection.
      try{transport.end?.(true);}catch(_){}
      netStatus=msgText;status=netStatus;notify();
      scheduleReconnect();
    }
    function connect(){
    if(retryTimer){if(typeof clearTimeout==='function')clearTimeout(retryTimer);retryTimer=null;}
    const transport=mqtt.connect(window.MQTT_BROKER||'wss://broker.emqx.io:8084/mqtt',{clientId:'jyb_show_'+actor,reconnectPeriod:0,keepalive:20,clean:true,resubscribe:false});
    client=transport;
    transport.on('connect',()=>{
      if(transport!==client)return;
      ready=false;syncBlocked=false;probe=actor+'_'+Math.random().toString(36).slice(2);netStatus='远程同步准备中';status=netStatus;notify();
      transport.subscribe(topic,{qos:1},error=>{
        if(transport!==client)return;
        if(error){dropAndRetry(transport,'远程同步订阅失败，正在重连');return;}
        // Echo on the same ordered topic is a barrier after retained delivery.
        // Never overwrite retained state merely because SUBACK has arrived.
        const token=probe;
        try{transport.publish(topic,JSON.stringify({_syncProbe:token}),{qos:1,retain:false},e=>{
          if(e&&probe===token&&transport===client)dropAndRetry(transport,'远程同步握手失败，正在重连');
        });}catch(e){dropAndRetry(transport,'远程同步握手失败，正在重连');}
      });
    });
    transport.on('message',(_,msg)=>{
      if(transport!==client)return;
      const raw=msg.toString();let data;try{data=JSON.parse(raw);}catch(e){return;}
      if(data?._syncProbe){
        if(probe&&data._syncProbe===probe&&!syncBlocked&&client.connected){ready=true;netStatus='远程同步已连接';status=netStatus;notify();send();}
        return;
      }
      accept(raw);
    });
    transport.on('close',()=>dropAndRetry(transport,'远程同步断开，正在重连'));
    transport.on('error',()=>dropAndRetry(transport,'远程同步暂不可用，正在重连'));
    }
    connect();
    try{
      if(typeof addEventListener==='function'){
        addEventListener('online',()=>{if(!client)connect();});
      }
      if(typeof document!=='undefined'&&document.addEventListener){
        document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!client)connect();});
      }
    }catch(_){}
  }
})();
