// 统一播出运行包

// broadcast-model.js
(function(root){
  'use strict';
  const scenes = ['prematch', 'bp', 'versus', 'warmup', 'predict', 'ready', 'result', 'schedule_today', 'schedule_future', 'promotion'];
  const DEFAULT_PREDICTIONS = [
    { name: '旧雨', handle: '抖音：旧雨', avatar: '', score1: 2, score2: 1, enabled: true },
    { name: '螃蟹', handle: '抖音：螃蟹账号', avatar: './images/crab-icon.webp', score1: 2, score2: 0, enabled: true },
    { name: '主播一', handle: '抖音：特邀主播', avatar: '', score1: 2, score2: 1, enabled: true },
    { name: '主播二', handle: '抖音：特邀主播', avatar: '', score1: 1, score2: 2, enabled: true },
    { name: '主播三', handle: '抖音：特邀主播', avatar: '', score1: 2, score2: 0, enabled: false },
    { name: '主播四', handle: '抖音：特邀主播', avatar: '', score1: 1, score2: 2, enabled: false }
  ];
  function normalizePredictions(value){
    const arr = Array.isArray(value) ? value : [];
    return DEFAULT_PREDICTIONS.map((def, i) => {
      const item = arr[i] && typeof arr[i] === 'object' ? arr[i] : {};
      const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 24) : def.name;
      const handle = typeof item.handle === 'string' ? item.handle.trim().slice(0, 40) : def.handle;
      const hasExplicitAvatar = Object.prototype.hasOwnProperty.call(item, 'avatar');
      const avatar = hasExplicitAvatar ? safeAvatar(item.avatar) : safeAvatar(def.avatar);
      const score1 = Number.isInteger(item.score1) && item.score1 >= 0 && item.score1 <= 99 ? item.score1 : def.score1;
      const score2 = Number.isInteger(item.score2) && item.score2 >= 0 && item.score2 <= 99 ? item.score2 : def.score2;
      const enabled = typeof item.enabled === 'boolean' ? item.enabled : def.enabled;
      return { name, handle, avatar, score1, score2, enabled };
    });
  }
  const VALID_AVATAR_CACHE=new Map(),VALID_POSTER_CACHE=new Map(),MAX_IMG_CACHE=64;
  function rememberValid(cache,value){
    if(cache.size>=MAX_IMG_CACHE)cache.delete(cache.keys().next().value);
    cache.set(value,true);
    return value;
  }
  function safeAvatar(value){
    if(typeof value !== 'string' || value.length > 70000) return '';
    const s = value.trim();
    if(VALID_AVATAR_CACHE.has(s)) return s;
    if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return rememberValid(VALID_AVATAR_CACHE,s);
    if(/^https:\/\/[^\s<>"']+$/.test(s)) return s;
    if(/^(?:\.\/)?[\p{L}\p{N}_ .\/-]+\.(?:png|jpe?g|webp)$/iu.test(s) && !s.startsWith('/') && !s.includes('..')) return s;
    return '';
  }
  function safePoster(value){
    if(typeof value !== 'string' || value.length > 96000) return '';
    const s = value.trim();
    if(VALID_POSTER_CACHE.has(s)) return s;
    if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return rememberValid(VALID_POSTER_CACHE,s);
    if(/^https:\/\/[^\s<>"']+$/.test(s)) return s;
    if(/^(?:\.\/)?[\p{L}\p{N}_ .\/-]+\.(?:png|jpe?g|webp)$/iu.test(s) && !s.startsWith('/') && !s.includes('..')) return s;
    return '';
  }
  function sourceConfig(value){
    if(!value || typeof value !== 'object')return {kind:'webrtc',url:'',revision:0};
    const revision=Number.isFinite(value.revision)?value.revision:0;
    const {kind}=value,url=typeof value.url==='string'?value.url.trim():'';
    // 明确选了“选手投屏”就是投屏（采集上台依赖它），不再因输入框里残留的链接被误判成别的类型。
    if(kind==='webrtc')return {kind:'webrtc',url:'',revision};
    if(!url || url.length>4000)return {kind:'webrtc',url:'',revision:0};
    if(/^https?:\/\//i.test(url)){
      if(/[<>\s]/.test(url))return {kind:'webrtc',url:'',revision:0};
      let host='',pathname='';try{const u=new URL(url);host=(u.hostname||'').toLowerCase();pathname=u.pathname||'';}catch(_){return {kind:'webrtc',url:'',revision:0};}
      if(/(^|\.)(douyin|iesdouyin|kuaishou|gifshow|chenzhongtech|kwai|huya|douyu)\.com$/i.test(host)||host==='webcast.amemv.com') return {kind:'douyin',url,revision};
      if(/(^|\.)live\.bilibili\.com$/i.test(host)||host==='b23.tv'||(/(^|\.)bilibili\.com$/i.test(host)&&/^\/live\//i.test(pathname))) return {kind:'room',url,revision};
      if(/\.(mp4|webm|m3u8)(\?|$)/i.test(url)) return {kind:'media',url,revision};
      return {kind:'webrtc',url:'',revision:0};
    }
    if(/^(?:\.\/)?[\p{L}\p{N}_ .\/-]+\.(?:mp4|webm|m3u8)$/iu.test(url)&&!url.startsWith('/')&&!url.includes('..')) return {kind:'media',url,revision};
    return {kind:'webrtc',url:'',revision:0};
  }
  // 提前预填的直播间链接：独立保存，不随“来源类型”变化（采集上台后来源会切成选手投屏，链接仍在）。
  function roomUrl(v){const t=typeof v==='string'?v.trim():'';return t.length<=4000&&/^https?:\/\/[^\s<>"']+$/i.test(t)?t:'';}
  function teamNumber(value){return [1,2,3].includes(value)?value:1;}
  function validScore(value){return Number.isFinite(value)&&value>=0?value:null;}
  function formatScore(value){
    if(validScore(value)===null)return '—';
    const text=String(value);if(/[eE]/.test(text))return text;
    const [integer,fraction]=text.split('.');
    return integer.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction===undefined?'':'.'+fraction);
  }
  function remaining(value,limit){return Number.isFinite(value)?Math.max(0,Math.min(limit,Math.trunc(value))):limit;}
  function normalizeTeams(value,legacyScore,selected){
    return [0,1,2].map(i=>{
      const t=Array.isArray(value)&&value[i]&&typeof value[i]==='object'?value[i]:{};
      return {score:validScore(Array.isArray(value)?t.score:(i===selected-1?legacyScore:null)),
        restartsRemaining:remaining(t.restartsRemaining,5),scoreAttemptsRemaining:remaining(t.scoreAttemptsRemaining,2)};
    });
  }
  function waitingClock(value){
    const c=value&&typeof value==='object'?value:{};
    const duration=Number.isFinite(c.duration)?Math.max(0,Math.min(7200,Math.floor(c.duration))):300;
    const left=Number.isFinite(c.remaining)?Math.max(0,Math.min(duration,Math.ceil(c.remaining))):duration;
    return {duration,remaining:left,startedAt:Number.isSafeInteger(c.startedAt)&&c.startedAt>0?c.startedAt:null};
  }
  function waitingRemaining(value,now=Date.now()){
    const c=waitingClock(value);return c.startedAt===null?c.remaining:Math.max(0,Math.ceil(c.remaining-Math.max(0,now-c.startedAt)/1000));
  }
  function waitingAction(value,action,now=Date.now(),seconds){
    const c=waitingClock(value);
    if(action==='configure')return waitingClock({duration:seconds});
    if(action==='reset')return {...c,remaining:c.duration,startedAt:null};
    if(action==='pause')return {...c,remaining:waitingRemaining(c,now),startedAt:null};
    if(action==='start'){if(c.startedAt!==null&&waitingRemaining(c,now)>0)return c;const remaining=waitingRemaining(c,now)||c.duration;return {...c,remaining,startedAt:remaining>0?now:null};}
    return c;
  }
  function cleanText(v, maxLen=40){return typeof v==='string'?v.trim().slice(0,maxLen):'';}
  function normalizeCasters(value){
    const arr=Array.isArray(value)?value:[];
    return [0,1,2].map(i=>{
      const item=arr[i]&&typeof arr[i]==='object'?arr[i]:{};
      return {
        enabled:item.enabled===true,
        name:cleanText(item.name,24),
        handle:cleanText(item.handle,40),
        avatar:safeAvatar(item.avatar)
      };
    });
  }
  function normalizePlatforms(v){
    const u=v&&typeof v==='object'?v:{};
    return {douyin:roomUrl(u.douyin),kuaishou:roomUrl(u.kuaishou),bilibili:roomUrl(u.bilibili)};
  }
  const ACTIVE_PLATFORMS=['1:douyin','1:kuaishou','1:bilibili','2:douyin','2:kuaishou','2:bilibili'];
  function normalizeActivePlatform(v){return ACTIVE_PLATFORMS.includes(v)?v:'1:douyin';}
  const DEFAULT_TODAY_MATCHES=[{time:'19:00',round:'第 1 场',p1:'选手待定',p2:'选手待定',caster:'待定',bo:'BO3',note:'',p1avatar:'',p2avatar:''}];
  const DEFAULT_FUTURE_MATCHES=[{time:'日期时间',round:'第 1 场',p1:'选手待定',p2:'选手待定',caster:'待定',bo:'BO3',note:'',p1avatar:'',p2avatar:''},{time:'日期时间',round:'第 2 场',p1:'选手待定',p2:'选手待定',caster:'待定',bo:'BO3',note:'',p1avatar:'',p2avatar:''}];
  function normMatchList(arr, fallback){
    if(!Array.isArray(arr))return fallback.map(m=>({...m}));
    return arr.slice(0,8).map((m,i)=>{
      const o=m&&typeof m==='object'?m:{};
      return {time:cleanText(o.time,24),round:cleanText(o.round,24)||('第 '+(i+1)+' 场'),p1:cleanText(o.p1,24),p2:cleanText(o.p2,24),caster:cleanText(o.caster,40),bo:cleanText(o.bo,12)||'BO3',note:cleanText(o.note,48),p1avatar:safeAvatar(o.p1avatar),p2avatar:safeAvatar(o.p2avatar)};
    });
  }
  function normalizeSchedule(v){
    const d=v&&typeof v==='object'?v:{};
    return {
      todayMatches:normMatchList(d.todayMatches, DEFAULT_TODAY_MATCHES),
      futureMatches:normMatchList(d.futureMatches, DEFAULT_FUTURE_MATCHES)
    };
  }
  const DEFAULT_PROMOTION_SLOTS=Array.from({length:4},(_,i)=>({group:'第 '+(i+1)+' 组晋级',player:'选手待定',scoreText:'2:0',status:'已晋级',avatar:''}));
  function normalizePromotion(v){
    const d=v&&typeof v==='object'?v:{};
    const slots=Array.isArray(d.slots)?d.slots.slice(0,8).map((s,i)=>{
      const o=s&&typeof s==='object'?s:{};
      return {group:cleanText(o.group,24)||('第 '+(i+1)+' 组晋级'),player:cleanText(o.player,24),scoreText:cleanText(o.scoreText,24),status:cleanText(o.status,16)||'已晋级',avatar:safeAvatar(o.avatar)};
    }):DEFAULT_PROMOTION_SLOTS.map(s=>({...s}));
    return {stageTitle:cleanText(d.stageTitle,40)||'选手晋级榜',slots};
  }
  const DEFAULT_PREMATCH_R16=['直邀种子 1','A组 1号','B组 1号','C组 2号','直邀种子 2','D组 1号','E组 1号','F组 2号','直邀种子 3','A组 2号','B组 2号','C组 1号','直邀种子 4','D组 2号','E组 2号','F组 1号'];
  function normNameArray(arr, len, fallbackArr, fallbackItem){
    const src=Array.isArray(arr)?arr:[];
    return Array.from({length:len},(_,i)=>{
      const v=cleanText(src[i],20);
      if(v)return v;
      if(fallbackArr && fallbackArr[i])return fallbackArr[i];
      return fallbackItem||'TBD';
    });
  }
  function normalizePrematch(v){
    const d=v&&typeof v==='object'?v:{};
    const b=d.bracket&&typeof d.bracket==='object'?d.bracket:{};
    const format=d.format==='single'?'single':'double';
    return {
      format,
      title:cleanText(d.title,32)||'旧雨杯 S2',
      subtitle:cleanText(d.subtitle,48)||'鸣潮竞速赛 · 16 强正赛双败淘汰赛',
      screenLabel:cleanText(d.screenLabel,36)||'赛前放映 · 16 强双败晋级对阵图',
      poster:safePoster(d.poster),
      bracket:{
        r16:normNameArray(b.r16,16,DEFAULT_PREMATCH_R16,'待定'),
        qf:normNameArray(b.qf,8,null,'TBD'),
        sf:normNameArray(b.sf,4,null,'TBD'),
        final:normNameArray(b.final,2,null,'TBD'),
        ub2:normNameArray(b.ub2,8,null,'TBD'),
        ub3:normNameArray(b.ub3,4,null,'TBD'),
        ub4:normNameArray(b.ub4,2,null,'TBD'),
        lb1:normNameArray(b.lb1,8,null,'TBD'),
        lb2:normNameArray(b.lb2,8,null,'TBD'),
        lb3:normNameArray(b.lb3,4,null,'TBD'),
        lb4:normNameArray(b.lb4,4,null,'TBD'),
        lb5:normNameArray(b.lb5,2,null,'TBD'),
        lb6:normNameArray(b.lb6,2,null,'TBD'),
        gf:normNameArray(b.gf,2,null,'TBD'),
        champion:cleanText(b.champion,24)||'待定冠军'
      }
    };
  }
  const LIVE_QUALITIES=['auto','origin','uhd','hd','sd','ld','md'];
  function normalizeLiveQuality(v){return LIVE_QUALITIES.includes(v)?v:'auto';}
  function normalizeLiveVol(v){return Number.isFinite(v)?Math.max(0,Math.min(1,Math.round(v*100)/100)):0.8;}
  function sumTeamScores(scores){
    if(!Array.isArray(scores))return null;
    const nums=scores.filter(v=>Number.isFinite(v)&&v>=0);
    return nums.length?Math.round(nums.reduce((a,b)=>a+b,0)*10000)/10000:null;
  }
  function normalizeScoreHistory(v){
    if(!Array.isArray(v))return [];
    const clampInt=(n,lo,hi)=>Number.isFinite(Number(n))?Math.max(lo,Math.min(hi,Math.trunc(Number(n)))):0;
    const norm3=(arr)=>Array.from({length:3},(_,i)=>validScore(Array.isArray(arr)?arr[i]:null));
    const normR3=(arr)=>Array.from({length:3},(_,i)=>clampInt(Array.isArray(arr)?arr[i]:0,0,5));
    const out=[];
    for(const raw of v){
      if(!raw||typeof raw!=='object')continue;
      const scores1=norm3(raw.scores1),scores2=norm3(raw.scores2);
      const t1=sumTeamScores(scores1),t2=sumTeamScores(scores2);
      if(t1===null&&t2===null)continue;
      const autoWin=(t1??-1)>(t2??-1)?1:(t2??-1)>(t1??-1)?2:0;
      const winner=raw.winner===1||raw.winner===2?raw.winner:autoWin;
      out.push({
        id:cleanText(raw.id,36)||('rec_'+out.length),
        label:cleanText(raw.label,24)||('第 '+(out.length+1)+' 局'),
        savedAt:cleanText(raw.savedAt,24)||'',
        p1name:cleanText(raw.p1name,24)||'玩家一',
        p2name:cleanText(raw.p2name,24)||'玩家二',
        matchScore1:clampInt(raw.matchScore1,0,99),
        matchScore2:clampInt(raw.matchScore2,0,99),
        scores1,scores2,
        restartsUsed1:normR3(raw.restartsUsed1),
        restartsUsed2:normR3(raw.restartsUsed2),
        winner,
      });
      if(out.length>=30)break;
    }
    return out;
  }
  function normalize(value){
    const s = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const squad1=teamNumber(s.squad1),squad2=teamNumber(s.squad2);
    const teamStats1=normalizeTeams(s.teamStats1,s.liveScore1,squad1),teamStats2=normalizeTeams(s.teamStats2,s.liveScore2,squad2);
    return {scene:scenes.includes(s.scene) ? s.scene : 'bp', p1avatar:safeAvatar(s.p1avatar), p2avatar:safeAvatar(s.p2avatar),
      volume:Number.isFinite(s.volume) ? Math.max(0,Math.min(0.7,s.volume)) : 0.3,
      activeSource:s.activeSource===2?2:1,source1:sourceConfig(s.source1),source2:sourceConfig(s.source2),roomUrl1:roomUrl(s.roomUrl1),roomUrl2:roomUrl(s.roomUrl2),muteLiveAudio:s.muteLiveAudio===true,sourceAudio:s.muteLiveAudio!==true,
      liveVol1:normalizeLiveVol(s.liveVol1),liveVol2:normalizeLiveVol(s.liveVol2),
      liveMuted1:s.liveMuted1===true,liveMuted2:s.liveMuted2===true,
      liveQuality1:normalizeLiveQuality(s.liveQuality1),liveQuality2:normalizeLiveQuality(s.liveQuality2),
      warmupCutout:s.warmupCutout===true,predictions:normalizePredictions(s.predictions),
      liveScore1:teamStats1[squad1-1].score,liveScore2:teamStats2[squad2-1].score,
      squad1,squad2,teamStats1,teamStats2,waitingClock:waitingClock(s.waitingClock),
      casters:normalizeCasters(s.casters),
      platformUrls1:normalizePlatforms(s.platformUrls1),
      platformUrls2:normalizePlatforms(s.platformUrls2),
      activePlatform:normalizeActivePlatform(s.activePlatform),
      matchScore1:Number.isInteger(s.matchScore1)&&s.matchScore1>=0&&s.matchScore1<=99?s.matchScore1:0,
      matchScore2:Number.isInteger(s.matchScore2)&&s.matchScore2>=0&&s.matchScore2<=99?s.matchScore2:0,
      matchScoreTouched:s.matchScoreTouched===true,
      matchScoreAt:Number.isSafeInteger(s.matchScoreAt)&&s.matchScoreAt>=0?s.matchScoreAt:0,
      resultWinner:s.resultWinner===1||s.resultWinner===2?s.resultWinner:0,
      scheduleData:normalizeSchedule(s.scheduleData),
      promotionData:normalizePromotion(s.promotionData),
      prematchData:normalizePrematch(s.prematchData),
      scoreHistory:normalizeScoreHistory(s.scoreHistory),
      revision:Number.isFinite(s.revision) && s.revision >= 0 ? s.revision : 0};
  }
  function update(current,patch,now){
    const base=normalize(current),next={...base,...patch};
    for(const p of [1,2]){
      if(Object.prototype.hasOwnProperty.call(patch,'liveScore'+p)&&!Object.prototype.hasOwnProperty.call(patch,'teamStats'+p)){
        const selected=teamNumber(next['squad'+p]);
        next['teamStats'+p]=base['teamStats'+p].map((t,i)=>i===selected-1?{...t,score:patch['liveScore'+p]}:t);
      }
    }
    return normalize({...next,revision:Math.max(now,base.revision+1)});
  }
  function teamCounterPatch(current,player,team,kind,action){
    if(![1,2].includes(player)||![1,2,3].includes(team)||!['restarts','scoreAttempts'].includes(kind)||!['consume','restore','reset'].includes(action))return {};
    const s=normalize(current),field=kind+'Remaining',limit=kind==='restarts'?5:2;
    const val=action==='reset'?limit:action==='restore'?Math.min(limit,s['teamStats'+player][team-1][field]+1):Math.max(0,s['teamStats'+player][team-1][field]-1);
    return {['teamStats'+player]:s['teamStats'+player].map((t,i)=>i===team-1?{...t,[field]:val}:t)};
  }
  // Merge independent edits per field. Counter use accumulates per actor in a
  // reset generation, so concurrent consumes count once and replays are safe.
  const fields=['scene','p1avatar','p2avatar','volume','activeSource','source1','source2','roomUrl1','roomUrl2','muteLiveAudio','liveVol1','liveVol2','liveMuted1','liveMuted2','liveQuality1','liveQuality2','warmupCutout','predictions','squad1','squad2','waitingClock','casters','platformUrls1.douyin','platformUrls1.kuaishou','platformUrls1.bilibili','platformUrls2.douyin','platformUrls2.kuaishou','platformUrls2.bilibili','activePlatform','matchScore1','matchScore2','matchScoreTouched','matchScoreAt','resultWinner','scheduleData','promotionData','prematchData','scoreHistory'];
  for(const p of [1,2])for(const t of [0,1,2])for(const f of ['score','restartsRemaining','scoreAttemptsRemaining'])fields.push('teamStats'+p+'.'+t+'.'+f);
  const at=(s,path)=>path.split('.').reduce((v,k)=>v[k],s);
  function put(s,path,value){const parts=path.split('.'),last=parts.pop();parts.reduce((v,k)=>v[k],s)[last]=value;}
  const limitOf=path=>path.endsWith('restartsRemaining')?5:path.endsWith('scoreAttemptsRemaining')?2:0;
  const actorOK=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{0,80}$/.test(s);
  const stamp=(v,fallback=[0,''])=>Array.isArray(v)&&Number.isSafeInteger(v[0])&&v[0]>=0&&actorOK(v[1])?[v[0],v[1]]:fallback;
  const compare=(a,b)=>a[0]-b[0]||(a[1]<b[1]?-1:a[1]>b[1]?1:0);
  function counterValue(c){return Math.max(0,c.base-Object.values(c.used).reduce((sum,n)=>sum+n,0));}
  function decode(data){
    const state=normalize(data),meta=data?._sync,schema=meta?.schema===2;
    const legacy=[Number.isSafeInteger(state.revision)?state.revision:0,'legacy'],versions={},counters={};
    for(const path of fields){
      versions[path]=stamp(schema?meta.versions?.[path]:null,schema?[0,'']:legacy);
      const limit=limitOf(path);if(!limit)continue;
      const c=schema?meta.counters?.[path]:null,used={};
      for(const [actor,n] of Object.entries(c?.used||{}).sort())if(actorOK(actor)&&actor&&Number.isInteger(n)&&n>=0&&n<=limit)used[actor]=n;
      counters[path]={reset:stamp(c?.reset,versions[path]),base:c?remaining(c.base,limit):at(state,path),used};
      put(state,path,counterValue(counters[path]));
    }
    state.revision=Math.max(state.revision,...Object.values(versions).map(v=>v[0]),...Object.values(counters).map(c=>c.reset[0]));
    return {state,versions,counters,pending:schema?meta.pending===true:true};
  }
  function encode(env,local=false){
    const counters={};for(const [path,c] of Object.entries(env.counters))counters[path]={reset:c.reset,base:c.base,used:Object.fromEntries(Object.entries(c.used).sort())};
    return {...env.state,_sync:{schema:2,versions:env.versions,counters,...(local?{pending:env.pending}: {})}};
  }
  const fingerprint=env=>JSON.stringify(encode(env));
  // Same unencrypted UTF-8 body that sync-security.js checks before packaging.
  // Embedded images are ASCII data URLs. Everything else, including field clocks,
  // escaped strings, relative image paths and room URLs, belongs to "other".
  const encoder = typeof TextEncoder==='function'?new TextEncoder():null;
  function measure(env,raw=fingerprint(env)){
    const bytes=encoder?encoder.encode(raw).length:encodeURIComponent(raw).replace(/%../g,'x').length;
    const s=env.state;
    const image=v=>v?.startsWith('data:image/')?v.length:0;
    const avatars=rows=>rows.reduce((total,row)=>total+image(row.avatar),0);
    const schedAvatars=rows=>rows.reduce((total,row)=>total+image(row.p1avatar)+image(row.p2avatar),0);
    const groups={players:image(s.p1avatar)+image(s.p2avatar),casters:avatars(s.casters),
      predictions:avatars(s.predictions),promotion:avatars(s.promotionData.slots),
      schedule:schedAvatars(s.scheduleData.todayMatches)+schedAvatars(s.scheduleData.futureMatches),
      poster:image(s.prematchData.poster)};
    const images=Object.values(groups).reduce((sum,n)=>sum+n,0);
    groups.other=bytes-images;
    const limit=200000,imageLimit=limit-10000;
    const tone=bytes>limit?'over':bytes>=180000?'critical':bytes>=160000?'warn':'normal';
    return {bytes,images,groups,limit,imageLimit,tone};
  }
  function merge(a,b){
    const state=normalize(a.state),versions={},counters={};
    for(const path of fields){
      const av=a.versions[path],bv=b.versions[path],cmp=compare(av,bv);versions[path]=cmp>=0?av:bv;
      const limit=limitOf(path);
      if(limit){
        const ac=a.counters[path],bc=b.counters[path],resetCmp=compare(ac.reset,bc.reset);
        if(resetCmp!==0)counters[path]=resetCmp>0?ac:bc;
        else{
          const used={};for(const actor of [...new Set([...Object.keys(ac.used),...Object.keys(bc.used)])].sort())used[actor]=Math.max(ac.used[actor]||0,bc.used[actor]||0);
          counters[path]={reset:ac.reset,base:Math.min(ac.base,bc.base),used};
        }
        put(state,path,counterValue(counters[path]));
      }else{
        const va=at(a.state,path),vb=at(b.state,path);
        const picked=cmp>0?va:cmp<0?vb:va===vb?va:(JSON.stringify(va)>=JSON.stringify(vb)?va:vb);
        put(state,path,picked);
      }
    }
    state.revision=Math.max(a.state.revision,b.state.revision);
    return {state:normalize(state),versions,counters,pending:a.pending||b.pending};
  }
  function edit(base,patch,actor,now,forceFields=null){
    const clock=Math.max(Math.floor(now),base.state.revision+1),next=decode(encode(base,true));
    const desired=update(base.state,patch,clock);let changed=false;
    const forced=forceFields&&typeof forceFields==='object'?(forceFields instanceof Set?forceFields:new Set(forceFields)):null;
    for(const path of fields){
      const prevVal=at(base.state,path),nextVal=at(desired,path);
      const valChanged=prevVal!==nextVal&&JSON.stringify(prevVal)!==JSON.stringify(nextVal);
      if(valChanged||(forced&&forced.has(path))){
        changed=true;next.versions[path]=[clock,actor];put(next.state,path,nextVal);
        if(limitOf(path))next.counters[path]={reset:[clock,actor],base:nextVal,used:{}};
      }
    }
    if(!changed)return base;
    next.state=normalize({...next.state,revision:clock});next.pending=true;return next;
  }
  function consume(base,kind,action,actor,now,player=base.state.activeSource,squad=base.state['squad'+player]){
    if(!['restarts','scoreAttempts'].includes(kind)||!['consume','restore','reset'].includes(action))return base;
    if(![1,2].includes(player)||![1,2,3].includes(squad))return base;
    const path='teamStats'+player+'.'+(squad-1)+'.'+kind+'Remaining';
    const curVal=at(base.state,path),lim=limitOf(path);
    if(action==='consume'&&curVal===0)return base;
    if(action==='restore'&&curVal>=lim)return base;
    const next=decode(encode(base,true)),clock=Math.max(Math.floor(now),base.state.revision+1),c=next.counters[path];
    if(action==='reset'){c.reset=[clock,actor];c.base=lim;c.used={};}
    else if(action==='restore'){c.reset=[clock,actor];c.base=Math.min(lim,curVal+1);c.used={};}
    else c.used[actor]=(c.used[actor]||0)+1;
    next.versions[path]=[clock,actor];put(next.state,path,counterValue(c));next.state.revision=clock;next.pending=true;return next;
  }
  const IMAGE_FIELDS=new Set(['p1avatar','p2avatar','casters','predictions','promotionData','scheduleData','prematchData']);
  function extractPatch(base,next){
    const values={},versions={},counters={};
    let count=0;
    for(const path of fields){
      if(compare(next.versions[path],base.versions[path])<=0)continue;
      if(IMAGE_FIELDS.has(path))return null;
      values[path]=at(next.state,path);
      versions[path]=next.versions[path];
      if(limitOf(path)){
        const c=next.counters[path];
        counters[path]={reset:c.reset,base:c.base,used:Object.fromEntries(Object.entries(c.used).sort())};
      }
      count++;
    }
    if(!count)return null;
    const out={_fastPatch:1,revision:next.state.revision,values,versions};
    if(Object.keys(counters).length)out.counters=counters;
    return out;
  }
  function applyPatch(base,msg){
    if(!msg||msg._fastPatch!==1||!msg.values||typeof msg.values!=='object'||!msg.versions||typeof msg.versions!=='object')return null;
    const next=decode(encode(base,true));
    let changed=false;
    for(const path of Object.keys(msg.versions)){
      if(!fields.includes(path)||IMAGE_FIELDS.has(path))continue;
      const mv=stamp(msg.versions[path],null);
      if(!mv)continue;
      const bv=next.versions[path],cmp=compare(mv,bv),limit=limitOf(path);
      if(limit){
        const mc=msg.counters?.[path];
        if(!mc||typeof mc!=='object')continue;
        const used={};
        for(const [a,n] of Object.entries(mc.used||{}).sort())if(actorOK(a)&&a&&Number.isInteger(n)&&n>=0&&n<=limit)used[a]=n;
        const inc={reset:stamp(mc.reset,mv),base:remaining(mc.base,limit),used};
        const cur=next.counters[path],resetCmp=compare(inc.reset,cur.reset);
        let merged;
        if(resetCmp!==0)merged=resetCmp>0?inc:cur;
        else{
          const u={};for(const a of [...new Set([...Object.keys(cur.used),...Object.keys(inc.used)])].sort())u[a]=Math.max(cur.used[a]||0,inc.used[a]||0);
          merged={reset:cur.reset,base:Math.min(cur.base,inc.base),used:u};
        }
        if(cmp>0||JSON.stringify(merged)!==JSON.stringify(cur)){
          if(cmp>0)next.versions[path]=mv;
          next.counters[path]=merged;
          put(next.state,path,counterValue(merged));
          changed=true;
        }
      }else{
        if(cmp<0)continue;
        const cand=normalize(next.state);put(cand,path,msg.values[path]);
        const safeVal=at(normalize(cand),path),curVal=at(next.state,path);
        if(cmp>0||(cmp===0&&JSON.stringify(safeVal)>JSON.stringify(curVal))){
          next.versions[path]=mv;put(next.state,path,safeVal);changed=true;
        }
      }
    }
    if(!changed)return null;
    const rev=Number.isSafeInteger(msg.revision)&&msg.revision>0?msg.revision:0;
    next.state=normalize({...next.state,revision:Math.max(next.state.revision,rev,...Object.values(next.versions).map(v=>v[0]))});
    return next;
  }
  const api = {waitingClock,waitingRemaining,waitingAction,scenes,safeAvatar,safePoster,sourceConfig,normalize,update,teamCounterPatch,formatScore,sumTeamScores,sync:{decode,encode,merge,edit,consume,extractPatch,applyPatch,fingerprint,measure}};
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BroadcastModel = api;
})(typeof window !== 'undefined' ? window : globalThis);


// broadcast-session.js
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


// broadcast-sfx.js
(function(){
  let ctx;
  function get(){if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();return ctx;}
  function volume(){try{const s=JSON.parse(localStorage.getItem((window.BROADCAST_STATE_KEY||'jiuyu_broadcast_v2')));return Number.isFinite(s?.volume)?Math.max(0,Math.min(.7,s.volume)):.3;}catch(e){return .3;}}
  async function unlock(){await get().resume();}
  async function play(kind){
    try{
      const c=get();await c.resume();if(c.state!=='running')return;
      const t=c.currentTime,v=volume(), bus=c.createGain(), compressor=c.createDynamicsCompressor();
      bus.gain.value=v;bus.connect(compressor);compressor.connect(c.destination);
      function tone(freq,end,start,duration,gain,type){
        const o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(freq,start);o.frequency.exponentialRampToValueAtTime(end,start+duration);
        g.gain.setValueAtTime(.0001,start);g.gain.exponentialRampToValueAtTime(gain,start+.004);g.gain.exponentialRampToValueAtTime(.0001,start+duration);
        o.connect(g);g.connect(bus);o.start(start);o.stop(start+duration+.01);
      }
      tone(1700,430,t,.055,.23,'triangle');
      if(kind==='ban'){tone(340,130,t+.03,.16,.3,'triangle');tone(110,55,t,.13,.35,'sine');}
      else if(kind==='transition'){tone(380,750,t,.18,.18,'sine');}
      else{tone(620,620,t+.035,.15,.26,'sine');tone(930,930,t+.08,.18,.16,'sine');tone(120,58,t,.12,.3,'sine');}
      setTimeout(()=>{bus.disconnect();compressor.disconnect();},600);
    }catch(e){console.warn('音效不可用',e.message);}
  }
  window.JiuyuSFX={unlock,play};
})();


// broadcast-capacity.js
/* The director's desk only. No new topics, assets or fields are sent to the receivers. */
(function(root){
  'use strict';
  const groupNames={players:'对阵选手',casters:'本期解说',predictions:'预测嘉宾',promotion:'晋级选手',schedule:'赛程头像',poster:'候场海报',other:'赛程、比分、链接等'};
  const normalLimits={players:14500,casters:7000,predictions:7000,promotion:6300,schedule:4500,poster:34500};
  const smallLimits={players:9200,casters:4500,predictions:4500,promotion:4000,schedule:2800,poster:25500};
  const kb=n=>(n/1000).toFixed(1);
  const bytes=n=>n.toLocaleString('zh-CN')+' 字节';
  const schedAvatarList=s=>[...(s.scheduleData?.todayMatches||[]),...(s.scheduleData?.futureMatches||[])].flatMap(x=>[x.p1avatar||'',x.p2avatar||'']);
  const groups=s=>({players:[s.p1avatar,s.p2avatar],casters:s.casters.map(x=>x.avatar),
    predictions:s.predictions.map(x=>x.avatar),promotion:s.promotionData.slots.map(x=>x.avatar),
    schedule:schedAvatarList(s),poster:[s.prematchData.poster]});
  // Re-read the latest state before applying a preview. A different image or row
  // arrangement invalidates it. Live scores, names and bracket updates survive.
  function imagePatch(before,now,edits){
    const a=groups(before),b=groups(now);
    if(Object.keys(a).some(k=>a[k].length!==b[k].length||a[k].some((v,i)=>v!==b[k][i])))return null;
    const patch={};
    for(const k of ['p1avatar','p2avatar'])if(edits.has(now[k]))patch[k]=edits.get(now[k]);
    const rep=rows=>rows.map(v=>edits.has(v.avatar)?{...v,avatar:edits.get(v.avatar)}:v);
    for(const k of ['casters','predictions'])if(b[k].some(v=>edits.has(v)))patch[k]=rep(now[k]);
    if(b.promotion.some(v=>edits.has(v)))patch.promotionData={...now.promotionData,slots:rep(now.promotionData.slots)};
    const repSched=rows=>rows.map(v=>{
      const next={};
      if(edits.has(v.p1avatar))next.p1avatar=edits.get(v.p1avatar);
      if(edits.has(v.p2avatar))next.p2avatar=edits.get(v.p2avatar);
      return Object.keys(next).length?{...v,...next}:v;
    });
    if(b.schedule.some(v=>edits.has(v)))patch.scheduleData={...now.scheduleData,todayMatches:repSched(now.scheduleData.todayMatches),futureMatches:repSched(now.scheduleData.futureMatches)};
    if(edits.has(now.prematchData.poster))patch.prematchData={...now.prematchData,poster:edits.get(now.prematchData.poster)};
    return patch;
  }
  // JPEG/PNG/WebP in, WebP out. Never fetch third-party URLs for optimisation.
  // Try the highest quality first, reduce dimensions only if the budget requires it.
  async function encode(src,group='players',compact=false){
    const poster=group==='poster',limit=(compact?smallLimits:normalLimits)[group];
    if(src.startsWith('data:image/')&&src.length<=limit&&!compact)return src;
    const im=new Image();im.src=src;await im.decode();
    const canvas=document.createElement('canvas');
    const w=im.naturalWidth||im.width,h=im.naturalHeight||im.height;
    if(!w||!h)throw Error('图片没有有效尺寸');
    const edge=Math.min(w,h);
    const bounds=poster?[960,540]:group==='players'?[240,240]:group==='schedule'?[128,128]:[160,160];
    const sw=poster?w:edge,sh=poster?h:edge;
    const scale=Math.min(1,bounds[0]/sw,bounds[1]/sh);
    let best=src.startsWith('data:image/')?src:'';
    for(const factor of [1,.83,.68,.54]){
      canvas.width=Math.max(1,Math.round(sw*scale*factor));
      canvas.height=Math.max(1,Math.round(sh*scale*factor));
      const ctx=canvas.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(im,(w-sw)/2,(h-sh)/2,sw,sh,0,0,canvas.width,canvas.height);
      for(const q of compact?[.68,.55,.42]:[.87,.78,.68,.57,.47]){
        let result=canvas.toDataURL('image/webp',q);
        if(!result.startsWith('data:image/webp;'))result=canvas.toDataURL('image/jpeg',q);
        if(!/^data:image\/(webp|jpeg);base64,.+/.test(result))continue;
        if(!best||result.length<best.length)best=result;
        if(best.length<=limit)return best;
      }
    }
    if(compact&&best)return best;
    throw Error('图片压缩后仍过大，请换用细节更少的图片');
  }
  const markup=`
    <div id="sync-strip" class="sync-strip" aria-label="播出同步">
      <div class="sync-row">
        <div class="sync-channel"><span class="sync-signal" aria-hidden="true"></span><strong id="sync-phase" role="status">正在读取频道</strong></div>
        <div class="sync-sources" aria-label="已保存的画面来源">
          <span id="sync-a">A 方未设链接</span><span id="sync-b">B 方未设链接</span>
        </div>
        <button type="button" id="sync-retry" hidden>重试发送</button>
        <button type="button" id="sync-capacity-open" aria-haspopup="dialog" aria-controls="sync-dialog">
          <span>同步用量</span><span class="sync-track" aria-hidden="true"><i id="sync-usage"></i></span>
          <strong id="sync-total">… / 200 KB</strong><span class="sync-more">明细</span>
        </button>
      </div>
      <div id="sync-notice" role="alert" hidden></div>
    </div>
    <dialog id="sync-dialog" aria-labelledby="sync-title">
      <div class="sync-dialog-header">
        <h2 id="sync-title">同步用量</h2><button type="button" id="sync-close" aria-label="关闭同步用量" autofocus>×</button>
      </div>
      <div class="sync-stat">
        <div><strong id="sync-used">0</strong><span> / 200 KB</span></div>
        <strong id="sync-space"></strong>
      </div>
      <div class="sync-track" role="meter" aria-label="播出消息字节数" aria-valuemin="0" aria-valuemax="200000" id="sync-meter"><i id="sync-bar"></i></div>
      <div id="sync-precise"></div>
      <div class="sync-groups">${Object.entries(groupNames).map(([key,text])=>`<div class="sync-group"><span>${text}</span><span class="sync-track" aria-hidden="true"><i id="sync-group-bar-${key}"></i></span><span id="sync-group-${key}"></span></div>`).join('')}</div>
      <div class="sync-tips" id="sync-help">
        <strong>哪些内容会占用额度？</strong>
        <p>已设置的头像和海报都会随比分发送，包括隐藏的嘉宾头像。素材库中未使用的图片、角色动画和直播视频不计入用量。</p>
        <p id="sync-rule">新增图片最多用到 190 KB，另留 10 KB 给比分、切场和直播间链接。</p>
      </div>
      <section id="sync-sample" hidden aria-label="图片压缩对比">
        <div class="sync-pick"><label for="sync-image-select">画质对比</label><select id="sync-image-select"></select></div>
        <div class="sync-images">
          <figure><img id="sync-original" alt="当前播出副本"><figcaption id="sync-original-size"></figcaption></figure>
          <figure><img id="sync-compressed" alt="压缩预览"><figcaption id="sync-compressed-size"></figcaption></figure>
        </div>
      </section>
      <div class="sync-optimize">
        <div id="sync-outcome" role="status"></div>
        <div class="sync-actions">
          <button type="button" id="sync-preview">预览压缩</button>
          <button type="button" id="sync-apply" hidden>应用压缩</button>
        </div>
      </div>
    </dialog>
  `;
  function mount(session,feedback){
    const el=id=>document.getElementById(id);
    const strip=el('sync-strip'),panel=el('sync-dialog'),open=el('sync-capacity-open'),preview=el('sync-preview'),apply=el('sync-apply');
    const outcome=el('sync-outcome');
    if(!strip||!session.syncInfo)return;
    let version=0,plan=null,working=false;
    const names={offline:'暂未连接频道',local:'仅本机同步',connected:'频道已连接',sending:'本机已保存，发送中',sent:'已发至频道',
      failed:'本机已保存，发送失败',oversize:'同步暂停 · 数据超限',storage:'保存失败'};
    const phases={offline:'warn',local:'muted',connected:'ok',sending:'busy',sent:'ok',failed:'err',oversize:'err',storage:'err'};
    const phaseEl=el('sync-phase');
    const text=(target,value)=>{if(target.textContent!==value)target.textContent=value;};
    const meter=(target,n)=>{target.style.width=Math.min(100,n)+'%';};
    function source(v){
      if(!v?.url)return '未设链接';
      if(v.kind==='room')return 'B站';
      if(v.kind==='media')return '视频直链';
      try{
        const host=new URL(v.url).hostname;
        if(/(kuaishou|gifshow|chenzhongtech|kwai)\./.test(host))return '快手';
        if(/huya\./.test(host))return '虎牙';
        if(/douyu\./.test(host))return '斗鱼';
        if(/douyin|amemv/.test(host))return '抖音';
      }catch(_){}
      return '已填链接';
    }
    function hint(c){
      if(c.phase==='storage')return '未能保存。请检查本机存储空间，再重新提交。';
      if(c.phase==='oversize')return '当前超过上限 '+bytes(c.bytes-c.limit)+'。请打开明细预览压缩，恢复后再核对 05。';
      if(c.blocked)return '本次未应用，原配置已保留。预计需要 '+bytes(c.blocked.bytes)+'，请打开明细压缩图片后重试。';
      if(c.phase==='failed')return '请重试发送，并查看 05 播出窗是否更新。';
      if(c.phase==='offline'&&c.pending)return '本机有待发内容，连接恢复后会尝试补发。请保留导播窗口。';
      if(c.remote&&c.tone==='critical')return '剩余空间较少，建议先压缩图片。比分与场景仍可在额度内更新。';
      if(c.remote&&c.tone==='warn')return '已用超过八成。继续添加头像或海报前，可先查看用量明细。';
      return '';
    }
    function render(s){
      const c=session.syncInfo(),phase=c.phase,pct=100*c.bytes/c.limit;
      strip.dataset.phase=phases[phase];
      panel.dataset.tone=strip.dataset.tone=c.remote?c.tone:'normal';
      text(phaseEl,names[phase]);
      phaseEl.title=c.remote?'仅表示与同步频道的连接和发送状态。画面与声音请在 05 播出窗确认。':'本机模式下不会发送到比赛频道';
      for(const p of [1,2]){
        const tag=el(p===1?'sync-a':'sync-b'),src=s['source'+p];
        tag.dataset.link=src.url?'yes':'no';
        text(tag,(p===1?'A':'B')+' · '+source(src));
        tag.title=src.url?'已保存来源，播放状态请在 05 核对':'尚未保存直播间或视频链接';
      }
      const warn=hint(c);
      text(el('sync-notice'),warn);el('sync-notice').hidden=!warn;
      el('sync-retry').hidden=phase!=='failed';
      text(el('sync-total'),kb(c.bytes)+' / 200 KB');
      meter(el('sync-usage'),pct);open.title=bytes(c.bytes)+'，点击查看各项占用';
      if(!panel.open)return;
      text(el('sync-used'),kb(c.bytes));
      text(el('sync-space'),(c.bytes>c.limit?'已超出 ':'还可用 ')+kb(Math.abs(c.limit-c.bytes))+' KB');
      const track=el('sync-meter');
      track.setAttribute('aria-valuenow',Math.min(c.bytes,c.limit));
      track.setAttribute('aria-valuetext',bytes(c.bytes)+' / 200,000 字节');
      meter(el('sync-bar'),pct);
      text(el('sync-precise'),bytes(c.bytes)+' / 200,000 字节 · '+pct.toFixed(1)+'%');
      for(const k in groupNames){
        const n=c.groups[k],v=el('sync-group-'+k);
        text(v,n?kb(n)+' KB':'—');v.title=bytes(n);
        meter(el('sync-group-bar-'+k),100*n/c.limit);
      }
      text(el('sync-rule'),c.remote?'新增图片后总量需在 190 KB 以内，给改分、切场和链接留 10 KB。':'当前为本机模式，200 KB 仅作为远程同步的参考上限。');
      if(!plan&&!working){
        preview.disabled=!c.images;
        text(outcome,c.images?'仅压缩当前播出副本，原始文件和素材库不变。':'暂无内嵌图片，无需压缩。');
      }
    }
    const sample=el('sync-sample'),picker=el('sync-image-select');
    function showSample(){
      const item=plan?.samples[picker.selectedIndex];if(!item)return;
      el('sync-original').src=item.src;
      el('sync-compressed').src=item.next;
      text(el('sync-original-size'),'当前 '+kb(item.src.length)+' KB');
      text(el('sync-compressed-size'),'压缩后 '+kb(item.next.length)+' KB');
    }
    picker.onchange=showSample;
    function showComparison(before,edits){
      const samples=[];
      for(const [k,items] of Object.entries(groups(before))){
        const todayLen=(before.scheduleData?.todayMatches||[]).length;
        items.forEach((src,i)=>{
          if(!edits.has(src))return;
          let label=k==='players'?(i===0?'A 方头像':'B 方头像'):groupNames[k]+(k==='poster'?'':' '+(i+1));
          if(k==='schedule'){
            const isToday=i<todayLen*2;
            const local=isToday?i:i-todayLen*2;
            label=(isToday?'今日赛程':'未来赛程')+' #'+(Math.floor(local/2)+1)+(local%2===0?' A方':' B方');
          }
          samples.push({src,next:edits.get(src),label});
        });
      }
      plan={before,edits,samples};
      samples.forEach((item,i)=>{
        const option=document.createElement('option');
        option.textContent=item.label+'  ·  '+(i+1)+' / '+samples.length;
        option.value=String(i);picker.appendChild(option);
      });
      el('sync-help').hidden=true;sample.hidden=false;
      showSample();
    }
    function reset(){
      el('sync-help').hidden=false;sample.hidden=true;
      picker.replaceChildren();
      el('sync-original').removeAttribute('src');
      el('sync-compressed').removeAttribute('src');
      version++;plan=null;working=false;apply.hidden=true;
      preview.disabled=false;preview.textContent='预览压缩';
    }
    el('sync-close').onclick=()=>panel.close();
    panel.addEventListener('close',reset);
    open.onclick=()=>{reset();panel.showModal();panel.scrollTop=0;render(session.get());};
    el('sync-retry').onclick=()=>{if(!session.retry())feedback('当前状态有变化，请核对最新的保存内容。');};
    preview.onclick=async()=>{
      reset();const id=version;
      const before=session.get(),edits=new Map(),requests=new Map();
      for(const [k,items] of Object.entries(groups(before))){
        for(const src of items){
          if(!src.startsWith('data:image/'))continue;
          // A shared image is encoded once at the largest requested size.
          if(!requests.has(src)||smallLimits[requests.get(src)]<smallLimits[k])requests.set(src,k);
        }
      }
      working=true;preview.disabled=true;
      let i=0,skipped=0;
      for(const [src,k] of requests){
        if(id!==version)return;
        text(outcome,'正在本机分析图片 '+(++i)+' / '+requests.size);
        try{
          const tiny=await encode(src,k,true);
          if(tiny.length<src.length&&tiny.length>32)edits.set(src,tiny);
        }catch(_){skipped++;}
      }
      if(id!==version)return;
      const patch=imagePatch(before,session.get(),edits);
      const current=session.syncInfo();
      const estimate=patch&&session.preview(state=>imagePatch(before,state,edits)||{});
      working=false;preview.disabled=false;
      if(!patch||!estimate||!edits.size||estimate.bytes>=current.bytes){
        text(outcome,!patch?'图片已变化，请重新预览。':skipped?'部分图片无法读取，其余图片无需压缩。':'当前图片已足够小，未做修改。');return;
      }
      const saved=current.bytes-estimate.bytes;
      text(outcome,kb(current.bytes)+' → '+kb(estimate.bytes)+' KB，预计节省 '+kb(saved)+' KB。'+
        (estimate.bytes>current.limit?'仍会超限，还需要减少图片。':'')+(skipped?'无法读取的图片将保留。':'')+'应用后画质可能略有下降。');
      showComparison(before,edits);apply.hidden=false;
      preview.textContent='重新预览';
      if(panel.scrollHeight>panel.clientHeight)apply.scrollIntoView({block:'nearest'});
    };
    apply.onclick=()=>{
      if(!plan)return;
      // The actual transaction checks the merged storage snapshot synchronously.
      // If a different tab replaced an image, the reviewed plan is no longer valid.
      const {before,edits}=plan;
      let stale=false;
      const ok=session.set(current=>{
        const patch=imagePatch(before,current,edits);
        if(!patch)stale=true;
        return patch;
      });
      if(stale){reset();text(outcome,'图片已变化，本次未应用。请重新预览。');return;}
      if(!ok){text(outcome,'保存失败，原图保持不变。请检查存储空间或重试。');return;}
      panel.close();
      feedback('已应用压缩，当前用量 '+kb(session.syncInfo().bytes)+' KB。');
    };
    session.subscribe(render);
  }
  const api={markup,mount,encode,imagePatch};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DirectorCapacity=api;
})(typeof window!=='undefined'?window:globalThis);


// broadcast-controls.js
(function(){
  const host = document.getElementById('broadcast-controls');
  if(!host) return;
  host.innerHTML = `<div class="stu-workspace"><section class="broadcast-tools" aria-label="播出操作">
  <aside class="stu-float-nav" aria-label="直播端展示">
    <strong>直播端展示</strong>
    <button type="button" class="stu-float-btn" data-float-scene="follow">跟随流程</button>
    <button type="button" class="stu-float-btn" data-float-scene="result">本场赛果</button>
    <button type="button" class="stu-float-btn" data-float-scene="schedule_today">今日赛程</button>
    <button type="button" class="stu-float-btn" data-float-scene="schedule_future">未来赛程</button>
    <button type="button" class="stu-float-btn" data-float-scene="promotion">选手晋级</button>
  </aside>
  ${window.DirectorCapacity.markup}
  <div class="desk-flow-head"><h2>播出流程</h2>
    <div id="stu-bp-director-bar" class="stu-bp-director-bar" hidden role="status"></div>
  </div>
  <nav class="broadcast-nav" aria-label="切换播出画面"><button data-scene="prematch">0 · 赛前候场</button><button data-scene="bp">1 · BP 选角</button><button data-scene="versus">2 · PK 对阵</button><button data-scene="warmup">3 · 双画面热身</button><button data-scene="predict">4 · 比分预测</button><button data-scene="ready">5 · 比赛实况</button><a id="show-output" target="jiuyu-output">打开播出画面</a><a id="show-control" target="jiuyu-bp">BP 选角操作（独立窗口）</a><a id="show-draw" target="jiuyu-draw">16 强抽签</a></nav>

  <div class="stu-dual-grid">
    <section class="stu-card" aria-label="选手头像与本期解说配置">
      <h3 class="stu-card-title">对阵选手</h3>
      <div class="stu-avatar-row">${[1,2].map(p=>`<div class="stu-avatar-box"><strong id="stu-avatar-title-${p}">选手 ${p===1?'A':'B'}</strong><div class="stu-avatar-ring"><span id="avatar-preview-init-${p}">${p===1?'A':'B'}</span><img id="avatar-preview-${p}" alt="" hidden></div><div class="stu-avatar-actions"><button type="button" class="stu-mini-btn" data-avatar-pick="${p}">选择文件</button><button type="button" class="stu-mini-btn" data-clear="${p}">清除</button></div><span class="stu-avatar-status" id="avatar-status-${p}">未选择文件</span><input id="avatar-file-${p}" type="file" accept="image/png,image/jpeg,image/webp" hidden></div>`).join('')}</div>
      <div class="stu-avatar-lib" aria-label="选手头像素材库">
        <div class="stu-avatar-lib-head">
          <strong>选手素材库</strong>
          <div class="stu-avatar-lib-actions">
            <button type="button" class="stu-mini-btn" id="avatar-lib-import-btn">批量导入素材</button>
            <button type="button" class="stu-mini-btn" id="avatar-lib-refresh-btn">刷新文件夹</button>
            <button type="button" class="stu-mini-btn" id="avatar-lib-clear-btn">清空导入</button>
            <input id="avatar-lib-files" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
          </div>
        </div>
        <p class="stu-avatar-lib-tip">批量导入或放进 <code>选手头像/</code> 后刷新。仅入库不占同步用量，设为 A / B 后自动压缩。</p>
        <div class="stu-avatar-lib-grid" id="stu-avatar-lib-grid"></div>
      </div>
      <div class="stu-sub-block">
        <h3 class="stu-card-title">本期解说</h3>
        <div class="stu-caster-list">${[0,1,2].map(i=>`<div class="stu-caster-row"><div class="stu-caster-ring" data-caster-pick="${i}" title="点击上传解说 ${i+1} 头像"><span id="caster-init-${i}">${i+1}</span><img id="caster-preview-${i}" alt="" hidden></div><div class="stu-caster-fields"><div class="stu-caster-top"><label><input type="checkbox" id="caster-enabled-${i}"> 解说 ${i+1} 展示</label><button type="button" class="stu-mini-btn" data-caster-pick="${i}">上传头像</button><button type="button" class="stu-mini-btn" data-caster-clear="${i}">清除</button><input id="caster-file-${i}" type="file" accept="image/png,image/jpeg,image/webp" hidden></div><div class="stu-caster-inputs"><input id="caster-name-${i}" type="text" maxlength="24" placeholder="解说昵称（如 狐狸）"><input id="caster-handle-${i}" type="text" maxlength="40" placeholder="抖音号（选填）"></div></div></div>`).join('')}</div>
      </div>
    </section>

    <section class="stu-card" aria-label="直播画面与比分控制">
      <div class="stu-card-head-row">
        <h3 class="stu-card-title" style="margin:0;">直播间来源</h3>
        <div class="stu-card-head-tools">
          <button type="button" class="stu-mini-btn" data-side-clear="1" title="清空 A 方全部直播间链接并断开画面">清空 A 方</button>
          <button type="button" class="stu-mini-btn" data-side-clear="2" title="清空 B 方全部直播间链接并断开画面">清空 B 方</button>
        </div>
      </div>
      <p class="source-tip">粘贴链接后回车保存，按 Esc 撤销编辑。请在 05 核对音画。</p>
      ${[1,2].map(p=>`<div class="stu-plat-group"><strong id="plat-owner-${p}" data-plat-owner="${p}">玩家${p===1?'一':'二'}</strong>${[['douyin','抖音'],['kuaishou','快手'],['bilibili','B站']].map(([k,lbl])=>`<div class="stu-plat-row"><label for="plat-url-${p}-${k}">${lbl}</label><input autocomplete="off" aria-describedby="plat-feedback-${p}-${k}" id="plat-url-${p}-${k}" type="text" spellcheck="false" aria-label="${p===1?'A':'B'} 方${lbl}直播间" placeholder="粘贴${lbl}直播间链接或纯房间号"><button type="button" data-plat-save="${p}:${k}">保存</button><button type="button" class="stu-plat-open-btn" data-plat-open="${p}:${k}" title="打开该平台直播间">↗</button><button type="button" class="stu-plat-clr-btn" id="plat-clear-${p}-${k}" data-plat-clear="${p}:${k}" title="清除该平台的链接" aria-label="清除${p===1?'A':'B'} 方${lbl}链接">×</button><small class="plat-feedback" role="status" hidden id="plat-feedback-${p}-${k}"></small></div>`).join('')}</div>`).join('')}
      <div class="stu-matrix">${[1,2].flatMap(p=>[['douyin','抖音'],['kuaishou','快手'],['bilibili','B站']].map(([k,lbl])=>`<button type="button" class="stu-matrix-btn" data-plat-switch="${p}:${k}"><b data-plat-owner="${p}">玩家${p===1?'一':'二'}</b><small>${lbl}</small></button>`)).join('')}</div>
      <div class="stu-quick-toggles">
        <label><input type="checkbox" id="quick-audio"> 🔊 播放当前直播间声音</label>
        <label id="quick-auto-open-wrap"><input type="checkbox" id="quick-auto-open"> 🚀 切直播/热身时顺便弹外窗（默认关闭）</label>
      </div>
      <div class="stu-av-controls" aria-label="直播画质与音量调节">
        ${[1,2].map(p=>`<div class="stu-av-row">
          <b class="stu-av-tag ${p===1?'is-a':'is-b'}">${p===1?'A':'B'}方</b>
          <select id="stu-live-quality-${p}" class="stu-av-sel" aria-label="${p===1?'A':'B'}方直播画质">
            <option value="auto">自动最高</option>
            <option value="origin">原画</option>
            <option value="uhd">蓝光</option>
            <option value="hd">超清</option>
            <option value="sd">高清</option>
            <option value="ld">标清</option>
          </select>
          <button type="button" class="stu-av-mute" id="stu-live-mute-${p}" data-av-mute="${p}" title="静音 / 取消静音">🔊</button>
          <input type="range" id="stu-live-vol-${p}" class="stu-av-vol" min="0" max="100" step="1" value="80" aria-label="${p===1?'A':'B'}方直播音量">
          <span class="stu-av-pct" id="stu-live-pct-${p}">80%</span>
          <button type="button" class="stu-mini-btn stu-av-reload" data-av-reload="${p}" title="重新拉取该路直播流">↻ 刷新</button>
        </div>`).join('')}
      </div>

      <h4 class="stu-section-label">当前队伍（<span id="stu-squad-target">当前 A 方</span>）</h4>
      <div class="stu-team-row">${[1,2,3].map(t=>`<button type="button" class="stu-team-btn" data-quick-squad="${t}">第${t}队</button>`).join('')}</div>

      <section class="stu-attempt-card" aria-label="每关重开与计分次数">
        <div class="stu-attempt-head">
          <strong class="stu-attempt-target" id="stu-attempt-target">A · 玩家一 · 第 1 队</strong>
          <div class="stu-attempt-sides" role="group" aria-label="切换编辑选手">
            <button type="button" class="stu-mini-btn" id="stu-attempt-side-1" data-attempt-side="1">A 方</button>
            <button type="button" class="stu-mini-btn" id="stu-attempt-side-2" data-attempt-side="2">B 方</button>
          </div>
        </div>
        <div class="stu-attempt-rows">
          <div class="stu-attempt-row">
            <span class="stu-attempt-lbl">重开剩余</span>
            <strong class="stu-attempt-val"><span id="stu-restart-val">5</span><small>/5</small></strong>
            <div class="stu-attempt-btns">
              <button type="button" class="stu-mini-btn stu-attempt-consume" id="stu-consume-restarts">−1 重开</button>
              <button type="button" class="stu-mini-btn" id="stu-restore-restarts">+1</button>
              <button type="button" class="stu-mini-btn" id="stu-reset-restarts">重置</button>
            </div>
          </div>
          <div class="stu-attempt-row">
            <span class="stu-attempt-lbl">计分剩余</span>
            <strong class="stu-attempt-val"><span id="stu-score-attempt-val">2</span><small>/2</small></strong>
            <div class="stu-attempt-btns">
              <button type="button" class="stu-mini-btn stu-attempt-consume" id="stu-consume-scoreAttempts">−1 计分</button>
              <button type="button" class="stu-mini-btn" id="stu-restore-scoreAttempts">+1</button>
              <button type="button" class="stu-mini-btn" id="stu-reset-scoreAttempts">重置</button>
            </div>
          </div>
        </div>
      </section>

      <h4 class="stu-section-label">大比分（直播端顶部居中展示）</h4>
      <div class="stu-inline-row"><span data-plat-owner="1">玩家一</span><input id="match-score-1" type="number" min="0" max="99" value="0"><span data-plat-owner="2">玩家二</span><input id="match-score-2" type="number" min="0" max="99" value="0"><button type="button" id="apply-match-score">应用比分</button></div>

      <section class="team-score-tools stu-inline-scores" aria-label="三队分数明细">
        <div class="stu-inline-scores-head">
          <h4 class="stu-section-label" style="margin:0;">三队分数明细（矩阵积分 · 实时保存）</h4>
          <div class="stu-inline-scores-btns">
            <button type="button" id="save-matrix-record" class="stu-mini-btn is-primary">💾 记录本局积分</button>
            <button type="button" id="next-game-reset" class="stu-mini-btn" style="border-color:#d4a74a;color:#f5d68a;">🔄 一键开下一局</button>
          </div>
        </div>
        <div class="team-score-sides">${[1,2].map(p=>`<div><strong id="score-player-${p}">${p===1?'A':'B'} · 玩家${p===1?'一':'二'}</strong><div class="team-score-fields">${[1,2,3].map(t=>`<label for="team-score-${p}-${t}">第${t}队<input id="team-score-${p}-${t}" type="number" min="0" step="any" placeholder="— " aria-invalid="false"></label>`).join('')}</div></div>`).join('')}</div>
        <div class="stu-matrix-totals" id="stu-matrix-totals" aria-live="polite">
          <span class="smt-side blue"><small>A 总分</small><strong id="stu-matrix-total-1">—</strong></span>
          <span class="smt-diff" id="stu-matrix-diff">等待录入</span>
          <span class="smt-side red"><small>B 总分</small><strong id="stu-matrix-total-2">—</strong></span>
        </div>
        <div class="team-score-status"><span id="team-scores-feedback" role="status">输入即更新，清空显示 —</span></div>
      </section>

      <section class="stu-matrix-history" id="matrix-history-card" aria-label="矩阵积分记录">
        <div class="stu-matrix-history-head">
          <div class="stu-mh-title">
            <h4 class="stu-section-label" style="margin:0;">📊 矩阵积分记录</h4>
            <span class="stu-mh-badge" id="matrix-history-count">0 局</span>
          </div>
          <div class="stu-mh-actions">
            <button type="button" id="matrix-history-copy" class="stu-mini-btn">📋 复制战报</button>
            <button type="button" id="matrix-history-csv" class="stu-mini-btn">⬇ 导出表格</button>
            <button type="button" id="matrix-history-clear" class="stu-mini-btn">清空</button>
          </div>
        </div>
        <div class="stu-matrix-history-list" id="matrix-history-list"></div>
      </section>
    </section>
  </div>

  <details class="stu-fold" id="stu-schedule-fold"><summary>📅 今日赛程 / 未来赛程管理（可视化填写 · 实时同步 OBS）</summary><div class="stu-ext-box">
    <div class="stu-sched-bar">
      <div class="stu-sched-tabs" role="tablist">
        <button type="button" class="stu-mini-btn is-primary" id="sched-tab-today" data-sched-tab="today">📅 今日赛程 (<span id="sched-tab-count-today">0</span>)</button>
        <button type="button" class="stu-mini-btn" id="sched-tab-future" data-sched-tab="future">🗓 未来赛程 (<span id="sched-tab-count-future">0</span>)</button>
      </div>
      <div class="stu-promo-manual-actions">
        <button type="button" class="stu-mini-btn" id="sched-add-row-btn">+ 添加一场</button>
        <button type="button" class="stu-mini-btn" id="sched-clear-tab-btn">清空本页赛程</button>
        <button type="button" class="stu-mini-btn is-primary" id="sched-save-visual-btn">保存并同步赛程</button>
      </div>
    </div>
    <p class="stu-avatar-lib-tip" id="sched-editor-tip">当前正在编辑：<strong>今日赛程</strong>（最多 8 场；点选手名左侧圆框上传头像，或用右侧下拉选头像库，同名选手自动复用且不重复占同步额度）。</p>
    <div id="sched-visual-list" class="sched-visual-list"></div>
    <details class="stu-sub-fold" style="margin-top:8px;"><summary>批量文本模式（粘贴多行快速导入 · 兼容旧格式）</summary>
      <div class="stu-ext-row" style="margin-top:8px;"><label style="flex:1;min-width:250px;">今日赛程（每行：时间 | 轮次 | A方 | B方 | 解说阵容 | BO3 | 备注）<textarea id="sched-today-text"></textarea></label><label style="flex:1;min-width:250px;">未来赛程（每行：日期时间 | 轮次 | A方 | B方 | 解说阵容 | BO3 | 备注）<textarea id="sched-future-text"></textarea></label><button type="button" id="sched-save-btn" class="stu-mini-btn">按文本覆盖保存</button></div>
    </details>
  </div></details>

  <details class="stu-fold"><summary>赛果胜方 / 选手晋级榜（手动编辑）</summary><div class="stu-ext-box">
    <div class="stu-ext-row"><strong>本场赛果胜方：</strong><button type="button" class="stu-mini-btn" data-res-win="0">按比分自动</button><button type="button" class="stu-mini-btn" data-res-win="1">A方 胜出</button><button type="button" class="stu-mini-btn" data-res-win="2">B方 胜出</button></div>
    <div class="stu-promo-manual">
      <div class="stu-promo-manual-head">
        <label>晋级页标题 <input id="promo-title-in" type="text" maxlength="40" value="选手晋级榜"></label>
        <div class="stu-promo-manual-actions">
          <button type="button" class="stu-mini-btn" id="promo-add-row-btn">+ 添加晋级选手</button>
          <button type="button" class="stu-mini-btn" id="promo-clear-all-btn">清空名单</button>
          <button type="button" class="stu-mini-btn is-primary" id="promo-save-manual-btn">保存并同步晋级页</button>
        </div>
      </div>
      <p class="stu-avatar-lib-tip">手动管理晋级名单：点击每行头像可上传图片（或从右侧下拉选头像库已有选手），支持自由增删和 ↑/↓ 调整排序。</p>
      <div id="promo-manual-list" class="promo-manual-list"></div>
      <details class="stu-sub-fold"><summary>批量文本模式（粘贴多行快速导入）</summary>
        <div class="stu-ext-row" style="margin-top:8px;"><label style="flex:1;min-width:260px;">晋级选手（每行：组别 | 选手名 | 比分/备注 | 状态）<textarea id="promo-slots-text"></textarea></label><button type="button" id="promo-save-btn" class="stu-mini-btn">按文本覆盖保存</button></div>
      </details>
    </div>
  </div></details>

  <details class="stu-fold"><summary>赛前候场大屏（倒计时 + 16 强对阵树 / 海报）&amp; 比分预测（需要时展开）</summary><div class="stu-ext-box">
    <section class="waiting-tools stu-compact-waiting" aria-label="候场倒计时"><strong>开赛 / 候场倒计时</strong><label for="waiting-duration">时长（秒）<input id="waiting-duration" type="number" min="0" max="7200" step="1" value="300"></label><button id="waiting-apply" type="button">应用时长</button><output id="waiting-time">05:00</output><button id="waiting-start" type="button">开始／继续</button><button id="waiting-pause" type="button">暂停</button><button id="waiting-reset" type="button">重置</button></section>
    <section class="stu-prematch-box" aria-label="赛前候场大屏设置">
      <div class="stu-ext-row">
        <label>赛制版式 <select id="pm-format-sel"><option value="double">16 强双败淘汰（胜者组+败者组）</option><option value="single">16 强单败淘汰</option></select></label>
        <label>大屏主标题 <input id="pm-title-in" type="text" maxlength="32" value="旧雨杯 S2"></label>
        <label style="flex:1;min-width:170px;">大屏副标题 <input id="pm-subtitle-in" type="text" maxlength="48" value="鸣潮竞速赛 · 16 强正赛双败淘汰赛"></label>
        <label style="flex:1;min-width:170px;">放映框标题 <input id="pm-label-in" type="text" maxlength="36" value="赛前放映 · 16 强双败晋级对阵图"></label>
        <button type="button" id="pm-meta-save" class="stu-mini-btn is-primary">保存设置</button>
      </div>
      <div class="stu-ext-row" style="margin-top:8px;">
        <button type="button" id="pm-import-draw" class="stu-mini-btn is-primary">🎲 从 16 强抽签一键导入首轮对阵</button>
        <button type="button" id="pm-poster-pick" class="stu-mini-btn">🖼 上传自定义赛前海报</button>
        <button type="button" id="pm-poster-clear" class="stu-mini-btn">切回实时对阵树</button>
        <button type="button" id="pm-bracket-reset" class="stu-mini-btn">清空晋级进度</button>
        <button type="button" id="pm-bracket-clear-all" class="stu-mini-btn">清空全部名单</button>
        <button type="button" id="pm-bracket-save-all" class="stu-mini-btn is-primary">保存全部对阵</button>
        <input id="pm-poster-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
        <span id="pm-poster-status" class="stu-avatar-status">当前显示：实时 16 强双败对阵树</span>
      </div>
      <p class="stu-avatar-lib-tip"><strong>每个格子都能直接手动填写选手名</strong>（回车或移开光标自动保存并同步 OBS，也可点「保存全部对阵」）；点格子旁的「胜」可一键晋级并把败者落入败者组。</p>
      <div id="pm-bracket-editor" class="stu-pm-bracket-editor"></div>
      <details class="stu-sub-fold" style="margin-top:8px;"><summary>批量编辑 16 强首轮 8 组名单（每行：A方 | B方）</summary>
        <div class="stu-ext-row" style="margin-top:8px;"><label style="flex:1;min-width:260px;"><textarea id="pm-r16-text" rows="8"></textarea></label><button type="button" id="pm-r16-save" class="stu-mini-btn">保存首轮 8 组</button></div>
      </details>
    </section>
    <div id="predict-editor" class="predict-editor"></div>
    <label class="source-audio-label"><input id="warmup-cutout" type="checkbox">热身画面透明镂空模式（供 OBS 叠加窗口捕获）</label>
  </div></details>

  <details class="stu-fold"><summary>高级设置（窗口采集 / 手动视频直链 / 头像外链 / 音效调试）</summary><div class="stu-ext-box">
    <section class="quick-source stu-live-ops" aria-label="单路窗口采集控制"><h4 class="stu-section-label" style="margin-top:0;">单路地址接入与窗口采集（支持网页全屏与 OBS 捕获）</h4><div class="quick-rows">${[1,2].map(p=>`<div class="quick-row ${p===1?'blue':'red'}"><div class="quick-head"><b>${p===1?'A':'B'} 方</b><span class="quick-state" id="quick-state-${p}">未接入</span></div><div class="quick-input"><input id="quick-url-${p}" type="text" maxlength="4000" placeholder="填写 ${p===1?'A':'B'} 方直播间链接（抖音/B站/直链）" autocomplete="off"><button type="button" data-quick-go="${p}">保存并接入</button></div><div class="quick-steps" id="quick-steps-${p}" hidden><p id="quick-tip-${p}"></p><button type="button" data-quick-room="${p}">① 打开直播间</button><button type="button" data-quick-capture="${p}">② 采集画面上台</button></div></div>`).join('')}</div></section>
    <div class="source-fields">${[1,2].map(p=>`<div><label for="source-kind-${p}">${p===1?'A':'B'} 方视频来源</label><select id="source-kind-${p}"><option value="webrtc">选手投屏</option><option value="room">B 站直播间链接</option><option value="douyin">抖音直播间</option><option value="media">视频直链（HLS / MP4 / WebM）</option></select><label for="source-url-${p}">直播间链接或视频地址</label><input id="source-url-${p}" type="text" maxlength="4000" placeholder="https://live.douyin.com/房间号 或 B站"><button data-save-source="${p}">应用 ${p===1?'A':'B'} 方来源</button><p id="source-feedback-${p}" role="status"></p></div>`).join('')}</div>
    <label class="source-audio-label"><input id="source-audio" type="checkbox">开启当前直播来源声音（另一来源始终静音）</label>
    <div class="avatar-fields">${[1,2].map(p=>`<div><label for="avatar-path-${p}">P${p} 头像路径或 HTTPS 图片地址</label><input id="avatar-path-${p}" type="text" placeholder="例如 ./aw.jpg" maxlength="2000"><button data-save="${p}">保存 P${p} 头像</button></div>`).join('')}</div>
    <div class="audio-tools"><button id="enable-audio" title="浏览器需要先点击一次才能播放声音">开启播出声音（点一次）</button><button id="try-pick" title="试听已选中角色的出场语音">试听选中角色语音</button><button id="try-ban" title="试听禁用角色的提示音">试听禁用提示音</button><label for="show-volume">音量</label><input id="show-volume" type="range" min="0" max="0.7" step="0.05" value="0.3"></div>
    <div class="stu-legacy-hidden" aria-hidden="true">
      <div class="source-switch"><button data-source="1">A</button><button data-source="2">B</button></div>
      <div class="team-selectors">${[1,2].map(p=>`<section class="team-panel"><strong id="team-player-${p}"></strong><div class="team-buttons">${[1,2,3].map(t=>`<button id="team-${p}-${t}" type="button">第 ${t} 队</button>`).join('')}</div></section>`).join('')}</div>
      <section class="attempt-tools"><p id="current-attempt-target"></p><b id="restart-remaining">5</b><button id="consume-restarts" type="button"></button><button id="restore-restarts" type="button"></button><button id="reset-restarts" type="button"></button><b id="score-attempt-remaining">2</b><button id="consume-scoreAttempts" type="button"></button><button id="restore-scoreAttempts" type="button"></button><button id="reset-scoreAttempts" type="button"></button></section>
      <div class="stu-inline-row"><input id="cur-team-score-1" type="number"><input id="cur-team-score-2" type="number"><button type="button" id="apply-cur-team-score"></button></div>
    </div>
  </div></details>

  <p class="tool-status" id="show-sync" role="status"></p><p class="tool-status" id="show-message" role="status"></p></section></div>`;
  const params = new URLSearchParams(location.search);
  function link(file, extra){ const u = new URL(file,location.href); for(const key of ['local','channel','broker']) if(params.has(key)) u.searchParams.set(key,params.get(key)); if(extra) u.searchParams.set('output','1'); return u.href; }
  document.getElementById('show-output').href=link('broadcast.html',false);
  document.getElementById('show-control').href=link('control.html');
  const drawNavLink=document.getElementById('show-draw');if(drawNavLink)drawNavLink.href=link('draw.html');
  const isNativeDesktop = Boolean(window.JiuyuDesktop?.liveView?.supported);
  if(isNativeDesktop){
    const loginBar=document.getElementById('stu-native-login-bar');if(loginBar)loginBar.hidden=false;
    const capStrip=document.getElementById('stu-cap-strip');if(capStrip)capStrip.hidden=true;
    const autoWrap=document.getElementById('quick-auto-open-wrap');if(autoWrap)autoWrap.hidden=true;
    (host.querySelectorAll?.('[data-native-login]')||[]).forEach(b=>b.onclick=()=>{
      window.JiuyuDesktop.liveView.openLogin(b.dataset.nativeLogin);
      msg('已打开本机原画登录窗口（扫码后关闭窗口即可永久保留本机原画登录态）');
    });
    const clrLoginBtn=document.getElementById('btn-native-clear-login');
    if(clrLoginBtn)clrLoginBtn.onclick=async()=>{
      const res=await window.JiuyuDesktop.liveView.clearLogin();
      msg(res&&res.ok?'已清除本机直播间登录缓存':'已取消清除登录缓存');
    };
  }
  let noticeTimer;
  const msg=text=>{
    const box=document.getElementById('show-message');
    box.textContent=text;
    if(typeof setTimeout==='function'){
      box.classList.toggle('sync-flash',true);
      clearTimeout(noticeTimer);
      noticeTimer=setTimeout(()=>box.classList.toggle('sync-flash',false),4200);
    }
  };
  window.DirectorCapacity.mount(window.BroadcastSession,msg);
  const failed=label=>{
    const reason=window.BroadcastSession.syncInfo?.().blocked;
    msg(label+'保存失败。'+(reason?'请在「同步用量」预览压缩后重试。':'请检查本机存储空间后重试。'));
    return false;
  };
  const encodeImage=window.DirectorCapacity.encode;
  host.querySelectorAll('[data-scene]').forEach(b=>b.onclick=()=>{
    const sc=b.dataset.scene;
    flushPredictDrafts();
    if(window.BroadcastSession.set({scene:sc},{force:true})===false)return failed('场景');
    // 切比赛实况/热身默认绝不自动弹窗跳走；仅非桌面模式且用户显式手动勾选了“弹外窗”时才弹出
    const autoOpen = !isNativeDesktop && document.getElementById('quick-auto-open')?.checked === true;
    if(autoOpen && (sc === 'ready' || sc === 'warmup')){
      const s = window.BroadcastSession.get();
      const sides = sc === 'warmup' ? [1,2] : [s.activeSource];
      sides.forEach(p=>{
        const u = s['roomUrl'+p];
        if(u && classify(u) === 'douyin' && s['source'+p]?.kind !== 'webrtc') quickRoom(p, u);
      });
    }
  });
  host.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>window.BroadcastSession.set({activeSource:Number(b.dataset.source)},{force:true}));
  let waitingDraft=false,latestSessionState=window.BroadcastSession.get();
  document.getElementById('waiting-duration').oninput=()=>waitingDraft=true;
  function waitingDisplay(){
    const c=latestSessionState.waitingClock,left=window.BroadcastModel.waitingRemaining(c);
    document.getElementById('waiting-time').textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
    document.getElementById('waiting-start').disabled=c.startedAt!==null&&left>0;
    document.getElementById('waiting-pause').disabled=c.startedAt===null||left===0;
    const input=document.getElementById('waiting-duration');if(!waitingDraft&&document.activeElement!==input)input.value=c.duration;
  }
  document.getElementById('waiting-apply').onclick=()=>{
    const input=document.getElementById('waiting-duration'),seconds=Number(input.value);
    if(input.value.trim()===''||!Number.isInteger(seconds)||seconds<0||seconds>7200){msg('候场时长请输入0—7200的整数秒数');return;}
    waitingDraft=true;
    if(window.BroadcastSession.set(s=>({waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,'configure',Date.now(),seconds)}))===false){msg('候场时长保存失败，草稿已保留，请检查存储空间后重试。');return;}
    waitingDraft=false;waitingDisplay();msg('候场时长已应用：'+seconds+' 秒。');
  };
  for(const action of ['start','pause','reset'])document.getElementById('waiting-'+action).onclick=()=>window.BroadcastSession.set(s=>({waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,action)}));
  setInterval(waitingDisplay,250);
  document.getElementById('source-audio').onchange=e=>window.BroadcastSession.set({muteLiveAudio:!e.target.checked});
  const sourceDirty={},avatarDirty={},avatarPending={},teamScoreDirty=new Set();
  function renderAttemptContext(state){
    let bp={};try{bp=JSON.parse(localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'))||'{}')||{};}catch(e){}
    const p=state.activeSource===2?2:1,team=state['squad'+p]||1,stats=state['teamStats'+p][team-1];
    const name=bp['p'+p+'name']||'玩家'+(p===1?'一':'二');
    const targetTxt=(p===1?'A':'B')+' · '+name+' · 第 '+team+' 队';
    document.getElementById('current-attempt-target').textContent='当前计次：'+targetTxt;
    document.getElementById('restart-remaining').textContent=stats.restartsRemaining;
    document.getElementById('score-attempt-remaining').textContent=stats.scoreAttemptsRemaining;
    document.getElementById('consume-restarts').disabled=stats.restartsRemaining===0;
    document.getElementById('consume-scoreAttempts').disabled=stats.scoreAttemptsRemaining===0;
    const rr=document.getElementById('restore-restarts');if(rr)rr.disabled=stats.restartsRemaining>=5;
    const rs=document.getElementById('restore-scoreAttempts');if(rs)rs.disabled=stats.scoreAttemptsRemaining>=2;
    const vTarget=document.getElementById('stu-attempt-target');if(vTarget)vTarget.textContent=targetTxt;
    const vR=document.getElementById('stu-restart-val');if(vR)vR.textContent=stats.restartsRemaining;
    const vS=document.getElementById('stu-score-attempt-val');if(vS)vS.textContent=stats.scoreAttemptsRemaining;
    const vCR=document.getElementById('stu-consume-restarts');if(vCR)vCR.disabled=stats.restartsRemaining===0;
    const vRR=document.getElementById('stu-restore-restarts');if(vRR)vRR.disabled=stats.restartsRemaining>=5;
    const vCS=document.getElementById('stu-consume-scoreAttempts');if(vCS)vCS.disabled=stats.scoreAttemptsRemaining===0;
    const vRS=document.getElementById('stu-restore-scoreAttempts');if(vRS)vRS.disabled=stats.scoreAttemptsRemaining>=2;
    for(const side of [1,2]){
      const sb=document.getElementById('stu-attempt-side-'+side);
      if(sb){sb.classList?.toggle?.('is-active',p===side);sb.setAttribute?.('aria-pressed',String(p===side));}
    }
  }
  for(const side of [1,2]){
    const sb=document.getElementById('stu-attempt-side-'+side);
    if(sb)sb.onclick=()=>{
      window.BroadcastSession.set({activeSource:side});
      msg('已切至 '+(side===1?'A':'B')+' 方（可继续选第 1/2/3 队调整重开与计分次数）');
    };
  }
  for(const kind of ['restarts','scoreAttempts'])for(const action of ['consume','restore','reset']){
    const runCounter=()=>{
      const current=window.BroadcastSession.get(),player=current.activeSource===2?2:1,team=current['squad'+player]||1;
      if(window.BroadcastSession.counter(kind,action,player,team)===false)return;
      const after=window.BroadcastSession.get()['teamStats'+player][team-1];
      const lbl=kind==='restarts'?'重开':'计分',lim=kind==='restarts'?5:2,val=after[kind+'Remaining'];
      msg((player===1?'A':'B')+' 方第 '+team+' 队'+lbl+'剩余：'+val+'/'+lim);
    };
    const btn=document.getElementById(action+'-'+kind);
    if(btn)btn.onclick=runCounter;
    const vbtn=document.getElementById('stu-'+action+'-'+kind);
    if(vbtn)vbtn.onclick=runCounter;
  }
  function fmtMatrixScore(v){return window.BroadcastModel.formatScore(v);}
  function sumMatrixScores(arr){
    if(typeof window.BroadcastModel.sumTeamScores==='function')return window.BroadcastModel.sumTeamScores(arr);
    const nums=(arr||[]).filter(v=>Number.isFinite(v)&&v>=0);
    return nums.length?Math.round(nums.reduce((a,b)=>a+b,0)*10000)/10000:null;
  }
  function formatLocalStamp(d=new Date()){
    const pad=n=>String(n).padStart(2,'0');
    return `${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function buildCurrentMatrixRecord(s){
    const bp=readBpStateObj();
    const p1name=String(bp.p1name||'玩家一').trim()||'玩家一';
    const p2name=String(bp.p2name||'玩家二').trim()||'玩家二';
    const scores1=(s.teamStats1||[]).map(t=>t?.score??null);
    const scores2=(s.teamStats2||[]).map(t=>t?.score??null);
    const t1=sumMatrixScores(scores1),t2=sumMatrixScores(scores2);
    if(t1===null&&t2===null)return null;
    const restartsUsed1=(s.teamStats1||[]).map(t=>Math.max(0,5-(Number.isFinite(t?.restartsRemaining)?t.restartsRemaining:5)));
    const restartsUsed2=(s.teamStats2||[]).map(t=>Math.max(0,5-(Number.isFinite(t?.restartsRemaining)?t.restartsRemaining:5)));
    const existing=Array.isArray(s.scoreHistory)?s.scoreHistory:[];
    const samePairCount=existing.filter(r=>r&&r.p1name===p1name&&r.p2name===p2name).length;
    const bScoreTs=Math.max(Number(s.matchScoreAt)||0,Number(s._sync?.versions?.matchScore1?.[0])||0,Number(s._sync?.versions?.matchScore2?.[0])||0),bpScoreTs=Number(bp.scoreUpdatedAt)||0;
    const bpScoreWins=bpScoreTs>bScoreTs;
    const touched=!bpScoreWins&&(s.matchScoreTouched===true||(Number(s.matchScore1)||0)>0||(Number(s.matchScore2)||0)>0);
    const ms1=touched?(Number(s.matchScore1)||0):(Number(bp.scoreP1)||0);
    const ms2=touched?(Number(s.matchScore2)||0):(Number(bp.scoreP2)||0);
    const winner=(t1??-1)>(t2??-1)?1:(t2??-1)>(t1??-1)?2:0;
    return {
      id:'m_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,5),
      label:`第 ${samePairCount+1} 局`,
      savedAt:formatLocalStamp(new Date()),
      p1name,p2name,
      matchScore1:ms1,matchScore2:ms2,
      scores1,scores2,restartsUsed1,restartsUsed2,winner,
    };
  }
  function isSameMatrixRecord(a,b){
    if(!a||!b)return false;
    return a.p1name===b.p1name&&a.p2name===b.p2name
      &&JSON.stringify(a.scores1)===JSON.stringify(b.scores1)
      &&JSON.stringify(a.scores2)===JSON.stringify(b.scores2)
      &&a.matchScore1===b.matchScore1&&a.matchScore2===b.matchScore2;
  }
  function appendMatrixRecordToHistory(existingList,rec){
    const list=Array.isArray(existingList)?existingList.slice():[];
    if(!rec)return {list,action:'empty'};
    if(list.length&&isSameMatrixRecord(list[0],rec)){
      const updated={...list[0],savedAt:rec.savedAt,restartsUsed1:rec.restartsUsed1,restartsUsed2:rec.restartsUsed2,winner:rec.winner};
      list[0]=updated;
      return {list,action:'updated',record:updated};
    }
    return {list:[rec,...list].slice(0,30),action:'added',record:rec};
  }
  function renderMatrixTotals(s){
    const t1=sumMatrixScores((s.teamStats1||[]).map(t=>t?.score??null));
    const t2=sumMatrixScores((s.teamStats2||[]).map(t=>t?.score??null));
    const e1=document.getElementById('stu-matrix-total-1'),e2=document.getElementById('stu-matrix-total-2'),ed=document.getElementById('stu-matrix-diff');
    if(e1)e1.textContent=fmtMatrixScore(t1);
    if(e2)e2.textContent=fmtMatrixScore(t2);
    if(ed){
      if(t1===null&&t2===null){ed.textContent='等待录入';ed.dataset.lead='0';}
      else{
        const a=t1??0,b=t2??0,diff=Math.round(Math.abs(a-b)*10000)/10000;
        if(a>b){ed.textContent='A 领先 +'+fmtMatrixScore(diff);ed.dataset.lead='1';}
        else if(b>a){ed.textContent='B 领先 +'+fmtMatrixScore(diff);ed.dataset.lead='2';}
        else{ed.textContent='双方持平';ed.dataset.lead='0';}
      }
    }
  }
  function renderMatrixHistory(s){
    const list=Array.isArray(s.scoreHistory)?s.scoreHistory:[];
    const cntEl=document.getElementById('matrix-history-count');
    if(cntEl)cntEl.textContent=list.length+' 局';
    const box=document.getElementById('matrix-history-list');
    if(!box)return;
    const sig=JSON.stringify(list);
    if(box.dataset.sig===sig&&box.innerHTML)return;
    box.dataset.sig=sig;
    if(typeof document.createElement!=='function'||typeof box.replaceChildren!=='function'){
      box.textContent=list.length?list.map(r=>`${r.label} ${r.p1name} ${fmtMatrixScore(sumMatrixScores(r.scores1))} : ${fmtMatrixScore(sumMatrixScores(r.scores2))} ${r.p2name}`).join('\n'):'暂无矩阵积分记录';
      return;
    }
    box.replaceChildren();
    if(!list.length){
      const empty=document.createElement('div');
      empty.className='stu-mh-empty';
      empty.textContent='暂无已归档局次 · 录完三队分数后点「记录本局积分」，或点「一键开下一局」自动归档并实时同步给所有导播。';
      box.append(empty);
      return;
    }
    list.forEach((rec,idx)=>{
      const t1=sumMatrixScores(rec.scores1),t2=sumMatrixScores(rec.scores2);
      const card=document.createElement('div');
      card.className='stu-mh-item';
      const top=document.createElement('div');
      top.className='stu-mh-row-top';
      const meta=document.createElement('span');
      meta.className='stu-mh-meta';
      const lbl=document.createElement('strong');lbl.textContent=rec.label||`第 ${list.length-idx} 局`;
      const tm=document.createElement('small');tm.textContent=(rec.savedAt?rec.savedAt+' · ':'')+`${rec.p1name} vs ${rec.p2name}（大比分 ${rec.matchScore1}:${rec.matchScore2}）`;
      meta.append(lbl,tm);
      const ops=document.createElement('span');ops.className='stu-mh-row-ops';
      const tag=document.createElement('em');
      tag.className='stu-mh-win side-'+(rec.winner||0);
      tag.textContent=rec.winner===1?'A 胜':rec.winner===2?'B 胜':'平局';
      const restoreBtn=document.createElement('button');restoreBtn.type='button';restoreBtn.className='stu-mini-btn';restoreBtn.textContent='回填';restoreBtn.title='把这局三队分数填回上方输入框';
      restoreBtn.onclick=()=>{
        teamScoreDirty.clear();
        window.BroadcastSession.set(cur=>({
          teamStats1:cur.teamStats1.map((t,i)=>({...t,score:rec.scores1[i]??null})),
          teamStats2:cur.teamStats2.map((t,i)=>({...t,score:rec.scores2[i]??null})),
        }));
        msg(`已将「${rec.label}」矩阵三队积分回填到上方输入框`);
      };
      const delBtn=document.createElement('button');delBtn.type='button';delBtn.className='stu-mini-btn';delBtn.textContent='删除';
      delBtn.onclick=()=>{
        window.BroadcastSession.set(cur=>({scoreHistory:(cur.scoreHistory||[]).filter(x=>x.id!==rec.id)}));
        msg(`已删除「${rec.label}」积分记录`);
      };
      ops.append(tag,restoreBtn,delBtn);
      top.append(meta,ops);

      const grid=document.createElement('div');grid.className='stu-mh-sides';
      const mkSide=(side,name,scores,total,restarts)=>{
        const el=document.createElement('div');el.className='stu-mh-side '+(side===1?'blue':'red');
        const nm=document.createElement('div');nm.className='stu-mh-sname';
        const b=document.createElement('b');b.textContent=(side===1?'A · ':'B · ')+name;
        const tot=document.createElement('strong');tot.textContent='总分 '+fmtMatrixScore(total);
        nm.append(b,tot);
        const det=document.createElement('div');det.className='stu-mh-detail';
        det.textContent=`1队 ${fmtMatrixScore(scores[0])} · 2队 ${fmtMatrixScore(scores[1])} · 3队 ${fmtMatrixScore(scores[2])}`+((restarts||[]).some(n=>n>0)?` · 重开 ${(restarts||[0,0,0]).join('/')}`:'');
        el.append(nm,det);
        return el;
      };
      grid.append(mkSide(1,rec.p1name,rec.scores1,t1,rec.restartsUsed1),mkSide(2,rec.p2name,rec.scores2,t2,rec.restartsUsed2));
      card.append(top,grid);
      box.append(card);
    });
  }
  function formatMatrixHistoryReport(list){
    if(!list.length)return '暂无矩阵积分记录';
    const lines=['【旧雨杯 S2 · 矩阵积分记录】'];
    list.slice().reverse().forEach((r,idx)=>{
      const t1=sumMatrixScores(r.scores1),t2=sumMatrixScores(r.scores2);
      const winTxt=r.winner===1?`${r.p1name} 胜`:r.winner===2?`${r.p2name} 胜`:'平局';
      lines.push(`${idx+1}. ${r.label} (${r.savedAt||'—'}) ${r.p1name} vs ${r.p2name} | 大比分 ${r.matchScore1}:${r.matchScore2} | ${winTxt}`);
      lines.push(`   A方 ${r.p1name}：${r.scores1.map(fmtMatrixScore).join(' / ')} → 总分 ${fmtMatrixScore(t1)}（重开 ${(r.restartsUsed1||[0,0,0]).join('/')}）`);
      lines.push(`   B方 ${r.p2name}：${r.scores2.map(fmtMatrixScore).join(' / ')} → 总分 ${fmtMatrixScore(t2)}（重开 ${(r.restartsUsed2||[0,0,0]).join('/')}）`);
    });
    return lines.join('\n');
  }
  const saveMatrixRecBtn=document.getElementById('save-matrix-record');
  if(saveMatrixRecBtn)saveMatrixRecBtn.onclick=()=>{
    const cur=window.BroadcastSession.get();
    const rec=buildCurrentMatrixRecord(cur);
    if(!rec){msg('请先在上方至少录入一队的矩阵积分，再点「记录本局积分」。');return;}
    let resAction='added';
    const ok=window.BroadcastSession.set(s=>{
      const r=appendMatrixRecordToHistory(s.scoreHistory,rec);
      resAction=r.action;
      return {scoreHistory:r.list};
    });
    if(ok===false){msg('记录保存失败，请检查存储空间后重试。');return;}
    msg(resAction==='updated'?`已更新最新记录「${rec.label}」的矩阵积分。`:`已记录「${rec.label}」矩阵积分并同步给所有导播。`);
  };
  const copyMatrixBtn=document.getElementById('matrix-history-copy');
  if(copyMatrixBtn)copyMatrixBtn.onclick=async()=>{
    const list=window.BroadcastSession.get().scoreHistory||[];
    if(!list.length){msg('当前暂无矩阵积分记录可复制。');return;}
    const text=formatMatrixHistoryReport(list);
    try{
      if(window.JiuyuDesktop?.copyText){await window.JiuyuDesktop.copyText(text);}
      else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);}
      else{throw Error('no clipboard');}
      msg(`已复制 ${list.length} 局矩阵积分战报，可直接粘贴到微信群。`);
    }catch(_){
      try{
        const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';
        document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();
        msg(`已复制 ${list.length} 局矩阵积分战报，可直接粘贴到微信群。`);
      }catch(__){msg('复制失败，请使用「导出表格」保存记录。');}
    }
  };
  const csvMatrixBtn=document.getElementById('matrix-history-csv');
  if(csvMatrixBtn)csvMatrixBtn.onclick=()=>{
    const list=window.BroadcastSession.get().scoreHistory||[];
    if(!list.length){msg('当前暂无矩阵积分记录可导出。');return;}
    const esc=v=>`"${String(v??'').replace(/"/g,'""')}"`;
    const header=['局次','记录时间','A方选手','A第1队','A第2队','A第3队','A总分','A重开(1/2/3队)','B方选手','B第1队','B第2队','B第3队','B总分','B重开(1/2/3队)','大比分','胜方'];
    const rows=[header.map(esc).join(',')];
    list.slice().reverse().forEach(r=>{
      const t1=sumMatrixScores(r.scores1),t2=sumMatrixScores(r.scores2);
      const winTxt=r.winner===1?r.p1name:r.winner===2?r.p2name:'平局';
      rows.push([r.label,r.savedAt,r.p1name,r.scores1[0]??'',r.scores1[1]??'',r.scores1[2]??'',t1??'',(r.restartsUsed1||[0,0,0]).join('/'),r.p2name,r.scores2[0]??'',r.scores2[1]??'',r.scores2[2]??'',t2??'',(r.restartsUsed2||[0,0,0]).join('/'),`${r.matchScore1}:${r.matchScore2}`,winTxt].map(esc).join(','));
    });
    try{
      const blob=new Blob(['\uFEFF'+rows.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8;'});
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');
      const d=new Date();
      a.href=url;a.download=`旧雨杯S2-矩阵积分记录-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.csv`;
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      msg(`已导出 ${list.length} 局矩阵积分表格（CSV）。`);
    }catch(_){msg('导出表格失败，请使用「复制战报」。');}
  };
  const clearMatrixBtn=document.getElementById('matrix-history-clear');
  if(clearMatrixBtn)clearMatrixBtn.onclick=()=>{
    const list=window.BroadcastSession.get().scoreHistory||[];
    if(!list.length){msg('当前已是空的。');return;}
    if(typeof confirm==='function'&&!confirm(`确定清空全部 ${list.length} 条矩阵积分记录吗？清空后无法恢复。`))return;
    window.BroadcastSession.set({scoreHistory:[]});
    msg('已清空矩阵积分记录。');
  };
  const nextGameBtn=document.getElementById('next-game-reset');
  if(nextGameBtn)nextGameBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定开启下一局吗？将先自动把当前三队矩阵积分归档到「矩阵积分记录」，再清空 6 队单局得分并还原重开(5/5)与计分(2/2)；选手姓名、头像、直播间链接与大比分均会保留。'))return;
    const fresh=()=>[1,2,3].map(()=>({score:null,restartsRemaining:5,scoreAttemptsRemaining:2}));
    teamScoreDirty.clear();
    let archivedLabel='';
    const ok=window.BroadcastSession.set(s=>{
      const rec=buildCurrentMatrixRecord(s);
      const merged=rec?appendMatrixRecordToHistory(s.scoreHistory,rec):null;
      if(merged&&merged.record)archivedLabel=merged.record.label;
      return {
        squad1:1,squad2:1,
        teamStats1:fresh(),teamStats2:fresh(),
        resultWinner:0,
        waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,'reset'),
        ...(merged?{scoreHistory:merged.list}:{}),
      };
    });
    if(ok===false){msg('本地保存失败，下一局数据未重置，请检查存储后重试。');return;}
    msg((archivedLabel?`已自动归档「${archivedLabel}」到矩阵积分记录，并`:'已')+'清空 6 队单局分数、还原重开/计分次数（保留大比分与链接）。');
  };
  for(const p of [1,2])for(const t of [1,2,3]){
    document.getElementById('team-'+p+'-'+t).onclick=()=>window.BroadcastSession.set({['squad'+p]:t});
    const id='team-score-'+p+'-'+t,input=document.getElementById(id);
    input.oninput=()=>{
      const raw=input.value.trim(),score=raw===''?null:Number(raw),feedback=document.getElementById('team-scores-feedback');
      teamScoreDirty.add(id);
      if(input.validity?.badInput||(score!==null&&(!Number.isFinite(score)||score<0))){
        input.setAttribute('aria-invalid','true');
        feedback.textContent=(p===1?'A':'B')+' 方第 '+t+' 队请输入完整的非负数，原比分保持不变。';return;
      }
      input.setAttribute('aria-invalid','false');teamScoreDirty.delete(id);
      const saved=window.BroadcastSession.set(current=>({['teamStats'+p]:current['teamStats'+p].map((team,i)=>i===t-1?{...team,score}:team)}),{debouncePublish:350});
      if(saved===false){teamScoreDirty.add(id);feedback.textContent='本地保存失败，请检查存储空间后重新输入。';return;}
      feedback.textContent=(p===1?'A':'B')+' 方第 '+t+' 队比分已实时更新'+(score===null?'（未录入）。':'。');
    };
    input.onblur=()=>{
      window.BroadcastSession.flushPublish?.();
      if(!teamScoreDirty.has(id))input.value=window.BroadcastSession.get()['teamStats'+p][t-1].score??'';
    };
  }
  // 来源失败时把原因直接显示在播出舞台上，而不是只写在折叠的配置面板里。
  function showStageSourceError(p,message){
    const el=document.getElementById('feed-status-'+p);
    if(el){el.textContent='来源未接入：'+message;el.classList?.toggle?.('source-error',true);}
  }
  for(const p of [1,2]){
    document.getElementById('source-kind-'+p).onchange=()=>sourceDirty[p]=true;
    document.getElementById('source-url-'+p).oninput=()=>sourceDirty[p]=true;
    host.querySelector('[data-save-source="'+p+'"]').onclick=async e=>{
      const kind=document.getElementById('source-kind-'+p).value,url=document.getElementById('source-url-'+p).value.trim(),feedback=document.getElementById('source-feedback-'+p);
      const config=window.BroadcastModel.sourceConfig({kind,url,revision:Date.now()});
      if(kind!=='webrtc'&&config.kind==='webrtc'){
        const errText='链接不受支持或格式无效（仅支持抖音/快手/虎牙/斗鱼/B站直播间或 .m3u8/.mp4/.webm 直链；暂不支持 .flv），未应用。';
        feedback.textContent=errText;showStageSourceError(p,errText);return;
      }
      e.currentTarget.disabled=true;const button=e.currentTarget;feedback.textContent=config.kind==='douyin'?'已识别直播间…':config.kind==='room'?'正在解析直播间…':'正在应用来源…';
      try{
        let successMessage=kind==='webrtc'?'已切回选手投屏，等待信号。':'地址已应用，请查看画面接入状态。';
        if(config.kind==='douyin'){
          successMessage='链接已保存，请在 05 核对播放状态。';
          quickSteps(p,false,'');
          quickState(p,'已保存 · 直连直播流中','ok');
        }else if(kind==='room'){
          if(isNativeDesktop){
            successMessage='已保存 B 站原生直播间：切到「比赛实况 / 双画面热身」即可直出原画。';
          }else{
            const response=await fetch('/api/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
            if([400,404,501].includes(response.status)){
              quickSteps(p,true,'当前模式无内置直链解析：请直接点【① 打开直播间】播放，再用【② 采集上台】或 OBS 窗口采集即可。');
              quickState(p,'已保存 · 请用窗口采集','ok');
              throw Error('当前模式无直链解析服务，请点「① 打开直播间 → ② 采集上台」或使用桌面原画客户端。');
            }
            const result=await response.json();if(!response.ok)throw Error(result.error||'直播间解析失败');
            successMessage='已解析并应用：'+result.title;
          }
        }
        // 保存可能同步通知失败状态，提交期间先保护草稿，成功后再解除。
        const changedDraft=document.getElementById('source-kind-'+p).value!==kind||document.getElementById('source-url-'+p).value.trim()!==url;
        sourceDirty[p]=true;
        if(window.BroadcastSession.set({['source'+p]:config})===false){feedback.textContent='保存失败：来源未应用，草稿已保留，请检查存储空间后重试。';return;}
        sourceDirty[p]=changedDraft;
        if(!changedDraft){document.getElementById('source-kind-'+p).value=config.kind;document.getElementById('source-url-'+p).value=config.url;}
        feedback.textContent=successMessage;
      }catch(error){feedback.textContent=error.message;showStageSourceError(p,error.message);}finally{button.disabled=false;}
    };
  }
  // ── 直播间链接识别与清洗（支持抖音/快手/B站分享文案、纯房间号、精选页直链、短链，绝不吞中文标点） ──
  const quickUrl={};
  function pickUrl(text){
    const s=String(text||'').trim();if(!s)return '';
    const m=s.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i);
    if(m)return m[0].replace(/[.,;:!?)}\]'"]+$/,'');
    const bare=s.match(/(?:^|[\s\u4e00-\u9fff「『【（《“‘])((?:live|www|v|m|b23)\.[a-z0-9.-]+\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+)/i);
    return bare?('https://'+bare[1].replace(/[.,;:!?)}\]'"]+$/,'')):'';
  }
  function normalizeRoomLink(raw, platHint){
    const t=String(raw||'').trim();if(!t)return '';
    if(/^\d{3,15}$/.test(t)){
      if(platHint==='douyin')return 'https://live.douyin.com/'+t;
      if(platHint==='bilibili')return 'https://live.bilibili.com/'+t;
      if(platHint==='kuaishou')return 'https://live.kuaishou.com/u/'+t;
    }
    let u=pickUrl(t)||(/^[\w-]+(\.[\w-]+)+\/\S*$/i.test(t)?'https://'+t:'');
    if(!u)return '';
    try{
      const parsed=new URL(u);
      const host=parsed.hostname.toLowerCase();
      if(host==='live.bilibili.com'){
        const bm=parsed.pathname.match(/^\/(?:blanc\/|h5\/)?(\d+)\/?$/i);
        if(bm)return 'https://live.bilibili.com/'+bm[1];
        parsed.protocol='https:';return parsed.href;
      }
      if(host==='m.bilibili.com'){
        const mm=parsed.pathname.match(/^\/live\/(\d+)/i);
        if(mm)return 'https://live.bilibili.com/'+mm[1];
      }
    }catch(_){}
    return u;
  }
  function classify(url){
    let u;try{u=new URL(url);}catch(e){return 'bad';}
    if(!/^https?:$/.test(u.protocol))return 'bad';
    const host=u.hostname.toLowerCase(),path=u.pathname||'';
    if((/(^|\.)live\.bilibili\.com$/i.test(host)&&/^\/(?:blanc\/|h5\/)?\d+\/?$/i.test(path))||host==='b23.tv'||(/(^|\.)bilibili\.com$/i.test(host)&&/^\/live\//i.test(path)))return 'bilibili';
    if(/(^|\.)(douyin|iesdouyin|kuaishou|gifshow|chenzhongtech|kwai|huya|douyu)\.com$/i.test(host)||host==='webcast.amemv.com')return 'douyin';
    if(/\.(m3u8|mp4|webm)$/i.test(path))return 'media';
    return 'unsupported';
  }
  function quickState(p,text,tone){const e=document.getElementById('quick-state-'+p);if(e){e.textContent=text;e.dataset.tone=tone||'';}}
  function quickSteps(p,show,tip){const e=document.getElementById('quick-steps-'+p);if(e)e.hidden=!show;const t=document.getElementById('quick-tip-'+p);if(t)t.textContent=tip||'';}
  function applyViaSettings(p,kind,url){
    document.getElementById('source-kind-'+p).value=kind;document.getElementById('source-url-'+p).value=url;
    host.querySelector('[data-save-source="'+p+'"]').click();
  }
  function watchFeedback(p){
    let n=0;const timer=setInterval(()=>{
      const fb=(document.getElementById('source-feedback-'+p).textContent||'').trim();n++;
      const busy=!fb||/^正在/.test(fb);
      if(!busy||n>70){clearInterval(timer);quickState(p,fb||'没有收到结果，请重试',/已解析|已应用|已切回|已保存/.test(fb)?'ok':'err');}
    },1000);
  }
  function clearLinkState(p, plat){
    const cur=window.BroadcastSession.get();
    const prevPlatUrl=plat?(cur['platformUrls'+p]?.[plat]||''):'';
    const nextPlats=plat?{...(cur['platformUrls'+p]||{}),[plat]:''}:{douyin:'',kuaishou:'',bilibili:''};
    const side=p===1?'A':'B',source=cur['source'+p];
    const current=source.url||cur['roomUrl'+p];
    const shouldClearRoom=!plat||Boolean(prevPlatUrl&&prevPlatUrl===current);
    const onAir=cur.scene==='warmup'||(cur.scene==='ready'&&cur.activeSource===p);
    if(shouldClearRoom&&onAir&&current&&!confirm('清除后 '+side+' 方的当前画面可能中断。确定清除'+(plat?'这个链接':'该方全部链接')+'吗？'))return;
    const patch={['platformUrls'+p]:nextPlats};
    if(shouldClearRoom){
      patch['roomUrl'+p]='';
      patch['source'+p]={kind:'webrtc',url:'',revision:Date.now()};
    }
    if((!plat||prevPlatUrl)&&window.BroadcastSession.set(patch)===false)return failed('链接');
    if(shouldClearRoom){
      delete quickUrl[p];
      delete roomWinUrl[p];
      sourceDirty[p]=false;
      const qi=document.getElementById('quick-url-'+p);if(qi)qi.value='';
      const sk=document.getElementById('source-kind-'+p),su=document.getElementById('source-url-'+p);
      if(sk)sk.value='webrtc';if(su)su.value='';
      quickSteps(p,false,'');quickState(p,'未接入','');
    }
    if(plat){
      markDraft(p,plat,false);
      linkError(p,plat,'');
      const pi=document.getElementById('plat-url-'+p+'-'+plat);if(pi)pi.value='';
    }else{
      for(const k of ['douyin','kuaishou','bilibili']){
        markDraft(p,k,false);
        linkError(p,k,'');
        const pi=document.getElementById('plat-url-'+p+'-'+k);if(pi)pi.value='';
      }
    }
    msg('已清除 '+side+' 方'+(plat?' '+platLabels[plat]+' ':'全部')+'链接。');
  }
  function quickGo(p){
    const input=document.getElementById('quick-url-'+p),raw=input.value.trim();
    if(!raw){quickState(p,'请粘贴直播间链接，原画面已保留','warn');return;}
    const url=normalizeRoomLink(raw, null);
    if(!url){quickSteps(p,false);quickState(p,'没有找到链接，请粘贴完整的直播间链接','err');return;}
    const kind=classify(url);
    if(kind==='bad'){quickSteps(p,false);quickState(p,'链接格式不对，请粘贴完整 http/https 链接','err');return;}
    if(kind==='unsupported'){
      quickSteps(p,false);
      quickState(p,'不支持该网址（仅支持抖音/快手/虎牙/斗鱼/B站直播间，或 .m3u8/.mp4/.webm 直链）','err');
      msg('网址不受支持，未保存也未弹窗');
      return;
    }
    input.value=url;quickUrl[p]=url;
    window.BroadcastSession.set({['roomUrl'+p]:url});
    if(kind==='bilibili'||kind==='media'){
      quickSteps(p,false);quickState(p,kind==='bilibili'?(isNativeDesktop?'B 站原生直播间已就绪':'B 站直播间：正在解析…'):'视频地址：正在接入…',isNativeDesktop?'ok':'busy');
      applyViaSettings(p,kind==='bilibili'?'room':'media',url);enableSourceAudio();if(!isNativeDesktop)watchFeedback(p);return;
    }
    // 仅保存并接入来源，不再强行弹走外部浏览器窗口
    quickSteps(p,!isNativeDesktop,isNativeDesktop?'桌面原画版已直接加载，切到实况/热身即显示。':'已保存直播间链接（未自动弹窗）。点【① 打开直播间】→ 点【② 采集上台】即可高清上台。');
    applyViaSettings(p,'douyin',url);
    enableSourceAudio();
  }
  const roomWins={},roomWinUrl={};
  function pickFallbackRoomUrl(p){
    const s=window.BroadcastSession.get();
    const act=String(s.activePlatform||'');
    if(act.startsWith(p+':')){
      const actPlat=act.split(':')[1];
      const v=normalizeRoomLink(document.getElementById('plat-url-'+p+'-'+actPlat)?.value||'',actPlat)||(s['platformUrls'+p]?.[actPlat]||'');
      if(v)return v;
    }
    const cur=s['roomUrl'+p]||quickUrl[p]||pickUrl(document.getElementById('quick-url-'+p)?.value||'');
    if(cur)return cur;
    for(const k of ['douyin','kuaishou','bilibili']){
      const v=normalizeRoomLink(document.getElementById('plat-url-'+p+'-'+k)?.value||'',k)||(s['platformUrls'+p]?.[k]||'');
      if(v)return v;
    }
    return '';
  }
  function quickRoom(p, explicitUrl){
    const url=explicitUrl||pickFallbackRoomUrl(p);
    if(!url){quickState(p,'请先在上方粘贴直播间链接并保存','err');msg('请先在上方粘贴 '+(p===1?'A':'B')+' 方直播间链接');return;}
    quickUrl[p]=url;
    if(window.JiuyuDesktop?.openLiveExternal){
      window.JiuyuDesktop.openLiveExternal(url);
      quickState(p,'已在系统浏览器打开直播间','ok');
      msg('已打开直播间：'+url);
      return;
    }
    const w = window.screen.availWidth || 1920;
    const h = window.screen.availHeight || 1080;
    // 直接使用命名窗口 window.open 导航，避免跨域 old.location.href 抛 SecurityError 静默不跳转
    const win = window.open(url, 'jiuyu_room_' + p, `left=0,top=0,width=${w},height=${h},menubar=no,toolbar=no,location=yes,status=no,resizable=yes,scrollbars=yes`);
    if(!win){quickState(p,'浏览器拦截了弹窗：请允许本页弹窗后再点一次“打开直播间”','err');quickSteps(p,true,'弹窗被拦截：请点地址栏右侧允许弹出窗口，再点“① 打开直播间”。');return;}
    try{win.opener=null;}catch(_){}
    roomWins[p]=win;roomWinUrl[p]=url;
    try{win.focus();}catch(e){}
    quickState(p,'直播间窗口已打开 → 点播放器“网页全屏”，再点“② 采集上台”','warn');
  }
  function quickCapture(p){
    // 采集页由导播身份代选手发送画面；播出端同时自动切到“选手投屏”来源；窗口扩大到 1160×760 让预览与框选清晰
    document.getElementById('source-kind-'+p).value='webrtc';host.querySelector('[data-save-source="'+p+'"]').click();enableSourceAudio();
    const u=new URL(link('stream.html',false));u.searchParams.set('side',String(p));u.searchParams.set('from','director');
    window.open(u.href,'jiuyu_stream_'+p,'width=1160,height=760');
    quickState(p,'高清采集页已打开 → 选择直播间标签页，再点“开始投屏”','warn');
  }
  function enableSourceAudio(){window.BroadcastSession.set({muteLiveAudio:false});}
  document.getElementById('quick-audio').onchange=e=>window.BroadcastSession.set({muteLiveAudio:!e.target.checked});
  for(const p of [1,2]){
    const qSel=document.getElementById('stu-live-quality-'+p);
    if(qSel)qSel.onchange=()=>{
      window.BroadcastSession.set({['liveQuality'+p]:qSel.value});
      msg((p===1?'A':'B')+' 方清晰度已切换为：'+qSel.options[qSel.selectedIndex].text);
    };
    const mBtn=document.getElementById('stu-live-mute-'+p);
    if(mBtn)mBtn.onclick=()=>{
      const s=window.BroadcastSession.get();
      const wasMuted=s['liveMuted'+p]===true||s.muteLiveAudio===true;
      if(wasMuted){
        const nextVol=(Number.isFinite(s['liveVol'+p])&&s['liveVol'+p]>0.02)?s['liveVol'+p]:0.8;
        window.BroadcastSession.set({muteLiveAudio:false,['liveMuted'+p]:false,['liveVol'+p]:nextVol});
        msg((p===1?'A':'B')+' 方直播声音已开启');
      }else{
        window.BroadcastSession.set({['liveMuted'+p]:true});
        msg((p===1?'A':'B')+' 方直播已静音');
      }
    };
    const vIn=document.getElementById('stu-live-vol-'+p);
    if(vIn){
      let volTimer=null;
      const commitVol=()=>{
        if(volTimer!==null){clearTimeout(volTimer);volTimer=null;}
        const pct=Math.max(0,Math.min(100,Number(vIn.value)||0));
        window.BroadcastSession.set({...(pct>0?{muteLiveAudio:false}:{}),['liveVol'+p]:pct/100,['liveMuted'+p]:pct===0});
      };
      vIn.oninput=()=>{
        const pct=Math.max(0,Math.min(100,Number(vIn.value)||0));
        const pctEl=document.getElementById('stu-live-pct-'+p);if(pctEl)pctEl.textContent=pct+'%';
        if(typeof setTimeout==='function'){
          if(volTimer!==null)clearTimeout(volTimer);
          volTimer=setTimeout(commitVol,120);
        }else commitVol();
      };
      vIn.onchange=commitVol;
    }
    const rBtn=host.querySelector('[data-av-reload="'+p+'"]');
    if(rBtn)rBtn.onclick=()=>{
      const s=window.BroadcastSession.get(),src=s['source'+p];
      if(!src||src.kind==='webrtc'){msg((p===1?'A':'B')+' 方尚未保存直播间链接');return;}
      window.BroadcastSession.set({['source'+p]:{...src,revision:Date.now()}});
      msg('已向播出端发送 '+(p===1?'A':'B')+' 方直播流刷新指令');
    };
  }
  const autoOpenCb=document.getElementById('quick-auto-open');
  if(autoOpenCb){
    try{autoOpenCb.checked=localStorage.getItem('jiuyu_auto_open_room')==='1';}catch(_){autoOpenCb.checked=false;}
    autoOpenCb.onchange=()=>{try{localStorage.setItem('jiuyu_auto_open_room',autoOpenCb.checked?'1':'0');}catch(_){}};
  }
  host.querySelectorAll('[data-quick-go]').forEach(b=>b.onclick=()=>quickGo(Number(b.dataset.quickGo)));
  host.querySelectorAll('[data-quick-room]').forEach(b=>b.onclick=()=>quickRoom(Number(b.dataset.quickRoom)));
  host.querySelectorAll('[data-quick-capture]').forEach(b=>b.onclick=()=>quickCapture(Number(b.dataset.quickCapture)));
  for(const p of [1,2]){
    const input=document.getElementById('quick-url-'+p);
    input.addEventListener('keydown',e=>{if(e.key==='Enter')quickGo(p);});
  }
  for(const p of [1,2]){
    const input = document.getElementById('avatar-path-'+p);
    input.oninput=()=>{avatarDirty[p]=true;delete avatarPending[p];};
    const saveAvatar=(src,successMessage)=>{
      avatarDirty[p]=true;avatarPending[p]=src;
      if(window.BroadcastSession.set({['p'+p+'avatar']:src})===false)return failed((p===1?'A':'B')+' 方头像');
      avatarDirty[p]=false;delete avatarPending[p];
      if(document.activeElement!==input)input.value=src.startsWith('data:')?'':src;
      msg(successMessage);return true;
    };
    const savePath=()=>{
      const src=avatarPending[p]??window.BroadcastModel.safeAvatar(input.value);
      if(avatarPending[p]===undefined&&input.value.trim()&&!src){avatarDirty[p]=true;msg('请使用本地 JPG/PNG/WebP 路径或 HTTPS 图片地址。');return;}
      saveAvatar(src,'P'+p+' 头像已保存。');
    };
    [...host.querySelectorAll('[data-clear]')].find(b=>Number(b.dataset.clear)===p).onclick=()=>saveAvatar('','P'+p+' 头像已清除。');
    // 点击上传按钮直接打开选图框；选图后由下方 change 事件自动压缩并保存。
    const pickBtn=[...(host.querySelectorAll?.('[data-avatar-pick]')||[])].find(b=>Number(b.dataset.avatarPick)===p);
    if(pickBtn)pickBtn.onclick=()=>document.getElementById('avatar-file-'+p).click();
    input.onchange=savePath;
    host.querySelector('[data-save="'+p+'"]').onclick=savePath;
    const fileInput=document.getElementById('avatar-file-'+p);
    fileInput.onchange=async()=>{
      const file=fileInput.files[0]; if(!file)return;
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
      let url='';
      try{
        url=URL.createObjectURL(file);
        const value=await encodeImage(url,'players');
        avatarPending[p]=value;saveAvatar(value,'P'+p+' 头像已压缩并保存。');
      }catch(e){msg('无法加载头像：'+e.message);}finally{if(url)URL.revokeObjectURL(url);fileInput.value='';}
    };
  }
  // ── 选手头像素材库：支持扫描 images/players/ 文件夹 + 浏览器多图批量导入，一键设为 A/B 方（自动压缩同步远端） ──
  const AVATAR_LIB_KEY = 'jiuyu_player_avatar_lib_v1';
  let folderAvatars = [];
  function readLocalAvatarLib(){
    try{
      const arr = JSON.parse(localStorage.getItem(AVATAR_LIB_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter(x => x && typeof x.name === 'string' && typeof x.src === 'string' && x.src) : [];
    }catch(_){ return []; }
  }
  function saveLocalAvatarLib(items){
    try{ localStorage.setItem(AVATAR_LIB_KEY, JSON.stringify(items)); return true; }
    catch(_){ msg('本地素材库存储空间不足，请删除部分旧导入素材或把图片直接放进 images/players/ 文件夹。'); return false; }
  }
  async function compressImageUrlToData(srcUrl, size=240, maxLen=26000){
    const image = new Image();
    image.src = srcUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const edge = Math.min(image.width, image.height);
    canvas.getContext('2d').drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge, 0, 0, size, size);
    let value = canvas.toDataURL('image/jpeg', 0.72);
    if(value.length > maxLen) value = canvas.toDataURL('image/jpeg', 0.42);
    if(!window.BroadcastModel.safeAvatar(value)) throw new Error('图片压缩后仍过大');
    return value;
  }
  async function applyLibraryAvatar(player, item){
    try{
      const src = await encodeImage(item.src,'players');
      if(window.BroadcastSession.set({['p'+player+'avatar']: src}) === false){
        return failed((player===1?'A':'B')+' 方头像');
      }
      msg('已将素材「'+item.name+'」设为 '+(player===1?'A':'B')+' 方选手头像。');
    }catch(err){
      msg('应用素材「'+item.name+'」失败：'+(err?.message||err));
    }
  }
  function renderAvatarLibrary(){
    const grid = document.getElementById('stu-avatar-lib-grid');
    if(!grid || typeof grid.appendChild !== 'function' || typeof document.createElement !== 'function') return;
    const localItems = readLocalAvatarLib().map((x, idx) => ({...x, source: 'local', localIdx: idx}));
    const diskItems = folderAvatars.map(x => ({name: x.name, src: x.url, source: 'folder'}));
    const merged = [...diskItems, ...localItems];
    grid.replaceChildren?.();
    if(!merged.length){
      const empty = document.createElement('div');
      empty.className = 'stu-avatar-lib-empty';
      empty.textContent = '暂无素材：点击上方「批量导入素材」或把图片放进同目录 选手头像/ 后点「刷新文件夹」';
      grid.appendChild(empty);
      return;
    }
    merged.forEach(item => {
      const card = document.createElement('div');
      card.className = 'stu-avatar-lib-item';
      const img = document.createElement('img');
      img.src = item.src; img.alt = item.name;
      const nm = document.createElement('span');
      nm.className = 'stu-avatar-lib-name'; nm.textContent = item.name; nm.title = item.name;
      const acts = document.createElement('div');
      acts.className = 'stu-avatar-lib-btns';
      const b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'stu-mini-btn is-a'; b1.textContent = '设A';
      b1.onclick = () => applyLibraryAvatar(1, item);
      const b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'stu-mini-btn is-b'; b2.textContent = '设B';
      b2.onclick = () => applyLibraryAvatar(2, item);
      acts.append(b1, b2);
      if(item.source === 'local'){
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'stu-mini-btn is-del'; del.textContent = '×'; del.title = '移除该导入素材';
        del.onclick = () => {
          const cur = readLocalAvatarLib();
          cur.splice(item.localIdx, 1);
          saveLocalAvatarLib(cur);
          renderAvatarLibrary();
        };
        acts.append(del);
      }
      card.append(img, nm, acts);
      grid.appendChild(card);
    });
  }
  async function refreshFolderAvatars(quiet=false){
    if(typeof fetch !== 'function' || location.protocol === 'file:'){
      if(!quiet) msg('当前为离线网页预览：请点「批量导入素材」多选图片，或通过启动脚本打开后再扫描文件夹。');
      renderAvatarLibrary();
      return;
    }
    try{
      const resp = await fetch('/api/player-avatars', {cache: 'no-store'});
      if(!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      const folderLabel = (data && typeof data.folder === 'string' && data.folder) ? data.folder : 'images/players';
      folderAvatars = Array.isArray(data?.items) ? data.items : [];
      renderAvatarLibrary();
      if(typeof renderPromoManualEditor==='function'&&!promoManualDirty)renderPromoManualEditor();
      if(typeof renderScheduleVisual==='function'&&!schedDirty.today&&!schedDirty.future&&!(schedListEl?.contains?.(document.activeElement)))renderScheduleVisual();
      if(!quiet) msg(folderAvatars.length ? ('已扫描 ' + folderLabel + '/：加载 ' + folderAvatars.length + ' 张选手头像素材。') : (folderLabel + '/ 文件夹中暂无图片，可放入 PNG/JPG/WebP 或点「批量导入素材」。'));
    }catch(_){
      renderAvatarLibrary();
      if(!quiet) msg('未能连接本机素材接口（仅在启动脚本服务下可用），可直接点「批量导入素材」。');
    }
  }
  const libImportBtn = document.getElementById('avatar-lib-import-btn');
  const libFiles = document.getElementById('avatar-lib-files');
  const libRefreshBtn = document.getElementById('avatar-lib-refresh-btn');
  const libClearBtn = document.getElementById('avatar-lib-clear-btn');
  if(libImportBtn && libFiles) libImportBtn.onclick = () => libFiles.click?.();
  if(libRefreshBtn) libRefreshBtn.onclick = () => refreshFolderAvatars(false);
  if(libClearBtn) libClearBtn.onclick = () => {
    saveLocalAvatarLib([]);
    renderAvatarLibrary();
    msg('已清空浏览器批量导入的选手头像素材（文件夹中的原图不受影响）。');
  };
  if(libFiles){
    libFiles.onchange = async () => {
      const files = Array.from(libFiles.files || []);
      if(!files.length) return;
      const current = readLocalAvatarLib();
      let added = 0;
      for(const file of files){
        if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12*1024*1024) continue;
        let url = '';
        try{
          url = URL.createObjectURL(file);
          const dataUrl = await compressImageUrlToData(url, 200, 22000);
          const baseName = file.name.replace(/\.[^.]+$/, '').trim() || '选手';
          const existIdx = current.findIndex(x => x.name === baseName);
          if(existIdx >= 0) current[existIdx] = {name: baseName, src: dataUrl};
          else current.push({name: baseName, src: dataUrl});
          added++;
        }catch(_){}
        finally{ if(url) URL.revokeObjectURL(url); }
      }
      libFiles.value = '';
      if(added && saveLocalAvatarLib(current)){
        renderAvatarLibrary();
        if(typeof renderPromoManualEditor==='function'&&!promoManualDirty)renderPromoManualEditor();
      if(typeof renderScheduleVisual==='function'&&!schedDirty.today&&!schedDirty.future&&!(schedListEl?.contains?.(document.activeElement)))renderScheduleVisual();
        msg('已批量导入 ' + added + ' 张选手头像素材，点击「设A / 设B」即可一键切换。');
      }else if(!added){
        msg('未导入有效图片，请选择 12MB 内的 PNG/JPG/WebP 文件。');
      }
    };
  }
  refreshFolderAvatars(true);

  function updateBpDirectorBanner(){
    const bar = document.getElementById('stu-bp-director-bar');
    if(!bar) return;
    const remote = !!(window.SYNC_CHANNEL && !String(window.SYNC_CHANNEL).includes('填入'));
    if(!remote){ bar.hidden = true; return; }
    let hb = null;
    try{ hb = JSON.parse(localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state') + '__director_hb') || 'null'); }catch(_){}
    const fresh = !!(hb && Number.isFinite(hb.at) && Date.now() - hb.at < 12000);
    bar.hidden = false;
    let statusText = '';
    if(fresh && hb.owned && hb.connected && !hb.frozen){
      bar.dataset.tone = 'ok';
      statusText = 'BP 主导播在线';
    }else if(fresh && hb.frozen){
      bar.dataset.tone = 'err';
      statusText = 'BP 冲突已暂停，请到 BP 控台与裁判核对。';
    }else if(fresh && !hb.owned){
      bar.dataset.tone = 'warn';
      statusText = 'BP 控台为只读，请接管主导播。';
    }else{
      bar.dataset.tone = 'err';
      statusText = '未检测到 BP 主导播，选手暂时无法锁定角色。';
    }
    if(bar.dataset.message===statusText)return;
    bar.dataset.message=statusText;
    if(typeof document.createElement === 'function' && typeof bar.replaceChildren === 'function'){
      const span = document.createElement('span');
      span.textContent = statusText;
      const a = document.createElement('a');
      a.className = 'stu-bp-bar-link';
      a.href = link('control.html');
      a.target = 'jiuyu-bp';
      a.textContent = (fresh && hb.owned && hb.connected && !hb.frozen) ? '切到 BP 控台 ↗' : '打开 BP 控台 ↗';
      bar.replaceChildren(span, a);
    }else{
      bar.textContent = statusText;
    }
  }
  // 比分预测编辑器（文本/数字输入 350ms 防抖，避免每打一个字就发 200KB 全量包阻塞切场；勾选项/失焦/切场立刻提交）
  const predictEditor=document.getElementById('predict-editor');
  const predictState={dirty:false};
  let predictDebounceTimer=null;
  const predictPendingRows=new Map();
  function predictBuild(list){
    predictEditor.innerHTML=list.map((it,i)=>`<div class="predict-row" data-i="${i}"><label><input type="checkbox" data-f="enabled"${it.enabled?' checked':''}>显示</label><input data-f="name" type="text" maxlength="24" placeholder="名字"><input data-f="handle" type="text" maxlength="40" placeholder="抖音号"><input data-f="avatar" type="text" placeholder="头像路径或 https 地址"><input data-f="avatarfile" type="file" accept="image/png,image/jpeg,image/webp"><input data-f="score1" type="number" min="0" max="99"><b>:</b><input data-f="score2" type="number" min="0" max="99"></div>`).join('');
    (predictEditor.querySelectorAll?.('.predict-row')||[]).forEach((row,i)=>{
      row.querySelector('[data-f=name]').value=list[i].name;row.querySelector('[data-f=handle]').value=list[i].handle;
      row.querySelector('[data-f=avatar]').value=list[i].avatar.startsWith('data:')?'':list[i].avatar;
      row.querySelector('[data-f=score1]').value=list[i].score1;row.querySelector('[data-f=score2]').value=list[i].score2;
    });
  }
  function flushPredictDrafts(){
    if(predictDebounceTimer){clearTimeout(predictDebounceTimer);predictDebounceTimer=null;}
    if(!predictPendingRows.size)return true;
    const updates=new Map(predictPendingRows);
    predictPendingRows.clear();
    predictState.dirty=false;
    return window.BroadcastSession.set(s=>({predictions:s.predictions.map((x,k)=>updates.has(k)?{...x,...updates.get(k)}:x)}));
  }
  function predictCommit(row,patch,immediate=true){
    const i=Number(row.dataset.i);
    if(immediate){
      predictPendingRows.delete(i);
      if(!predictPendingRows.size&&predictDebounceTimer){clearTimeout(predictDebounceTimer);predictDebounceTimer=null;}
      predictState.dirty=predictPendingRows.size>0;
      return window.BroadcastSession.set(s=>({predictions:s.predictions.map((x,k)=>k===i?{...x,...patch}:x)}));
    }
    predictPendingRows.set(i,{...(predictPendingRows.get(i)||{}),...patch});
    predictState.dirty=true;
    if(predictDebounceTimer)clearTimeout(predictDebounceTimer);
    predictDebounceTimer=setTimeout(()=>flushPredictDrafts(),350);
    return true;
  }
  predictEditor.addEventListener('input',e=>{
    const f=e.target.dataset.f,row=e.target.closest('.predict-row');if(!f||!row||f==='avatarfile')return;
    if(f==='enabled')return predictCommit(row,{enabled:e.target.checked},true);
    if(f==='score1'||f==='score2'){const n=Math.max(0,Math.min(99,Math.trunc(Number(e.target.value)||0)));return predictCommit(row,{[f]:n},false);}
    if(f==='avatar'){const v=window.BroadcastModel.safeAvatar(e.target.value);if(e.target.value.trim()===''||v)predictCommit(row,{avatar:v},false);return;}
    predictCommit(row,{[f]:e.target.value},false);
  });
  predictEditor.addEventListener('focusout',()=>flushPredictDrafts());
  predictEditor.addEventListener('change',async e=>{
    if(e.target.dataset.f==='enabled'){predictCommit(e.target.closest('.predict-row'),{enabled:e.target.checked},true);return;}
    if(e.target.dataset.f!=='avatarfile'){flushPredictDrafts();return;}
    const file=e.target.files[0],row=e.target.closest('.predict-row');if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
    let url='';try{
      url=URL.createObjectURL(file);
      const value=await encodeImage(url,'predictions');
      if(predictCommit(row,{avatar:value},true)===false)return failed('嘉宾头像');
      msg('嘉宾头像已保存。');
    }catch(err){msg('无法加载头像：'+err.message);}finally{if(url)URL.revokeObjectURL(url);e.target.value='';}
  });
  const cutout=document.getElementById('warmup-cutout');if(cutout)cutout.onchange=()=>window.BroadcastSession.set({warmupCutout:cutout.checked});
  {
    const showVolEl=document.getElementById('show-volume');
    let showVolTimer=null;
    const commitShowVol=()=>{
      if(showVolTimer!==null){clearTimeout(showVolTimer);showVolTimer=null;}
      window.BroadcastSession.set({volume:Number(showVolEl.value)});
    };
    showVolEl.oninput=()=>{
      if(typeof setTimeout==='function'){
        if(showVolTimer!==null)clearTimeout(showVolTimer);
        showVolTimer=setTimeout(commitShowVol,120);
      }else commitShowVol();
    };
    showVolEl.onchange=commitShowVol;
  }
  document.getElementById('enable-audio').onclick=async()=>{
    try{await window.JiuyuSFX.unlock();window.dispatchEvent(new Event('jiuyu-audio-unlock'));msg('本页面音效已启用；纯净播出页也需单独启用。');}catch(e){msg('音效未能启用，请检查浏览器设置。');}
  };
  document.getElementById('try-pick').onclick=()=>window.JiuyuSFX.play('pick');
  document.getElementById('try-ban').onclick=()=>window.JiuyuSFX.play('ban');

  let lastFlowScene='ready';
  const flowScenes=new Set(['prematch','bp','versus','warmup','predict','ready']);
  (host.querySelectorAll?.('[data-float-scene]')||[]).forEach(b=>b.onclick=()=>{
    const sc=b.dataset.floatScene;
    flushPredictDrafts();
    if(sc==='follow'){
      window.BroadcastSession.set({scene:flowScenes.has(lastFlowScene)?lastFlowScene:'ready'},{force:true});
      msg('已切回跟随比赛流程画面');
      return;
    }
    window.BroadcastSession.set({scene:sc},{force:true});
    if(sc==='schedule_today'||sc==='schedule_future'){
      const fold=document.getElementById('stu-schedule-fold');
      if(fold){fold.open=true;fold.scrollIntoView?.({behavior:'smooth',block:'nearest'});}
      if(typeof switchSchedTab==='function')switchSchedTab(sc==='schedule_future'?'future':'today');
    }
  });

  const platDirty={};
  function markDraft(p,k,on){
    platDirty[p+':'+k]=on;
    const input=document.getElementById('plat-url-'+p+'-'+k);
    const button=document.getElementById('plat-clear-'+p+'-'+k);
    if(input)input.dataset.draft=String(on);
    if(button){
      button.textContent=on?'↶':'×';
      button.title=on?'撤销编辑，恢复已保存的链接（Esc）':'清除该平台的链接';
      button.setAttribute('aria-label',(on?'撤销编辑，恢复':'清除')+(p===1?'A':'B')+' 方'+platLabels[k]+'链接');
    }
  }
  function undoLink(p,k){
    if(!platDirty[p+':'+k])return false;
    // The other director tab may have updated this link since editing began.
    const current=window.BroadcastSession.get()['platformUrls'+p]?.[k]||'';
    document.getElementById('plat-url-'+p+'-'+k).value=current;
    markDraft(p,k,false);linkError(p,k,'');
    return true;
  }
  const normPlatInput=(raw,platHint)=>normalizeRoomLink(raw,platHint);
  for(const p of [1,2])for(const k of ['douyin','kuaishou','bilibili']){
    const pi=document.getElementById('plat-url-'+p+'-'+k);
    if(pi){
      pi.addEventListener?.('input',()=>{
        const saved=window.BroadcastSession.get()['platformUrls'+p]?.[k]||'';
        markDraft(p,k,pi.value!==saved);
        linkError(p,k,'');
      });
      pi.addEventListener?.('keydown',e=>{
        if(e.isComposing)return;
        if(e.key==='Enter'){e.preventDefault();saveLink(p,k,false);}
        if(e.key==='Escape'&&undoLink(p,k)){e.preventDefault();e.stopPropagation?.();}
      });
    }
  }
  const commitCasterPatch=(idx,patch)=>window.BroadcastSession.set(s=>({
    casters:(s.casters||[]).map((c,i)=>i===idx?{...c,...patch}:c)
  }));
  for(const i of [0,1,2]){
    const en=document.getElementById('caster-enabled-'+i);
    if(en)en.onchange=()=>commitCasterPatch(i,{enabled:en.checked===true});
    const nm=document.getElementById('caster-name-'+i);
    if(nm)nm.oninput=()=>commitCasterPatch(i,{name:nm.value});
    const hd=document.getElementById('caster-handle-'+i);
    if(hd)hd.oninput=()=>commitCasterPatch(i,{handle:hd.value});
    const cf=document.getElementById('caster-file-'+i);
    if(cf)cf.onchange=async()=>{
      const file=cf.files?.[0];if(!file)return;
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
      let url='';
      try{
        url=URL.createObjectURL(file);
        const value=await encodeImage(url,'casters');
        if(commitCasterPatch(i,{avatar:value,enabled:true})===false)return failed('解说头像');
        msg('解说 '+(i+1)+' 头像已保存。');
      }catch(err){msg('无法加载解说头像：'+err.message);}finally{if(url)URL.revokeObjectURL(url);cf.value='';}
    };
  }
  (host.querySelectorAll?.('[data-caster-pick]')||[]).forEach(b=>b.onclick=()=>document.getElementById('caster-file-'+b.dataset.casterPick)?.click?.());
  (host.querySelectorAll?.('[data-caster-clear]')||[]).forEach(b=>b.onclick=()=>{
    if(commitCasterPatch(Number(b.dataset.casterClear),{avatar:''})===false)return failed('解说头像');
    msg('已清除解说头像。');
  });

  const platLabels={douyin:'抖音',kuaishou:'快手',bilibili:'B站'};
  function linkError(p,plat,reason){
    const id=p+'-'+plat,input=document.getElementById('plat-url-'+id),note=document.getElementById('plat-feedback-'+id);
    input?.setAttribute('aria-invalid',String(!!reason));
    if(note){
      const draft=platDirty[p+':'+plat];
      note.hidden=!reason&&!draft;
      note.dataset.tone=reason?'error':'draft';
      note.textContent=reason||(draft?'尚未保存。回车保存，Esc 撤销。':'');
    }
    if(reason)input?.focus?.({preventScroll:false});
  }
  function saveLink(p,plat,switchSide){
    const key=p+':'+plat,input=document.getElementById('plat-url-'+p+'-'+plat);
    const val=normPlatInput(input.value,plat);
    if(!input.value.trim())return linkError(p,plat,'请先粘贴链接或房间号。要清除请点右侧 ×。');
    if(val.length>4000)return linkError(p,plat,'链接太长，请复制不带分享文案的直播间地址。原链接已保留。');
    const cls=classify(val);
    if(!val||cls==='bad'||cls==='unsupported')return linkError(p,plat,'无法识别直播间。请粘贴完整链接或纯数字房间号。');
    const cur=window.BroadcastSession.get(),source=cur['source'+p];
    const srcKind=cls==='bilibili'?'room':(cls==='media'?'media':'douyin');
    const config=window.BroadcastModel.sourceConfig({kind:srcKind,url:val,revision:Date.now()});
    if(!config.url)return linkError(p,plat,'此链接无效或过长，原画面已保留。');
    // One transaction keeps the selected side, URL and source consistent on 05.
    // 若链接与来源均未改变（例如仅点击矩阵按钮在已保存的 A/B 直播间之间切画面），只写入极小 activeSource/activePlatform 补丁，绝不重发整组链接或触发重连。
    const keepCapture=switchSide&&!isNativeDesktop&&source.kind==='webrtc'&&cur['roomUrl'+p]===val;
    const samePlatUrl=cur['platformUrls'+p]?.[plat]===val;
    const sameRoomUrl=cur['roomUrl'+p]===val;
    const sameSource=keepCapture||(source.url===val&&source.kind===config.kind);
    const patch={};
    if(!samePlatUrl)patch['platformUrls'+p]={...cur['platformUrls'+p],[plat]:val};
    if(!sameRoomUrl)patch['roomUrl'+p]=val;
    if(!sameSource)patch['source'+p]=config;
    if(switchSide&&cur.activeSource!==p)patch.activeSource=p;
    if((switchSide||cur.activeSource===p)&&cur.activePlatform!==key)patch.activePlatform=key;
    markDraft(p,plat,true);
    if(Object.keys(patch).length>0&&window.BroadcastSession.set(patch)===false){
      linkError(p,plat,'未保存，已保留输入。请查看上方同步状态。');
      return;
    }
    input.value=val;markDraft(p,plat,false);linkError(p,plat,'');quickUrl[p]=val;
    msg((switchSide?'已选择 ':'已保存 ')+(p===1?'A':'B')+' 方'+(keepCapture?'，保留原投屏。':'链接，请在 05 核对画面。'));
  }
  (host.querySelectorAll?.('[data-plat-save]')||[]).forEach(b=>b.onclick=()=>{
    const [side,plat]=b.dataset.platSave.split(':');saveLink(Number(side),plat,false);
  });
  (host.querySelectorAll?.('[data-plat-open]')||[]).forEach(b=>b.onclick=()=>{
    const [pStr,plat]=String(b.dataset.platOpen||'').split(':'),p=Number(pStr);
    const raw=document.getElementById('plat-url-'+p+'-'+plat)?.value||'';
    const cur=window.BroadcastSession.get();
    const url=normPlatInput(raw,plat)||(cur['platformUrls'+p]?.[plat]||'');
    if(!url){msg('请先在 '+(p===1?'A':'B')+'方 '+(platLabels[plat]||plat)+' 框里填好链接再打开');return;}
    quickRoom(p,url);
  });
  (host.querySelectorAll?.('[data-plat-clear]')||[]).forEach(b=>b.onclick=()=>{
    const [pStr,plat]=String(b.dataset.platClear||'').split(':'),p=Number(pStr);
    if(!undoLink(p,plat))clearLinkState(p,plat);
  });
  (host.querySelectorAll?.('[data-side-clear]')||[]).forEach(b=>b.onclick=()=>{
    clearLinkState(Number(b.dataset.sideClear),null);
  });
  (host.querySelectorAll?.('[data-plat-switch]')||[]).forEach(b=>b.onclick=()=>{
    const [side,plat]=b.dataset.platSwitch.split(':');saveLink(Number(side),plat,true);
  });
  (host.querySelectorAll?.('[data-quick-squad]')||[]).forEach(b=>b.onclick=()=>{
    const t=Number(b.dataset.quickSquad)||1,s=window.BroadcastSession.get(),p=s.activeSource===2?2:1;
    window.BroadcastSession.set({['squad'+p]:t});
    msg((p===1?'A':'B')+' 方当前队伍已设为第 '+t+' 队');
  });
  let cachedBpRaw=null,cachedBpObj={};
  function readBpStateObj(){
    try{
      const raw=localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'));
      if(!raw){cachedBpRaw=null;cachedBpObj={};return cachedBpObj;}
      if(raw===cachedBpRaw)return cachedBpObj;
      const parsed=JSON.parse(raw);
      cachedBpRaw=raw;cachedBpObj=parsed&&typeof parsed==='object'?parsed:{};
      return cachedBpObj;
    }catch(e){return {};}
  }
  function effectiveMatchScores(s,bp){
    const bTs=Number(s?.matchScoreAt)||0,bpTs=Number(bp?.scoreUpdatedAt)||0;
    if(bpTs>bTs)return [Number(bp?.scoreP1)||0,Number(bp?.scoreP2)||0];
    const touched=s?.matchScoreTouched===true||(Number(s?.matchScore1)||0)>0||(Number(s?.matchScore2)||0)>0;
    if(touched)return [Number(s?.matchScore1)||0,Number(s?.matchScore2)||0];
    return [Number(bp?.scoreP1)||0,Number(bp?.scoreP2)||0];
  }
  const matchScoreInputs=[1,2].map(p=>document.getElementById('match-score-'+p));
  const matchScoreDirty=new Set();
  matchScoreInputs.forEach((input,index)=>{
    if(input)input.oninput=()=>matchScoreDirty.add(index);
  });
  function renderMatchScoreInputs(state,bp){
    const scores=effectiveMatchScores(state,bp);
    matchScoreInputs.forEach((input,index)=>{
      if(input&&!matchScoreDirty.has(index)&&document.activeElement!==input)input.value=String(scores[index]);
    });
  }
  const applyMatchBtn=document.getElementById('apply-match-score');
  if(applyMatchBtn)applyMatchBtn.onclick=()=>{
    const draft=new Map();
    for(const index of matchScoreDirty){
      const input=matchScoreInputs[index],raw=input.value.trim(),score=Number(raw);
      if(!raw||input.validity?.badInput||!Number.isInteger(score)||score<0||score>99){
        msg((index===0?'A':'B')+' 方大比分请输入 0–99 的整数。');return;
      }
      draft.set(index,score);
    }
    let applied;
    if(window.BroadcastSession.set(state=>{
      const bp=readBpStateObj(),scores=effectiveMatchScores(state,bp);
      applied=scores.map((score,index)=>draft.has(index)?draft.get(index):score);
      const [matchScore1,matchScore2]=applied;
      const matchScoreAt=Math.max(Date.now(),(state.matchScoreAt||0)+1,(Number(bp.scoreUpdatedAt)||0)+1);
      return {matchScore1,matchScore2,matchScoreTouched:true,matchScoreAt};
    })===false){msg('大比分保存失败，草稿已保留，请重试。');return;}
    matchScoreDirty.clear();
    renderMatchScoreInputs(window.BroadcastSession.get(),readBpStateObj());
    msg('当前比分已更新为 '+applied.join(' : '));
  };
  const applyTeamScoreBtn=document.getElementById('apply-cur-team-score');
  if(applyTeamScoreBtn)applyTeamScoreBtn.onclick=()=>{
    const cur=window.BroadcastSession.get(),patch={};
    for(const p of [1,2]){
      const raw=String(document.getElementById('cur-team-score-'+p)?.value||'').trim();
      const score=raw===''?null:Number(raw);
      if(score!==null&&(!Number.isFinite(score)||score<0)){msg((p===1?'A':'B')+' 方分数请输入非负数或留空');return;}
      const sq=cur['squad'+p]||1;
      teamScoreDirty.delete('team-score-'+p+'-'+sq);
      patch['teamStats'+p]=cur['teamStats'+p].map((t,i)=>i===sq-1?{...t,score}:t);
    }
    if(window.BroadcastSession.set(patch)===false)return failed('队伍分数');
    msg('当前选手游戏内分数已应用。');
  };
  (host.querySelectorAll?.('[data-res-win]')||[]).forEach(b=>b.onclick=()=>window.BroadcastSession.set({resultWinner:Number(b.dataset.resWin)||0}));
  const parseLines=(text,cols)=>String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>l.split(/[|｜]/).map(x=>x.trim()).slice(0,cols));
  // ── 可视化「今日赛程 / 未来赛程」双 Tab 编辑器（含草稿保护，失焦绝不冲刷） ──
  let schedActiveTab='today';
  const schedDraft={today:[],future:[]};
  const schedDirty={today:false,future:false};
  const schedTextDirty={today:false,future:false};
  const schedListEl=document.getElementById('sched-visual-list');
  const stTextEl=document.getElementById('sched-today-text');
  const sfTextEl=document.getElementById('sched-future-text');
  if(stTextEl)stTextEl.addEventListener?.('input',()=>{schedTextDirty.today=true;});
  if(sfTextEl)sfTextEl.addEventListener?.('input',()=>{schedTextDirty.future=true;});
  function commitScheduleVisual(silent=false){
    const cleanList=list=>list.slice(0,8).map((m,i)=>({
      time:String(m.time||'').trim().slice(0,24),
      round:String(m.round||'').trim().slice(0,24)||('第 '+(i+1)+' 场'),
      p1:String(m.p1||'').trim().slice(0,24),
      p2:String(m.p2||'').trim().slice(0,24),
      caster:String(m.caster||'').trim().slice(0,40),
      bo:String(m.bo||'BO3').trim().slice(0,12)||'BO3',
      note:String(m.note||'').trim().slice(0,48),
      p1avatar:window.BroadcastModel.safeAvatar(m.p1avatar||''),
      p2avatar:window.BroadcastModel.safeAvatar(m.p2avatar||''),
    }));
    const payload={todayMatches:cleanList(schedDraft.today),futureMatches:cleanList(schedDraft.future)};
    if(window.BroadcastSession.set({scheduleData:payload})===false){
      msg('赛程保存失败（可能超出 200 KB 同步上限，请先压缩或清除部分头像），草稿已保留。');return false;
    }
    schedDirty.today=false;schedDirty.future=false;schedTextDirty.today=false;schedTextDirty.future=false;
    if(!silent)msg('已保存赛程（今日 '+payload.todayMatches.length+' 场 · 未来 '+payload.futureMatches.length+' 场）。');
    return true;
  }
  function switchSchedTab(tab){
    schedActiveTab=tab==='future'?'future':'today';
    const tBtn=document.getElementById('sched-tab-today'),fBtn=document.getElementById('sched-tab-future');
    if(tBtn)tBtn.classList.toggle('is-primary',schedActiveTab==='today');
    if(fBtn)fBtn.classList.toggle('is-primary',schedActiveTab==='future');
    const tip=document.getElementById('sched-editor-tip');
    if(tip)tip.innerHTML='当前正在编辑：<strong>'+(schedActiveTab==='future'?'未来赛程预告':'今日赛程')+'</strong>（最多 8 场；点选手名左侧圆框上传头像，或用右侧下拉选头像库，同名选手自动复用且不重复占同步额度）。';
    renderScheduleVisual();
  }
  function resolveSchedPreviewAvatar(name,explicit){
    if(explicit)return {src:explicit,reused:false};
    const t=String(name||'').trim();
    if(!t||t==='选手待定'||t==='TBD'||t==='待定')return {src:'',reused:false};
    const cur=window.BroadcastSession?.get?.();
    if(cur){
      const bp1=String(document.getElementById('plat-owner-1')?.textContent||'玩家一').trim();
      const bp2=String(document.getElementById('plat-owner-2')?.textContent||'玩家二').trim();
      if(t===bp1&&cur.p1avatar)return {src:cur.p1avatar,reused:true};
      if(t===bp2&&cur.p2avatar)return {src:cur.p2avatar,reused:true};
    }
    for(const m of [...schedDraft.today,...schedDraft.future]){
      if(!m)continue;
      if(String(m.p1||'').trim()===t&&m.p1avatar)return {src:m.p1avatar,reused:true};
      if(String(m.p2||'').trim()===t&&m.p2avatar)return {src:m.p2avatar,reused:true};
    }
    return {src:'',reused:false};
  }
  function buildSchedPlayerControl(m,side,pool){
    const nameKey=side===1?'p1':'p2',avKey=side===1?'p1avatar':'p2avatar';
    const cell=document.createElement('div');
    cell.className='sched-player-cell '+(side===1?'is-a':'is-b');
    const avWrap=document.createElement('button');
    avWrap.type='button';
    avWrap.className='promo-manual-av sched-av-btn';
    const refreshAv=()=>{
      const st=resolveSchedPreviewAvatar(m[nameKey],m[avKey]);
      avWrap.replaceChildren?.();
      avWrap.classList?.toggle?.('is-reused',st.reused);
      avWrap.title=st.reused?'已自动复用同名选手头像（点击上传可单独替换）':(st.src?'点击更换该选手头像':'点击上传该选手头像（PNG/JPG/WebP）');
      if(st.src){
        const img=document.createElement('img');img.src=st.src;img.alt=m[nameKey]||'';
        img.onerror=()=>{img.remove?.();const sp=document.createElement('span');sp.textContent=Array.from(m[nameKey]||(side===1?'A':'B')).slice(0,1).join('');avWrap.appendChild(sp);};
        avWrap.appendChild(img);
      }else{
        const sp=document.createElement('span');sp.textContent=Array.from(m[nameKey]||(side===1?'A':'B')).slice(0,1).join('');
        avWrap.appendChild(sp);
      }
    };
    refreshAv();
    const fileIn=document.createElement('input');
    fileIn.type='file';fileIn.accept='image/png,image/jpeg,image/webp';fileIn.hidden=true;
    avWrap.onclick=()=>fileIn.click?.();
    fileIn.onchange=async()=>{
      const file=fileIn.files?.[0];if(!file)return;
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12MB 内的 PNG/JPG/WebP 头像。');fileIn.value='';return;}
      let url='',prev=m[avKey]||'';
      try{
        url=URL.createObjectURL(file);
        const encoded=await encodeImage(url,'schedule');
        m[avKey]=encoded;
        schedDirty[schedActiveTab]=true;
        if(!commitScheduleVisual(false)){m[avKey]=prev;}
        renderScheduleVisual();
      }catch(err){msg('头像加载失败：'+(err?.message||err));}
      finally{if(url)URL.revokeObjectURL(url);fileIn.value='';}
    };
    const nmIn=document.createElement('input');
    nmIn.type='text';nmIn.dataset.sf=nameKey;nmIn.maxLength=24;nmIn.value=m[nameKey]||'';
    nmIn.placeholder=(side===1?'A方选手':'B方选手');
    nmIn.oninput=()=>{m[nameKey]=nmIn.value;schedDirty[schedActiveTab]=true;refreshAv();};
    nmIn.onchange=nmIn.oninput;
    const selAv=document.createElement('select');
    selAv.className='promo-av-pick sched-av-pick';
    selAv.title='从头像库选择或清除';
    const defOpt=document.createElement('option');defOpt.value='';defOpt.textContent=m[avKey]?'换头像':'头像库';
    selAv.appendChild(defOpt);
    if(m[avKey]){
      const clrOpt=document.createElement('option');clrOpt.value='__clear__';clrOpt.textContent='清除头像';
      selAv.appendChild(clrOpt);
    }
    pool.forEach((pItem,pi)=>{
      const opt=document.createElement('option');opt.value=String(pi);opt.textContent=pItem.name;
      selAv.appendChild(opt);
    });
    selAv.onchange=async()=>{
      const val=selAv.value;selAv.value='';
      if(!val)return;
      if(val==='__clear__'){
        const prev=m[avKey]||'';
        m[avKey]='';schedDirty[schedActiveTab]=true;
        if(!commitScheduleVisual(true)){m[avKey]=prev;}
        renderScheduleVisual();return;
      }
      const picked=pool[Number(val)];if(!picked)return;
      const prev=m[avKey]||'',prevName=m[nameKey]||'';
      try{
        const encoded=await encodeImage(picked.src,'schedule');
        m[avKey]=encoded;
        if(!String(m[nameKey]||'').trim())m[nameKey]=picked.name.slice(0,24);
        schedDirty[schedActiveTab]=true;
        if(!commitScheduleVisual(false)){m[avKey]=prev;m[nameKey]=prevName;}
        renderScheduleVisual();
      }catch(err){msg('读取头像库图片失败：'+(err?.message||err));}
    };
    cell.append(avWrap,fileIn,nmIn,selAv);
    return cell;
  }
  function renderScheduleVisual(){
    const cToday=document.getElementById('sched-tab-count-today'),cFut=document.getElementById('sched-tab-count-future');
    if(cToday)cToday.textContent=String(schedDraft.today.length);
    if(cFut)cFut.textContent=String(schedDraft.future.length);
    if(!schedListEl)return;
    const list=schedDraft[schedActiveTab];
    const addBtn=document.getElementById('sched-add-row-btn');
    if(addBtn)addBtn.disabled=list.length>=8;
    if(!list.length){
      schedListEl.innerHTML='<div class="promo-manual-empty">当前暂无场次 · 点上方「+ 添加一场」开始填写'+(schedActiveTab==='future'?'未来赛程':'今日赛程')+'。</div>';
      return;
    }
    const escAttr=v=>String(v||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
    const timePh=schedActiveTab==='future'?'日期时间（如 12月25日 20:00）':'时间（如 19:00）';
    if(typeof document.createElement==='function'&&typeof schedListEl.appendChild==='function'){
      const pool=getAvatarPoolForPromo();
      schedListEl.replaceChildren?.();
      list.forEach((m,i)=>{
        const row=document.createElement('div');row.className='sched-manual-row has-avatars';row.dataset.si=String(i);
        const meta=document.createElement('div');meta.className='sched-row-meta';
        const idxEl=document.createElement('span');idxEl.className='sched-row-idx';idxEl.textContent='#'+String(i+1).padStart(2,'0');
        const mkIn=(key,max,ph)=>{
          const inp=document.createElement('input');inp.type='text';inp.dataset.sf=key;inp.maxLength=max;inp.value=m[key]||'';inp.placeholder=ph;
          const h=()=>{schedDirty[schedActiveTab]=true;m[key]=inp.value;};
          inp.oninput=h;inp.onchange=h;return inp;
        };
        const boSel=document.createElement('select');boSel.dataset.sf='bo';
        ['BO1','BO3','BO5','BO7'].forEach(b=>{const opt=document.createElement('option');opt.value=b;opt.textContent=b;if((m.bo||'BO3')===b)opt.selected=true;boSel.appendChild(opt);});
        boSel.onchange=()=>{schedDirty[schedActiveTab]=true;m.bo=boSel.value;};
        const ops=document.createElement('div');ops.className='sched-row-ops';
        const mkOp=(lbl,ti,dis,fn)=>{const btn=document.createElement('button');btn.type='button';btn.className='stu-mini-btn';btn.textContent=lbl;btn.title=ti;btn.disabled=dis;btn.onclick=fn;return btn;};
        ops.append(
          mkOp('↑','上移',i===0,()=>{[list[i-1],list[i]]=[list[i],list[i-1]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}),
          mkOp('↓','下移',i===list.length-1,()=>{[list[i],list[i+1]]=[list[i+1],list[i]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}),
          mkOp('×','删除本场',false,()=>{list.splice(i,1);schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);})
        );
        meta.append(idxEl,mkIn('time',24,timePh),mkIn('round',24,'轮次（如 16强第1场）'),boSel,mkIn('caster',40,'解说阵容'),mkIn('note',48,'备注（选填）'),ops);
        const players=document.createElement('div');players.className='sched-row-players';
        const vs=document.createElement('b');vs.className='sched-row-vs';vs.textContent='VS';
        players.append(buildSchedPlayerControl(m,1,pool),vs,buildSchedPlayerControl(m,2,pool));
        row.append(meta,players);
        schedListEl.appendChild(row);
      });
      return;
    }
    schedListEl.innerHTML=list.map((m,i)=>`<div class="sched-manual-row" data-si="${i}">
      <span class="sched-row-idx">#${String(i+1).padStart(2,'0')}</span>
      <input type="text" data-sf="time" maxlength="24" value="${escAttr(m.time)}" placeholder="${timePh}">
      <input type="text" data-sf="round" maxlength="24" value="${escAttr(m.round)}" placeholder="轮次（如 16强第1场）">
      <input type="text" data-sf="p1" maxlength="24" value="${escAttr(m.p1)}" placeholder="A方选手">
      <b class="sched-row-vs">VS</b>
      <input type="text" data-sf="p2" maxlength="24" value="${escAttr(m.p2)}" placeholder="B方选手">
      <select data-sf="bo">${['BO1','BO3','BO5','BO7'].map(b=>`<option value="${b}"${(m.bo||'BO3')===b?' selected':''}>${b}</option>`).join('')}</select>
      <input type="text" data-sf="caster" maxlength="40" value="${escAttr(m.caster)}" placeholder="解说阵容">
      <input type="text" data-sf="note" maxlength="48" value="${escAttr(m.note)}" placeholder="备注（选填）">
      <div class="sched-row-ops">
        <button type="button" class="stu-mini-btn" data-sched-up="${i}" ${i===0?'disabled':''} title="上移">↑</button>
        <button type="button" class="stu-mini-btn" data-sched-dn="${i}" ${i===list.length-1?'disabled':''} title="下移">↓</button>
        <button type="button" class="stu-mini-btn" data-sched-del="${i}" title="删除本场">×</button>
      </div>
    </div>`).join('');
    (schedListEl.querySelectorAll?.('.sched-manual-row')||[]).forEach(row=>{
      const idx=Number(row.dataset.si);
      (row.querySelectorAll?.('[data-sf]')||[]).forEach(el=>{
        const handler=()=>{
          schedDirty[schedActiveTab]=true;
          if(schedDraft[schedActiveTab][idx])schedDraft[schedActiveTab][idx][el.dataset.sf]=el.value;
        };
        el.oninput=handler;el.onchange=handler;
      });
    });
    (schedListEl.querySelectorAll?.('[data-sched-up]')||[]).forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.schedUp),arr=schedDraft[schedActiveTab];
      if(i>0){[arr[i-1],arr[i]]=[arr[i],arr[i-1]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}
    });
    (schedListEl.querySelectorAll?.('[data-sched-dn]')||[]).forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.schedDn),arr=schedDraft[schedActiveTab];
      if(i<arr.length-1){[arr[i],arr[i+1]]=[arr[i+1],arr[i]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}
    });
    (schedListEl.querySelectorAll?.('[data-sched-del]')||[]).forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.schedDel);
      schedDraft[schedActiveTab].splice(i,1);schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);
    });
  }
  (host.querySelectorAll?.('[data-sched-tab]')||[]).forEach(b=>b.onclick=()=>switchSchedTab(b.dataset.schedTab));
  const schedAddBtn=document.getElementById('sched-add-row-btn');
  if(schedAddBtn)schedAddBtn.onclick=()=>{
    const arr=schedDraft[schedActiveTab];
    if(arr.length>=8){msg('单页赛程最多支持 8 场。');return;}
    arr.push({time:schedActiveTab==='future'?'日期时间':'19:00',round:'第 '+(arr.length+1)+' 场',p1:'',p2:'',caster:'待定',bo:'BO3',note:'',p1avatar:'',p2avatar:''});
    schedDirty[schedActiveTab]=true;renderScheduleVisual();
  };
  const schedClearBtn=document.getElementById('sched-clear-tab-btn');
  if(schedClearBtn)schedClearBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定清空当前页（'+(schedActiveTab==='future'?'未来赛程':'今日赛程')+'）全部场次？'))return;
    schedDraft[schedActiveTab]=[];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(false);
  };
  const schedSaveVisualBtn=document.getElementById('sched-save-visual-btn');
  if(schedSaveVisualBtn)schedSaveVisualBtn.onclick=()=>commitScheduleVisual(false);
  const schedSaveBtn=document.getElementById('sched-save-btn');
  if(schedSaveBtn)schedSaveBtn.onclick=()=>{
    const carryAvMap=new Map();
    const keepAv=(nm,av)=>{const t=String(nm||'').trim();if(t&&av&&!carryAvMap.has(t))carryAvMap.set(t,av);};
    [...schedDraft.today,...schedDraft.future].forEach(m=>{if(m){keepAv(m.p1,m.p1avatar);keepAv(m.p2,m.p2avatar);}});
    const mapTextRows=(raw,prev)=>{
      const seen=new Set();
      return parseLines(raw,7).map(([time,round,p1,p2,caster,bo,note],idx)=>{
        const p1n=p1||'',p2n=p2||'';
        const getAv=(nm,oldAv)=>{
          const t=String(nm||'').trim();if(!t)return '';
          if(seen.has(t))return '';
          const av=oldAv||carryAvMap.get(t)||'';
          if(av)seen.add(t);
          return av;
        };
        const old=prev[idx]||{};
        return {time:time||'',round:round||'',p1:p1n,p2:p2n,caster:caster||'',bo:bo||'BO3',note:note||'',
          p1avatar:getAv(p1n,old.p1===p1n?old.p1avatar:''),
          p2avatar:getAv(p2n,old.p2===p2n?old.p2avatar:'')};
      });
    };
    const todayMatches=mapTextRows(document.getElementById('sched-today-text')?.value,schedDraft.today);
    const futureMatches=mapTextRows(document.getElementById('sched-future-text')?.value,schedDraft.future);
    schedDraft.today=todayMatches;schedDraft.future=futureMatches;
    commitScheduleVisual(false);renderScheduleVisual();
  };
  // 手动晋级选手可视化管理（逐行增删、排序、手动编辑与选头像）
  let promoManualSlots = [];
  let promoManualDirty = false;
  function getAvatarPoolForPromo(){
    const localItems = readLocalAvatarLib().map(x => ({name: x.name, src: x.src}));
    const diskItems = folderAvatars.map(x => ({name: x.name, src: x.url}));
    return [...diskItems, ...localItems];
  }
  function commitPromoManual(silent=false){
    const stageTitle = document.getElementById('promo-title-in')?.value || '选手晋级榜';
    const slots = promoManualSlots.map(x => ({
      group: String(x.group || '').trim().slice(0, 24),
      player: String(x.player || '').trim().slice(0, 32),
      scoreText: String(x.scoreText || '').trim().slice(0, 32),
      status: String(x.status || '已晋级').trim().slice(0, 16) || '已晋级',
      avatar: window.BroadcastModel.safeAvatar(x.avatar || ''),
    })).filter(x => x.player || x.group);
    if(slots.length>8){msg('晋级榜最多展示 8 位，请先移除多余的条目。');return false;}
    promoManualDirty = true;
    if(window.BroadcastSession.set({promotionData: {stageTitle, slots}})===false)return failed('晋级榜');
    promoManualDirty = false;
    if(!silent) msg('已保存 ' + slots.length + ' 位晋级选手。');
    return true;
  }
  function renderPromoManualEditor(){
    const listEl = document.getElementById('promo-manual-list');
    if(!listEl || typeof listEl.appendChild !== 'function' || typeof document.createElement !== 'function') return;
    const add=document.getElementById('promo-add-row-btn');
    if(add){add.disabled=promoManualSlots.length>=8;add.textContent=add.disabled?'已满 8 位':'+ 添加晋级选手';}
    const pool = getAvatarPoolForPromo();
    listEl.replaceChildren?.();
    if(!promoManualSlots.length){
      const empty = document.createElement('div');
      empty.className = 'stu-avatar-lib-empty';
      empty.textContent = '暂无晋级选手：点击上方「+ 添加晋级选手」手动录入';
      listEl.appendChild(empty);
      return;
    }
    promoManualSlots.forEach((slot, idx) => {
      const row = document.createElement('div');
      row.className = 'promo-manual-row';

      const avWrap = document.createElement('div');
      avWrap.className = 'promo-manual-av';
      avWrap.title = '点击上传该选手头像';
      if(slot.avatar){
        const img = document.createElement('img'); img.src = slot.avatar; img.alt = slot.player || '';
        avWrap.appendChild(img);
      }else{
        const sp = document.createElement('span'); sp.textContent = Array.from(slot.player || String(idx + 1)).slice(0, 1).join('');
        avWrap.appendChild(sp);
      }
      const fileIn = document.createElement('input');
      fileIn.type = 'file'; fileIn.accept = 'image/png,image/jpeg,image/webp'; fileIn.hidden = true;
      avWrap.onclick = () => fileIn.click?.();
      fileIn.onchange = async () => {
        const file = fileIn.files?.[0]; if(!file) return;
        if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12*1024*1024){ msg('请选择 12MB 内的 PNG/JPG/WebP 头像。'); return; }
        let url = '';
        try{
          url = URL.createObjectURL(file);
          slot.avatar = await encodeImage(url,'promotion');
          promoManualDirty = true;
          renderPromoManualEditor();
          commitPromoManual(false);
        }catch(err){ msg('头像加载失败：' + err.message); }
        finally{ if(url) URL.revokeObjectURL(url); fileIn.value = ''; }
      };

      const inGroup = document.createElement('input');
      inGroup.type = 'text'; inGroup.placeholder = '组别(如 直邀/A组)'; inGroup.maxLength = 24; inGroup.value = slot.group || '';
      inGroup.oninput = () => { slot.group = inGroup.value; promoManualDirty = true; };

      const inPlayer = document.createElement('input');
      inPlayer.type = 'text'; inPlayer.placeholder = '选手名'; inPlayer.maxLength = 32; inPlayer.value = slot.player || '';
      inPlayer.oninput = () => { slot.player = inPlayer.value; promoManualDirty = true; };

      const inScore = document.createElement('input');
      inScore.type = 'text'; inScore.placeholder = '成绩/备注(如 3胜0负)'; inScore.maxLength = 32; inScore.value = slot.scoreText || '';
      inScore.oninput = () => { slot.scoreText = inScore.value; promoManualDirty = true; };

      const selStatus = document.createElement('select');
      ['已晋级','直邀','待定','淘汰'].forEach(st => {
        const opt = document.createElement('option'); opt.value = st; opt.textContent = st;
        if((slot.status || '已晋级') === st) opt.selected = true;
        selStatus.appendChild(opt);
      });
      selStatus.onchange = () => { slot.status = selStatus.value; promoManualDirty = true; };

      const selAv = document.createElement('select');
      selAv.className = 'promo-av-pick';
      const defOpt = document.createElement('option'); defOpt.value = ''; defOpt.textContent = slot.avatar ? '更换头像…' : '选头像库…';
      selAv.appendChild(defOpt);
      if(slot.avatar){
        const clrOpt = document.createElement('option'); clrOpt.value = '__clear__'; clrOpt.textContent = '清除头像';
        selAv.appendChild(clrOpt);
      }
      pool.forEach((pItem, pi) => {
        const opt = document.createElement('option'); opt.value = String(pi); opt.textContent = pItem.name;
        selAv.appendChild(opt);
      });
      selAv.onchange = async () => {
        const val = selAv.value; selAv.value = '';
        if(!val) return;
        if(val === '__clear__'){ slot.avatar = ''; promoManualDirty = true; renderPromoManualEditor(); commitPromoManual(true); return; }
        const picked = pool[Number(val)]; if(!picked) return;
        try{
          slot.avatar = await encodeImage(picked.src,'promotion');
          if(!slot.player) slot.player = picked.name;
          promoManualDirty = true; renderPromoManualEditor(); commitPromoManual(false);
        }catch(err){ msg('读取头像库图片失败：' + err.message); }
      };

      const tools = document.createElement('div');
      tools.className = 'promo-manual-tools';
      const upBtn = document.createElement('button'); upBtn.type = 'button'; upBtn.className = 'stu-mini-btn'; upBtn.textContent = '↑'; upBtn.disabled = idx === 0;
      upBtn.onclick = () => { if(idx > 0){ [promoManualSlots[idx-1], promoManualSlots[idx]] = [promoManualSlots[idx], promoManualSlots[idx-1]]; promoManualDirty = true; renderPromoManualEditor(); } };
      const dnBtn = document.createElement('button'); dnBtn.type = 'button'; dnBtn.className = 'stu-mini-btn'; dnBtn.textContent = '↓'; dnBtn.disabled = idx === promoManualSlots.length - 1;
      dnBtn.onclick = () => { if(idx < promoManualSlots.length - 1){ [promoManualSlots[idx+1], promoManualSlots[idx]] = [promoManualSlots[idx], promoManualSlots[idx+1]]; promoManualDirty = true; renderPromoManualEditor(); } };
      const rmBtn = document.createElement('button'); rmBtn.type = 'button'; rmBtn.className = 'stu-mini-btn'; rmBtn.textContent = '×'; rmBtn.title = '删除此行';
      rmBtn.onclick = () => { promoManualSlots.splice(idx, 1); promoManualDirty = true; renderPromoManualEditor(); };
      tools.append(upBtn, dnBtn, rmBtn);

      row.append(avWrap, fileIn, inGroup, inPlayer, inScore, selStatus, selAv, tools);
      listEl.appendChild(row);
    });
  }
  const promoAddBtn = document.getElementById('promo-add-row-btn');
  if(promoAddBtn) promoAddBtn.onclick = () => {
    if(promoManualSlots.length>=8){msg('晋级榜最多 8 位，删除一行后可以继续添加。');return;}
    promoManualSlots.push({group: '', player: '', scoreText: '', status: '已晋级', avatar: ''});
    promoManualDirty = true;
    renderPromoManualEditor();
  };
  const promoClearBtn = document.getElementById('promo-clear-all-btn');
  if(promoClearBtn) promoClearBtn.onclick = () => {
    if(typeof confirm === 'function' && !confirm('确定清空全部晋级选手名单？')) return;
    promoManualSlots = [];
    commitPromoManual(false);
    renderPromoManualEditor();
  };
  const promoSaveManualBtn = document.getElementById('promo-save-manual-btn');
  if(promoSaveManualBtn) promoSaveManualBtn.onclick = () => commitPromoManual(false);

  const promoSaveBtn=document.getElementById('promo-save-btn');
  if(promoSaveBtn)promoSaveBtn.onclick=()=>{
    const stageTitle=document.getElementById('promo-title-in')?.value||'选手晋级榜';
    const prevSlots=window.BroadcastSession.get().promotionData?.slots||[];
    const slots=parseLines(document.getElementById('promo-slots-text')?.value,4).map(([group,player,scoreText,status],idx)=>({group:group||'',player:player||'',scoreText:scoreText||'',status:status||'已晋级',avatar:prevSlots[idx]?.avatar||''}));
    if(slots.length>8){msg('晋级榜最多 8 位，本次未覆盖名单。');return;}
    if(window.BroadcastSession.set({promotionData:{stageTitle,slots}})===false)return failed('晋级名单');
    promoManualDirty=false;
    msg('选手晋级名单已保存。');
  };

  // 赛前候场大屏（P1 同款 + 16 强双败自动落位）控制
  function resetBracketProgress(b){
    b.qf=Array(8).fill('TBD');b.sf=Array(4).fill('TBD');b.final=Array(2).fill('TBD');
    b.ub2=Array(8).fill('TBD');b.ub3=Array(4).fill('TBD');b.ub4=Array(2).fill('TBD');
    b.lb1=Array(8).fill('TBD');b.lb2=Array(8).fill('TBD');b.lb3=Array(4).fill('TBD');
    b.lb4=Array(4).fill('TBD');b.lb5=Array(2).fill('TBD');b.lb6=Array(2).fill('TBD');
    b.gf=Array(2).fill('TBD');b.champion='待定冠军';
  }
  function updatePrematch(mutator){
    return window.BroadcastSession.set(cur=>{
      const pm=JSON.parse(JSON.stringify(cur.prematchData||{}));
      if(!pm.bracket)pm.bracket={};
      mutator(pm);
      return {prematchData:pm};
    });
  }
  function renderPrematchBracketEditor(pm){
    const box=document.getElementById('pm-bracket-editor');
    if(!box||typeof box.appendChild!=='function')return;
    if(box.contains?.(document.activeElement))return;
    const fmt=pm?.format==='single'?'single':'double';
    const bk=pm?.bracket||{};
    const r16=Array.isArray(bk.r16)?bk.r16:[];
    const champ=bk.champion||'待定冠军';
    const sig=JSON.stringify([fmt,bk]);
    if(box.dataset.sig===sig&&box.children?.length)return;
    box.dataset.sig=sig;
    if(typeof box.replaceChildren==='function')box.replaceChildren();else box.innerHTML='';
    const placeholderFor=key=>key==='r16'?'待定':key==='champion'?'待定冠军':'TBD';
    const isEmptyName=(val,key)=>{const t=String(val||'').trim();return !t||t==='TBD'||t==='待定'||(key==='champion'&&t==='待定冠军');};
    const saveSlot=(arrKey,idx,raw)=>{
      const fb=placeholderFor(arrKey);
      const val=String(raw||'').trim().slice(0,arrKey==='champion'?24:20)||fb;
      updatePrematch(p=>{
        if(arrKey==='champion')p.bracket.champion=val;
        else if(Array.isArray(p.bracket[arrKey]))p.bracket[arrKey][idx]=val;
      });
    };
    const addStage=(title,pairs,winners,onAdvance,tone,extraChamp)=>{
      const sec=document.createElement('div');sec.className='stu-pm-stage'+(tone?' is-'+tone:'');
      const h=document.createElement('strong');h.textContent=title;sec.appendChild(h);
      pairs.forEach(([slotA,slotB],i)=>{
        const row=document.createElement('div');row.className='stu-pm-pair';
        const mk=(slot,otherSlot)=>{
          const wrap=document.createElement('div');wrap.className='stu-pm-slot';
          const arrKey=slot.key,idx=slot.idx,curVal=String(slot.val||'').trim();
          const ph=placeholderFor(arrKey);
          const inp=document.createElement('input');
          inp.type='text';inp.maxLength=20;inp.placeholder=ph;
          inp.value=isEmptyName(curVal,arrKey)?'':curVal;
          inp.dataset.pmKey=arrKey;inp.dataset.pmIdx=String(idx);
          const winBtn=document.createElement('button');winBtn.type='button';winBtn.className='stu-mini-btn stu-pm-win-btn';
          winBtn.textContent='胜';
          const refreshWin=()=>{
            const live=inp.value.trim();
            const dis=isEmptyName(live,arrKey);
            winBtn.disabled=dis;
            winBtn.title=dis?'请先填写选手名':'将此选手标为本场胜者并自动晋级';
            if(!dis&&winners[i]===live)winBtn.classList?.add?.('is-primary');
            else winBtn.classList?.remove?.('is-primary');
          };
          refreshWin();
          inp.oninput=refreshWin;
          inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveSlot(arrKey,idx,inp.value);inp.blur?.();}};
          inp.onchange=()=>saveSlot(arrKey,idx,inp.value);
          winBtn.onclick=()=>{
            const w=inp.value.trim();
            if(isEmptyName(w,arrKey))return;
            const otherInp=row.querySelector?.(`[data-pm-key="${otherSlot.key}"][data-pm-idx="${otherSlot.idx}"]`);
            const l=otherInp?otherInp.value.trim():String(otherSlot.val||'').trim();
            onAdvance(i,w,l,slot,otherSlot);
          };
          wrap.append(inp,winBtn);
          return wrap;
        };
        const vs=document.createElement('span');vs.textContent='vs';
        row.append(mk(slotA,slotB),vs,mk(slotB,slotA));
        sec.appendChild(row);
      });
      if(extraChamp){
        const crow=document.createElement('div');crow.className='stu-pm-champ-row';
        const lbl=document.createElement('small');lbl.textContent='🏆 总冠军';
        const cinp=document.createElement('input');cinp.type='text';cinp.maxLength=24;cinp.placeholder='待定冠军';
        cinp.value=isEmptyName(champ,'champion')?'':champ;
        cinp.dataset.pmKey='champion';cinp.dataset.pmIdx='0';
        cinp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveSlot('champion',0,cinp.value);cinp.blur?.();}};
        cinp.onchange=()=>saveSlot('champion',0,cinp.value);
        crow.append(lbl,cinp);sec.appendChild(crow);
      }
      box.appendChild(sec);
    };
    const slot=(key,arr,idx)=>({key,idx,val:arr[idx]});
    if(fmt==='double'){
      const ub2=bk.ub2||[],ub3=bk.ub3||[],ub4=bk.ub4||[],lb1=bk.lb1||[],lb2=bk.lb2||[],lb3=bk.lb3||[],lb4=bk.lb4||[],lb5=bk.lb5||[],lb6=bk.lb6||[],gf=bk.gf||[];
      const setSrc=(p,s,v)=>{if(Array.isArray(p.bracket[s.key]))p.bracket[s.key][s.idx]=String(v||'').trim().slice(0,20)||placeholderFor(s.key);};
      addStage('胜者组 16强（手填·点「胜」进8强/败R1）',Array.from({length:8},(_,i)=>[slot('r16',r16,i*2),slot('r16',r16,i*2+1)]),ub2,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.ub2[i]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb1[i]=l;}),'upper');
      addStage('胜者组 8强（手填·点「胜」进半决/败R2）',Array.from({length:4},(_,i)=>[slot('ub2',ub2,i*2),slot('ub2',ub2,i*2+1)]),ub3,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.ub3[i]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb2[(3-i)*2]=l;}),'upper');
      addStage('胜者组半决（手填·点「胜」进胜决/败R4）',Array.from({length:2},(_,i)=>[slot('ub3',ub3,i*2),slot('ub3',ub3,i*2+1)]),ub4,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.ub4[i]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb4[(1-i)*2]=l;}),'upper');
      addStage('胜者组决赛 & 总决赛（可直接填冠军）',[[slot('ub4',ub4,0),slot('ub4',ub4,1)],[slot('gf',gf,0),slot('gf',gf,1)]],[gf[0],champ],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);if(i===0){p.bracket.gf[0]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb6[0]=l;}else{p.bracket.champion=w;}}),'final',true);
      addStage('败者组 R1（手填·点「胜」进败R2）',Array.from({length:4},(_,i)=>[slot('lb1',lb1,i*2),slot('lb1',lb1,i*2+1)]),[lb2[1],lb2[3],lb2[5],lb2[7]],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.lb2[i*2+1]=w;}),'lower');
      addStage('败者组 R2（手填·点「胜」进败R3）',Array.from({length:4},(_,i)=>[slot('lb2',lb2,i*2),slot('lb2',lb2,i*2+1)]),lb3,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.lb3[i]=w;}),'lower');
      addStage('败者组 R3 & R4（手填）',[[slot('lb3',lb3,0),slot('lb3',lb3,1)],[slot('lb3',lb3,2),slot('lb3',lb3,3)],[slot('lb4',lb4,0),slot('lb4',lb4,1)],[slot('lb4',lb4,2),slot('lb4',lb4,3)]],[lb4[1],lb4[3],lb5[0],lb5[1]],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);if(i<2)p.bracket.lb4[i*2+1]=w;else p.bracket.lb5[i-2]=w;}),'lower');
      addStage('败者组半决 & 败者组决赛（手填）',[[slot('lb5',lb5,0),slot('lb5',lb5,1)],[slot('lb6',lb6,0),slot('lb6',lb6,1)]],[lb6[1],gf[1]],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);if(i===0)p.bracket.lb6[1]=w;else p.bracket.gf[1]=w;}),'lower');
    }else{
      const qf=bk.qf||[],sf=bk.sf||[],fn=bk.final||[];
      const setSrc=(p,s,v)=>{if(Array.isArray(p.bracket[s.key]))p.bracket[s.key][s.idx]=String(v||'').trim().slice(0,20)||placeholderFor(s.key);};
      addStage('16 强（手填·点「胜」进 8 强）',Array.from({length:8},(_,i)=>[slot('r16',r16,i*2),slot('r16',r16,i*2+1)]),qf,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.qf[i]=w;}));
      addStage('8 强（手填·点「胜」进 4 强）',Array.from({length:4},(_,i)=>[slot('qf',qf,i*2),slot('qf',qf,i*2+1)]),sf,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.sf[i]=w;}));
      addStage('半决赛（手填·点「胜」进决赛）',Array.from({length:2},(_,i)=>[slot('sf',sf,i*2),slot('sf',sf,i*2+1)]),fn,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.final[i]=w;}));
      addStage('决赛（手填·可直接填冠军）',[[slot('final',fn,0),slot('final',fn,1)]],[champ],(_,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.champion=w;}),'final',true);
    }
  }
  const pmFmtSel=document.getElementById('pm-format-sel');
  if(pmFmtSel)pmFmtSel.onchange=()=>{
    const nextFmt=pmFmtSel.value==='single'?'single':'double';
    updatePrematch(p=>{
      p.format=nextFmt;
      if(nextFmt==='double'){
        if(!p.subtitle||p.subtitle==='鸣潮竞速赛 · 16 强正赛淘汰赛')p.subtitle='鸣潮竞速赛 · 16 强正赛双败淘汰赛';
        if(!p.screenLabel||p.screenLabel==='赛前放映 · 16 强晋级对阵图')p.screenLabel='赛前放映 · 16 强双败晋级对阵图';
      }else{
        if(!p.subtitle||p.subtitle==='鸣潮竞速赛 · 16 强正赛双败淘汰赛')p.subtitle='鸣潮竞速赛 · 16 强正赛淘汰赛';
        if(!p.screenLabel||p.screenLabel==='赛前放映 · 16 强双败晋级对阵图')p.screenLabel='赛前放映 · 16 强晋级对阵图';
      }
    });
    msg('赛前候场对阵图已切换为：'+(nextFmt==='double'?'16 强双败淘汰赛':'16 强单败淘汰赛'));
  };
  const pmMetaBtn=document.getElementById('pm-meta-save');
  if(pmMetaBtn)pmMetaBtn.onclick=()=>{
    updatePrematch(p=>{
      p.format=document.getElementById('pm-format-sel')?.value==='single'?'single':'double';
      p.title=document.getElementById('pm-title-in')?.value||'旧雨杯 S2';
      p.subtitle=document.getElementById('pm-subtitle-in')?.value||'鸣潮竞速赛 · 16 强正赛双败淘汰赛';
      p.screenLabel=document.getElementById('pm-label-in')?.value||'赛前放映 · 16 强双败晋级对阵图';
    });
    msg('赛前候场大屏设置已保存。');
  };
  const pmImportBtn=document.getElementById('pm-import-draw');
  if(pmImportBtn)pmImportBtn.onclick=async()=>{
    try{
      const candidates=[
        'jiuyu_draw16_state'+(window.SYNC_STORAGE_SCOPE||'__v3::local'),
        'jiuyu_draw16_state::'+(window.SYNC_CHANNEL||'local'),
        'jiuyu_draw16_state::local',
        'jiuyu_draw'+(window.SYNC_STORAGE_SCOPE||'__v3_local')+'_16',
        'jiuyu_draw16_state_v1'
      ];
      let d=null;
      for(const k of candidates){
        const raw=localStorage.getItem(k);
        if(raw){try{const parsed=JSON.parse(raw);if(Array.isArray(parsed?.slots)&&parsed.slots.some(x=>x&&x.name)){d=parsed;break;}}catch(_){}}
      }
      if(!d&&typeof fetch==='function'&&/^https?:$/i.test(location.protocol)){
        try{
          const ch=(window.SYNC_CHANNEL&&!String(window.SYNC_CHANNEL).includes('填入'))?String(window.SYNC_CHANNEL):'default';
          const resp=await fetch('/api/draw-state?channel='+encodeURIComponent(ch)+'&group=16',{cache:'no-store'});
          if(resp.ok){const j=await resp.json();if(Array.isArray(j?.state?.slots)&&j.state.slots.some(x=>x&&x.name))d=j.state;}
        }catch(_){}
      }
      if(!d&&window.SYNC_CHANNEL&&!String(window.SYNC_CHANNEL).includes('填入')&&window.mqtt&&typeof window.mqtt.connect==='function'){
        d=await new Promise(resolve=>{
          let settled=false,client=null,timer=null;
          const finish=val=>{
            if(settled)return;
            settled=true;
            if(timer)clearTimeout(timer);
            try{client?.end?.(true);}catch(_){}
            resolve(val||null);
          };
          timer=setTimeout(()=>finish(null),2400);
          try{
            const topic=String(window.SYNC_CHANNEL)+'/draw_16';
            client=window.mqtt.connect(window.MQTT_BROKER||'wss://broker.emqx.io:8084/mqtt',{
              clientId:'wuwa_draw_imp_'+(Math.random()*1e9|0).toString(36),
              reconnectPeriod:0,connectTimeout:2200,clean:true
            });
            client.on('connect',()=>{try{client.subscribe(topic,{qos:1});}catch(_){finish(null);}});
            client.on('message',(t,payload)=>{
              if(t!==topic)return;
              try{
                const parsed=JSON.parse(typeof payload==='string'?payload:payload.toString());
                if(parsed&&parsed._drawSyncProbe)return;
                if(Array.isArray(parsed?.slots)&&parsed.slots.some(x=>x&&x.name)){
                  try{localStorage.setItem('jiuyu_draw'+(window.SYNC_STORAGE_SCOPE||'__v3::local')+'_16',JSON.stringify(parsed));}catch(_){}
                  finish(parsed);
                }
              }catch(_){}
            });
            client.on('error',()=>finish(null));
          }catch(_){finish(null);}
        });
      }
      const slots=Array.isArray(d?.slots)?d.slots:null;
      if(!slots||!slots.some(x=>x&&x.name)){msg('本机尚未检测到 16 强抽签数据，请先在「16 强抽签」填好选手并抽签。');return;}
      const names=Array.from({length:16},(_,i)=>slots[i]?.name||'待定');
      updatePrematch(p=>{
        p.poster='';
        p.bracket.r16=names;
        resetBracketProgress(p.bracket);
      });
      msg('已从 16 强抽签导入 8 组对阵至赛前候场大屏。');
    }catch(_){msg('读取 16 强抽签数据失败，请重试。');}
  };
  const pmResetBtn=document.getElementById('pm-bracket-reset');
  if(pmResetBtn)pmResetBtn.onclick=()=>{
    updatePrematch(p=>{resetBracketProgress(p.bracket);});
    msg('已清空胜/败者组晋级进度（保留首轮 16 人名单）。');
  };
  const pmClearAllBtn=document.getElementById('pm-bracket-clear-all');
  if(pmClearAllBtn)pmClearAllBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定清空 16 强全部首轮名单与晋级进度？'))return;
    updatePrematch(p=>{p.bracket.r16=Array(16).fill('待定');resetBracketProgress(p.bracket);});
    msg('已清空 16 强全部名单，可直接逐格手动填写。');
  };
  const pmSaveAllBtn=document.getElementById('pm-bracket-save-all');
  if(pmSaveAllBtn)pmSaveAllBtn.onclick=()=>{
    const box=document.getElementById('pm-bracket-editor');
    const inputs=box?.querySelectorAll?.('input[data-pm-key]')||[];
    updatePrematch(p=>{
      inputs.forEach(inp=>{
        const key=inp.dataset.pmKey,idx=Number(inp.dataset.pmIdx)||0;
        const fb=key==='r16'?'待定':key==='champion'?'待定冠军':'TBD';
        const val=String(inp.value||'').trim().slice(0,key==='champion'?24:20)||fb;
        if(key==='champion')p.bracket.champion=val;
        else if(Array.isArray(p.bracket[key])&&idx>=0&&idx<p.bracket[key].length)p.bracket[key][idx]=val;
      });
    });
    msg('已保存并同步 16 强全部对阵名单。');
  };
  const pmR16Btn=document.getElementById('pm-r16-save');
  if(pmR16Btn)pmR16Btn.onclick=()=>{
    const lines=String(document.getElementById('pm-r16-text')?.value||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,8);
    if(!lines.length){msg('请至少填写一组对阵（格式：A方 | B方）');return;}
    const names=Array(16).fill('待定');
    lines.forEach((line,i)=>{
      const parts=line.split(/[|｜]|(?:\s+vs\s+)/i).map(x=>x.trim());
      if(parts[0])names[i*2]=parts[0];
      if(parts[1])names[i*2+1]=parts[1];
    });
    updatePrematch(p=>{p.bracket.r16=names;});
    msg('已保存 16 强首轮 8 组对阵名单。');
  };
  const pmPosterPick=document.getElementById('pm-poster-pick'),pmPosterFile=document.getElementById('pm-poster-file'),pmPosterClear=document.getElementById('pm-poster-clear');
  if(pmPosterPick&&pmPosterFile)pmPosterPick.onclick=()=>pmPosterFile.click();
  if(pmPosterClear)pmPosterClear.onclick=()=>{if(updatePrematch(p=>{p.poster='';})===false)return failed('候场海报');msg('已切回实时 16 强晋级对阵树。');};
  if(pmPosterFile)pmPosterFile.onchange=async()=>{
    const file=pmPosterFile.files?.[0];if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024){msg('请选择 16 MB 内的 JPG、PNG 或 WebP 海报图。');return;}
    let url='';
    try{
      url=URL.createObjectURL(file);
      const val=await encodeImage(url,'poster');
      if(updatePrematch(p=>{p.poster=val;})===false)return failed('候场海报');
      msg('候场海报已保存。');
    }catch(err){msg('海报加载失败：'+err.message);}finally{if(url)URL.revokeObjectURL(url);pmPosterFile.value='';}
  };

  window.BroadcastSession.subscribe((s,status)=>{
    latestSessionState=s;
    if(flowScenes.has(s.scene))lastFlowScene=s.scene;
    host.querySelectorAll('[data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scene===s.scene)));
    (host.querySelectorAll?.('[data-float-scene]')||[]).forEach(b=>{
      const target=b.dataset.floatScene;
      const active=target==='follow'?flowScenes.has(s.scene):s.scene===target;
      b.classList?.toggle?.('is-active',active);
      b.setAttribute?.('aria-pressed',String(active));
    });
    (host.querySelectorAll?.('[data-plat-switch]')||[]).forEach(b=>{
      const [pStr,plat]=String(b.dataset.platSwitch||'').split(':'),p=Number(pStr),u=s['platformUrls'+p]?.[plat]||'';
      b.classList?.toggle?.('has-url',Boolean(u));
      const active=Boolean(u&&b.dataset.platSwitch===s.activePlatform&&s.activeSource===p&&s['roomUrl'+p]===u);
      b.classList?.toggle?.('is-active',active);
      b.setAttribute('aria-pressed',String(active));
    });
    const actSq=s['squad'+(s.activeSource===2?2:1)]||1;
    const sqTag=document.getElementById('stu-squad-target');if(sqTag)sqTag.textContent='当前 '+(s.activeSource===2?'B':'A')+' 方 · 第'+actSq+'队';
    (host.querySelectorAll?.('[data-quick-squad]')||[]).forEach(b=>b.classList?.toggle?.('is-active',Number(b.dataset.quickSquad)===actSq));
    (host.querySelectorAll?.('[data-res-win]')||[]).forEach(b=>b.classList?.toggle?.('is-active',Number(b.dataset.resWin)===(s.resultWinner||0)));
    renderMatchScoreInputs(s,readBpStateObj());
    for(const i of [0,1,2]){
      const c=(s.casters||[])[i]||{};
      const en=document.getElementById('caster-enabled-'+i),nm=document.getElementById('caster-name-'+i),hd=document.getElementById('caster-handle-'+i);
      if(en&&document.activeElement!==en)en.checked=c.enabled===true;
      if(nm&&document.activeElement!==nm)nm.value=c.name||'';
      if(hd&&document.activeElement!==hd)hd.value=c.handle||'';
      const cImg=document.getElementById('caster-preview-'+i),cIni=document.getElementById('caster-init-'+i);
      if(cImg){if(c.avatar){cImg.src=c.avatar;cImg.hidden=false;}else{cImg.hidden=true;cImg.removeAttribute?.('src');}}
      if(cIni)cIni.textContent=Array.from(c.name||String(i+1)).slice(0,1).join('');
    }
    const stText=document.getElementById('sched-today-text'),sfText=document.getElementById('sched-future-text');
    const fmtSchedLine=m=>[m.time,m.round,m.p1,m.p2,m.caster,m.bo,...(m.note?[m.note]:[])].join(' | ');
    if(stText&&!schedTextDirty.today&&document.activeElement!==stText)stText.value=(s.scheduleData?.todayMatches||[]).map(fmtSchedLine).join('\n');
    if(sfText&&!schedTextDirty.future&&document.activeElement!==sfText)sfText.value=(s.scheduleData?.futureMatches||[]).map(fmtSchedLine).join('\n');
    if(schedListEl&&!(schedListEl.contains?.(document.activeElement))){
      const nextT=(s.scheduleData?.todayMatches||[]).map(m=>({...m,note:m.note||'',p1avatar:m.p1avatar||'',p2avatar:m.p2avatar||''}));
      const nextF=(s.scheduleData?.futureMatches||[]).map(m=>({...m,note:m.note||'',p1avatar:m.p1avatar||'',p2avatar:m.p2avatar||''}));
      let changed=false;
      if(!schedDirty.today){const sigT=JSON.stringify(nextT);if(schedListEl.dataset.sigT!==sigT){schedListEl.dataset.sigT=sigT;schedDraft.today=nextT;changed=true;}}
      if(!schedDirty.future){const sigF=JSON.stringify(nextF);if(schedListEl.dataset.sigF!==sigF){schedListEl.dataset.sigF=sigF;schedDraft.future=nextF;changed=true;}}
      if(changed||!schedListEl.innerHTML)renderScheduleVisual();
    }
    const ptIn=document.getElementById('promo-title-in'),psText=document.getElementById('promo-slots-text');
    if(ptIn&&document.activeElement!==ptIn)ptIn.value=s.promotionData?.stageTitle||'';
    if(psText&&document.activeElement!==psText)psText.value=(s.promotionData?.slots||[]).map(x=>[x.group,x.player,x.scoreText,x.status].join(' | ')).join('\n');
    const promoListEl=document.getElementById('promo-manual-list');
    if(promoListEl&&!promoManualDirty&&!(promoListEl.contains?.(document.activeElement))){
      const nextSlots=(s.promotionData?.slots||[]).map(x=>({group:x.group||'',player:x.player||'',scoreText:x.scoreText||'',status:x.status||'已晋级',avatar:x.avatar||''}));
      const sig=JSON.stringify(nextSlots);
      if(JSON.stringify(promoManualSlots)!==sig||!promoListEl.children?.length){
        promoManualSlots=nextSlots;
        renderPromoManualEditor();
      }
    }

    for(const p of [1,2]){
      const el=document.getElementById('avatar-path-'+p);if(!avatarDirty[p]&&document.activeElement!==el)el.value=s['p'+p+'avatar'].startsWith('data:')?'':s['p'+p+'avatar'];
      const pImg=document.getElementById('avatar-preview-'+p),pStat=document.getElementById('avatar-status-'+p);
      if(pImg){if(s['p'+p+'avatar']){pImg.src=s['p'+p+'avatar'];pImg.hidden=false;}else{pImg.hidden=true;pImg.removeAttribute?.('src');}}
      if(pStat)pStat.textContent=s['p'+p+'avatar']?'已设置头像':'未选择文件';
      for(const k of ['douyin','kuaishou','bilibili']){
        const pi=document.getElementById('plat-url-'+p+'-'+k);
        if(pi&&!platDirty[p+':'+k]&&document.activeElement!==pi)pi.value=s['platformUrls'+p]?.[k]||'';
      }
      const curScoreIn=document.getElementById('cur-team-score-'+p),sq=s['squad'+p]||1;
      if(curScoreIn&&document.activeElement!==curScoreIn){
        const scVal=s['teamStats'+p]?.[sq-1]?.score;
        curScoreIn.value=scVal===null||scVal===undefined?'':String(scVal);
      }
      const config=s['source'+p],kind=document.getElementById('source-kind-'+p),url=document.getElementById('source-url-'+p);
      if(!sourceDirty[p]){if(document.activeElement!==kind)kind.value=config.kind;if(document.activeElement!==url)url.value=config.url;}
      const qInput=document.getElementById('quick-url-'+p);
      if(qInput&&document.activeElement!==qInput){
        // 预填链接独立保存（roomUrl），与“来源类型”无关；刷新、采集上台后都还在。
        const saved=s['roomUrl'+p]||'';
        if(qInput.value!==saved){qInput.value=saved;}
        quickUrl[p]=saved||undefined;
        const stEl=document.getElementById('quick-state-'+p),cur=stEl?stEl.textContent:'';
        const isStatic=cur==='未接入'||/^已预填/.test(cur);   // 只改静态提示，不冲掉“窗口已打开/错误”等动态提示
        if(saved&&classify(saved)==='douyin'){
          quickSteps(p,false,'');
          if(isStatic)quickState(p,config.kind==='webrtc'?'已预填 · 投屏中':'已保存直播间链接','ok');
        }else if(saved&&isStatic){quickState(p,'已预填','ok');}
        else if(!saved){quickSteps(p,false,'');if(isStatic)quickState(p,'未接入','');}
      }
      const capPill=document.getElementById('stu-cap-pill-'+p);
      if(capPill){
        const hasDy=Boolean((s['platformUrls'+p]?.douyin)||(s['platformUrls'+p]?.kuaishou)||(s['roomUrl'+p]&&classify(s['roomUrl'+p])==='douyin'));
        const hasBili=Boolean(config.kind==='room'||(s['roomUrl'+p]&&classify(s['roomUrl'+p])==='bilibili'));
        if(hasDy&&config.kind==='douyin'){
          capPill.textContent='链接已设';capPill.className='stu-cap-pill live';
        }else if(isNativeDesktop&&(hasDy||hasBili)){
          capPill.textContent='原生原画';capPill.className='stu-cap-pill live';
        }else if(hasDy&&config.kind==='webrtc'&&s['roomUrl'+p]&&document.getElementById('quick-state-'+p)?.textContent?.includes('采集页')){
          capPill.textContent='采集中';capPill.className='stu-cap-pill live';
        }else if(hasDy){
          capPill.textContent='待连接';capPill.className='stu-cap-pill wait';
        }else if(hasBili){
          capPill.textContent='B站直连';capPill.className='stu-cap-pill bili';
        }else{
          capPill.textContent='未填链接';capPill.className='stu-cap-pill empty';
        }
      }
      const qSel=document.getElementById('stu-live-quality-'+p);
      if(qSel&&document.activeElement!==qSel)qSel.value=s['liveQuality'+p]||'auto';
      const vIn=document.getElementById('stu-live-vol-'+p),vPct=document.getElementById('stu-live-pct-'+p),mBtn=document.getElementById('stu-live-mute-'+p);
      const sideVol=Number.isFinite(s['liveVol'+p])?s['liveVol'+p]:0.8;
      const sideMuted=s['liveMuted'+p]===true||s.muteLiveAudio===true||sideVol<=0.001;
      const pct=Math.round(sideVol*100);
      if(vIn&&document.activeElement!==vIn)vIn.value=String(sideMuted?0:pct);
      if(vPct)vPct.textContent=(sideMuted?0:pct)+'%';
      if(mBtn)mBtn.textContent=sideMuted?'🔇':(pct<45?'🔉':'🔊');
      for(const t of [1,2,3]){
        document.getElementById('team-'+p+'-'+t).setAttribute('aria-pressed',String(t===s['squad'+p]));
        const id='team-score-'+p+'-'+t,input=document.getElementById(id);
        if(!teamScoreDirty.has(id)&&document.activeElement!==input)input.value=s['teamStats'+p][t-1].score??'';
      }
      const button=host.querySelector('[data-source="'+p+'"]');button.setAttribute('aria-pressed',String(s.activeSource===p));
    }
    if(predictEditor&&!predictPendingRows.size&&!(predictEditor.contains?.(document.activeElement))){const sig=JSON.stringify(s.predictions.map(x=>[x.enabled,x.name,x.handle,x.avatar.slice(0,40),x.score1,x.score2]));if(predictEditor.dataset.sig!==sig||!predictEditor.innerHTML){predictEditor.dataset.sig=sig;predictBuild(s.predictions);}}
    if(cutout)cutout.checked=s.warmupCutout===true;
    renderAttemptContext(s);renderMatrixTotals(s);renderMatrixHistory(s);waitingDisplay();
    document.getElementById('source-audio').checked=s.sourceAudio;
    const qa=document.getElementById('quick-audio');if(qa&&document.activeElement!==qa)qa.checked=s.sourceAudio;

    const pmData=s.prematchData||{};
    const pmFmtEl=document.getElementById('pm-format-sel');
    if(pmFmtEl&&document.activeElement!==pmFmtEl)pmFmtEl.value=pmData.format==='single'?'single':'double';
    const pmTi=document.getElementById('pm-title-in'),pmSu=document.getElementById('pm-subtitle-in'),pmLa=document.getElementById('pm-label-in');
    if(pmTi&&document.activeElement!==pmTi)pmTi.value=pmData.title||'旧雨杯 S2';
    if(pmSu&&document.activeElement!==pmSu)pmSu.value=pmData.subtitle||'鸣潮竞速赛 · 16 强正赛双败淘汰赛';
    if(pmLa&&document.activeElement!==pmLa)pmLa.value=pmData.screenLabel||'赛前放映 · 16 强双败晋级对阵图';
    const pmPs=document.getElementById('pm-poster-status');
    if(pmPs)pmPs.textContent=pmData.poster?'当前显示：自定义赛前放映海报':(pmData.format==='single'?'当前显示：实时 16 强单败对阵树':'当前显示：实时 16 强双败对阵树');
    const pmR16El=document.getElementById('pm-r16-text');
    if(pmR16El&&document.activeElement!==pmR16El){
      const arr=pmData.bracket?.r16||[];
      pmR16El.value=Array.from({length:8},(_,i)=>(arr[i*2]||'待定')+' | '+(arr[i*2+1]||'待定')).join('\n');
    }
    renderPrematchBracketEditor(pmData);
    document.getElementById('show-volume').value=s.volume;
    document.getElementById('show-sync').textContent=status+' · 当前：'+({prematch:'赛前候场大屏',bp:'BP 选角',versus:'BP结束 PK页面',warmup:'选手热身',predict:'比分预测',ready:'比赛实况',result:'本场赛果',schedule_today:'今日赛程',schedule_future:'未来赛程',promotion:'选手晋级'}[s.scene]||s.scene);
  });
  let lastSourceNamesSig='';
  function setTextIfChanged(el,val){if(el&&el.textContent!==val)el.textContent=val;}
  function updateSourceNames(force=false){try{const s=readBpStateObj(),bs=latestSessionState,sig=[cachedBpRaw||'',bs?.activeSource||'',bs?.matchScore1??'',bs?.matchScore2??'',bs?.matchScoreTouched?'1':'0',s?.scoreP1??'',s?.scoreP2??''].join('|');if(!force&&sig===lastSourceNamesSig)return;lastSourceNamesSig=sig;renderMatchScoreInputs(bs,s);for(const p of [1,2]){const name=s['p'+p+'name']||'玩家'+(p===1?'一':'二');const b=host.querySelector('[data-source="'+p+'"]');setTextIfChanged(b,(p===1?'A':'B')+' · '+name+' · '+(bs.activeSource===p?'当前直播':'切换直播'));setTextIfChanged(document.getElementById('team-player-'+p),(p===1?'A':'B')+' · '+name);setTextIfChanged(document.getElementById('score-player-'+p),(p===1?'A':'B')+' · '+name);setTextIfChanged(document.getElementById('stu-avatar-title-'+p),(p===1?'A':'B')+' 方 · '+name);setTextIfChanged(document.getElementById('avatar-preview-init-'+p),Array.from(name).slice(0,1).join(''));(host.querySelectorAll?.('[data-plat-owner="'+p+'"]')||[]).forEach(el=>{setTextIfChanged(el,(p===1?'A':'B')+' 方 · '+name);});}}catch(e){}}
  function updateNamesAndContext(){updateSourceNames();renderAttemptContext(latestSessionState);updateBpDirectorBanner();}
  window.BroadcastSession.subscribe(s=>{latestSessionState=s;updateNamesAndContext();});addEventListener('storage',updateNamesAndContext);setInterval(updateNamesAndContext,500);
})();


