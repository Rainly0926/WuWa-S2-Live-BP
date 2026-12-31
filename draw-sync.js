(function(root){
 'use strict';
 function connect(group,handlers){
  if(group!=='A'&&group!=='B'&&group!=='16')throw new Error('Invalid draw group');
  handlers=handlers||{};
  const stateKey='jiuyu_draw'+(root.SYNC_STORAGE_SCOPE||'__v3_local')+'_'+group;
  const eventKey=stateKey+'_event',channel=root.SYNC_CHANNEL;
  const topic=(channel||'local')+'/draw_'+group,eventTopic=topic+'/event';
  let client=null,ready=false,probe=null,probeTimer=null;
  const status=(kind,text)=>handlers.onStatus&&handlers.onStatus(kind,text);
  function receive(raw,isEvent){
   if(!raw||raw.length>100000)return false;
   try{const data=JSON.parse(String(raw));if(!data||typeof data!=='object'||Array.isArray(data))return false;
    if(isEvent){if(handlers.onEvent)handlers.onEvent(data);return true;}
    if(data.group===group&&(group==='16'?Array.isArray(data.slots):(Array.isArray(data.players)&&Array.isArray(data.drawn)))){
     if(handlers.onState)handlers.onState(data);
     return true;
    }
    return false;
   }catch(e){return false;}
  }
  function save(raw){try{localStorage.setItem(stateKey,raw);return true;}catch(e){status('err','本机存储失败，请暂停抽签');return false;}}
  function clearProbe(){
   probe=null;
   if(probeTimer!==null&&typeof clearTimeout==='function')clearTimeout(probeTimer);
   probeTimer=null;
  }
  function dropAndRetry(transport,kind,msg){
   if(client!==transport)return;
   client=null;ready=false;clearProbe();
   try{transport.end?.(true);}catch(_){}
   status(kind,msg);
   scheduleReconnect();
  }
  let retryTimer=null;
  function scheduleReconnect(){
   if(retryTimer||client)return;
   if(typeof setTimeout==='function')retryTimer=setTimeout(()=>{retryTimer=null;if(!client)openConnection();},3000);
  }
  if(!channel){
   addEventListener('storage',e=>{
    if(e.key===stateKey)receive(e.newValue,false);
    if(e.key===eventKey){try{receive(JSON.parse(e.newValue).payload,true);}catch(error){}}
   });
   try{receive(localStorage.getItem(stateKey),false);}catch(e){}
   status('ok','本机彩排 · 仅同浏览器同步');
  }
  function openConnection(){
    if(retryTimer){if(typeof clearTimeout==='function')clearTimeout(retryTimer);retryTimer=null;}
    let transport;
    ready=false;
    try{transport=root.mqtt.connect(root.MQTT_BROKER,{clientId:'jiuyu_draw_'+group+'_'+Math.random().toString(36).slice(2),reconnectPeriod:0,keepalive:20,connectTimeout:10000,clean:true,resubscribe:false});}
    catch(e){status('err','未配置签名角色包，无法远程同步');return;}
    client=transport;
    transport.on('connect',()=>{
     if(client!==transport)return;
     ready=false;clearProbe();
     const token='draw_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);
     probe=token;
     if(typeof setTimeout==='function')probeTimer=setTimeout(()=>{
      if(client===transport&&probe===token)dropAndRetry(transport,'err','抽签同步核对超时，正在重连');
     },5000);
     status('warn','正在核对抽签状态');
     transport.subscribe([topic,eventTopic],{qos:1},error=>{
      if(client!==transport||probe!==token)return;
      if(error){dropAndRetry(transport,'err','抽签订阅失败，正在重连');return;}
      try{
       transport.publish(topic,JSON.stringify({_drawSyncProbe:token}),{qos:1,retain:false},err=>{if(err&&probe===token)dropAndRetry(transport,'err','抽签同步核对失败，正在重连');});
      }catch(e){dropAndRetry(transport,'err','抽签同步核对失败，正在重连');}
     });
    });
    transport.on('message',(t,m)=>{
     if(client!==transport)return;
     const raw=String(m);let data;try{data=JSON.parse(raw);}catch(e){return;}
     if(data?._drawSyncProbe){if(t===topic&&data._drawSyncProbe===probe&&transport.connected){clearProbe();ready=true;status('ok','已连接 · '+channel+' · 抽签 '+group);}return;}
     if(t===topic){
      if(raw.length>100000)return;
      const isValidState=data&&typeof data==='object'&&!Array.isArray(data)&&data.group===group&&(group==='16'?Array.isArray(data.slots):(Array.isArray(data.players)&&Array.isArray(data.drawn)));
      if(!isValidState)return;
      if(!save(raw)){ready=false;clearProbe();return;}
      receive(raw,false);
     }else if(t===eventTopic)receive(raw,true);
    });
    transport.on('close',()=>dropAndRetry(transport,'warn','离线，请暂停抽签并重新核对'));
    transport.on('error',()=>dropAndRetry(transport,'err','同步失败，正在重连，请暂停抽签并核对角色包'));
  }
  if(channel){
   openConnection();
   try{
    if(typeof addEventListener==='function')addEventListener('online',()=>{if(!client)openConnection();});
    if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!client)openConnection();});
   }catch(_){}
  }

  return {
   canPublish:function(){return !channel||!!(ready&&client?.connected);},
   publishState:function(state){
    if(channel&&(!ready||!client?.connected)){status('err','连接已断开，请暂停抽签并核对同步状态');return false;}
    const raw=JSON.stringify(state);if(!save(raw))return false;
    if(channel){
     const transport=client;
     function checkPublish(error){
      if(error)dropAndRetry(transport,'err','抽签结果发送未确认，请暂停并核对');
     }
     try{transport.publish(topic,raw,{qos:1,retain:true},checkPublish);}
     catch(error){checkPublish(error);}
     return client===transport;
    }
    return true;
   },
   publishEvent:function(event){
    const raw=JSON.stringify(event);
    if(channel){if(ready&&client?.connected)client.publish(eventTopic,raw,{qos:0,retain:false});}
    else try{localStorage.setItem(eventKey,JSON.stringify({nonce:Date.now()+'_'+Math.random(),payload:raw}));}catch(e){status('err','本机存储失败，请暂停抽签');}
   }
  };
 }
 root.DrawSync={connect};
})(typeof window!=='undefined'?window:globalThis);
