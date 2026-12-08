(function(){
  if(!document.getElementById('stage'))return;
  const configs={},controllers={},players={},stableTimers={},retryTimers={},versions={1:0,2:0};
  function status(p,text,error=false){const el=document.getElementById('feed-status-'+p);el.textContent=text;el.classList.toggle('source-error',error);}
  function placeholder(p,hidden){document.getElementById('feed-placeholder-'+p).hidden=hidden;}
  async function start(p,config,budget={retryCount:0}){
    const version=++versions[p],video=document.getElementById('feed-video-'+p);
    clearTimeout(stableTimers[p]);delete stableTimers[p];
    clearTimeout(retryTimers[p]);delete retryTimers[p];
    controllers[p]?.abort();controllers[p]=new AbortController();players[p]?.destroy();delete players[p];
    video.pause();video.srcObject=null;video.removeAttribute('src');video.load();video.style.display='none';placeholder(p,false);
    if(config.kind==='webrtc'){
      const iframe=document.getElementById('feed-iframe-'+p);
      if(iframe){iframe.style.display='none';iframe.src='about:blank';}
      status(p,'等待选手投屏');return;
    }
    {const iframe=document.getElementById('feed-iframe-'+p);if(iframe){iframe.style.display='none';iframe.src='about:blank';}}
    if(config.kind==='douyin'){
      // 抖音等平台的安全策略禁止被嵌入网页（iframe 会被浏览器拒绝），所以舞台不内嵌；
      // 画面由导播点“② 采集画面上台”后以选手投屏方式送来（来源会自动切为选手投屏）。
      status(p,'已预填直播间 · 等待导播点“② 采集画面上台”');
      return;
    }
    const signal=controllers[p].signal;status(p,config.kind==='room'?'正在解析直播间':'正在连接视频来源');
    async function play(){
      try{await video.play();}
      catch(error){
        if(version!==versions[p]||error.name==='AbortError')return;
        if(error.name==='NotAllowedError'){if(!video.muted&&window.JiuyuSoundLock){window.JiuyuSoundLock.blocked(video);status(p,'画面已接入 · 点一下页面开启声音');}else status(p,'点击页面启用视频播放');}
        else{placeholder(p,false);status(p,'视频播放失败，请检查来源后重新应用',true);}
      }
    }
    try{
      let url=config.url;
      const absolute=new URL(url,location.href),isLocal=absolute.origin===location.origin||['localhost','127.0.0.1','[::1]'].includes(absolute.hostname);
      if(config.kind==='room'||!isLocal){
        const response=await fetch(config.kind==='room'?'/api/resolve':'/api/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),signal});
        if([404,501].includes(response.status))throw Error('链接播放需要先双击运行角色文件夹中的“启动-Mac.command”或“启动-Windows.bat”');
        const data=await response.json();if(!response.ok)throw Error(data.error||'直播解析失败');url=data.playback;
      }
      if(version!==versions[p])return;
      const isHLS=config.kind==='room'||/\.m3u8(?:\?|$)/i.test(config.url);
      video.onplaying=()=>{if(version!==versions[p])return;video.style.display='block';placeholder(p,true);status(p,'画面已接入');clearTimeout(stableTimers[p]);stableTimers[p]=setTimeout(()=>{if(version===versions[p])budget.retryCount=0;},30000);};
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
        if(isHLS&&(config.kind==='room'||!isLocal)&&renewSource())return;
        video.style.display='none';placeholder(p,false);status(p,'视频播放失败，请检查来源后重新应用',true);
      };
      if(isHLS&&window.Hls?.isSupported()){
        const hls=new Hls({lowLatencyMode:true,backBufferLength:20,maxBufferLength:15});players[p]=hls;
        hls.on(Hls.Events.ERROR,(_,data)=>{
          if(version!==versions[p])return;
          const expired=[data.response?.code,data.networkDetails?.status,data.response?.status].includes(410);
          if(expired){
            clearTimeout(stableTimers[p]);
            if(renewSource())return;
            video.style.display='none';status(p,'直播流已断开，请重新应用来源',true);placeholder(p,false);hls.destroy();delete players[p];return;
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
            video.style.display='none';status(p,'直播流已断开，请重新应用来源',true);placeholder(p,false);hls.destroy();delete players[p];
          }
        });
        hls.loadSource(url);hls.attachMedia(video);hls.on(Hls.Events.MANIFEST_PARSED,()=>{if(version===versions[p])play();});
      }else if(isHLS&&!video.canPlayType('application/vnd.apple.mpegurl'))throw Error('此浏览器不支持当前 HLS 视频，请使用新版浏览器');
      else{video.src=url;await play();}
    }catch(error){if(error.name!=='AbortError'&&version===versions[p])status(p,error.message,true);}
  }
  window.BroadcastSession.subscribe(s=>{for(const p of [1,2]){const config=s['source'+p],serialized=JSON.stringify(config);if(configs[p]!==serialized){configs[p]=serialized;start(p,config);}}});
  addEventListener('click',()=>{for(const p of [1,2]){const v=document.getElementById('feed-video-'+p);if(v.src||v.srcObject)v.play().catch(()=>{});}});
})();