// broadcast.js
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


// stream-signaling.js
(function(root){
  'use strict';
  const DEFAULT_ICE_SERVERS=[
    {urls:'stun:stun.qq.com:3478'},
    {urls:'stun:stun.miwifi.com:3478'},
    {urls:'stun:stun.cloudflare.com:3478'},
    {urls:'stun:stun.l.google.com:19302'}
  ];
  const getIceServers=()=>{
    if(Array.isArray(root?.ICE_SERVERS)&&root.ICE_SERVERS.length)return root.ICE_SERVERS;
    return DEFAULT_ICE_SERVERS;
  };
  const makePeer=()=>new RTCPeerConnection({iceServers:getIceServers()});
  const sessionKey=d=>typeof d.sessionId==='string'?d.sessionId:'';
  function serial(){let pending=Promise.resolve();return task=>{const result=pending.then(task);pending=result.catch(()=>{});return result;};}
  function tuneSdpBitrate(sdp, maxBps, minBps){
    if(typeof sdp!=='string'||!sdp||!maxBps)return sdp;
    const maxK=Math.max(500,Math.round(maxBps/1000));
    const minK=Math.max(300,Math.round((minBps||Math.round(maxBps*0.45))/1000));
    const startK=Math.min(maxK,Math.max(minK,Math.round(maxK*0.7)));
    const lines=sdp.split('\r\n'),out=[];
    let inVideo=false,addedBand=false;
    for(const line of lines){
      if(line.startsWith('m=')){inVideo=line.startsWith('m=video ');addedBand=false;}
      if(inVideo&&line.startsWith('b=AS:'))continue;
      out.push(line);
      if(inVideo&&!addedBand&&line.startsWith('c=')){out.push('b=AS:'+maxK);addedBand=true;}
      else if(inVideo&&line.startsWith('a=fmtp:')&&!/x-google-max-bitrate/.test(line)){
        out[out.length-1]=line+`;x-google-min-bitrate=${minK};x-google-start-bitrate=${startK};x-google-max-bitrate=${maxK}`;
      }
    }
    return out.join('\r\n');
  }
  function createSender(options){
    const enqueue=serial(),send=options.send,createPeer=options.createPeer||makePeer;
    let stream=null,pc=null,sessionId='',epoch=0,candidates=[],videoEnc=null;
    const notify=()=>options.onState?.(pc?.connectionState||'closed',pc);
    function close(){if(pc){const old=pc;pc=null;old.onicecandidate=null;old.onconnectionstatechange=null;old.close();}candidates=[];}
    async function applyVideoParams(peer){
      const cfg=typeof options.getVideoConfig==='function'?options.getVideoConfig():videoEnc;
      if(!cfg||typeof peer.getSenders!=='function')return;
      try{
        if(typeof peer.getTransceivers==='function'&&typeof RTCRtpSender!=='undefined'&&typeof RTCRtpSender.getCapabilities==='function'){
          const caps=RTCRtpSender.getCapabilities('video')?.codecs||[];
          const preferred=[
            ...caps.filter(c=>/video\/H264/i.test(c.mimeType)),
            ...caps.filter(c=>/video\/VP9/i.test(c.mimeType)),
            ...caps.filter(c=>!/video\/(H264|VP9)/i.test(c.mimeType)),
          ];
          if(preferred.length){
            for(const tr of peer.getTransceivers()){
              if(tr.sender?.track?.kind==='video'&&typeof tr.setCodecPreferences==='function'){
                try{tr.setCodecPreferences(preferred);}catch(_){}
              }
            }
          }
        }
        const vSender=peer.getSenders().find(s=>s.track&&s.track.kind==='video');
        if(vSender&&typeof vSender.getParameters==='function'&&typeof vSender.setParameters==='function'){
          const params=vSender.getParameters()||{};
          if(!Array.isArray(params.encodings)||!params.encodings.length)params.encodings=[{}];
          params.degradationPreference='maintain-resolution';
          if(cfg.bitrate)params.encodings[0].maxBitrate=cfg.bitrate;
          if(cfg.frameRate)params.encodings[0].maxFramerate=cfg.frameRate;
          params.encodings[0].scaleResolutionDownBy=1.0;
          params.encodings[0].networkPriority='high';
          await vSender.setParameters(params);
        }
      }catch(_){}
    }
    async function offer(expectedEpoch){
      if(expectedEpoch!==epoch||!stream)return;
      close();const peer=createPeer();pc=peer;
      sessionId=Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);const id=sessionId;
      const current=()=>pc===peer&&expectedEpoch===epoch;
      try{
        stream.getTracks().forEach(track=>peer.addTrack(track,stream));
        await applyVideoParams(peer);
        if(!current())return;
        peer.onicecandidate=e=>{if(current()&&e.candidate)send({type:'ice',sessionId:id,candidate:e.candidate.toJSON()});};
        peer.onconnectionstatechange=()=>{if(current())notify();};
        const description=await peer.createOffer();if(!current())return;
        const cfg=typeof options.getVideoConfig==='function'?options.getVideoConfig():videoEnc;
        const finalDesc=cfg?.bitrate?{type:description.type,sdp:tuneSdpBitrate(description.sdp,cfg.bitrate,cfg.minBitrate)}:description;
        await peer.setLocalDescription(finalDesc);if(!current())return;
        await applyVideoParams(peer);if(!current())return;
        send({type:'offer',sessionId:id,sdp:peer.localDescription.sdp});
      }catch(err){
        if(current()){close();sessionId='';}
        throw err;
      }
    }
    return {
      start(value,encCfg){epoch++;stream=value;if(encCfg)videoEnc=encCfg;const expected=epoch;close();return enqueue(()=>offer(expected));},
      replaceVideoTrack(track){
        if(!pc||typeof pc.getSenders!=='function'||!track)return Promise.resolve(false);
        const peer=pc,vSender=peer.getSenders().find(s=>s.track?.kind==='video');
        if(!vSender||typeof vSender.replaceTrack!=='function')return Promise.resolve(false);
        return vSender.replaceTrack(track).then(async()=>{
          if(pc!==peer)return false;
          await applyVideoParams(peer);
          return pc===peer;
        }).catch(()=>false);
      },
      getPeer(){return pc;},
      receive(data){
        if(!data||typeof data!=='object')return Promise.resolve();
        const expected=epoch;
        return enqueue(async()=>{
          if(expected!==epoch||!stream)return;
          if(data.type==='receiver-ready'){await offer(expected);return;}
          if(!pc||!sessionKey(data)||sessionKey(data)!==sessionId)return;
          const peer=pc;
          if(data.type==='answer'&&typeof data.sdp==='string'){
            if(peer.signalingState!=='have-local-offer')return;
            await peer.setRemoteDescription({type:'answer',sdp:data.sdp});
            if(peer!==pc||expected!==epoch)return;
            for(const candidate of candidates){try{await peer.addIceCandidate(candidate);}catch(_){}if(peer!==pc||expected!==epoch)return;}
            candidates=[];options.onAnswer?.(peer);
          }else if(data.type==='ice'&&data.candidate){
            if(peer.remoteDescription){try{await peer.addIceCandidate(data.candidate);}catch(_){}}
            else if(candidates.length<256)candidates.push(data.candidate);
          }else if(data.type==='stop')options.onStop?.();
        });
      },
      stop(){epoch++;stream=null;const id=sessionId;close();sessionId='';if(id)send({type:'stop',sessionId:id});}
    };
  }
  function createReceiver(options){
    const enqueue=serial(),send=options.send,createPeer=options.createPeer||makePeer;
    let pc=null,sessionId='',epoch=0;
    const pending=new Map(),retired=new Set();
    function retire(id){if(id){retired.add(id);if(retired.size>32)retired.delete(retired.values().next().value);}}
    function dispose(peer){peer.onicecandidate=null;peer.ontrack=null;peer.onconnectionstatechange=null;peer.close();}
    function close(){if(pc){const old=pc;pc=null;dispose(old);}}
    function queue(id,candidate){
      if(retired.has(id))return;
      if(!pending.has(id)){if(pending.size>=8)pending.delete(pending.keys().next().value);pending.set(id,[]);}
      const list=pending.get(id);if(list.length<256)list.push(candidate);
    }
    return {
      receive(data){
        if(!data||typeof data!=='object')return Promise.resolve();
        const expected=epoch;
        return enqueue(async()=>{
          if(expected!==epoch)return;
          const id=sessionKey(data);if(!id||retired.has(id))return;
          if(data.type==='stop'){
            retire(id);pending.delete(id);
            if(pc&&id===sessionId){close();sessionId='';options.onStop?.();}
            return;
          }
          if(data.type==='ice'&&data.candidate){
            if(pc&&id===sessionId&&pc.remoteDescription){try{await pc.addIceCandidate(data.candidate);}catch(_){}}
            else queue(id,data.candidate);
            return;
          }
          if(data.type!=='offer'||typeof data.sdp!=='string')return;
          if(pc&&id&&id===sessionId)return;
          // Keep the current stream while negotiating its replacement.
          const candidate=createPeer();
          const earlyTracks=[],earlyIce=[];
          let swapped=false;
          const isStale=()=>expected!==epoch||(swapped&&pc!==candidate);
          candidate.onicecandidate=e=>{
            if(isStale()||!e.candidate)return;
            const packet={type:'ice',sessionId:id,candidate:e.candidate.toJSON()};
            if(swapped)send(packet);else earlyIce.push(packet);
          };
          candidate.ontrack=e=>{
            if(isStale())return;
            if(swapped)options.onTrack?.(e,candidate);else earlyTracks.push(e);
          };
          candidate.onconnectionstatechange=()=>{if(swapped&&pc===candidate&&expected===epoch)options.onState?.(candidate.connectionState,candidate);};
          try{
            await candidate.setRemoteDescription({type:'offer',sdp:data.sdp});
            if(isStale()){dispose(candidate);return;}
            const queuedIce=pending.get(id)||[];
            pending.delete(id);
            for(const ice of queuedIce){
              try{await candidate.addIceCandidate(ice);}catch(_){}
              if(isStale()){dispose(candidate);return;}
            }
            const answer=await candidate.createAnswer();
            if(isStale()){dispose(candidate);return;}
            await candidate.setLocalDescription(answer);
            if(isStale()){dispose(candidate);return;}
            if(sessionId!==id)retire(sessionId);
            close();
            pc=candidate;sessionId=id;swapped=true;
            options.onConnecting?.();
            if(isStale())return;
            send({type:'answer',sessionId:id,sdp:candidate.localDescription.sdp});
            for(const packet of earlyIce)if(!isStale())send(packet);
            for(const event of earlyTracks)if(!isStale())options.onTrack?.(event,candidate);
            if(!isStale()&&candidate.connectionState!=='new')options.onState?.(candidate.connectionState,candidate);
          }catch(err){
            dispose(candidate);
            if(swapped&&pc===candidate){pc=null;sessionId='';}
            throw err;
          }
        });
      },
      reset(){epoch++;retire(sessionId);close();sessionId='';pending.clear();}
    };
  }
  const api={createSender,createReceiver,getIceServers,DEFAULT_ICE_SERVERS};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.StreamSignaling=api;
})(typeof window!=='undefined'?window:globalThis);


