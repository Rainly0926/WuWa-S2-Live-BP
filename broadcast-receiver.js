(function(){
  // 浏览器禁止“无人点击时自动播放有声视频”。被拦截时先静音播放保证有画面，并提示点一下开启声音。
  let locked=false;
  function tip(){let t=document.getElementById('sound-unlock-tip');if(!t&&document.body){t=document.createElement('button');t.id='sound-unlock-tip';t.type='button';t.textContent='🔊 点一下开启直播声音';
    t.style.cssText='position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99998;padding:10px 22px;border-radius:999px;border:1px solid #fff0bc;background:#ffe08a;color:#142032;font-weight:800;font-size:15px;box-shadow:0 4px 18px #0007;cursor:pointer';document.body.appendChild(t);}return t;}
  function unlock(){if(!locked)return;locked=false;const t=document.getElementById('sound-unlock-tip');if(t)t.hidden=true;window.dispatchEvent(new Event('jiuyu-sound-unlocked'));window.dispatchEvent(new Event('jiuyu-stage-layout-change'));}
  window.JiuyuSoundLock={get locked(){return locked;},blocked(video){locked=true;video.muted=true;video.play().catch(()=>{});const t=tip();if(t)t.hidden=false;window.dispatchEvent(new Event('jiuyu-stage-layout-change'));}};
  ['pointerdown','keydown'].forEach(ev=>addEventListener(ev,unlock,{capture:true}));
})();
(function(){
  if(!document.getElementById('stage'))return;
  const channel=window.SYNC_CHANNEL;if(!channel||!window.mqtt)return;
  const client=mqtt.connect(window.MQTT_BROKER||'wss://broker.emqx.io:8084/mqtt',{clientId:'jyb_receiver_'+Math.random().toString(36).slice(2),reconnectPeriod:3000,keepalive:20,connectTimeout:10000,clean:true});
  const send=(p,data)=>{if(client.connected)client.publish(channel+'_stream_obs_p'+p,JSON.stringify(data));};
  const status=(p,text)=>{document.getElementById('feed-status-'+p).textContent=text;};
  const isProjection=p=>window.BroadcastSession.get()['source'+p].kind==='webrtc';
  function clearVideo(p){const video=document.getElementById('feed-video-'+p);video.srcObject=null;video.style.display='none';document.getElementById('feed-placeholder-'+p).hidden=false;}
  const receivers={};
  for(const p of [1,2])receivers[p]=window.StreamSignaling.createReceiver({
    send:data=>send(p,data),
    onConnecting:()=>{clearVideo(p);status(p,'正在连接画面');},
    onTrack:e=>{
      if(!isProjection(p))return;
      const video=document.getElementById('feed-video-'+p);
      let stream=e.streams&&e.streams[0];
      if(!stream){
        stream=video.srcObject instanceof MediaStream?video.srcObject:new MediaStream();
        if(e.track&&!stream.getTracks().includes(e.track))stream.addTrack(e.track);
      }
      if(video.srcObject!==stream)video.srcObject=stream;
      video.style.display='block';document.getElementById('feed-placeholder-'+p).hidden=true;
      video.play().catch(err=>{
        if(err&&err.name==='AbortError')return;
        if(err&&err.name==='NotAllowedError'&&!video.muted&&window.JiuyuSoundLock)window.JiuyuSoundLock.blocked(video);
        else status(p,'点击页面以播放画面');
      });
    },
    onState:state=>{
      if(!isProjection(p))return;
      if(state==='connected'){
        status(p,'画面已接入');
        const video=document.getElementById('feed-video-'+p);
        if(video&&video.srcObject){video.style.display='block';document.getElementById('feed-placeholder-'+p).hidden=true;video.play().catch(()=>{});}
      }
      else if(['failed','disconnected'].includes(state)){status(p,'画面断开，请选手重新投屏');document.getElementById('feed-placeholder-'+p).hidden=false;}
    },
    onStop:()=>{clearVideo(p);status(p,'等待选手投屏');}
  });
  client.on('connect',()=>{for(const p of [1,2])client.subscribe(channel+'_stream_p'+p,error=>{if(!error&&isProjection(p))send(p,{type:'receiver-ready'});});});
  client.on('message',(topic,message)=>{
    const p=topic===channel+'_stream_p1'?1:topic===channel+'_stream_p2'?2:0;if(!p||!isProjection(p)||message.length>200000)return;
    try{receivers[p].receive(JSON.parse(message.toString())).catch(()=>{if(isProjection(p))status(p,'投屏连接失败，请重新发起');});}catch(e){}
  });
  client.on('error',()=>{for(const p of [1,2])if(isProjection(p))status(p,'投屏信令暂不可用');});
  const last={};window.BroadcastSession.subscribe(s=>{for(const p of [1,2]){
    const value=JSON.stringify(s['source'+p]);if(last[p]===value)continue;last[p]=value;
    receivers[p].reset();
    if(isProjection(p)){clearVideo(p);status(p,'等待选手投屏');send(p,{type:'receiver-ready'});}
  }});
  addEventListener('beforeunload',()=>{for(const p of [1,2])receivers[p].reset();client.end();});
})();
