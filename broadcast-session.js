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
  let lastReadRaw=null,lastReadEncoded=null;
  const fpCache=new WeakMap();
  function fpOf(value){
    if(!value||typeof value!=='object')return S.fingerprint(value);
    if(!fpCache.has(value))fpCache.set(value,S.fingerprint(value));
    return fpCache.get(value);
  }
  function read(){
    try{
      const raw=localStorage.getItem(key);
      if(!raw){lastReadRaw=null;lastReadEncoded=null;return null;}
      if(raw===lastReadRaw&&lastReadEncoded)return S.decode(lastReadEncoded);
      const parsed=JSON.parse(raw);
      lastReadRaw=raw;lastReadEncoded=parsed;
      return S.decode(parsed);
    }catch(e){return null;}
  }
  env=read()||(()=>{try{return S.decode(JSON.parse(localStorage.getItem(legacyKey)||'{}'));}catch(e){return env;}})();
  let blocked=null,writeFailed=false,sendFailed=false,confirmed=false;
  let inFlight=null,inFlightTimer=null,lastAckedWire='',lastAckedAt=0,storageSendTimer=null,pendingFastPatch=null,fastRetryTimer=null,publishDebounceTimer=null,publishDebounceBase=null;
  const FAST_PATCH_THRESHOLD=12000;
  function clearPublishDebounce(){
    if(publishDebounceTimer!==null&&typeof clearTimeout==='function')clearTimeout(publishDebounceTimer);
    publishDebounceTimer=null;
    publishDebounceBase=null;
  }
  function flushDebouncedPublish(fallbackBase,nextEnv){
    const base=publishDebounceBase||fallbackBase;
    clearPublishDebounce();
    sendFastPatch(base,nextEnv);
    send();
  }
  const INFLIGHT_TIMEOUT_MS=15000;
  function clearInFlightTimer(){
    if(inFlightTimer!==null&&typeof clearTimeout==='function'){clearTimeout(inFlightTimer);inFlightTimer=null;}
  }
  function clearStorageSendTimer(){
    if(storageSendTimer!==null&&typeof clearTimeout==='function'){clearTimeout(storageSendTimer);storageSendTimer=null;}
  }
  function scheduleStorageFallbackSend(){
    if(!writable||!topic||typeof setTimeout!=='function')return;
    clearStorageSendTimer();
    storageSendTimer=setTimeout(()=>{
      storageSendTimer=null;
      const latest=read();
      if(latest&&latest.pending&&fpOf(latest)===fpOf(env)&&env.pending)send();
    },4500);
  }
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
    try{
      const encoded=S.encode(next,true),raw=JSON.stringify(encoded);
      localStorage.setItem(key,raw);
      lastReadRaw=raw;lastReadEncoded=encoded;
      writeFailed=false;return true;
    }catch(e){writeFailed=true;status='保存失败：本地空间不足或存储不可用';notify();return false;}
  }
  function mergeFastPatch(prev,next){
    if(!next)return prev;
    if(!prev)return next;
    const values={...prev.values};
    const versions={...prev.versions};
    const counters={...prev.counters};
    for(const [field,stamp] of Object.entries(next.versions)){
      const existing=versions[field];
      // A publish callback can arrive after a later edit has already been queued.
      if(existing&&(stamp[0]<existing[0]||(stamp[0]===existing[0]&&stamp[1]<existing[1])))continue;
      versions[field]=stamp;
      values[field]=next.values[field];
      if(next.counters?.[field])counters[field]=next.counters[field];
    }
    const out={_fastPatch:1,revision:Math.max(prev.revision||0,next.revision||0),values,versions};
    if(Object.keys(counters).length)out.counters=counters;
    return out;
  }
  function flushFastPatch(allowRetry=true){
    if(!writable||!ready||!client?.connected||!pendingFastPatch)return;
    const patch=pendingFastPatch,transport=client;
    pendingFastPatch=null;
    function requeue(error){
      if(!error||transport!==client)return;
      pendingFastPatch=mergeFastPatch(patch,pendingFastPatch);
      if(!allowRetry||fastRetryTimer!==null||typeof setTimeout!=='function')return;
      fastRetryTimer=setTimeout(()=>{
        fastRetryTimer=null;
        if(transport===client)flushFastPatch(false);
      },250);
    }
    try{
      transport.publish(topic,JSON.stringify(patch),{qos:1,retain:false},requeue);
    }catch(error){requeue(error);}
  }
  function sendFastPatch(base,next){
    if(!writable||typeof S.extractPatch!=='function')return;
    if(sizeOf(next).bytes<=FAST_PATCH_THRESHOLD)return;
    const patch=S.extractPatch(base,next);
    if(!patch)return;
    pendingFastPatch=mergeFastPatch(pendingFastPatch,patch);
    flushFastPatch();
  }
  function send(){
    if(!writable||!ready||!client?.connected||!env.pending)return;
    const info=sizeOf(env);
    if(info.bytes>info.limit)return;
    const payload=fpOf(env),transport=client;
    if(inFlight&&inFlight.transport===transport&&inFlight.startedAt&&(Date.now()-inFlight.startedAt)>INFLIGHT_TIMEOUT_MS){
      dropAndRetry(transport,'远程同步发送超时，正在重连重发');
      return;
    }
    // 1. 同一连接上相同快照已在发送中时直接去重，避免多标签/回显重复塞满发送队列
    if(inFlight&&inFlight.transport===transport&&inFlight.payload===payload)return;
    // 2. 重型含图全量包（>12KB）仍在发送中时合并排队，等当前包回执后只发最新一帧，避免 200KB 拥塞堆积；
    //    轻量操作已通过 ~400B 的 QoS1 _fastPatch 实时送达所有接收端。
    if(inFlight&&inFlight.transport===transport&&inFlight.bytes>FAST_PATCH_THRESHOLD&&info.bytes>FAST_PATCH_THRESHOLD)return;
    clearStorageSendTimer();
    clearInFlightTimer();
    const ticket={transport,payload,bytes:info.bytes,startedAt:Date.now()};
    inFlight=ticket;
    if(typeof setTimeout==='function'){
      inFlightTimer=setTimeout(()=>{
        inFlightTimer=null;
        if(inFlight===ticket&&client===transport)dropAndRetry(transport,'远程同步发送超时，正在重连重发');
      },INFLIGHT_TIMEOUT_MS);
    }
    try{transport.publish(topic,payload,{qos:1,retain:true},error=>{
      const wasActive=inFlight===ticket;
      if(wasActive){inFlight=null;clearInFlightTimer();}
      if(transport!==client)return;
      const stored=read();
      const curPayload=fpOf(env);
      if(!stored||fpOf(stored)!==payload||curPayload!==payload){
        // 若发送期间产生了更新的状态，立刻续发最新一帧
        if(wasActive&&env.pending&&curPayload!==payload)send();
        return;
      }
      if(!env.pending){
        // Another tab can have persisted the ACK before this callback.
        if(!error&&!confirmed&&!stored.pending){confirmed=true;pendingFastPatch=null;lastAckedWire=payload;lastAckedAt=Date.now();notify();}
        return;
      }
      if(error){sendFailed=true;status='本机已保存，发送失败，可手动重试';notify();return;}
      const acked={...env,pending:false};
      if(persist(acked)){env=acked;confirmed=true;sendFailed=false;pendingFastPatch=null;lastAckedWire=payload;lastAckedAt=Date.now();status=netStatus;notify();}
    });}catch(e){if(inFlight===ticket){inFlight=null;clearInFlightTimer();}sendFailed=true;status='本机已保存，发送失败，可手动重试';notify();}
  }
  function accept(raw,fromStorage=false,packet=null){
    if(typeof raw!=='string'||raw.length>260000)return;
    let data;try{data=JSON.parse(raw);}catch(e){return;}
    if(!fromStorage&&data&&data._fastPatch===1&&typeof S.applyPatch==='function'){
      const stored=read(),base=stored?S.merge(env,stored):env;
      const patched=S.applyPatch(base,data);
      if(!patched)return;
      // 保留原有的 pending 标记：只读接收端立即生效切场/比分，主导播自身若仍在发全量包不打断
      patched.pending=writable&&base.pending;
      if(persist(patched)){env=patched;status=netStatus;notify();}
      return;
    }
    if(!data||!M.scenes.includes(data.scene)||!Number.isSafeInteger(data.revision)||data.revision<0)return;
    const incoming=S.decode(data),stored=read(),base=stored?S.merge(env,stored):env;
    const baseWire=fpOf(base),next=S.merge(base,incoming),wire=fpOf(next),remoteWire=fpOf(incoming);
    const echoedInFlight=!fromStorage&&inFlight?.transport===client&&inFlight?.payload===remoteWire;
    if(echoedInFlight){inFlight=null;clearInFlightTimer();}
    // 非 retained 的迟到旧回显（没有任何新字段且本机已发/正在发更新快照）绝不重新置 pending=true，彻底杜绝发送中<->已连接死循环
    const isStaleLiveEcho=!fromStorage&&ready&&!packet?.retain&&wire===baseWire&&wire!==remoteWire&&(
      echoedInFlight||(inFlight&&inFlight.transport===client&&inFlight.payload===wire)||
      (lastAckedWire===wire&&(Date.now()-lastAckedAt)<15000)
    );
    if(isStaleLiveEcho){if(echoedInFlight)send();return;}
    next.pending=writable&&(wire===remoteWire?(fromStorage?incoming.pending:false):true);
    if(wire===fpOf(env)&&next.pending===env.pending){
      // Matching retained data after a reload confirms this exact snapshot
      // even if no local content changed. Local storage alone proves no delivery.
      if(!fromStorage&&!confirmed&&!next.pending&&wire===remoteWire){confirmed=true;lastAckedWire=wire;lastAckedAt=Date.now();clearStorageSendTimer();notify();}
      if(echoedInFlight&&env.pending)send();
      return;
    }
    sendFailed=false;
    confirmed=!fromStorage&&!next.pending&&wire===remoteWire;
    if(confirmed){lastAckedWire=wire;lastAckedAt=Date.now();clearStorageSendTimer();}
    if(fromStorage&&stored&&wire===fpOf(stored)){
      env={...next,pending:writable&&stored.pending};status=netStatus;notify();
      // 同浏览器另一标签（如 studio.html）刚写入 pending=true 时由写入标签自己发送；
      // 本标签（如 control.html）不抢发重复 200KB 大包，仅挂 4.5s 兜底重发防止写入标签意外关闭。
      if(env.pending)scheduleStorageFallbackSend();else clearStorageSendTimer();
      return;
    }
    if(persist(next)){
      env=next;status=netStatus;notify();
      if(fromStorage&&env.pending)scheduleStorageFallbackSend();else send();
    }
    else if(!fromStorage){syncBlocked=true;ready=false;netStatus='本地保存失败，暂停远程发布；修复存储后请刷新';status=netStatus;notify();}
  }
  function currentBase(){
    const stored=read();return stored?S.merge(env,stored):env;
  }
  function edited(base,patch,opts=null){
    const changes=typeof patch==='function'?patch(M.normalize(base.state)):patch;
    if(changes===null)return null;
    const forceFields=opts&&opts.force&&changes&&typeof changes==='object'?Object.keys(changes):null;
    return S.edit(base,changes,actor,Date.now(),forceFields);
  }
  function commit(makeNext,opts=null){
    if(!writable){status='只读身份：比分与场景由主导播控制';notify();return false;}
    const base=currentBase(),next=makeNext(base);
    if(next===null)return false;
    blocked=inspect(base,next).blocked;
    if(blocked){
      status='本次未保存，请先优化图片或换用更小的素材';
      notify();return false;
    }
    if(!persist(next))return false;
    env=next;sendFailed=false;confirmed=false;clearStorageSendTimer();status=netStatus;notify();
    const waitMs=Number(opts?.debouncePublish)||0;
    if(waitMs>0&&typeof setTimeout==='function'){
      if(publishDebounceBase===null)publishDebounceBase=base;
      if(publishDebounceTimer!==null&&typeof clearTimeout==='function')clearTimeout(publishDebounceTimer);
      publishDebounceTimer=setTimeout(()=>{
        publishDebounceTimer=null;
        const firstBase=publishDebounceBase||base;
        publishDebounceBase=null;
        sendFastPatch(firstBase,env);
        send();
      },Math.min(1000,waitMs));
      return true;
    }
    flushDebouncedPublish(base,next);
    return true;
  }
  window.BroadcastSession={
    get:()=>M.normalize(env.state),
    subscribe(fn){listeners.add(fn);fn(M.normalize(env.state),status);return ()=>listeners.delete(fn);},
    syncInfo,
    flushPublish(){if(publishDebounceTimer!==null){flushDebouncedPublish(env,env);return true;}return false;},
    preview(patch){
      const base=currentBase(),result=inspect(base,edited(base,patch)||base);
      return {...result,groups:{...result.groups}};
    },
    retry(){
      if(!writable||syncInfo().phase!=='failed')return false;
      // Never replay an older tab's failed write over a more recent edit.
      const latest=read();
      if(!latest||fpOf(latest)!==fpOf(env)||!latest.pending)return false;
      clearPublishDebounce();
      sendFailed=false;status=netStatus;notify();send();return true;
    },
    set(patch,opts){return commit(base=>edited(base,patch,opts),opts);},
    counter(kind,action,player=env.state.activeSource,team=env.state['squad'+player]){return commit(base=>S.consume(base,kind,action,actor,Date.now(),player,team));}
  };
  addEventListener('storage',e=>{if(e.key===key)accept(e.newValue,true);});
  try{
    addEventListener('jiuyu-sync-rejected',e=>{
      const detail=e?.detail?.message;
      if(detail){status='同步被拒绝：'+detail;notify();}
    });
  }catch(_){}
  let retryTimer=null,probeTimer=null;
  function clearProbe(){
    probe=null;
    if(probeTimer!==null&&typeof clearTimeout==='function')clearTimeout(probeTimer);
    probeTimer=null;
  }
  function scheduleReconnect(){
    if(retryTimer||client)return;
    if(typeof setTimeout==='function')retryTimer=setTimeout(()=>{retryTimer=null;if(!client)connect();},3000);
  }
  function dropAndRetry(transport,msgText){
    if(transport!==client)return;
    ready=false;clearProbe();client=null;confirmed=false;sendFailed=false;inFlight=null;clearInFlightTimer();clearStorageSendTimer();clearPublishDebounce();
    if(fastRetryTimer!==null&&typeof clearTimeout==='function'){clearTimeout(fastRetryTimer);fastRetryTimer=null;}
    // Never let mqtt.js replay its old retained outgoingStore before our
    // application-level handshake on a reused connection.
    try{transport.end?.(true);}catch(_){}
    netStatus=msgText;status=netStatus;notify();
    scheduleReconnect();
  }
  function connect(){
  if(retryTimer){if(typeof clearTimeout==='function')clearTimeout(retryTimer);retryTimer=null;}
  const transport=mqtt.connect(window.MQTT_BROKER||'wss://broker.emqx.io:8084/mqtt',{clientId:'jyb_show_'+actor,reconnectPeriod:0,keepalive:20,connectTimeout:10000,clean:true,resubscribe:false});
  client=transport;
  transport.on('connect',()=>{
    if(transport!==client)return;
    ready=false;syncBlocked=false;clearProbe();probe=actor+'_'+Math.random().toString(36).slice(2);
    const token=probe;
    if(typeof setTimeout==='function')probeTimer=setTimeout(()=>{
      if(transport===client&&probe===token)dropAndRetry(transport,'远程同步核对超时，正在重连');
    },5000);
    netStatus='远程同步准备中';status=netStatus;notify();
    transport.subscribe(topic,{qos:1},error=>{
      if(transport!==client||probe!==token)return;
      if(error){dropAndRetry(transport,'远程同步订阅失败，正在重连');return;}
      // Echo on the same ordered topic is a barrier after retained delivery.
      // Never overwrite retained state merely because SUBACK has arrived.
      try{transport.publish(topic,JSON.stringify({_syncProbe:token}),{qos:1,retain:false},e=>{
        if(e&&probe===token&&transport===client)dropAndRetry(transport,'远程同步握手失败，正在重连');
      });}catch(e){dropAndRetry(transport,'远程同步握手失败，正在重连');}
    });
  });
  transport.on('message',(_,msg,packet)=>{
    if(transport!==client)return;
    const raw=msg.toString();let data;try{data=JSON.parse(raw);}catch(e){return;}
    if(data?._syncProbe){
      if(probe&&data._syncProbe===probe&&!syncBlocked&&client.connected){clearProbe();ready=true;netStatus='远程同步已连接';status=netStatus;notify();flushFastPatch();send();}
      return;
    }
    accept(raw,false,packet);
  });
  transport.on('close',()=>dropAndRetry(transport,'远程同步断开，正在重连'));
  transport.on('error',()=>dropAndRetry(transport,'远程同步暂不可用，正在重连'));
  }
  if(topic&&window.mqtt){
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
