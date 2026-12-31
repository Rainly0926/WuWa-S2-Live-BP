(function(){
  if(!document.getElementById('stage'))return;
  const configs={},controllers={},players={},stableTimers={},retryTimers={},versions={1:0,2:0};
  const slotQualities={1:[],2:[]},slotActiveQuality={1:'',2:''},lastWantedQuality={1:'auto',2:'auto'};
  const nativeLive=window.JiuyuDesktop?.liveView?.supported?window.JiuyuDesktop.liveView:null;
  const nativeSlotUrls={1:'',2:''};
  const nativeForceReload={1:false,2:false};
  let nativeSyncRaf=0,nativeSyncPending=false,lastNativePayload='',lastNativeActive=0,lastNativeScene='',lastNativeMuteKey='';
  function detectLivePlatform(raw){
    const s=String(raw||'').toLowerCase();
    if(/bilibili\.com|b23\.tv/.test(s))return 'bilibili';
    if(/kuaishou\.com|gifshow\.com|chenzhongtech\.com|kwai\.com/.test(s))return 'kuaishou';
    if(/huya\.com/.test(s))return 'huya';
    if(/douyu\.com/.test(s))return 'douyu';
    return 'douyin';
  }
  window.JiuyuNativeTools={
    reload(p){nativeLive?.reload?.(p);},
    login(p){
      const s=window.BroadcastSession.get?.()||{};
      const u=nativeSlotUrls[p]||s['source'+p]?.url||s['roomUrl'+p]||'';
      nativeLive?.openLogin?.(detectLivePlatform(u));
    },
    zoom(p,delta){nativeLive?.zoom?.(p,delta);},
  };
  function status(p,text,error=false){const el=document.getElementById('feed-status-'+p);if(el){el.textContent=text;el.classList.toggle('source-error',error);}}
  function placeholder(p,hidden){const el=document.getElementById('feed-placeholder-'+p);if(el)el.hidden=hidden;}
  function setBarVisible(p,visible){
    const bar=document.getElementById('feed-player-bar-'+p);
    if(!bar)return;
    bar.hidden=!visible;
    if(!visible){
      bar.classList?.remove?.('menu-open');
      const menu=document.getElementById('feed-quality-menu-'+p);
      if(menu)menu.hidden=true;
    }
  }
  function syncPlayButton(p){
    const video=document.getElementById('feed-video-'+p),btn=document.getElementById('feed-play-'+p);
    if(video&&btn)btn.textContent=video.paused?'▶':'⏸';
  }
  function pickQualityTier(list, wanted){
    if(!Array.isArray(list)||!list.length)return null;
    if(wanted&&wanted!=='auto'){
      const exact=list.find(q=>q&&q.key===wanted);
      if(exact)return exact;
      const order=['origin','uhd','hd','sd','ld','md'];
      const wantIdx=order.indexOf(wanted);
      if(wantIdx>=0){
        for(let i=wantIdx;i<order.length;i++){
          const cand=list.find(q=>q&&q.key===order[i]);
          if(cand)return cand;
        }
      }
    }
    return list[0];
  }
  function renderQualityMenu(p){
    const wrap=document.getElementById('feed-quality-wrap-'+p);
    const btn=document.getElementById('feed-quality-btn-'+p);
    const menu=document.getElementById('feed-quality-menu-'+p);
    const list=slotQualities[p]||[];
    if(!wrap||!btn||!menu)return;
    if(!list.length){wrap.hidden=true;menu.hidden=true;return;}
    wrap.hidden=false;
    const active=list.find(q=>q.key===slotActiveQuality[p])||list[0];
    btn.textContent=active?.label||'原画';
    if(typeof menu.replaceChildren!=='function'||typeof document.createElement!=='function')return;
    menu.replaceChildren();
    list.forEach(item=>{
      const opt=document.createElement('button');
      opt.type='button';
      opt.className='fpb-qopt'+(item.key===active?.key?' is-active':'');
      opt.textContent=item.label;
      opt.onclick=e=>{
        e.stopPropagation();
        menu.hidden=true;
        document.getElementById('feed-player-bar-'+p)?.classList.remove('menu-open');
        if(item.key===slotActiveQuality[p])return;
        window.BroadcastSession.set({['liveQuality'+p]:item.key});
        applyQualityTier(p, item);
      };
      menu.appendChild(opt);
    });
  }
  function applyQualityTier(p, tier){
    if(!tier||!tier.playback)return;
    const video=document.getElementById('feed-video-'+p);
    if(!video)return;
    slotActiveQuality[p]=tier.key;
    renderQualityMenu(p);
    const cfg=(window.BroadcastSession.get?.()||{})['source'+p]||{};
    status(p,(cfg.kind==='douyin'?'抖音直播 · ':cfg.kind==='room'?'B站直播 · ':'直播流 · ')+'正在切换到'+tier.label+'…');
    // 切换清晰度时重建全新 Hls 实例，避免不同清晰度分片 PTS/DTS 时间戳冲突导致缓冲卡死
    start(p, cfg, {retryCount:0, forceRefresh:false, directPlayback:tier.playback, directTier:tier});
  }
  function isNativeCoverBlocking(){
    const cover=document.getElementById('scene-cover');
    if(cover&&cover.classList.contains('active'))return true;
    const alert=document.getElementById('bp-stage-conflict-alert')||document.getElementById('bp-conflict-alert');
    if(alert&&!alert.hidden)return true;
    const soundTip=document.getElementById('sound-unlock-tip');
    if(soundTip&&!soundTip.hidden)return true;
    const voiceTip=document.getElementById('voice-unlock-tip');
    if(voiceTip&&!voiceTip.hidden)return true;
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
      const screen=document.getElementById('feed-screen-'+p)||document.getElementById('feed-video-'+p)?.parentElement;
      const rect=screen?screen.getBoundingClientRect():null;
      const onStage=Boolean(url&&allowScene&&!blocking&&rect&&rect.width>=40&&rect.height>=40&&(s.scene==='warmup'||s.activeSource===p));
      // 画面在台前可见时放开网页自带声音，让导播直接在直播间原网页内调音量/静音；
      // 仅当切走场景、隐藏某一路，或在导播台主动点了静音时才强制静音，避免后台串音。
      const sideMuted=s['liveMuted'+p]===true||s.muteLiveAudio===true;
      const muted=!onStage||sideMuted;
      const forceReload=Boolean(nativeForceReload[p]);
      nativeForceReload[p]=false;
      slots[p]={
        enabled:Boolean(url),
        url,
        visible:onStage,
        muted,
        ...(forceReload?{forceReload:true}:{}),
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
    if(force){cancelAnimationFrame(nativeSyncRaf);nativeSyncRaf=0;nativeSyncPending=false;syncNativeViews(true);return;}
    if(nativeSyncPending)return;
    nativeSyncPending=true;
    nativeSyncRaf=requestAnimationFrame(()=>{nativeSyncRaf=0;nativeSyncPending=false;syncNativeViews(false);});
  }
  if(nativeLive){
    document.body.classList.add('native-live-embed');
    nativeLive.onStatus?.(ev=>{
      const p=Number(ev?.slot);if(p!==1&&p!==2)return;
      if(!nativeSlotUrls[p])return;
      if(ev.state==='ready'){placeholder(p,true);status(p,'直播间原网页已接入（画面内直接调画质/音量）');}
      else if(ev.state==='loading'){status(p,'正在加载直播间原网页…');}
      else if(ev.state==='error'){placeholder(p,false);status(p,'直播间网页加载失败：'+(ev.message||'请检查网络或点刷新'),true);}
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
  async function start(p,config,budget={retryCount:0,forceRefresh:false}){
    const version=++versions[p],video=document.getElementById('feed-video-'+p);
    const keepTiers=Boolean(budget.directPlayback&&Array.isArray(slotQualities[p])&&slotQualities[p].length);
    clearTimeout(stableTimers[p]);delete stableTimers[p];
    clearTimeout(retryTimers[p]);delete retryTimers[p];
    controllers[p]?.abort();controllers[p]=new AbortController();players[p]?.destroy();delete players[p];
    video.pause();video.srcObject=null;video.removeAttribute('src');video.load();
    if(!keepTiers){video.style.display='none';placeholder(p,false);slotQualities[p]=[];slotActiveQuality[p]='';renderQualityMenu(p);}
    if(config.kind==='webrtc'){
      nativeSlotUrls[p]='';scheduleNativeSync(true);
      setBarVisible(p,false);
      const iframe=document.getElementById('feed-iframe-'+p);
      if(iframe){iframe.style.display='none';iframe.src='about:blank';}
      status(p,'等待选手投屏');return;
    }
    {const iframe=document.getElementById('feed-iframe-'+p);if(iframe){iframe.style.display='none';iframe.src='about:blank';}}
    const isLiveRoom=(config.kind==='room'||config.kind==='douyin');
    // 原画网页播出窗：直播间链接直接嵌入平台原网页（抖音/快手/B站/虎牙/斗鱼），可在画面内直接操作原网页画质/音量/弹幕/登录
    if(nativeLive&&isLiveRoom&&config.url){
      video.style.display='none';
      placeholder(p,true);
      setBarVisible(p,false);
      if(nativeSlotUrls[p]===config.url)nativeForceReload[p]=true;
      nativeSlotUrls[p]=config.url;
      status(p,'正在加载直播间原网页…');
      scheduleNativeSync(true);
      return;
    }
    nativeSlotUrls[p]='';scheduleNativeSync(true);
    setBarVisible(p,true);
    const signal=controllers[p].signal;
    // 重试额度用尽后不再永久放弃：每 15 秒后台重新解析并接入（覆盖主播断流重连、未开播后开播、网络恢复）
    function giveUp(){
      if(!isLiveRoom&&/^(?:\/|\.\/)/.test(config.url||''))return;
      clearTimeout(retryTimers[p]);
      retryTimers[p]=setTimeout(()=>{delete retryTimers[p];if(version!==versions[p])return;budget.retryCount=0;budget.forceRefresh=true;delete budget.directPlayback;delete budget.directTier;start(p,config,budget);},15000);
    }
    status(p,keepTiers&&budget.directTier?.label?('正在切换到'+budget.directTier.label+'…'):(isLiveRoom?'正在直连直播流…':'正在连接视频来源'));
    async function play(){
      try{await video.play();syncPlayButton(p);}
      catch(error){
        syncPlayButton(p);
        if(version!==versions[p]||error.name==='AbortError')return;
        if(error.name==='NotAllowedError'){
          if(!video.muted&&window.JiuyuSoundLock){
            video.muted=true;
            window.JiuyuSoundLock.blocked(video);
            status(p,'画面已接入（静音）· 点一下页面开启声音');
            try{await video.play();syncPlayButton(p);}catch(_){}
          }else status(p,'点击页面启用视频播放');
        }
        else{placeholder(p,false);status(p,'视频播放失败，请检查来源后重新应用',true);}
      }
    }
    try{
      let url=budget.directPlayback||config.url;
      const absolute=new URL(url,location.href),isLocal=absolute.origin===location.origin||['localhost','127.0.0.1','[::1]'].includes(absolute.hostname);
      if(!budget.directPlayback&&(isLiveRoom||!isLocal)){
        const reqBody=isLiveRoom?{url,refresh:Boolean(budget.forceRefresh)}:{url};
        const response=await fetch(isLiveRoom?'/api/resolve':'/api/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(reqBody),signal});
        if([404,501].includes(response.status)){
          if(nativeLive&&isLiveRoom&&config.url){
            nativeSlotUrls[p]=config.url;placeholder(p,true);setBarVisible(p,false);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
          }
          throw Error('链接播放需要先启动本机赛事服务（双击 01-导播或 04-OBS 启动）');
        }
        const data=await response.json();
        if(!response.ok){
          const errMsg=data.error||'直播解析失败';
          if(nativeLive&&isLiveRoom&&config.url&&!/未开播|不存在/.test(errMsg)){
            nativeSlotUrls[p]=config.url;placeholder(p,true);setBarVisible(p,false);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
          }
          throw Error(errMsg);
        }
        const tiers=Array.isArray(data.qualities)&&data.qualities.length?data.qualities:[{key:data.quality||'origin',label:'原画',playback:data.playback}];
        slotQualities[p]=tiers;
        const wanted=(window.BroadcastSession.get?.()||{})['liveQuality'+p]||'auto';
        const chosen=pickQualityTier(tiers, wanted)||tiers[0];
        slotActiveQuality[p]=chosen.key;
        renderQualityMenu(p);
        url=chosen.playback||data.playback;
      }
      if(version!==versions[p])return;
      const isHLS=isLiveRoom||/\.m3u8(?:\?|$)/i.test(url)||/\.m3u8(?:\?|$)/i.test(config.url);
      video.onplaying=()=>{
        if(version!==versions[p])return;
        video.style.display='block';placeholder(p,true);setBarVisible(p,true);syncPlayButton(p);
        const curTier=(slotQualities[p]||[]).find(q=>q.key===slotActiveQuality[p]);
        const qLbl=curTier?.label?'（'+curTier.label+'）':'';
        status(p,config.kind==='douyin'?'抖音直播已直连'+qLbl:config.kind==='room'?'B站直播已直连'+qLbl:'画面已接入');
        clearTimeout(stableTimers[p]);stableTimers[p]=setTimeout(()=>{if(version===versions[p])budget.retryCount=0;},30000);
      };
      video.onpause=()=>{if(version===versions[p])syncPlayButton(p);};
      video.onwaiting=()=>{if(version===versions[p]){clearTimeout(stableTimers[p]);status(p,'视频缓冲中…');}};
      video.onended=()=>{if(version===versions[p])status(p,'视频已结束');};
      function renewSource(forceFresh=false){
        if(version!==versions[p]||budget.retryCount>=3)return false;
        budget.retryCount++;
        budget.forceRefresh=forceFresh;
        delete budget.directPlayback;
        delete budget.directTier;
        start(p,config,budget);
        return true;
      }
      video.onerror=()=>{
        if(version!==versions[p])return;
        clearTimeout(stableTimers[p]);
        if(isHLS&&(isLiveRoom||!isLocal)&&renewSource(true))return;
        if(nativeLive&&isLiveRoom&&config.url){
          nativeSlotUrls[p]=config.url;placeholder(p,true);setBarVisible(p,false);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
        }
        video.style.display='none';placeholder(p,false);status(p,'视频播放失败，请检查来源后点刷新重连',true);giveUp();
      };
      if(isHLS&&window.Hls?.isSupported()){
        const hls=new Hls({lowLatencyMode:true,backBufferLength:20,maxBufferLength:15,abrEwmaDefaultEstimate:8000000,startLevel:-1});players[p]=hls;
        hls.on(Hls.Events.ERROR,(_,data)=>{
          if(version!==versions[p])return;
          const code=data.response?.code||data.networkDetails?.status||data.response?.status;
          const expired=[403,404,410].includes(code);
          if(expired){
            clearTimeout(stableTimers[p]);
            if(renewSource(true))return;
            video.style.display='none';status(p,'直播流已断开，正在后台重连…',true);placeholder(p,false);hls.destroy();delete players[p];giveUp();return;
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
              nativeSlotUrls[p]=config.url;placeholder(p,true);setBarVisible(p,false);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
            }
            video.style.display='none';status(p,'直播流已断开，15秒后自动重连（或点刷新）',true);placeholder(p,false);hls.destroy();delete players[p];giveUp();
          }
        });
        hls.loadSource(url);hls.attachMedia(video);hls.on(Hls.Events.MANIFEST_PARSED,()=>{if(version===versions[p])play();});
      }else if(isHLS&&!video.canPlayType('application/vnd.apple.mpegurl'))throw Error('此浏览器不支持当前 HLS 视频，请使用新版浏览器');
      else{video.src=url;await play();}
    }catch(error){
      if(error.name!=='AbortError'&&version===versions[p]){
        if(nativeLive&&isLiveRoom&&config.url&&!/未开播|不存在/.test(error.message||'')){
          nativeSlotUrls[p]=config.url;placeholder(p,true);setBarVisible(p,false);status(p,'原生原画已接入（窗内可调原画/全屏）');scheduleNativeSync(true);return;
        }
        status(p,error.message,true);giveUp();
      }
    }
  }
  // ── 播控条交互（仿抖音原画播控条：播放/暂停、刷新、清晰度菜单、声音滑条、铺满/完整、全屏） ──
  for(const p of [1,2]){
    const bar=document.getElementById('feed-player-bar-'+p);
    bar?.addEventListener?.('click',e=>e.stopPropagation());
    const playBtn=document.getElementById('feed-play-'+p);
    if(playBtn)playBtn.onclick=()=>{
      const v=document.getElementById('feed-video-'+p);if(!v)return;
      if(v.paused)v.play().catch(()=>{});else v.pause();
      syncPlayButton(p);
    };
    const reloadBtn=document.getElementById('feed-reload-'+p);
    if(reloadBtn)reloadBtn.onclick=()=>{
      const cfg=(window.BroadcastSession.get?.()||{})['source'+p];
      if(cfg&&cfg.kind!=='webrtc')start(p,cfg,{retryCount:0,forceRefresh:true});
    };
    const qBtn=document.getElementById('feed-quality-btn-'+p);
    const qMenu=document.getElementById('feed-quality-menu-'+p);
    if(qBtn&&qMenu)qBtn.onclick=e=>{
      e.stopPropagation();
      const willOpen=qMenu.hidden;
      qMenu.hidden=!willOpen;
      bar?.classList?.toggle?.('menu-open',willOpen);
    };
    const muteBtn=document.getElementById('feed-mute-'+p);
    if(muteBtn)muteBtn.onclick=()=>{
      const s=window.BroadcastSession.get?.()||{};
      const curMuted=s['liveMuted'+p]===true||s.muteLiveAudio===true;
      if(curMuted){
        window.JiuyuSoundLock?.unlock?.();
        const nextVol=(Number.isFinite(s['liveVol'+p])&&s['liveVol'+p]>0.02)?s['liveVol'+p]:0.8;
        window.BroadcastSession.set?.({muteLiveAudio:false,['liveMuted'+p]:false,['liveVol'+p]:nextVol});
      }else{
        window.BroadcastSession.set?.({['liveMuted'+p]:true});
      }
    };
    const volSlider=document.getElementById('feed-vol-'+p);
    if(volSlider){
      let volTimer=null;
      const commitVol=()=>{
        if(volTimer!==null){clearTimeout(volTimer);volTimer=null;}
        const pct=Math.max(0,Math.min(100,Number(volSlider.value)||0));
        const v=pct/100;
        const lbl=document.getElementById('feed-vol-val-'+p);if(lbl)lbl.textContent=pct+'%';
        if(pct>0)window.JiuyuSoundLock?.unlock?.();
        window.BroadcastSession.set?.({
          ...(pct>0?{muteLiveAudio:false}:{}),
          ['liveVol'+p]:v,
          ['liveMuted'+p]:pct===0
        });
      };
      volSlider.oninput=()=>{
        const pct=Math.max(0,Math.min(100,Number(volSlider.value)||0));
        const v=pct/100;
        const lbl=document.getElementById('feed-vol-val-'+p);if(lbl)lbl.textContent=pct+'%';
        const video=document.getElementById('feed-video-'+p);
        if(video){video.volume=v;video.muted=pct===0||Boolean(window.JiuyuSoundLock?.locked);}
        if(pct>0)window.JiuyuSoundLock?.unlock?.();
        if(typeof setTimeout==='function'){
          if(volTimer!==null)clearTimeout(volTimer);
          volTimer=setTimeout(commitVol,120);
        }else commitVol();
      };
      volSlider.onchange=commitVol;
    }
    const fitBtn=document.getElementById('feed-fit-'+p);
    if(fitBtn)fitBtn.onclick=()=>{
      const scr=document.getElementById('feed-screen-'+p);if(!scr)return;
      const contain=scr.classList?.toggle?.('is-fit-contain');
      fitBtn.textContent=contain?'完整':'铺满';
    };
    const fsBtn=document.getElementById('feed-fs-'+p);
    if(fsBtn)fsBtn.onclick=()=>{
      const scr=document.getElementById('feed-screen-'+p);if(!scr)return;
      if(document.fullscreenElement===scr)document.exitFullscreen?.().catch(()=>{});
      else scr.requestFullscreen?.().catch(()=>{});
    };
  }
  document.addEventListener?.('click',()=>{
    for(const p of [1,2]){
      const m=document.getElementById('feed-quality-menu-'+p);if(m)m.hidden=true;
      document.getElementById('feed-player-bar-'+p)?.classList?.remove?.('menu-open');
    }
  });
  window.BroadcastSession.subscribe(s=>{
    for(const p of [1,2]){
      const config=s['source'+p],serialized=JSON.stringify(config);
      const wantedQ=s['liveQuality'+p]||'auto';
      if(configs[p]!==serialized){
        configs[p]=serialized;
        lastWantedQuality[p]=wantedQ;
        start(p,config,{retryCount:0,forceRefresh:false});
      }else if(lastWantedQuality[p]!==wantedQ){
        lastWantedQuality[p]=wantedQ;
        const tiers=slotQualities[p]||[];
        const chosen=pickQualityTier(tiers, wantedQ);
        if(chosen&&chosen.key!==slotActiveQuality[p])applyQualityTier(p, chosen);
      }
    }
    const muteKey=`${s.muteLiveAudio}|${s.liveMuted1}|${s.liveMuted2}|${s.warmupCutout}`;
    const urgentNative=Boolean(nativeLive&&(s.activeSource!==lastNativeActive||s.scene!==lastNativeScene||muteKey!==lastNativeMuteKey));
    lastNativeActive=s.activeSource;lastNativeScene=s.scene;lastNativeMuteKey=muteKey;
    scheduleNativeSync(urgentNative);
  });
  addEventListener('click',()=>{for(const p of [1,2]){const v=document.getElementById('feed-video-'+p);if(v.src||v.srcObject)v.play().catch(()=>{});}});
})();