// broadcast-receiver.js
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


// live-media.js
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


// broadcast-fit.js
(function(root){
  'use strict';
  // 画面铺满：来源接近 16:9 时直接铺满面板（不留黑边）；来源比例与面板相差太大（竖屏、超宽屏等）时，
  // 改为“完整显示”，空白处用同一画面的模糊放大图垫底，也不出现黑边，同时不裁掉画面内容。
  const TO_CONTAIN=1.18,TO_COVER=1.12;   // 两个阈值错开，避免临界比例来回跳动
  // 返回 true = 完整显示（垫模糊底）；false = 铺满（裁掉少量边缘）
  function shouldContain(vw,vh,bw,bh,wasContain){
    if(!vw||!vh||!bw||!bh)return !!wasContain;
    const ratio=(vw/vh)/(bw/bh),off=Math.max(ratio,1/ratio);
    return wasContain?off>TO_COVER:off>TO_CONTAIN;
  }
  if(typeof module==='object'&&module.exports){module.exports={shouldContain,TO_CONTAIN,TO_COVER};return;}
  root.JiuyuFeedFit={shouldContain};
  const doc=root.document;
  if(!doc||!doc.getElementById('stage'))return;
  function backdrop(screen){
    let c=screen.querySelector(':scope>canvas.feed-backdrop');
    if(!c){c=doc.createElement('canvas');c.className='feed-backdrop';c.width=64;c.height=36;c.setAttribute('aria-hidden','true');screen.insertBefore(c,screen.firstChild);}
    return c;
  }
  function clearBackdrop(screen){
    if(screen.dataset.fit)delete screen.dataset.fit;
    const c=screen.querySelector(':scope>canvas.feed-backdrop');
    if(c){try{c.getContext('2d').clearRect(0,0,c.width,c.height);}catch(_){}}
  }
  function fit(p){
    const video=doc.getElementById('feed-video-'+p);if(!video||!video.parentElement)return;
    const screen=video.parentElement,vw=video.videoWidth,vh=video.videoHeight,bw=screen.clientWidth,bh=screen.clientHeight;
    if(video.style.display==='none'||!vw||!vh){clearBackdrop(screen);return;}
    if(!bw||!bh)return;      // 面板暂时不可见时保留 fit，待切回后按真实尺寸重算
    const was=screen.dataset.fit==='contain',contain=shouldContain(vw,vh,bw,bh,was);
    if(contain){backdrop(screen);if(!was)screen.dataset.fit='contain';}
    else if(was)clearBackdrop(screen);
  }
  function paint(){
    for(const p of [1,2]){
      const video=doc.getElementById('feed-video-'+p);if(!video||!video.parentElement)continue;
      const screen=video.parentElement;if(screen.dataset.fit!=='contain'||video.readyState<2||video.style.display==='none')continue;
      const c=screen.querySelector(':scope>canvas.feed-backdrop');if(!c)continue;
      try{c.getContext('2d').drawImage(video,0,0,c.width,c.height);}catch(e){}
    }
  }
  setInterval(()=>{fit(1);fit(2);},250);
  setInterval(paint,120);
})(typeof window!=='undefined'?window:globalThis);


