(function(){
  if(!document.getElementById('stage'))return;
  const configs={},controllers={},players={},stableTimers={},retryTimers={},versions={1:0,2:0};
  const nativeLive=window.JiuyuDesktop?.liveView?.supported?window.JiuyuDesktop.liveView:null;
  const nativeSlotUrls={1:'',2:''};
  let nativeSyncRaf=0,lastNativePayload='';
  function status(p,text,error=false){const el=document.getElementById('feed-status-'+p);if(el){el.textContent=text;el.classList.toggle('source-error',error);}}
  function placeholder(p,hidden){const el=document.getElementById('feed-placeholder-'+p);if(el)el.hidden=hidden;}
  function isNativeCoverBlocking(){
    const cover=document.getElementById('scene-cover');
    if(cover&&cover.classList.contains('active'))return true;
    const alert=document.getElementById('bp-conflict-alert');
    if(alert&&!alert.hidden)return true;
    return false;
  }
  function syncNativeViews(force=false){
    if(!nativeLive)return;
    const s=window.BroadcastSession.get();
    const blocking=isNativeCoverBlocking();
    const allowScene=(s.scene==='ready')||(s.scene==='warmup'&&s.warmupCutout!==true);
    const slots={};
    for(const p of [1,2]){
      const url=nativeSlotUrls[p]||'';
      const screen=document.getElementById('feed-video-'+p)?.parentElement;
      const rect=screen?screen.getBoundingClientRect():null;
      const onStage=Boolean(url&&allowScene&&!blocking&&rect&&rect.width>=40&&rect.height>=40&&(s.scene==='warmup'||s.activeSource===p));
      const muted=window.BPLiveLayout?.shouldMute?window.BPLiveLayout.shouldMute(s.scene,s.sourceAudio,s.activeSource,p):true;
      slots[p]={
        enabled:Boolean(url),
        url,
        visible:onStage,
        muted:muted||!onStage,
        bounds:rect?{x:Math.round(rect.left),y:Math.round(rect.top),width:Math.max(1,Math.round(rect.width)),height:Math.max(1,Math.round(rect.height))}:{x:0,y:0,width:0,height:0}
      };
    }
    const serialized=JSON.stringify(slots);
    if(!force&&serialized===lastNativePayload)return;
    lastNativePayload=serialized;
    try{nativeLive.sync({slots});}catch(_){}
  }
  function scheduleNativeSync(force=false){
    if(!nativeLive)return;
    if(force){cancelAnimationFrame(nativeSyncRaf);nativeSyncRaf=0;syncNativeViews(true);return;}
    if(nativeSyncRaf)return;
    nativeSyncRaf=requestAnimationFrame(()=>{nativeSyncRaf=0;syncNativeViews(false);});
  }
  if(nativeLive){
    document.body.classList.add('native-live-embed');
    nativeLive.onStatus?.(ev=>{
      const p=Number(ev?.slot);if(p!==1&&p!==2)return;
      if(!nativeSlotUrls[p])return;
      if(ev.state==='ready'){placeholder(p,true);status(p,'原生原画已接入（窗内可调原画/全屏）');}
      else if(ev.state==='loading'){status(p,'正在加载原生直播间…');}
      else if(ev.state==='error'){placeholder(p,false);status(p,'直播间加载失败：'+(ev.message||'请检查网络或点刷新'),true);}
    });
    window.addEventListener('resize',()=>scheduleNativeSync());
    window.addEventListener('jiuyu-stage-layout-change',()=>scheduleNativeSync(true));
    if(typeof ResizeObserver==='function'){
      const vp=document.getElementById('stage-viewport')||document.body;
      try{new ResizeObserver(()=>scheduleNativeSync()).observe(vp);}catch(_){}
    }
    window.addEventListener('beforeunload',()=>{
      nativeSlotUrls[1]='';nativeSlotUrls[2]='';
      try{nativeLive.sync({slots:{1:{enabled:false,url:'',visible:false,muted:true,bounds:{x:0,y:0,width:0,height:0}},2:{enabled:false,url:'',visible:false,muted:true,bounds:{x:0,y:0,width:0,height:0}}}});}catch(_){}
    });
  }
  async function start(p,config,budget={retryCount:0}){
    const version=++versions[p],video=document.getElementById('feed-video-'+p);
    clearTimeout(stableTimers[p]);delete stableTimers[p];
    clearTimeout(retryTimers[p]);delete retryTimers[p];
    controllers[p]?.abort();controllers[p]=new AbortController();players[p]?.destroy();delete players[p];
    video.pause();video.srcObject=null;video.removeAttribute('src');video.load();video.style.display='none';placeholder(p,false);
    if(config.kind==='webrtc'){
      nativeSlotUrls[p]='';scheduleNativeSync(true);
      const iframe=document.getElementById('feed-iframe-'+p);
      if(iframe){iframe.style.display='none';iframe.src='about:blank';}
      status(p,'等待选手投屏');return;
    }
    {const iframe=document.getElementById('feed-iframe-'+p);if(iframe){iframe.style.display='none';iframe.src='about:blank';}}
    nativeSlotUrls[p]='';scheduleNativeSync(true);
    const signal=controllers[p].signal;
    const isLiveRoom=(config.kind==='room'||config.kind==='douyin');
    // 重试额度用尽后不再永久放弃：每 15 秒后台重新解析并接入（覆盖主播断流重连、未开播后开播、网络恢复）
    function giveUp(){
      if(!isLiveRoom&&/^(?:\/|\.\/)/.test(config.url||''))return;
      clearTimeout(retryTimers[p]);
      retryTimers[p]=setTimeout(()=>{delete retryTimers[p];if(version!==versions[p])return;budget.retryCount=0;start(p,config,budget);},15000);
    }
    status(p,isLiveRoom?'正在直连直播流…':'正在连接视频来源');
    async function play(){
      try{await video.play();}
      catch(error){
        if(version!==versions[p]||error.name==='AbortError')return;
        if(error.name==='NotAllowedError'){
          if(!video.muted&&window.JiuyuSoundLock){
            video.muted=true;
            window.JiuyuSoundLock.blocked(video);
            status(p,'画面已接入（静音）· 点一下页面开启声音');
            try{await video.play();}catch(_){}
          }else status(p,'点击页面启用视频播放');
        }
        else{placeholder(p,false);status(p,'视频播放失败，请检查来源后重新应用',true);}
      }
    }
    try{
      let url=config.url;
      const absolute=new URL(url,location.href),isLocal=absolute.origin===location.origin||['localhost','127.0.0.1','[::1]'].includes(absolute.hostname);
      if(isLiveRoom||!isLocal){
        const response=await fetch(isLiveRoom?'/api/resolve':'/api/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),signal});
        if([404,501].includes(response.status)){
          if(nativeLive&&isLiveRoom&&config.url){
            nativeSlotUrls[p]=config.url;placeholder(p,true);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
          }
          throw Error('链接播放需要先启动本机赛事服务（旧雨杯S2.exe 或四端启动器）');
        }
        const data=await response.json();
        if(!response.ok){
          const errMsg=data.error||'直播解析失败';
          // 桌面客户端遇到快手/虎牙/需登录抖音房等无法直连 HLS 的情况，自动无感切到原生内嵌窗口直出
          if(nativeLive&&isLiveRoom&&config.url&&!/未开播|不存在/.test(errMsg)){
            nativeSlotUrls[p]=config.url;placeholder(p,true);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
          }
          throw Error(errMsg);
        }
        url=data.playback;
      }
      if(version!==versions[p])return;
      const isHLS=isLiveRoom||/\.m3u8(?:\?|$)/i.test(url)||/\.m3u8(?:\?|$)/i.test(config.url);
      video.onplaying=()=>{if(version!==versions[p])return;video.style.display='block';placeholder(p,true);status(p,config.kind==='douyin'?'抖音直播流已直连（原画/高清）':'画面已接入');clearTimeout(stableTimers[p]);stableTimers[p]=setTimeout(()=>{if(version===versions[p])budget.retryCount=0;},30000);};
      video.onwaiting=()=>{if(version===versions[p]){clearTimeout(stableTimers[p]);status(p,'视频缓冲中');}};
      video.onended=()=>{if(version===versions[p])status(p,'视频已结束');};
      function renewSource(){
        if(version!==versions[p]||budget.retryCount>=3)return false;
        budget.retryCount++;
        start(p,config,budget);
        return true;
      }
      video.onerror=()=>{
        if(version!==versions[p])return;
        clearTimeout(stableTimers[p]);
        // Native HLS does not expose HTTP status; retry source resolution with
        // the same bounded budget when its proxied playlist becomes unusable.
        if(isHLS&&(isLiveRoom||!isLocal)&&renewSource())return;
        if(nativeLive&&isLiveRoom&&config.url){
          nativeSlotUrls[p]=config.url;placeholder(p,true);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
        }
        video.style.display='none';placeholder(p,false);status(p,'视频播放失败，请检查来源后重新应用',true);giveUp();
      };
      if(isHLS&&window.Hls?.isSupported()){
        const hls=new Hls({lowLatencyMode:true,backBufferLength:20,maxBufferLength:15,abrEwmaDefaultEstimate:8000000,startLevel:-1});players[p]=hls;
        hls.on(Hls.Events.ERROR,(_,data)=>{
          if(version!==versions[p])return;
          const expired=[data.response?.code,data.networkDetails?.status,data.response?.status].includes(410);
          if(expired){
            clearTimeout(stableTimers[p]);
            if(renewSource())return;
            video.style.display='none';status(p,'直播流已断开，请重新应用来源',true);placeholder(p,false);hls.destroy();delete players[p];giveUp();return;
          }
          if(data.fatal){
            clearTimeout(stableTimers[p]);
            if(window.Hls?.ErrorTypes){
              if(data.type===window.Hls.ErrorTypes.NETWORK_ERROR&&budget.retryCount<3){
                budget.retryCount++;
                status(p,'网络波动，正在重试连接 ('+budget.retryCount+'/3)...');
                hls.startLoad();
                return;
              }else if(data.type===window.Hls.ErrorTypes.MEDIA_ERROR&&budget.retryCount<3){
                budget.retryCount++;
                status(p,'解码调整，正在恢复画面 ('+budget.retryCount+'/3)...');
                hls.recoverMediaError();
                return;
              }
            }
            if(nativeLive&&isLiveRoom&&config.url){
              hls.destroy();delete players[p];
              nativeSlotUrls[p]=config.url;placeholder(p,true);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
            }
            video.style.display='none';status(p,'直播流已断开，请重新应用来源',true);placeholder(p,false);hls.destroy();delete players[p];giveUp();
          }
        });
        hls.loadSource(url);hls.attachMedia(video);hls.on(Hls.Events.MANIFEST_PARSED,()=>{if(version===versions[p])play();});
      }else if(isHLS&&!video.canPlayType('application/vnd.apple.mpegurl'))throw Error('此浏览器不支持当前 HLS 视频，请使用新版浏览器');
      else{video.src=url;await play();}
    }catch(error){
      if(error.name!=='AbortError'&&version===versions[p]){
        if(nativeLive&&isLiveRoom&&config.url&&!/未开播|不存在/.test(error.message||'')){
          nativeSlotUrls[p]=config.url;placeholder(p,true);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
        }
        status(p,error.message,true);giveUp();
      }
    }
  }
  window.BroadcastSession.subscribe(s=>{for(const p of [1,2]){const config=s['source'+p],serialized=JSON.stringify(config);if(configs[p]!==serialized){configs[p]=serialized;start(p,config);}}scheduleNativeSync();});
  addEventListener('click',()=>{for(const p of [1,2]){const v=document.getElementById('feed-video-'+p);if(v.src||v.srcObject)v.play().catch(()=>{});}});
})();
