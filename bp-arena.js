(function(root){
  'use strict';
  // Read-only presentation. The controller remains the owner of BP rules/state.
  const SEQ_BAN_PICK=[
    {phase:'ban',player:1},{phase:'ban',player:2},{phase:'ban',player:1},{phase:'ban',player:2},
    {phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:2},{phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:1},
    {phase:'ban',player:2},{phase:'ban',player:1},{phase:'ban',player:2},{phase:'ban',player:1},
    {phase:'pick',player:1},{phase:'pick',player:2},{phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:1},{phase:'pick',player:2},
    {phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:1},{phase:'pick',player:2},{phase:'pick',player:2},{phase:'pick',player:1}
  ];
  const SEQ_PICK_ONLY=[
    {phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:2},{phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:1},
    {phase:'pick',player:1},{phase:'pick',player:2},{phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:1},{phase:'pick',player:2},
    {phase:'pick',player:2},{phase:'pick',player:1},{phase:'pick',player:1},{phase:'pick',player:2},{phase:'pick',player:2},{phase:'pick',player:1}
  ];
  const SEQ_DECIDER_P1=[1,1,1,2,2,2,1,1,1,2,2,2,1,1,1,2,2,2].map(player=>({phase:'pick',player}));
  const SEQ_DECIDER_P2=[2,2,2,1,1,1,2,2,2,1,1,1,2,2,2,1,1,1].map(player=>({phase:'pick',player}));
  function defaultSequenceFor(mode){
    return mode==='decider_p1first'?SEQ_DECIDER_P1:mode==='decider_p2first'?SEQ_DECIDER_P2:mode==='pick_only'?SEQ_PICK_ONLY:SEQ_BAN_PICK;
  }
  function describe(state,sequence){
    const s=state||{},seq=Array.isArray(sequence)?sequence:defaultSequenceFor(s.mode);
    const step=Math.max(0,Number.isInteger(s.step)?s.step:0);
    if(s.done||step>=seq.length)return {done:true,player:null,phase:null,round:null,name:'',label:'双方阵容已锁定'};
    const current=seq[step],phase=current.phase,player=current.player;
    const previous=seq.slice(0,step).filter(x=>x.phase===phase).length;
    const round=Math.floor(previous/(phase==='ban'?4:6))+1;
    const name=String(s['p'+player+'name']||'玩家'+(player===1?'一':'二'));
    const phaseText=phase==='ban'?'禁用阶段':'选择阶段';
    return {done:false,player,phase,round,name,label:'第'+round+'轮 · '+name+' '+phaseText};
  }
  function render(state,sequence){
    if(!root.document)return;
    const d=root.document,view=describe(state,sequence),status=d.getElementById('arena-action');
    if(status){status.textContent=view.label;status.title=view.label;status.dataset.side=view.player||'';}
    const mode=d.getElementById('arena-mode');if(mode)mode.textContent=String(state.mode).startsWith('decider_')?'DECIDER BP':state.mode==='pick_only'?'PICK ONLY':'BAN & PICK';
    const rule=d.getElementById('arena-rule');if(rule)rule.textContent=String(state.mode).startsWith('decider_')?'9 PICKS · 3 ROUNDS':state.mode==='pick_only'?'9 PICKS':'9 PICKS · 4 BANS';
    d.body.dataset.bpMode=(String(state.mode).startsWith('decider_')?'pick_only':state.mode)||'ban_pick';
    let show={};try{show=JSON.parse(root.localStorage.getItem(root.BROADCAST_STATE_KEY||'jiuyu_broadcast_v2')||'{}');}catch(e){}
    for(const p of [1,2]){
      const name=String(state['p'+p+'name']||'玩家'+(p===1?'一':'二'));
      const fallback=d.getElementById('arena-initial-'+p),img=d.getElementById('arena-avatar-'+p);
      if(fallback)fallback.textContent=Array.from(name).slice(0,2).join('');
      if(!img)continue;
      const value=root.BroadcastModel?.safeAvatar(state['p'+p+'avatar']||show['p'+p+'avatar'])||'';
      if(img.dataset.source===value)continue;
      img.dataset.source=value;img.hidden=true;
      img.onload=()=>{img.hidden=false;};img.onerror=()=>{img.hidden=true;};
      if(value)img.src=value;else img.removeAttribute('src');
    }
  }
  function updateMarkup(element,markup){if(element._bpMarkup===markup)return false;element.innerHTML=markup;element._bpMarkup=markup;return true;}
  function latestPick(state){
    const s=state||{},timeline=Array.isArray(s.bpTimeline)?s.bpTimeline:[];
    const name=c=>typeof c==='string'?c:c?.name;
    for(let i=timeline.length-1;i>=0;i--){
      const e=timeline[i];if(!e||![1,2].includes(e.player)||e.phase!=='pick'||!Number.isInteger(e.step)||e.step<0||!Number.isInteger(s.step)||e.step>=s.step||!name(e.char))continue;
      const list=Array.isArray(s['p'+e.player+'picks'])?s['p'+e.player+'picks']:[];
      if(list.some(c=>name(c)===name(e.char)))return {char:e.char,type:'pick-p'+e.player};
    }
    return null;
  }
  function actionSince(previous,state){
    const keys=['p1bans','p2bans','p1picks','p2picks'],types=['ban','ban','pick-p1','pick-p2'];
    const counts=Object.fromEntries(keys.map(k=>[k,(state[k]||[]).length]));
    if(!previous)return {counts,action:null};
    const added=new Map();
    for(let i=0;i<keys.length;i++){const key=keys[i];if(counts[key]>(previous[key]||0)){const char=state[key][counts[key]-1];if(char)added.set(key,{char,type:types[i]});}}
    // Multiple confirmations can arrive in one poll. Use the actual ordered
    // actions, accepting only entries that match a newly appended roster tail.
    const name=char=>typeof char==='string'?char:char?.name;
    let latest=null,lastStep=-1;
    if(Array.isArray(state.bpTimeline))for(const entry of state.bpTimeline){
      if(!entry||![1,2].includes(entry.player)||!['ban','pick'].includes(entry.phase)||!Number.isInteger(entry.step)||entry.step<0||entry.step<lastStep)continue;
      if(Number.isInteger(state.step)&&entry.step>=state.step)continue;
      const action=added.get('p'+entry.player+(entry.phase==='ban'?'bans':'picks'));
      if(action&&name(action.char)&&name(action.char)===name(entry.char)){latest=action;lastStep=entry.step;}
    }
    return {counts,action:latest||added.values().next().value||null};
  }
  const api={describe,render,updateMarkup,actionSince,latestPick};if(typeof module==='object'&&module.exports)module.exports=api;else root.BPArena=api;
})(typeof window!=='undefined'?window:globalThis);
