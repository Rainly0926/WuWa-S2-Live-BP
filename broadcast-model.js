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
