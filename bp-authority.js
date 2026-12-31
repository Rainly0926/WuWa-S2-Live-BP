/* One director commits BP state. Players send idempotent, versioned commands only. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.BpAuthority=api;})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 const copy=value=>JSON.parse(JSON.stringify(value));
 const canonical=value=>JSON.stringify(value,(_,v)=>{if(v&&typeof v==='object'&&!Array.isArray(v)){const o=Object.create(null);for(const k of Object.keys(v).sort()){Object.defineProperty(o,k,{value:v[k],enumerable:true,writable:true,configurable:true});}return o;}return v;});
 const cleanShallow=value=>{const next={...value};delete next.selected;delete next._bpLocalPending;delete next._bpLocalArbitration;return next;};
 const clean=value=>{const next=copy(value);delete next.selected;delete next._bpLocalPending;delete next._bpLocalArbitration;return next;};
 const valid=(s,seqFn)=>s&&Number.isSafeInteger(s.step)&&s.step>=0&&(!seqFn||s.step<=seqFn(s).length)&&['p1bans','p2bans','p1picks','p2picks'].every(k=>s[k]===undefined||Array.isArray(s[k]))&&(s.bpTimeline===undefined||Array.isArray(s.bpTimeline));
 const isDecider=mode=>{
  const r=(typeof window==='object'&&window.JiuyuBPRules)||(typeof globalThis==='object'&&globalThis.JiuyuBPRules);
  if(r?.isDeciderMode)return r.isDeciderMode(mode);
  return mode==='decider'||mode==='decider_p1first'||mode==='decider_p2first';
 };
 const authority=s=>s?._authority;
 const hasAuthority=s=>typeof authority(s)?.owner==='string'&&Number.isSafeInteger(authority(s)?.term)&&authority(s).term>0&&Number.isSafeInteger(s._revision)&&s._revision>=0&&Number.isSafeInteger(s._bpVersion)&&s._bpVersion>=0;
 const bpPart=s=>canonical(['mode','step','done','p1bans','p2bans','p1picks','p2picks','bpTimeline'].map(k=>s[k]));
 const contentPart=value=>{const n=cleanShallow(value);delete n.preview;delete n._authority;delete n._revision;delete n.epoch;delete n._sentAt;delete n._bpOps;delete n._bpResults;return canonical(n);};
 function directorClientId(channel){let h=2166136261;for(let i=0;i<channel.length;i++)h=Math.imul(h^channel.charCodeAt(i),16777619);return 'jyb_director_'+(h>>>0).toString(16);}
 function create(o){
  const owner='director_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2),role=o.role,isDirector=role==='director'&&!o.asPlayer,channel=o.channel,storage=o.storage,key=o.key;
  let state=clean(o.initial),stateSeq=0,pending=false,arbitrationPending=false,frozenStep=null,frozenReason=null,pendingCommand=null,client=null,ready=false,owned=false,wantOwner=false,frozen=false,probe=null,probeTimer=null,lastRemote=null,claimTerm=0,reconnectTimer=null,currentPlayer=o.player||(role==='b'?2:1);
  function commandKeyFor(player){return key+'__command_'+(isDirector?'director':o.asPlayer&&role==='director'?'p'+(player||currentPlayer):(o.player||role));}
  function loadPendingCommand(){try{return JSON.parse(storage.getItem(commandKeyFor(currentPlayer))||'null');}catch(e){frozen=true;frozenReason='conflict';return null;}}
  try{const saved=JSON.parse(storage.getItem(key)||'null');if(saved&&valid(saved)){state=clean(hasAuthority(saved)?saved:{...o.initial,...saved});pending=saved._bpLocalPending===true;arbitrationPending=pending&&saved._bpLocalArbitration===true;}}
  catch(e){frozen=true;frozenReason='conflict';}
  pendingCommand=loadPendingCommand();
  function status(text,extra={}){o.onStatus?.(text,{ready,owned,frozen,pending,pendingCommand:!!pendingCommand,connected:!!client?.connected,...extra});}
  // Another tab can advance the shared localStorage without this page receiving
  // the corresponding MQTT message yet. Never submit from a stale snapshot.
  function cacheCurrent(){try{
   const cached=JSON.parse(storage.getItem(key)||'null');
   if(hasAuthority(cached)&&hasAuthority(state)){
    const a=authority(cached),b=authority(state);
    if(a.term>b.term||(a.term===b.term&&(a.owner!==b.owner||cached._revision>state._revision||(cached._revision===state._revision&&canonical(cleanShallow(cached))!==canonical(state))))){
     const aheadOnly=a.term>b.term||(a.term===b.term&&a.owner===b.owner&&cached._revision>state._revision);
     // 同机只读控台或仅预览/元数据领先时直接跟随缓存，不误冻结整场 BP
     if(isDirector&&!owned&&aheadOnly){state=clean(cached);pending=false;arbitrationPending=false;return true;}
     if(isDirector&&owned&&a.term===b.term&&a.owner===b.owner&&cached._revision>state._revision&&contentPart(cached)===contentPart(state)){
      state=clean(cached);pending=false;return true;
     }
     freeze('● 本机缓存已变化，请暂停并核对主导播状态',clean(cached),aheadOnly?'cache_ahead':'conflict');return false;
    }
   }
   return true;
  }catch(e){freeze('● 本机缓存不可读取，请暂停并检查存储',null,'conflict');return false;}}
  function persist(next,isPending){try{const cached=JSON.parse(storage.getItem(key)||'null');
    if(hasAuthority(cached)&&hasAuthority(next)){const a=authority(cached),b=authority(next);if(a.term>b.term||(a.term===b.term&&(a.owner!==b.owner||cached._revision>next._revision||(cached._revision===next._revision&&canonical(cleanShallow(cached))!==canonical(cleanShallow(next)))))){const aheadOnly=a.term>b.term||(a.term===b.term&&a.owner===b.owner&&cached._revision>next._revision);if(isDirector&&!owned&&aheadOnly){storage.setItem(key,JSON.stringify({...cleanShallow(cached),_bpLocalPending:false,_bpLocalArbitration:false}));return true;}freeze(aheadOnly?'● 本机缓存已领先，等待同步最新状态':'● 本机缓存已有更新的主导播状态，请暂停核对',clean(cached),aheadOnly?'cache_ahead':'conflict');return false;}}
    storage.setItem(key,JSON.stringify({...cleanShallow(next),_bpLocalPending:isPending,_bpLocalArbitration:isPending&&arbitrationPending}));return true;}catch(e){status('● 保存失败：本地存储不可用，操作未提交');return false;}}
  function emit(live=false,previewOnly=false){o.onState?.(copy(state),{live:!!live,previewOnly});}
  function freeze(message,incoming,reason='conflict'){
   if(!frozen&&incoming){const diff=(Array.isArray(state.bpTimeline)?state.bpTimeline:[]).find(a=>Array.isArray(incoming.bpTimeline)&&incoming.bpTimeline.some(b=>b?.step===a?.step&&canonical(a.char)!==canonical(b.char)));frozenStep=Number.isInteger(diff?.step)?diff.step:null;}
   frozen=true;frozenReason=reason||'conflict';o.onConflict?.(incoming?copy(incoming):null);status(message||'● 状态冲突，请暂停并由主导播核对');}
  function send(){
   if(!owned||!ready||!client?.connected||!pending||frozen)return;
   const payload=JSON.stringify(state),transport=client,sentSeq=stateSeq;
   try{transport.publish(channel,payload,{qos:1,retain:true},error=>{
    if(transport!==client)return;
    if(error){status('● 主导播状态已保存，远程同步待重试；请暂停');return;}
    if(sentSeq===stateSeq&&persist(state,false)){pending=false;arbitrationPending=false;status('● 主导播已连接 · '+channel);}
   });}catch(e){status('● 主导播状态已保存，远程同步待重试；请暂停');}
  }
  function commit(candidate,{arbitration=false,previewOnly=false}={}){
   // 必须已完成同步核对（ready）、已占用主导播（owned）且已连网，才允许写入；否则页面刚加载时自动禁用等操作会
   // 在核对远端状态之前就写出本机状态，造成缓存冲突而永久冻结（实测：禁用计时已超时时刷新导播页）。
   if(!isDirector||!ready||!owned||!client?.connected)return false;
   if(frozen&&!arbitration)return false;
   if(arbitrationPending&&pending&&!arbitration)return false;
   if(!arbitration&&!cacheCurrent())return false;
   const next=clean(candidate),bpChanged=bpPart(next)!==bpPart(state);
   if(bpChanged)delete next.preview;
   let cached=null;
   if(arbitration){try{cached=JSON.parse(storage.getItem(key)||'null');}catch(_){cached=null;}}
   if(arbitration){
    let maxTerm=Math.max(claimTerm||0,authority(state)?.term||0,hasAuthority(lastRemote)?authority(lastRemote).term:0,hasAuthority(cached)?authority(cached).term:0,1);
    if((hasAuthority(cached)&&authority(cached).term===maxTerm&&authority(cached).owner!==owner)||(hasAuthority(lastRemote)&&authority(lastRemote).term===maxTerm&&authority(lastRemote).owner!==owner))maxTerm++;
    claimTerm=maxTerm;
   }
   const maxRev=arbitration?Math.max(state._revision||0,hasAuthority(lastRemote)?(lastRemote._revision||0):0,hasAuthority(cached)?(cached._revision||0):0):(state._revision||0);
   next._authority={owner,term:claimTerm||authority(state)?.term||1};
   next._revision=maxRev+1;
   next._bpVersion=(state._bpVersion||0)+(bpChanged?1:0);
   next.epoch=Math.max(state.epoch||0,next.epoch||0,arbitration&&lastRemote?.epoch?lastRemote.epoch:0,arbitration&&Number.isInteger(cached?.epoch)?cached.epoch:0)+1;
   next._sentAt=Date.now();
   if(arbitration)next.conflict=false;
   const previousArbitration=arbitrationPending;arbitrationPending=arbitration;
   if(!persist(next,true)){arbitrationPending=previousArbitration;return false;}
   state=next;stateSeq++;pending=true;if(arbitration){frozen=false;frozenReason=null;frozenStep=null;}
   if(client?.connected)send();
   emit(true,previewOnly);
   return true;
  }
  function commandResult(command,accepted,reason,candidate=state){
   const next=copy(candidate);next._bpResults={...(next._bpResults||{}),[command.player]:{id:command.id,accepted,reason}};
   next._bpOps={...(next._bpOps||{}),[command.id]:true};
   const ids=Object.keys(next._bpOps);for(const id of ids.slice(0,Math.max(0,ids.length-64)))delete next._bpOps[id];
   return commit(next);
  }
  // 点选预览：选手/导播点选角色（尚未锁定）时，把“正在选择”写入状态，供播出端先显示该角色；不改变 BP 进度。
  function setPreview(player,hero){
   const cur=o.sequence(state)[state.step];
   if(state.preview&&state.preview.step===state.step&&state.preview.player===player&&state.preview.phase===cur?.phase&&state.preview.char?.name===hero.name)return false;
   const next=copy(state);next.preview={player,step:state.step,...(cur?.phase?{phase:cur.phase}:{}),char:{name:hero.name},at:Date.now()};return commit(next,{previewOnly:true});
  }
  function applyPreview(player,command){
   if(command.owner!==owner||command.term!==authority(state)?.term)return;
   const cur=o.sequence(state)[state.step];
   if(state.done||!cur||cur.player!==player||command.expectedStep!==state.step)return;
   const name=typeof command.char==='string'?command.char:command.char?.name;
   const hero=o.character(name);
   if(!hero)return;
   const decider=isDecider(state.mode);
   const ownPool=cur.player===1?['p1picks']:['p2picks'];
   const used=(decider?ownPool:['p1bans','p2bans','p1picks','p2picks']).some(k=>(state[k]||[]).some(c=>(typeof c==='string'?c:c?.name)===hero.name));
   if(used)return;
   setPreview(player,hero);
  }
  function preview(player,hero){
   if(!hero||!hero.name)return false;
   if(isDirector){
    if(!owned||!ready||frozen)return false;
    const cur=o.sequence(state)[state.step];if(state.done||!cur)return false;
    return setPreview(cur.player,hero);
   }
   if((role!=='director'&&role!==(player===1?'a':'b'))||!ready||!client?.connected||frozen||!hasAuthority(state))return false;
   const command={_bpPreview:true,id:'pv_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2),player,owner:authority(state).owner,term:authority(state).term,expectedStep:state.step,char:hero.name};
   try{client.publish(channel+'_bp_cmd_p'+player,JSON.stringify(command),{qos:0,retain:false});return true;}catch(e){return false;}
  }
  function handleCommand(topic,command){
   if(!isDirector||!owned||!ready||!client?.connected||frozen||(arbitrationPending&&pending)||!(command?._bpCommand||command?._bpPreview))return;
   const player=(topic===channel+'_bp_cmd_p1'||topic===channel+'_bp_preview_p1')?1:(topic===channel+'_bp_cmd_p2'||topic===channel+'_bp_preview_p2')?2:0;
   if(!player||command.player!==player||typeof command.id!=='string'||!command.id||command.id.length>=160||Object.hasOwn(state._bpOps||{},command.id))return;
   if(command._bpPreview){applyPreview(player,command);return;}
   if(command.owner!==owner||command.term!==authority(state)?.term){commandResult(command,false,'主导播已变化，请核对后重新选择');return;}
   const seq=o.sequence(state),cur=seq[state.step];
   if(command.expectedStep!==state.step||command.expectedBpVersion!==(state._bpVersion||0)||state.done||!cur||cur.player!==player){commandResult(command,false,'回合或版本已变化，请核对当前回合');return;}
   const name=typeof command.char==='string'?command.char:command.char?.name;
   const hero=o.character(name);
   const decider=isDecider(state.mode);// 决胜局允许双方镜像选角，但禁止同一方重复选同一角色
   const ownPool=cur.player===1?['p1picks']:['p2picks'];
   const used=hero&&(decider?ownPool:['p1bans','p2bans','p1picks','p2picks']).some(k=>(state[k]||[]).some(c=>(typeof c==='string'?c:c?.name)===hero.name));
   if(!hero||used){commandResult(command,false,'角色无效或已被使用');return;}
   if((cur.phase==='ban'||cur.phase==='pick')&&Number.isFinite(state.timerStart)&&state.timerStart>0&&state.timerDuration>0&&Date.now()>=state.timerStart+state.timerDuration*1000){commandResult(command,false,cur.phase==='ban'?'禁用时间已到，请等待主导播':'选择时间已到，请等待主导播');return;}
   const next=copy(state),arr='p'+player+(cur.phase==='ban'?'bans':'picks');
   next[arr]=[...(next[arr]||[]),copy(hero)];next.bpTimeline=[...(Array.isArray(next.bpTimeline)?next.bpTimeline:[]),{step:state.step,player,phase:cur.phase,char:copy(hero),operationId:command.id}];
   next.step++;next.done=next.step>=seq.length;next.timerStart=Date.now();commandResult(command,true,'已锁定',next);
  }
  function settleCommand(){
   if(!pendingCommand)return;
   const command=pendingCommand,latest=state._bpResults?.[command.player];
   let result=latest?.id===command.id?latest:null;
   // A subsequent command can replace the per-player response before a reconnect.
   if(!result&&hasAuthority(state)&&state.step>command.expectedStep&&state.bpTimeline?.some(entry=>
    entry?.operationId===command.id&&entry.step===command.expectedStep&&entry.player===command.player&&
    (typeof entry.char==='string'?entry.char:entry.char?.name)===command.char)){
    result={id:command.id,accepted:true,reason:'已锁定'};
   }
   if(result){
    try{storage.removeItem(commandKeyFor(pendingCommand.player));pendingCommand=null;}catch(e){status('● 结果已收到，但本机请求标记保存失败，请刷新核对');return;}
    o.onCommandResult?.(result);status(result.accepted?'● 主导播已确认锁定':'● 请求未执行：'+result.reason);
   }else if(authority(state)?.owner!==pendingCommand.owner||authority(state)?.term!==pendingCommand.term||state.step!==pendingCommand.expectedStep||state._bpVersion!==pendingCommand.expectedBpVersion){status('● 待确认请求的回合已变化，请核对后清除本机请求',{turnChanged:true});}
  }
  function accept(incoming,live=false){
   if(!valid(incoming,o.sequence))return;
   incoming=clean(incoming);lastRemote=incoming;
   if(!hasAuthority(incoming)){
    if(hasAuthority(state))return;
    if(pending&&canonical(incoming)!==canonical(state)){freeze('● 旧版待同步状态有冲突，请先与裁判核对',incoming);return;}
   }else if(hasAuthority(state)){
    const a=authority(state),b=authority(incoming);
    if(b.term<a.term)return;
    if(b.term===a.term&&b.owner!==a.owner){freeze('● 相同主导播任期存在不同占用者，请暂停核对',incoming);return;}
    if(b.term===a.term&&incoming._revision<state._revision)return;
    if(b.term===a.term&&incoming._revision===state._revision){
     if(canonical(incoming)!==canonical(state)){freeze('● 相同状态版本内容不同，请暂停并由裁判裁决',incoming);return;}
     if(pending&&persist(state,false)){pending=false;arbitrationPending=false;}settleCommand();return;
    }
    if(owned&&b.owner!==owner){owned=false;status('● 已被另一主导播接管；本页只读');}
    if(pending&&b.owner===a.owner&&b.term===a.term&&incoming._revision<state._revision)return;
   }
   if(pending&&canonical(state)!==canonical(incoming)){
    // 若本机未确认提交仅是预览或版本元数据（所有禁选、比分、队名内容完全一致），直接接受新状态，避免同机多窗或连点误冻结
    if(!arbitrationPending&&contentPart(state)===contentPart(incoming)){
     pending=false;
    }else{
     freeze('● 本机有未确认提交，请暂停并核对远端状态',incoming);return;
    }
   }
   if(!persist(incoming,false)){if(!frozen){ready=false;freeze('● 本地保存失败，请暂停并修复存储',incoming);}return;}
   const resolution=incoming._bpResolution,entry=Array.isArray(incoming.bpTimeline)?incoming.bpTimeline.find(e=>e?.step===resolution?.step):null,arb=incoming.arbitrations?.[resolution?.step];
   const name=c=>typeof c==='string'?c:c?.name;
   const resolved=frozen&&typeof resolution?.id==='string'&&resolution.id&&Number.isInteger(resolution.step)&&incoming.conflict===false&&incoming.epoch>(state.epoch||0)&&
    (frozenStep===null||resolution.step===frozenStep)&&(!entry||(arb?.conflictId===resolution.id&&name(entry.char)===arb.settledChar));
   const cacheRecovered=frozen&&frozenReason==='cache_ahead'&&hasAuthority(incoming)&&incoming.conflict!==true;
   state=incoming;stateSeq++;pending=false;arbitrationPending=false;
   if(resolved||cacheRecovered){frozen=false;frozenReason=null;frozenStep=null;o.onResolved?.(resolved?resolution:null);status(isDirector?(owned?'● 主导播已连接 · '+channel:'● 本页只读；确认后点击成为／接管主导播'):'● 已连接主导播 · '+channel);}
   emit(live);settleCommand();
  }
  function clearReconnect(){if(reconnectTimer&&typeof clearTimeout==='function'){clearTimeout(reconnectTimer);reconnectTimer=null;}}
  function clearProbe(){
   probe=null;
   if(probeTimer!==null&&typeof clearTimeout==='function')clearTimeout(probeTimer);
   probeTimer=null;
  }
  function scheduleWatchReconnect(){
   if(wantOwner||reconnectTimer||typeof setTimeout!=='function')return;
   reconnectTimer=setTimeout(()=>{reconnectTimer=null;if(!client&&!wantOwner)connect(false);},3000);
  }
  function dropAndRetry(transport,message){
   if(client!==transport)return;
   ready=false;owned=false;clearProbe();client=null;o.onClient?.(null);
   try{transport.end?.(true);}catch(_){}
   status(message);
   scheduleWatchReconnect();
  }
  function connect(asOwner=false){
   clearReconnect();clearProbe();
   wantOwner=!!asOwner;
   const old=client;client=null;old?.end?.(true);ready=false;owned=false;lastRemote=null;
   let transport;
   try{transport=o.mqtt.connect(o.broker,{clientId:asOwner?directorClientId(channel):'jyb_bp_watch_'+Math.random().toString(36).slice(2),reconnectPeriod:0,clean:true,resubscribe:false,keepalive:20,connectTimeout:10000});}
   catch(e){status(asOwner?'● 同步连接失败，请检查网络后恢复主导播':'● 同步连接失败，正在重试');if(!asOwner)scheduleWatchReconnect();return;}
   client=transport;o.onClient?.(client);
   transport.on('connect',()=>{
    if(client!==transport)return;
    ready=false;clearProbe();
    const token=owner+'_'+Math.random().toString(36).slice(2);probe=token;
    if(typeof setTimeout==='function'){
     probeTimer=setTimeout(()=>{
      if(client===transport&&probe===token)dropAndRetry(transport,asOwner?'● 同步核对超时，请点击恢复／接管主导播':'● 同步核对超时，正在重连');
     },5000);
     probeTimer?.unref?.();
    }
    status('● 正在核对远端 BP 状态');
    const topics=asOwner?[channel,channel+'_bp_cmd_p1',channel+'_bp_cmd_p2',channel+'_bp_preview_p1',channel+'_bp_preview_p2']:[channel];
    transport.subscribe(topics,{qos:1},error=>{
     if(client!==transport||probe!==token)return;
     if(error){dropAndRetry(transport,asOwner?'● 同步订阅失败，请重新连接':'● 同步订阅失败，正在重连');return;}
     transport.publish(channel,JSON.stringify({_bpSyncProbe:token}),{qos:1,retain:false},e=>{
      if(e&&probe===token){dropAndRetry(transport,asOwner?'● 同步核对失败，请重新连接':'● 同步核对失败，正在重连');}
     });
    });
   });
   transport.on('message',(topic,message,packet)=>{
    if(transport!==client||message.length>200000)return;let incoming;try{incoming=JSON.parse(message.toString());}catch(e){return;}
    if(incoming?._bpSyncProbe){
     if(topic!==channel||incoming._bpSyncProbe!==probe||!transport.connected)return;
     clearProbe();ready=true;
     if(asOwner){
      owned=true;claimTerm=Math.max(authority(state)?.term||0,authority(lastRemote)?.term||0,claimTerm)+1;
      if(!frozen){
       if(pending){
        // 唯一导播上次提交未发出（断网/关页面）：若远端没有更新的有效业务状态、或任期落后、或实际内容完全一致，直接平滑恢复，避免误冻结。
        const rA=authority(lastRemote),sA=authority(state);
        const sameContent=!!lastRemote&&contentPart(lastRemote)===contentPart(state);
        const remoteOlderTerm=!!rA&&!!sA&&rA.term<sA.term;
        const remoteSameOrOlderRev=!!rA&&!!sA&&rA.term===sA.term&&(lastRemote._revision||0)<=(state._revision||0);
        const remoteNotNewer=!lastRemote||!hasAuthority(lastRemote)||remoteOlderTerm||remoteSameOrOlderRev||sameContent;
        if(!arbitrationPending&&remoteNotNewer){
         status('● 检测到上次未发出的提交，正在补发');
         const remoteIsNewerMeta=sameContent&&hasAuthority(lastRemote)&&rA&&(!sA||rA.term>sA.term||(rA.term===sA.term&&(lastRemote._revision||0)>(state._revision||0)));
         commit(remoteIsNewerMeta?lastRemote:state);return;
        }
        freeze('● 本机存在未确认提交，请裁决后再恢复发布',lastRemote);return;
       }
       commit(state);
      }
      else status('● 已占用主导播，但状态有冲突，请先由裁判裁决');
     }else{status(isDirector?'● 本页只读；确认后点击成为／接管主导播':hasAuthority(state)?'● 已连接主导播 · '+channel:'● 等待主导播占用并发布状态');settleCommand();}
     return;
    }
    if(topic===channel+'_bp_cmd_p1'||topic===channel+'_bp_cmd_p2'||topic===channel+'_bp_preview_p1'||topic===channel+'_bp_preview_p2'){handleCommand(topic,incoming);return;}
    if(topic!==channel)return;
    accept(incoming,!!(ready&&(!packet||!packet.retain)));
   });
   transport.on('close',()=>{
    if(transport!==client)return;ready=false;owned=false;clearProbe();client=null;o.onClient?.(null);transport.end?.(true);
    if(asOwner){status('● 主导播连接已断开或被接管；核对后点击恢复／接管，不会自动抢回');}
    else{status('● 同步已断开，正在重连');scheduleWatchReconnect();}
   });
   transport.on('error',()=>{
    if(client===transport){
     ready=false;clearProbe();status('● 同步暂不可用，请检查网络');
     if(!asOwner){
      client=null;o.onClient?.(null);try{transport.end?.(true);}catch(_){}
      scheduleWatchReconnect();
     }
    }
   });
  }
  function submit(player,hero){
   if(!isDirector&&role!=='director'&&role!==(player===1?'a':'b')){status('● 当前身份无权操作该选手');return false;}
   if(!cacheCurrent())return false;
   if(!ready||!client?.connected||frozen||!hasAuthority(state)||pendingCommand){status(pendingCommand?'● 锁定请求待主导播确认，请勿重复提交':'● 主导播未就绪，请等待同步');return false;}
   currentPlayer=player;
   const commandKey=commandKeyFor(player);
   const command={_bpCommand:true,id:'op_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2),player,owner:authority(state).owner,term:authority(state).term,expectedStep:state.step,expectedBpVersion:state._bpVersion,char:hero.name};
   try{storage.setItem(commandKey,JSON.stringify(command));}catch(e){status('● 保存失败：锁定请求未提交');return false;}
   pendingCommand=command;status('● 已锁定，正在同步场内');
   const transport=client;
   function reportPublishError(error){
    if(error&&transport===client&&pendingCommand?.id===command.id)status('● 锁定请求未确认，请核对主导播；不会自动重放',{publishFailed:true});
   }
   try{transport.publish(channel+'_bp_cmd_p'+player,JSON.stringify(command),{qos:1,retain:false},reportPublishError);}
   catch(e){reportPublishError(e);}
   return true;
  }
  let hiddenSince=0;
  if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
   document.addEventListener('visibilitychange',()=>{
    if(document.hidden){hiddenSince=Date.now();return;}
    if(wantOwner)return;
    const awayMs=hiddenSince?Date.now()-hiddenSince:0;hiddenSince=0;
    if(!client||!client.connected||!ready){clearReconnect();connect(false);}
    else if(awayMs>=10000){try{client.subscribe(channel,{qos:1});}catch(_){connect(false);}}
   });
  }
  if(typeof window!=='undefined'&&typeof window.addEventListener==='function'){
   window.addEventListener('online',()=>{if(!wantOwner&&(!client||!client.connected)){clearReconnect();connect(false);}});
  }
  connect(false);
  return {
   commit,submit,preview,send,get:()=>copy(state),
   setPlayer(p){if(p===1||p===2){currentPlayer=p;pendingCommand=loadPendingCommand();settleCommand();status(ready&&client?.connected?(hasAuthority(state)?'● 已连接主导播 · '+channel:'● 等待主导播占用并发布状态'):'● 同步未就绪');}},
   canEdit:()=>isDirector?(owned&&ready&&!frozen&&!(arbitrationPending&&pending)&&!!client?.connected):(ready&&!frozen&&hasAuthority(state)&&!!client?.connected),
   canAutoBan:()=>isDirector&&owned&&ready&&!frozen&&!(arbitrationPending&&pending)&&!!client?.connected,
   takeControl(){if(!isDirector)return false;connect(true);return true;},
   adoptRemote(candidate){
    if(isDirector||!valid(candidate))return false;
    const next=clean(candidate);
    try{storage.setItem(key,JSON.stringify({...next,_bpLocalPending:false,_bpLocalArbitration:false}));}
    catch(e){status('● 保存失败：本地存储不可用，操作未提交');return false;}
    state=next;stateSeq++;pending=false;arbitrationPending=false;frozen=false;frozenReason=null;frozenStep=null;lastRemote=next;
    emit();settleCommand();
    status(ready&&client?.connected?(hasAuthority(state)?'● 已连接主导播 · '+channel:'● 等待主导播占用并发布状态'):'● 同步已断开 · 正在重连');
    return true;
   },
   discardPending(){try{storage.removeItem(commandKeyFor(pendingCommand?.player||currentPlayer));pendingCommand=null;status('● 已清除本机待确认请求，请核对当前回合后重新选择');return true;}catch(e){status('● 本地存储不可用，请修复后刷新');return false;}},
   hasPendingCommand:()=>!!pendingCommand,
   keepalivePing(){
    if(!client||!client.connected)return false;
    try{
     if(typeof client.ping==='function'){client.ping();return true;}
     if(typeof client._sendPacket==='function'){client._sendPacket({cmd:'pingreq'});return true;}
    }catch(_){}
    return false;
   },
   resolve(candidate){return commit(candidate,{arbitration:true});}
  };
 }
 return {create,directorClientId};
});