// broadcast-fullscreen.js
(function(){
  'use strict';
  const tools=document.getElementById('viewer-tools'),button=document.getElementById('viewer-fullscreen');
  // OBS 使用 output=1，始终保持纯净画面。
  if(!tools||new URLSearchParams(location.search).get('output')==='1')return;
  tools.hidden=false;
  const root=document.documentElement,message=document.getElementById('viewer-message');
  const active=()=>Boolean(document.fullscreenElement||document.webkitFullscreenElement);
  // 全屏时工具按钮在静止约 2.5 秒后自动隐藏，移动鼠标或按键即重新显示，避免遮挡画面。
  let idleTimer=null;
  function showTools(){
    tools.classList.remove('idle-fade');
    clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>tools.classList.add('idle-fade'),1200);
  }
  function render(){
    button.textContent=active()?'⛶ 退出全屏':'⛶ 全屏';button.setAttribute('aria-pressed',String(active()));
    message.textContent='';window.dispatchEvent(new Event('resize'));
    showTools();
  }
  ['mousemove','pointerdown','keydown','touchstart'].forEach(ev=>document.addEventListener(ev,showTools,{passive:true}));
  button.onclick=async()=>{
    message.textContent='';
    try{
      if(active()){
        const exit=document.exitFullscreen||document.webkitExitFullscreen;if(exit)await exit.call(document);
      }else{
        const enter=root.requestFullscreen||root.webkitRequestFullscreen;
        if(!enter)throw Error('当前浏览器不支持网页全屏，请使用 Chrome。');
        await enter.call(root);button.blur();
      }
      render();
    }catch(error){message.textContent=error.message||'未能进入全屏，请重试。';}
  };
  document.addEventListener('fullscreenchange',render);document.addEventListener('webkitfullscreenchange',render);
  render();
})();

