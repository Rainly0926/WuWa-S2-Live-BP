(function(){
  if(!document.getElementById('stage')) return;
  const params=new URLSearchParams(location.search), stage=document.getElementById('stage'),viewport=document.getElementById('stage-viewport');
  document.body.classList.add('output-mode');
  function notifyStageLayout(){try{window.dispatchEvent(new Event('jiuyu-stage-layout-change'));}catch(_){}}
  function scale(){const s=Math.min(innerWidth/1920,innerHeight/1080);stage.style.transform=Math.abs(s-1)<0.001?'':`scale(${s})`;viewport.style.height=(1080*s)+'px';stage.style.left=Math.max(0,(innerWidth-1920*s)/2)+'px';notifyStageLayout();}
  addEventListener('resize',scale);scale();
  const versus=document.getElementById('versus-view');
  const sponsorSlots=[...versus.querySelectorAll('[data-sponsor]')];
  const previewSponsors=params.get('sponsorPreview')==='1';
  function positionSponsors(){
    versus.classList.toggle('has-sponsors',sponsorSlots.some(slot=>!slot.hidden));
  }
  for(const slot of sponsorSlots){
    slot.hidden=!previewSponsors;
    slot.classList.toggle('is-preview',previewSponsors);
    const legacy=slot.dataset.sponsor==='Center'?params.get('sponsorTop'):null;
    const source=params.get('sponsor'+slot.dataset.sponsor)??legacy??'';
    if(!/^images\/sponsors\/[-\p{L}\p{N}_ ]+\.(?:png|jpe?g|webp)$/iu.test(source))continue;
    const image=new Image();
    image.alt='';
    image.addEventListener('load',()=>{
      slot.classList.remove('is-preview');
      slot.replaceChildren(image);
      slot.hidden=false;
      positionSponsors();
    },{once:true});
    image.src=source;
  }
  positionSponsors();
  const bp=document.getElementById('bp-view'),url=new URL('obs.html',location.href);
  const TARGET=(location.protocol!=='file:'&&location.origin&&location.origin!=='null'&&location.origin!=='file://')?location.origin:'*';
  const originOK=o=>!o||o===location.origin||location.origin==='null'||location.origin==='file://'||o==='null'||o==='file://';
  window.BPLiveLayout.configureOutput(bp,params.get('output')==='1');
  for(const key of ['local','channel','broker'])if(params.has(key))url.searchParams.set(key,params.get(key));
  url.searchParams.set('embedded','1');if(params.get('output')==='1')url.searchParams.set('output','1');if(location.hash)url.hash=location.hash;bp.src=url.href;
  try{if(location.hash&&/(?:^|[#&])auth=/.test(location.hash)&&typeof history!=='undefined'&&typeof history.replaceState==='function'){const hp=new URLSearchParams(location.hash.replace(/^#/,''));if(hp.has('auth')){hp.delete('auth');const nh=hp.toString();history.replaceState(null,'',location.pathname+location.search+(nh?'#'+nh:''));}}}catch(_){}
  const liveLayout=window.BPLiveLayout.create(document.querySelector('.feed-stack'),document.getElementById('bp-live-host'),document.getElementById('warmup-host'));
  let reveal=null;
  let current=null,desired='bp',timer=null,swapTimer=null,lastBP='',state=window.BroadcastSession.get();
  function show(scene){
    liveLayout.setScene(scene);
    if(scene!=='bp'){document.getElementById('bp-lock-toast').hidden=true;reveal?.stop();}
    bp.hidden=scene!=='bp';
    for(const name of ['prematch','versus','warmup','predict','ready','result','schedule_today','schedule_future','promotion']){
      const el=document.getElementById(name+'-view');if(el)el.hidden=scene!==name;
    }
    document.body.classList.toggle('warmup-cutout',scene==='warmup'&&state.warmupCutout===true);
    bp.contentWindow?.postMessage({type:'jiuyu-scene-active',active:scene==='bp'},TARGET);
    current=scene;
    if(scene==='bp'){lastBP='';renderBP();}
    notifyStageLayout();
  }
  function switchScene(scene){
    if(current===null){desired=scene;show(scene);return;}
    // 正在向同一目标场景播放门闸转场期间，避免 PUBACK 或比分更新重播或半途硬切掉门闸。
    if(scene===desired&&(timer||swapTimer))return;
    desired=scene;
    if(current===scene){clearTimeout(timer);clearTimeout(swapTimer);timer=null;swapTimer=null;document.getElementById('scene-cover').classList.remove('active');notifyStageLayout();return;}
    clearTimeout(timer);clearTimeout(swapTimer);timer=null;swapTimer=null;
    const cover=document.getElementById('scene-cover');cover.classList.remove('active');void cover.offsetWidth;cover.classList.add('active');
    notifyStageLayout();
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    swapTimer=setTimeout(()=>{swapTimer=null;show(desired);window.JiuyuSFX?.play?.('transition');},reduced?0:360);
    timer=setTimeout(()=>{timer=null;cover.classList.remove('active');notifyStageLayout();},reduced?0:880);
  }
  function avatar(p,s){
    const value=s['p'+p+'avatar'];
    document.querySelectorAll('[data-avatar="'+p+'"]').forEach(img=>{
      if(img.dataset.src===value)return;img.dataset.src=value;img.hidden=true;
      img.onload=()=>{img.hidden=false;};img.onerror=()=>{img.hidden=true;};
      if(value)img.src=value;else img.removeAttribute('src');
    });
  }
  function renderRosterGroup(listId,countId,entries,limit,emptyText){
    const list=document.getElementById(listId);
    const characters=(Array.isArray(entries)?entries:[])
      .map(value=>window.getCharInfo(value)).filter(character=>character?.name).slice(0,limit);
    document.getElementById(countId).textContent=characters.length+'/'+limit;
    list.replaceChildren();
    if(!characters.length){
      const empty=document.createElement('li');
      empty.className='roster-empty';empty.textContent=emptyText;list.append(empty);return;
    }
    for(const character of characters){
      const row=document.createElement('li');row.className='roster-item';
      const portrait=document.createElement('span');portrait.className='roster-portrait';
      const img=document.createElement('img');setRosterPortrait(img,character);portrait.append(img);
      const name=document.createElement('span');name.className='roster-name';name.textContent=character.name;
      row.append(portrait,name);list.append(row);
    }
  }
  function roster(player,bpState){
    const bans=document.getElementById('live-bans-'+player);
    const hasBans=window.JiuyuBPRules.sequenceFor(bpState.mode).some(turn=>turn.phase==='ban');
    bans.closest('.roster-ban-group').hidden=!hasBans;
    renderRosterGroup(bans.id,'live-ban-count-'+player,hasBans?bpState['p'+player+'bans']:[],4,'等待禁用');
    renderRosterGroup('roster-'+player,'live-pick-count-'+player,bpState['p'+player+'picks'],9,'等待选角');
  }
  const vsPortraitIds=new Set(["SG","ak","kkl","lh","ly","mandd","mandl","manym","manys","mn"]);
  function setRosterPortrait(image,character,alt='',versus=false){
    const source=window.getBPPortrait?.(character);
    image.alt=alt;
    image.hidden=!source;
    image.onerror=()=>{image.hidden=true;};
    if(source&&versus&&vsPortraitIds.has(character.id)){
      image.onerror=()=>setRosterPortrait(image,character,alt);
      image.src='./images/vs-portraits/'+character.id+'.webp';
    }else if(source)image.src=source;
    else image.removeAttribute('src');
  }
  function pkSlot(raw,number,player,versus=false){
    const slot=document.createElement('div');slot.className='pk-slot '+(player===1?'blue':'red');
    const known=raw&&window.getCharInfo?.(raw);
    if(known){
      const image=document.createElement('img');
      setRosterPortrait(image,known,known.name,versus);
      slot.append(image);
    }else slot.classList.add('is-empty');
    const num=document.createElement('small');num.textContent=String(number);
    const name=document.createElement('strong');name.textContent=known?.name||'待定';slot.append(num,name);return slot;
  }
  function renderMatchup(bpState){
     for(const player of [1,2]){
       const root=document.getElementById('pk-row-'+player);if(!root)continue;root.replaceChildren();
       for(let index=0;index<9;index++)root.append(pkSlot(bpState['p'+player+'picks']?.[index],index+1,player,true));
     }
   }
  // 选手热身页：两路画面下方等权展示双方全部 9 名已选角色（选手自由编队，不硬按前 3 人分队）。
  let lastBPObj={},lastTimelineLen=null,lastCounts=null;
  function renderWarmupLineups(){
    for(const player of [1,2]){
      const row=document.getElementById('wl-row-'+player),tag=document.getElementById('wl-team-'+player);if(!row||!tag)continue;
      const picks=Array.isArray(lastBPObj['p'+player+'picks'])?lastBPObj['p'+player+'picks']:[];
      const members=Array.from({length:9},(_,i)=>picks[i]||'');
      const nameOf=x=>typeof x==='string'?x:(x&&x.name)||'';   // BP 状态里的角色是对象，必须按名字比较，否则换角色后阵容不会刷新
      const count=members.filter(x=>Boolean(nameOf(x))).length;
      const key=count+'|'+members.map(nameOf).join(',');if(row.dataset.key===key)continue;row.dataset.key=key;
      tag.textContent=count?('已选 '+count+'/9 · 自由编队'):'自由编队 · 等待选角';row.replaceChildren();
      members.forEach((raw,i)=>row.append(pkSlot(raw,i+1,player)));
    }
  }
  function renderPredict(s){
     const grid=document.getElementById('predict-grid');if(!grid)return;
     const key=JSON.stringify([s.predictions,s.p1avatar,s.p2avatar]);if(grid.dataset.k===key)return;grid.dataset.k=key;grid.replaceChildren();
     const list=s.predictions.filter(x=>x.enabled);
     grid.dataset.n=String(list.length);
     const nameOf=p=>{const e=document.querySelector('[data-name="'+p+'"]');return e?e.textContent:(p===1?'玩家一':'玩家二');};
     const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
     // 对阵横幅：A/B 方头像（没有头像时用名字首字）
     for(const p of [1,2]){
       const box=document.getElementById('pv-avatar-'+p);if(!box)continue;
       const img=box.querySelector('img'),ini=box.querySelector('span'),v=s['p'+p+'avatar'];
       ini.textContent=Array.from(nameOf(p)).slice(0,2).join('');
       img.hidden=true;img.onload=()=>{img.hidden=false;};img.onerror=()=>{img.hidden=true;};
       if(v){img.src=v;if(img.complete&&img.naturalWidth>0)img.hidden=false;}else img.removeAttribute('src');
     }
     // 共识：看好 A / B / 平局 的人数，以及最热门的比分
     let v1=0,v2=0,draw=0;const counts=new Map();
     for(const it of list){
       if(it.score1>it.score2)v1++;else if(it.score2>it.score1)v2++;else draw++;
       const k=it.score1+' : '+it.score2;counts.set(k,(counts.get(k)||0)+1);
     }
     const cons=document.getElementById('predict-consensus');
     if(cons){
       cons.replaceChildren();cons.dataset.n=String(list.length);
       if(list.length){
         const l=el('div','pc-label left'),r=el('div','pc-label right');
         l.append(el('b','',String(v1)),document.createTextNode(' 票看好 '),Object.assign(el('span'),{textContent:nameOf(1)}));l.lastChild.setAttribute('data-name','1');
         r.append(el('b','',String(v2)),document.createTextNode(' 票看好 '),Object.assign(el('span'),{textContent:nameOf(2)}));r.lastChild.setAttribute('data-name','2');
         const bar=el('div','pc-bar');
         for(const [cls,n] of [['a',v1],['d',draw],['b',v2]]){if(!n)continue;const seg=el('i',cls);seg.style.flex=String(n);bar.append(seg);}
         let hot='',hotN=0;for(const [k,n] of counts)if(n>hotN){hot=k;hotN=n;}
         const hotEl=el('div','pc-hot');hotEl.append(document.createTextNode('热门比分'),el('b','',hot),document.createTextNode(hotN+' 人看好'));
         cons.append(l,bar,r,hotEl);
       }
     }
     if(!list.length){grid.append(el('div','pr-empty','暂无嘉宾预测 · 请在导播台“比分预测嘉宾设置”里勾选要显示的嘉宾'));return;}
     // 嘉宾行：头像 / 名字+抖音号 / 比分（看好的一方放大发亮）/ 看好谁
     list.forEach((item,i)=>{
       const side=item.score1>item.score2?1:item.score2>item.score1?2:0;
       const row=el('article','pr-row side-'+side);row.style.setProperty('--i',String(i));
       const av=el('div','pr-avatar');av.append(el('span','',Array.from(item.name).slice(0,1).join('')));
       const avSrc=item.avatar||(/螃蟹/.test((item.name||'')+(item.handle||''))?'./images/crab-icon.webp':'');
       if(avSrc){const img=document.createElement('img');img.alt=item.name;img.onerror=()=>img.remove();img.src=avSrc;av.append(img);}
       const who=el('div','pr-who');who.append(el('strong','',item.name),el('small','',item.handle||''));
       const sc=el('div','pr-score');
       sc.append(el('b',side===1?'win':side===0?'tie':'',String(item.score1)),el('i','',':'),el('b',side===2?'win':side===0?'tie':'',String(item.score2)));
       const pick=el('div','pr-pick');
       if(side===0)pick.append(el('small','','预测'),el('strong','','平局'));
       else{pick.append(el('small','','看好'));const n=el('strong','',nameOf(side));n.setAttribute('data-name',String(side));pick.append(n);}
       row.append(av,who,sc,pick);grid.append(row);
     });
   }
  let lastClockText='',lastPmClockText='';
  function renderWaitingClock(){
    const left=window.BroadcastModel.waitingRemaining(state.waitingClock);
    const clock=document.getElementById('warmup-clock');
    if(clock){const nextText=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');if(nextText!==lastClockText){lastClockText=nextText;clock.textContent=nextText;}}
    const pmClock=document.getElementById('pm-countdown');
    if(pmClock){
      const hh=Math.floor(left/3600),mm=Math.floor((left%3600)/60),ss=left%60;
      const nextPm=String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0')+':'+String(ss).padStart(2,'0');
      if(nextPm!==lastPmClockText){lastPmClockText=nextPm;pmClock.textContent=nextPm;}
    }
  }
  setInterval(renderWaitingClock,250);
  function renderBP(){
    const raw=localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'))||'{}';if(raw===lastBP)return;lastBP=raw;
    try{const s=JSON.parse(raw);if(!s||typeof s!=='object')return;
      for(const p of [1,2]){
        const name=String(s['p'+p+'name']||'玩家'+(p===1?'一':'二'));
        document.querySelectorAll('[data-name="'+p+'"]').forEach(e=>{e.textContent=name;e.title=name;});
        document.querySelectorAll('[data-initial="'+p+'"]').forEach(el=>el.textContent=Array.from(name).slice(0,2).join(''));
        {const pvi=document.querySelector('#pv-avatar-'+p+' span');if(pvi)pvi.textContent=Array.from(name).slice(0,2).join('');}
        document.querySelector('[data-sub="'+p+'"]').textContent=s['p'+p+'sub']||'旧雨杯参赛选手';
        document.querySelectorAll('[data-score="'+p+'"]').forEach(e=>e.textContent=Number(s['scoreP'+p])||0);roster(p,s);
      }
      lastBPObj=s;renderMatchup(s);renderWarmupLineups();renderCastersAndScenes(state,s);renderSource(state);
      const tl=Array.isArray(s.bpTimeline)?s.bpTimeline.length:0;
      const turnInfo=window.BPArena.describe(s);
      const pv=(!s.done&&s.preview&&s.preview.step===(s.step||0)&&(!s.preview.phase||s.preview.phase==='pick'||s.preview.phase==='ban')&&(s.preview.player===1||s.preview.player===2)&&s.preview.char&&s.preview.char.name&&!(s.preview.at&&Date.now()-s.preview.at>120000))?s.preview:null;
      const isEmptyReset=tl===0&&(s.step||0)===0&&!pv&&!(s.p1picks||[]).length&&!(s.p2picks||[]).length&&!(s.p1bans||[]).length&&!(s.p2bans||[]).length;
      if(isEmptyReset){
        lastTimelineLen=0;
        lastCounts={p1bans:0,p2bans:0,p1picks:0,p2picks:0};
        reveal?.stop();
        return;
      }
      if(lastTimelineLen>0&&tl===0){
        lastTimelineLen=0;
        lastCounts={p1bans:0,p2bans:0,p1picks:0,p2picks:0};
        reveal?.stop();
        if(!pv)return;
      }
      const stepAct=window.BPArena.actionSince(lastCounts,s);
      lastCounts=stepAct.counts;
      lastTimelineLen=tl;
      if(current==='bp'&&reveal&&!bpConflictActive){
        if(stepAct.action&&stepAct.action.char){
          const known=window.getCharInfo?.(stepAct.action.char);
          if(known){
            reveal.show(known,stepAct.action.type,window.JiuyuCharacterMedia);
            showLockToast(known,stepAct.action.type);
            return;
          }
        }
        if(pv){
          const pk=window.getCharInfo?.(pv.char);
          const pvPhase=(pv.phase==='ban'||pv.phase==='pick')?pv.phase:(turnInfo.phase||'pick');
          if(pk){reveal.preview(pk,(pvPhase==='ban'?'ban-p':'pick-p')+pv.player,window.JiuyuCharacterMedia);return;}
        }
        // 直连预览 2.5 秒保护：防止本机模式或导播回写前状态刷新清掉选手刚点出的角色预览。
        if(directPreviewGuard&&directPreviewGuard.step===(s.step||0)&&Date.now()-directPreviewGuard.at<2500){
          return;
        }
        reveal.clearPreview?.();
        const latest=window.BPArena.latestPick(s);const known=latest&&window.getCharInfo?.(latest.char);
        reveal.restore(known||null,latest?.type,window.JiuyuCharacterMedia);
      }
    }catch(e){}
  }
  addEventListener('jiuyu-sound-unlocked',()=>{renderSource(state);for(const p of [1,2]){const v=document.getElementById('feed-video-'+p);if(v&&(v.src||v.srcObject))v.play().catch(()=>{});}});
  function renderSource(s){
    let bpState={};try{bpState=JSON.parse(localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'))||'{}')||{};}catch(e){}
    const activeName=bpState['p'+s.activeSource+'name']||'玩家'+(s.activeSource===1?'一':'二');
    document.getElementById('active-source-label').textContent=(s.activeSource===1?'A':'B')+' 方画面';
    const activeTeam=s['squad'+s.activeSource],attempts=s['teamStats'+s.activeSource][activeTeam-1];
    document.getElementById('live-attempt-label').textContent='第 '+activeTeam+' 队 · 重开 '+attempts.restartsRemaining+'/5 · 计分 '+attempts.scoreAttemptsRemaining+'/2';
    document.getElementById('current-live-caption').textContent='当前直播：'+activeName+' · 第 '+s['squad'+s.activeSource]+' 队';
    for(const p of [1,2]){
      document.getElementById('feed-'+p).classList.toggle('is-active',p===s.activeSource);
      document.getElementById('feed-'+p).setAttribute('aria-hidden',String(p!==s.activeSource));
      const v=document.getElementById('feed-video-'+p);
      const sideVol=Number.isFinite(s['liveVol'+p])?s['liveVol'+p]:0.8;
      const sideMuted=s['liveMuted'+p]===true||sideVol<=0.001;
      v.muted=window.BPLiveLayout.shouldMute(s.scene,s.sourceAudio,s.activeSource,p)||sideMuted||!!window.JiuyuSoundLock?.locked;
      v.volume=voiceDucked ? Math.min(sideVol, .15) : sideVol;
      const volSlider=document.getElementById('feed-vol-'+p),volVal=document.getElementById('feed-vol-val-'+p),muteBtn=document.getElementById('feed-mute-'+p);
      const pct=Math.round(sideVol*100);
      if(volSlider&&document.activeElement!==volSlider)volSlider.value=String(sideMuted?0:pct);
      if(volVal)volVal.textContent=(sideMuted?0:pct)+'%';
      if(muteBtn)muteBtn.textContent=(v.muted||sideMuted)?'🔇':(pct<45?'🔉':'🔊');
      // 顶部大比分与分数条的“总分”均为三队比分之和；三队都未录入时显示 —。
      const teamScores=s['teamStats'+p].map(t=>t.score).filter(v=>Number.isFinite(v)&&v>=0);
      const totalScore=teamScores.length?teamScores.reduce((sum,v)=>sum+v,0):null;
      document.getElementById('live-score-'+p).textContent=window.BroadcastModel.formatScore(totalScore);
      document.getElementById('squad-label-'+p).textContent='第 '+s['squad'+p]+' 队';
      const strip=document.getElementById('live-team-scores-'+p);strip.replaceChildren();
      s['teamStats'+p].forEach((t,i)=>{
        const item=document.createElement('span');item.className='live-team-score'+(i===s['squad'+p]-1?' is-current':'');
        const label=document.createElement('small');label.textContent='第 '+(i+1)+' 队';const value=document.createElement('strong');value.textContent=window.BroadcastModel.formatScore(t.score);item.append(label,value);strip.append(item);
      });
      const totalItem=document.createElement('span');totalItem.className='live-team-score is-total';
      const totalLabel=document.createElement('small');totalLabel.textContent='总分';const totalValue=document.createElement('strong');totalValue.textContent=window.BroadcastModel.formatScore(totalScore);totalItem.append(totalLabel,totalValue);strip.append(totalItem);
    }
  }
  let bpBus=null, directPreviewGuard=null;
  function canWriteBpCache(incoming){
    try{
      const k=window.BP_STATE_KEY||'wuwa_bp_state';
      const cur=JSON.parse(localStorage.getItem(k)||'null');
      if(!cur||typeof cur!=='object')return true;
      const a=cur._authority,b=incoming?._authority;
      if(a&&b&&Number.isSafeInteger(a.term)&&Number.isSafeInteger(b.term)){
        if(b.term<a.term)return false;
        if(b.term===a.term&&b.owner===a.owner&&(incoming._revision||0)<(cur._revision||0))return false;
        if(cur._bpLocalPending===true&&b.term===a.term&&(incoming._revision||0)<=(cur._revision||0))return false;
      }else if(Number.isInteger(cur.epoch)&&Number.isInteger(incoming?.epoch)&&incoming.epoch<cur.epoch){
        return false;
      }
      return true;
    }catch(_){return true;}
  }
  try{if(typeof BroadcastChannel==='function'){bpBus=new BroadcastChannel('jiuyu_bp_bus::'+(window.BP_STATE_KEY||'wuwa_bp_state'));bpBus.onmessage=ev=>{
    if(ev?.data?.type==='jiuyu-bp-state'&&ev.data.state&&typeof ev.data.state==='object'){
      if(!canWriteBpCache(ev.data.state))return;
      try{const k=window.BP_STATE_KEY||'wuwa_bp_state',raw=JSON.stringify(ev.data.state);if(localStorage.getItem(k)!==raw)localStorage.setItem(k,raw);}catch(_){}
      renderBP();
    }
  };}}catch(_){}
  let voiceDucked=false;
  let toastTimer=null, bpConflictActive=false;
  function showLockToast(known,kind){
    const toast=document.getElementById('bp-lock-toast');if(!toast||!known)return;
    setRosterPortrait(toast.querySelector('img'),known,known.name);
    toast.querySelector('span').textContent=known.name+' · '+(kind==='ban'?'已禁用':'已锁定');
    toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,3200);
  }
  reveal=window.JiuyuCharacterReveal.mount(document.getElementById('bp-character-reveal'),{onVoice:()=>{voiceDucked=true;renderSource(state);try{bpBus?.postMessage?.({type:'jiuyu-voice-playing'});}catch(_){}},onVoiceEnd:()=>{voiceDucked=false;renderSource(state);},volume:()=>state.volume});
  function renderCastersAndScenes(s,bpState){
    const bp=bpState||lastBPObj||{};
    const activeCasters=(s.casters||[]).filter(c=>c&&c.enabled);
    const casterKey=JSON.stringify(activeCasters);
    document.querySelectorAll('[data-casters-host]').forEach(host=>{
      if(host.dataset.k===casterKey)return;
      host.dataset.k=casterKey;
      host.hidden=activeCasters.length===0;
      host.replaceChildren();
      if(!activeCasters.length)return;
      const tag=document.createElement('span');tag.className='casters-bar-tag';tag.textContent='本期解说';
      const list=document.createElement('div');list.className='casters-list';
      for(const c of activeCasters){
        const chip=document.createElement('div');chip.className='caster-chip';
        const av=document.createElement('div');av.className='caster-avatar';
        const ini=document.createElement('span');ini.textContent=Array.from(c.name||'解').slice(0,1).join('');
        av.append(ini);
        if(c.avatar){const img=document.createElement('img');img.alt=c.name||'解说';img.src=c.avatar;img.onerror=()=>img.remove();av.append(img);}
        const meta=document.createElement('div');meta.className='caster-meta';
        const nm=document.createElement('strong');nm.textContent=c.name||'本期解说';
        meta.append(nm);
        if(c.handle){const hd=document.createElement('small');hd.textContent=c.handle;meta.append(hd);}
        chip.append(av,meta);list.append(chip);
      }
      host.append(tag,list);
    });
    const bScoreTs=Math.max(Number(s.matchScoreAt)||0,Number(s._sync?.versions?.matchScore1?.[0])||0,Number(s._sync?.versions?.matchScore2?.[0])||0),bpScoreTs=Number(bp.scoreUpdatedAt)||0;
    const bpScoreWins=bpScoreTs>bScoreTs;
    const touchedScore=!bpScoreWins&&(s.matchScoreTouched===true||(Number(s.matchScore1)||0)>0||(Number(s.matchScore2)||0)>0);
    const ms1=touchedScore?s.matchScore1:(Number(bp.scoreP1)||0);
    const ms2=touchedScore?s.matchScore2:(Number(bp.scoreP2)||0);
    document.querySelectorAll('[data-match-score="1"]').forEach(el=>{el.textContent=String(ms1);});
    document.querySelectorAll('[data-match-score="2"]').forEach(el=>{el.textContent=String(ms2);});
    document.querySelectorAll('[data-score="1"]').forEach(e=>{e.textContent=String(ms1);});
    document.querySelectorAll('[data-score="2"]').forEach(e=>{e.textContent=String(ms2);});
    const winner=s.resultWinner===1||s.resultWinner===2?s.resultWinner:(ms1>ms2?1:ms2>ms1?2:0);
    const liveScores1=(s.teamStats1||[]).map(t=>t?.score??null),liveScores2=(s.teamStats2||[]).map(t=>t?.score??null);
    const hasLiveMatrix=[...liveScores1,...liveScores2].some(v=>Number.isFinite(v)&&v>=0);
    const p1nRes=String(bp.p1name||'玩家一').trim(),p2nRes=String(bp.p2name||'玩家二').trim();
    const latestHist=(Array.isArray(s.scoreHistory)?s.scoreHistory:[]).find(r=>r&&r.p1name===p1nRes&&r.p2name===p2nRes)||((Array.isArray(s.scoreHistory)?s.scoreHistory:[])[0]||null);
    for(const p of [1,2]){
      const box=document.getElementById('res-box-'+p),vd=document.getElementById('res-verdict-'+p);
      if(box&&vd){
        box.classList.toggle('is-winner',winner===p);
        box.classList.toggle('is-loser',winner!==0&&winner!==p);
        vd.textContent=winner===p?'本场胜者 · VICTORY':winner!==0?'遗憾落败':'比赛进行中';
      }
      const matEl=document.getElementById('res-matrix-'+p);
      if(matEl){
        const scArr=hasLiveMatrix?(p===1?liveScores1:liveScores2):(latestHist?(p===1?latestHist.scores1:latestHist.scores2):null);
        const tot=Array.isArray(scArr)?window.BroadcastModel.sumTeamScores?.(scArr):null;
        const mKey=JSON.stringify([scArr,tot,hasLiveMatrix?'live':(latestHist?.label||'')]);
        if(matEl.dataset.k!==mKey){
          matEl.dataset.k=mKey;
          if(tot===null){matEl.hidden=true;matEl.replaceChildren();}
          else{
            matEl.hidden=false;matEl.replaceChildren();
            const cap=document.createElement('span');cap.className='rmb-cap';cap.textContent=hasLiveMatrix?'矩阵积分':((latestHist?.label||'最近一局')+' · 矩阵积分');
            matEl.append(cap);
            for(let i=0;i<3;i++){
              const pill=document.createElement('span');pill.className='rmb-team';
              const sm=document.createElement('small');sm.textContent='第'+(i+1)+'队';
              const b=document.createElement('b');b.textContent=window.BroadcastModel.formatScore(scArr[i]);
              pill.append(sm,b);matEl.append(pill);
            }
            const totEl=document.createElement('span');totEl.className='rmb-total';
            const sm=document.createElement('small');sm.textContent='总分';
            const b=document.createElement('strong');b.textContent=window.BroadcastModel.formatScore(tot);
            totEl.append(sm,b);matEl.append(totEl);
          }
        }
      }
      const picksEl=document.getElementById('res-picks-'+p);
      if(picksEl){
        const picks=Array.isArray(bp['p'+p+'picks'])?bp['p'+p+'picks']:[];
        const pkKey=picks.map(x=>typeof x==='string'?x:(x?.name||'')).join('|');
        if(picksEl.dataset.k!==pkKey){
          picksEl.dataset.k=pkKey;picksEl.replaceChildren();
          for(let i=0;i<9;i++){
            const known=picks[i]&&window.getCharInfo?.(picks[i]);
            const tile=document.createElement('div');tile.className='res-char-tile'+(known?'':' is-empty');
            if(known){
              const img=document.createElement('img');setRosterPortrait(img,known,known.name);
              const nm=document.createElement('span');nm.textContent=known.name;tile.append(img,nm);
            }else{
              const nm=document.createElement('span');nm.textContent='空';tile.append(nm);
            }
            picksEl.append(tile);
          }
        }
      }
      const bansEl=document.getElementById('res-bans-'+p);
      if(bansEl){
        const bans=Array.isArray(bp['p'+p+'bans'])?bp['p'+p+'bans']:[];
        const bnKey=bans.map(x=>typeof x==='string'?x:(x?.name||'')).join('|');
        if(bansEl.dataset.k!==bnKey){
          bansEl.dataset.k=bnKey;bansEl.replaceChildren();
          for(let i=0;i<4;i++){
            const known=bans[i]&&window.getCharInfo?.(bans[i]);
            const tile=document.createElement('div');tile.className='res-ban-tile';
            if(known){
              const img=document.createElement('img');setRosterPortrait(img,known,known.name);
              const nm=document.createElement('strong');nm.textContent=known.name;
              const tag=document.createElement('em');tag.textContent='禁';
              tile.append(img,nm,tag);
            }else{
              const nm=document.createElement('strong');nm.textContent='未禁用';tile.append(nm);
            }
            bansEl.append(tile);
          }
        }
      }
    }
    const p1n=String(bp.p1name||'玩家一').trim(),p2n=String(bp.p2name||'玩家二').trim();
    const isPlaceholderName=t=>!t||t==='选手待定'||t==='TBD'||t==='待定';
    const sched=s.scheduleData||{};
    const todayItems=Array.isArray(sched.todayMatches)?sched.todayMatches:[];
    const futItems=Array.isArray(sched.futureMatches)?sched.futureMatches:[];
    const schedAvatarMap=new Map();
    const regSchedAv=(nm,av)=>{const t=String(nm||'').trim();if(!isPlaceholderName(t)&&av&&!schedAvatarMap.has(t))schedAvatarMap.set(t,av);};
    [...todayItems,...futItems].forEach(it=>{if(!it)return;regSchedAv(it.p1,it.p1avatar);regSchedAv(it.p2,it.p2avatar);});
    const sharedSchedAv=Array.from(schedAvatarMap.entries());
    const matchAvatar=(name,explicit)=>{
      if(explicit)return explicit;
      const t=String(name||'').trim();if(!t)return '';
      if(t===p1n&&s.p1avatar)return s.p1avatar;if(t===p2n&&s.p2avatar)return s.p2avatar;
      return (!isPlaceholderName(t)&&schedAvatarMap.get(t))||'';
    };
    const buildCircle=(cls,name,avSrc)=>{
      const box=document.createElement('div');box.className=cls;
      const ini=document.createElement('span');ini.textContent=Array.from(name||'?').slice(0,1).join('');box.append(ini);
      if(avSrc){const img=document.createElement('img');img.src=avSrc;img.alt=name||'';img.onerror=()=>img.remove();box.append(img);}
      return box;
    };
    const todayHost=document.getElementById('sched-today-list'),todayCount=document.getElementById('sched-today-count');
    if(todayHost){
      const items=todayItems;
      if(todayCount)todayCount.textContent='共 '+items.length+' 场对阵';
      todayHost.classList.toggle('is-dense',items.length>=4);
      const tKey=JSON.stringify([items,p1n,p2n,s.p1avatar,s.p2avatar,sharedSchedAv]);
      if(todayHost.dataset.k!==tKey){
        todayHost.dataset.k=tKey;todayHost.replaceChildren();
        if(!items.length){
          const emp=document.createElement('div');emp.className='sched-empty-card';emp.textContent='今日暂无已安排赛程 · 请在导播台「今日赛程 / 未来赛程管理」中添加';
          todayHost.append(emp);
        }else items.forEach((it,idx)=>{
          const card=document.createElement('article');card.className='sched-today-card';
          const main=document.createElement('div');main.className='sched-today-main';
          const badge=document.createElement('div');badge.className='sched-idx-badge';badge.textContent=String(idx+1).padStart(2,'0');
          const b1=document.createElement('div');b1.className='sched-box-side blue';
          const n1=document.createElement('strong');n1.textContent=it.p1||'选手待定';
          b1.append(buildCircle('sched-round-avatar',it.p1||'A',matchAvatar(it.p1,it.p1avatar)),n1);
          const mid=document.createElement('div');mid.className='sched-mid-vs';
          const tm=document.createElement('strong');tm.textContent=it.time||'待定';
          const vs=document.createElement('b');vs.textContent='VS';
          const rd=document.createElement('span');rd.textContent=(it.round||('第 '+(idx+1)+' 场'))+' · '+(it.bo||'BO3');
          mid.append(tm,vs,rd);
          const b2=document.createElement('div');b2.className='sched-box-side red';
          const n2=document.createElement('strong');n2.textContent=it.p2||'选手待定';
          b2.append(n2,buildCircle('sched-round-avatar',it.p2||'B',matchAvatar(it.p2,it.p2avatar)));
          main.append(badge,b1,mid,b2);
          const foot=document.createElement('div');foot.className='sched-today-foot';
          const cf=document.createElement('span');cf.textContent='解说阵容：';const cs=document.createElement('strong');cs.textContent=it.caster||'待定';cf.append(cs);
          if(it.note){const nt=document.createElement('em');nt.className='sched-note-chip';nt.textContent=it.note;foot.append(cf,nt);}
          else foot.append(cf);
          const bo=document.createElement('span');bo.textContent=it.bo||'BO3';
          foot.append(bo);card.append(main,foot);todayHost.append(card);
        });
      }
    }
    const futHost=document.getElementById('sched-future-list'),futCount=document.getElementById('sched-future-count');
    if(futHost){
      const items=futItems;
      if(futCount)futCount.textContent=items.length?('共 '+items.length+' 场预告'):'敬请期待';
      futHost.classList.toggle('is-dense',items.length>=4);
      const fKey=JSON.stringify([items,p1n,p2n,s.p1avatar,s.p2avatar,sharedSchedAv]);
      if(futHost.dataset.k!==fKey){
        futHost.dataset.k=fKey;futHost.replaceChildren();
        if(!items.length){
          const emp=document.createElement('div');emp.className='sched-empty-card';emp.textContent='暂未安排未来赛程 · 敬请期待';
          futHost.append(emp);
        }else items.forEach((it,idx)=>{
          const card=document.createElement('article');card.className='sched-future-card';
          const l=document.createElement('div');l.className='sched-future-player left';
          const n1=document.createElement('strong');n1.textContent=it.p1||'选手待定';
          l.append(n1,buildCircle('sched-round-avatar',it.p1||'A',matchAvatar(it.p1,it.p1avatar)));
          const mid=document.createElement('div');mid.className='sched-future-mid';
          const rd=document.createElement('small');rd.textContent=(it.round||('第 '+(idx+1)+' 场'))+(it.bo?' · '+it.bo:'');
          const tm=document.createElement('strong');tm.textContent=it.time||'日期时间';
          const vs=document.createElement('b');vs.textContent='VS';
          const cs=document.createElement('span');cs.textContent='解说 — '+(it.caster||'待定');
          mid.append(rd,tm,vs,cs);
          if(it.note){const nt=document.createElement('em');nt.className='sched-future-note';nt.textContent=it.note;mid.append(nt);}
          const r=document.createElement('div');r.className='sched-future-player right';
          const n2=document.createElement('strong');n2.textContent=it.p2||'选手待定';
          r.append(n2,buildCircle('sched-round-avatar',it.p2||'B',matchAvatar(it.p2,it.p2avatar)));
          card.append(l,mid,r);futHost.append(card);
        });
      }
    }
    const promo=s.promotionData||{};
    const pt=document.getElementById('promo-stage-title');if(pt)pt.textContent=promo.stageTitle||'选手晋级榜';
    const pGrid=document.getElementById('promo-slots-grid');
    if(pGrid){
      const slots=Array.isArray(promo.slots)?promo.slots:[];
      pGrid.classList.toggle('is-dense',slots.length>4);
      const prKey=JSON.stringify([slots,p1n,p2n,s.p1avatar,s.p2avatar,sharedSchedAv]);
      if(pGrid.dataset.k!==prKey){
        pGrid.dataset.k=prKey;pGrid.replaceChildren();
        slots.forEach((sl,idx)=>{
          const card=document.createElement('article');card.className='promo-card';
          const av=buildCircle('promo-card-avatar',sl.player||'晋',matchAvatar(sl.player,sl.avatar));
          const body=document.createElement('div');body.className='promo-card-body';
          const hd=document.createElement('div');hd.className='promo-card-head';
          const gp=document.createElement('span');gp.className='promo-card-group';gp.textContent=sl.group||('第 '+(idx+1)+' 组晋级');
          const st=document.createElement('span');st.className='promo-card-status';st.textContent=sl.status||'已晋级';
          hd.append(gp,st);
          const nm=document.createElement('div');nm.className='promo-card-name';nm.textContent=sl.player||'选手待定';
          const sc=document.createElement('div');sc.className='promo-card-score';sc.textContent=sl.scoreText||'';
          body.append(hd,nm,sc);card.append(av,body);pGrid.append(card);
        });
      }
    }
    const pm=s.prematchData||{};
    const pmFmt=pm.format==='single'?'single':'double';
    const pmTitle=document.getElementById('pm-title');if(pmTitle)pmTitle.textContent=pm.title||'旧雨杯 S2';
    const pmSub=document.getElementById('pm-subtitle');if(pmSub)pmSub.textContent=pm.subtitle||(pmFmt==='double'?'鸣潮竞速赛 · 16 强正赛双败淘汰赛':'鸣潮竞速赛 · 16 强正赛淘汰赛');
    const pmLbl=document.getElementById('pm-screen-label');if(pmLbl)pmLbl.textContent=pm.screenLabel||(pmFmt==='double'?'赛前放映 · 16 强双败晋级对阵图':'赛前放映 · 16 强晋级对阵图');
    const pmPoster=document.getElementById('pm-poster-img');
    const pmBoard=document.getElementById('pm-bracket-board');
    if(pmPoster && pmBoard){
      const hasPoster=Boolean(pm.poster);
      if(hasPoster){
        if(pmPoster.dataset.src!==pm.poster){pmPoster.dataset.src=pm.poster;pmPoster.src=pm.poster;}
        pmPoster.hidden=false;pmBoard.hidden=true;
      }else{
        pmPoster.hidden=true;pmBoard.hidden=false;
        const bk=pm.bracket||{};
        const bkKey=JSON.stringify([pmFmt,pm.title,bk]);
        if(pmBoard.dataset.k!==bkKey){
          pmBoard.dataset.k=bkKey;pmBoard.replaceChildren();
          pmBoard.classList.toggle('is-double',pmFmt==='double');
          const r16=Array.isArray(bk.r16)?bk.r16:[];
          const champ=bk.champion||'待定冠军';
          const hdr=document.createElement('div');hdr.className='pmb-header';
          const hTitle=document.createElement('strong');hTitle.textContent=(pm.title||'旧雨杯 S2')+(pmFmt==='double'?' · 16 强正赛双败淘汰晋级图':' · 16 强正赛淘汰晋级图');
          const hTag=document.createElement('span');hTag.textContent=pmFmt==='double'?'DOUBLE ELIMINATION':'SINGLE ELIMINATION';
          hdr.append(hTitle,hTag);
          const makeMatchBox=(aName,bName,winnerName,idxLabel,tone)=>{
            const box=document.createElement('div');box.className='pmb-match'+(tone?' is-'+tone:'');
            const mkRow=(nm,side)=>{
              const r=document.createElement('div');r.className='pmb-slot '+side;
              const txt=nm||'TBD';
              const isTbd=txt==='TBD'||txt==='待定';
              if(isTbd)r.classList.add('is-tbd');
              if(!isTbd&&winnerName&&winnerName!=='TBD'&&winnerName!=='待定'&&winnerName===txt)r.classList.add('is-win');
              const dot=document.createElement('i');dot.textContent=side==='a'?'A':'B';
              const sp=document.createElement('span');sp.textContent=txt;
              r.append(dot,sp);return r;
            };
            if(idxLabel){const tag=document.createElement('em');tag.className='pmb-idx';tag.textContent=idxLabel;box.append(tag);}
            box.append(mkRow(aName,'a'),mkRow(bName,'b'));
            return box;
          };
          const art=document.createElement('img');art.className='pmb-art';art.src='./images/fx.jpg';art.alt='';art.onerror=()=>art.remove();

          if(pmFmt==='double'){
            const ub2=Array.isArray(bk.ub2)?bk.ub2:[],ub3=Array.isArray(bk.ub3)?bk.ub3:[],ub4=Array.isArray(bk.ub4)?bk.ub4:[];
            const lb1=Array.isArray(bk.lb1)?bk.lb1:[],lb2=Array.isArray(bk.lb2)?bk.lb2:[],lb3=Array.isArray(bk.lb3)?bk.lb3:[],lb4=Array.isArray(bk.lb4)?bk.lb4:[],lb5=Array.isArray(bk.lb5)?bk.lb5:[],lb6=Array.isArray(bk.lb6)?bk.lb6:[];
            const gf=Array.isArray(bk.gf)?bk.gf:[];

            const wrap=document.createElement('div');wrap.className='pmb-de-wrap';
            // Upper Bracket + Grand Final
            const ubSec=document.createElement('div');ubSec.className='pmb-de-band is-upper';
            const ubHeads=document.createElement('div');ubHeads.className='pmb-de-heads is-upper';
            for(const t of ['胜者组 16 强 (8场)','胜者组 8 强 (4场)','胜者组半决赛','胜者组决赛','总决赛 · 冠军']){
              const sEl=document.createElement('span');sEl.textContent=t;ubHeads.append(sEl);
            }
            const ubGrid=document.createElement('div');ubGrid.className='pmb-de-grid is-upper';
            const cU1=document.createElement('div');cU1.className='pmb-col pmb-col-tight';
            for(let i=0;i<8;i++)cU1.append(makeMatchBox(r16[i*2],r16[i*2+1],ub2[i],'U'+(i+1),'upper'));
            const cU2=document.createElement('div');cU2.className='pmb-col';
            for(let i=0;i<4;i++)cU2.append(makeMatchBox(ub2[i*2],ub2[i*2+1],ub3[i],'Q'+(i+1),'upper'));
            const cU3=document.createElement('div');cU3.className='pmb-col';
            for(let i=0;i<2;i++)cU3.append(makeMatchBox(ub3[i*2],ub3[i*2+1],ub4[i],'S'+(i+1),'upper'));
            const cU4=document.createElement('div');cU4.className='pmb-col pmb-col-center';
            cU4.append(makeMatchBox(ub4[0],ub4[1],gf[0],'胜决','upper'));
            const cGF=document.createElement('div');cGF.className='pmb-col pmb-col-center pmb-col-gf';
            cGF.append(makeMatchBox(gf[0],gf[1],champ,'总决','final'));
            const crown=document.createElement('div');crown.className='pmb-champion is-compact';
            const cLbl=document.createElement('small');cLbl.textContent='👑 赛事总冠军';
            const cName=document.createElement('strong');cName.textContent=champ;
            if(champ==='待定冠军')crown.classList.add('is-tbd');
            crown.append(cLbl,cName);
            cGF.append(crown);
            ubGrid.append(cU1,cU2,cU3,cU4,cGF);
            ubSec.append(ubHeads,ubGrid);

            // Lower Bracket (6 rounds)
            const lbSec=document.createElement('div');lbSec.className='pmb-de-band is-lower';
            const lbHeads=document.createElement('div');lbHeads.className='pmb-de-heads is-lower';
            for(const t of ['败者组 R1 (4场)','败者组 R2 (4场)','败者组 R3 (2场)','败者组 R4 (2场)','败者组半决','败者组决赛']){
              const sEl=document.createElement('span');sEl.textContent=t;lbHeads.append(sEl);
            }
            const lbGrid=document.createElement('div');lbGrid.className='pmb-de-grid is-lower';
            const cL1=document.createElement('div');cL1.className='pmb-col pmb-col-lb';
            for(let i=0;i<4;i++)cL1.append(makeMatchBox(lb1[i*2],lb1[i*2+1],lb2[i*2+1],'L'+(i+1),'lower'));
            const cL2=document.createElement('div');cL2.className='pmb-col pmb-col-lb';
            for(let i=0;i<4;i++)cL2.append(makeMatchBox(lb2[i*2],lb2[i*2+1],lb3[i],'L'+(i+5),'lower'));
            const cL3=document.createElement('div');cL3.className='pmb-col';
            for(let i=0;i<2;i++)cL3.append(makeMatchBox(lb3[i*2],lb3[i*2+1],lb4[i*2+1],'L'+(i+9),'lower'));
            const cL4=document.createElement('div');cL4.className='pmb-col';
            for(let i=0;i<2;i++)cL4.append(makeMatchBox(lb4[i*2],lb4[i*2+1],lb5[i],'L'+(i+11),'lower'));
            const cL5=document.createElement('div');cL5.className='pmb-col pmb-col-center';
            cL5.append(makeMatchBox(lb5[0],lb5[1],lb6[1],'败半','lower'));
            const cL6=document.createElement('div');cL6.className='pmb-col pmb-col-center';
            cL6.append(makeMatchBox(lb6[0],lb6[1],gf[1],'败决','lower'));
            lbGrid.append(cL1,cL2,cL3,cL4,cL5,cL6);
            lbSec.append(lbHeads,lbGrid);

            wrap.append(ubSec,lbSec);
            pmBoard.append(art,hdr,wrap);
          }else{
            const qf=Array.isArray(bk.qf)?bk.qf:[];
            const sf=Array.isArray(bk.sf)?bk.sf:[];
            const fn=Array.isArray(bk.final)?bk.final:[];
            const colsHead=document.createElement('div');colsHead.className='pmb-col-heads';
            for(const t of ['16 强（8 组）','8 强 · 1/4 决赛','半决赛 · 4 进 2','决赛冠军']){
              const sEl=document.createElement('span');sEl.textContent=t;colsHead.append(sEl);
            }
            const tree=document.createElement('div');tree.className='pmb-tree';
            const col1=document.createElement('div');col1.className='pmb-col pmb-col-r16';
            for(let i=0;i<8;i++)col1.append(makeMatchBox(r16[i*2],r16[i*2+1],qf[i],'G'+(i+1)));
            const col2=document.createElement('div');col2.className='pmb-col pmb-col-qf';
            for(let i=0;i<4;i++)col2.append(makeMatchBox(qf[i*2],qf[i*2+1],sf[i],'Q'+(i+1)));
            const col3=document.createElement('div');col3.className='pmb-col pmb-col-sf';
            for(let i=0;i<2;i++)col3.append(makeMatchBox(sf[i*2],sf[i*2+1],fn[i],'S'+(i+1)));
            const col4=document.createElement('div');col4.className='pmb-col pmb-col-final';
            col4.append(makeMatchBox(fn[0],fn[1],champ,'决赛'));
            const crown=document.createElement('div');crown.className='pmb-champion';
            const cLbl=document.createElement('small');cLbl.textContent='👑 赛事总冠军';
            const cName=document.createElement('strong');cName.textContent=champ;
            if(champ==='待定冠军')crown.classList.add('is-tbd');
            crown.append(cLbl,cName);
            col4.append(crown);
            tree.append(col1,col2,col3,col4);
            pmBoard.append(art,hdr,colsHead,tree);
          }
        }
      }
    }
  }
  window.BroadcastSession.subscribe(s=>{
    state=s;
    try{switchScene(s.scene);}catch(_){}
    try{reveal.syncVolume();}catch(_){}
    try{renderPredict(s);}catch(_){}
    try{renderWarmupLineups();}catch(_){}
    try{renderCastersAndScenes(s,lastBPObj);}catch(_){}
    document.body.classList.toggle('warmup-cutout',s.scene==='warmup'&&s.warmupCutout===true);
    for(const p of [1,2])try{avatar(p,s);}catch(_){}
    try{renderSource(s);}catch(_){}
    try{renderWaitingClock();}catch(_){}
  });
  renderBP();addEventListener('storage',e=>{if(e.key===(window.BP_STATE_KEY||'wuwa_bp_state'))renderBP();});setInterval(renderBP,500);
  function unlockBP(){bp.contentWindow?.postMessage({type:'jiuyu-audio-unlock'},TARGET);}
  async function unlockAllAudio(){
    unlockBP();
    try{
      const ok=await reveal.unlock();
      if(ok){const tip=document.getElementById('voice-unlock-tip');if(tip){tip.hidden=true;notifyStageLayout();}}
    }catch(_){}
  }
  addEventListener('jiuyu-audio-unlock',unlockAllAudio);
  addEventListener('click',unlockAllAudio);
  addEventListener('jiuyu-voice-blocked',()=>{
    let tip=document.getElementById('voice-unlock-tip');
    if(!tip&&document.body){
      tip=document.createElement('button');tip.id='voice-unlock-tip';tip.type='button';
      tip.textContent='🔊 点一下画面开启角色语音';
      tip.style.cssText='position:fixed;left:50%;bottom:74px;transform:translateX(-50%);z-index:99998;padding:8px 20px;border-radius:999px;border:1px solid #fff0bc;background:#ffe08a;color:#142032;font-weight:800;font-size:14px;box-shadow:0 4px 18px #0007;cursor:pointer';
      tip.onclick=unlockAllAudio;
      document.body.appendChild(tip);
    }
    if(tip){tip.hidden=false;try{window.dispatchEvent(new Event('jiuyu-stage-layout-change'));}catch(_){}}
  });
  addEventListener('message',e=>{
    if(!originOK(e.origin)||e.source!==bp.contentWindow)return;
    if(e.data?.type==='jiuyu-bp-conflict'){
      bpConflictActive=e.data.active===true;
      let alertEl=document.getElementById('bp-stage-conflict-alert');
      if(!alertEl){
        alertEl=document.createElement('div');alertEl.id='bp-stage-conflict-alert';
        alertEl.style.cssText='position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:99999;padding:10px 24px;border-radius:6px;background:rgba(20,4,8,0.95);border:2px solid #ff4757;color:#fff;font-weight:700;font-size:14px;box-shadow:0 0 25px rgba(255,71,87,0.5);pointer-events:none;';
        alertEl.textContent='⚠️ BP 状态争议 · 画面已自动暂停同步 · 等待裁判与导播裁决';
        document.getElementById('stage')?.appendChild(alertEl);
      }
      alertEl.hidden=!bpConflictActive;
      try{window.dispatchEvent(new Event('jiuyu-stage-layout-change'));}catch(_){}
      if(bpConflictActive&&reveal)reveal.stop();
      return;
    }
    if(e.data?.type==='jiuyu-bp-reset'){
      lastTimelineLen=0;
      lastCounts={p1bans:0,p2bans:0,p1picks:0,p2picks:0};
      reveal?.stop();
      return;
    }
    if(e.data?.type==='jiuyu-bp-preview'){
      if(current!=='bp'||bpConflictActive)return;
      if(e.data.clear){directPreviewGuard=null;reveal.clearPreview();return;}
      const pk=window.getCharInfo?.(e.data.name);if(!pk)return;
      const prefix=e.data.phase==='ban'?'ban-p':'pick-p';
      const curStep=Number.isInteger(e.data.step)?e.data.step:(lastBPObj?.step||0);
      directPreviewGuard={step:curStep,name:e.data.name,at:Date.now()};
      reveal.preview(pk,prefix+(e.data.player===1?1:2),window.JiuyuCharacterMedia);return;
    }
    if(e.data?.type!=='jiuyu-bp-lock'||current!=='bp'||bpConflictActive)return;
    if(!['ban','pick-p1','pick-p2'].includes(e.data.kind))return;
    directPreviewGuard=null;
    const known=window.getCharInfo?.(e.data.name);if(!known)return;
    reveal.show(known,e.data.kind,window.JiuyuCharacterMedia);
    showLockToast(known,e.data.kind);
  });
  bp.addEventListener('load',()=>{bp.contentWindow?.postMessage({type:'jiuyu-scene-active',active:current==='bp'},TARGET);});
  addEventListener('message',e=>{if(originOK(e.origin)&&e.source===bp.contentWindow&&e.data?.type==='jiuyu-audio-enabled'){window.JiuyuSFX.unlock();reveal.unlock().catch(()=>{});}});
})();
