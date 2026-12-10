const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const arena=require('../bp-arena.js');
const html=fs.readFileSync(require.resolve('../player.html'),'utf8');
const code=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const SEQ_BAN_PICK'));
function boot(initial={}){
 const data=new Map([['player_test_state',JSON.stringify(initial)]]),els=new Map();
 const el=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){}},dataset:{}});return els.get(id);};
 const context={window:{SYNC_CHANNEL:'',BP_STATE_KEY:'player_test_state',ALL_CHARACTERS:[],getCharInfo:name=>({name,id:name,img:'images/test.jpg'})},document:{getElementById:el,querySelectorAll:()=>[]},localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},setTimeout(){},setInterval(){},Date,JSON,Math,console};
 context.window.addEventListener=()=>{};context.window.JiuyuBPRules = require('../bp-rules.js');
 context.window.getBPPortrait = query => query ? 'images/test.jpg' : '';
 vm.createContext(context);vm.runInContext(code,context);
 const run=s=>vm.runInContext(s,context),state=()=>JSON.parse(data.get('player_test_state'));
 const lock=(player,name)=>{run(`choosePlayer(${player});selectHero(${JSON.stringify(name)});confirmLock();`);return state();};
 return {run,state,lock,el};
}
test('选手确认禁用记录原步骤和选手，重复提交不增加角色或时间线',()=>{
 const b=boot(),s=b.lock(1,'今汐');
 assert.equal(s.step,1);assert.equal(s.p1bans.length,1);
 assert.deepEqual(s.bpTimeline,[{step:0,player:1,phase:'ban',char:{name:'今汐',id:'今汐',img:'images/test.jpg'}}]);
 b.run('confirmLock()');assert.deepEqual(b.state(),s);assert.equal(b.el('lock-btn').disabled,true);
});
test('选手两手选择被同次轮询合并时，出场为最后确认角色',()=>{
 const b=boot({mode:'decider_p1first'});const first=b.lock(1,'今汐'),previous=arena.actionSince(null,first).counts;
 b.lock(1,'长离');const last=b.lock(1,'吟霖');
 assert.equal(last.step,3);
 assert.equal(arena.actionSince(previous,last).action.char.name,'吟霖');assert.equal(arena.actionSince(previous,last).action.type,'pick-p1');
 assert.equal(last.bpTimeline.length,3);
 assert.deepEqual(last.bpTimeline.map(e=>[e.step,e.player,e.phase,e.char.name]),[[0,1,'pick','今汐'],[1,1,'pick','长离'],[2,1,'pick','吟霖']]);
});
test('载入旧时间线后继续确认保留历史；非法时间线恢复为可追加数组',()=>{
 const first={step:0,player:1,phase:'pick',char:{name:'今汐'}};
 for(const timeline of [[first],{old:true}]){
  const b=boot({mode:'decider_p1first',step:1,p1picks:[{name:'今汐'}],bpTimeline:timeline});const s=b.lock(1,'长离');
  assert.ok(Array.isArray(s.bpTimeline));assert.equal(s.bpTimeline.at(-1).step,1);assert.equal(s.bpTimeline.at(-1).char.name,'长离');
  if(Array.isArray(timeline)){assert.equal(s.bpTimeline.length,2);assert.deepEqual(s.bpTimeline[0],first);}
 }
});
test('选手页拒绝错误回合和完成后的确认，不添加角色或事件',()=>{
 const b=boot({mode:'decider_p1first'});b.run('choosePlayer(2);selectHero("长离");confirmLock();');assert.deepEqual(b.state(),{mode:'decider_p1first'});
 const done=boot({mode:'decider_p1first',done:true,step:18});done.run('choosePlayer(1);selectHero("今汐");confirmLock();');assert.deepEqual(done.state(),{mode:'decider_p1first',done:true,step:18});
});
test('选手页保留26步常规BP和18步决胜局（左侧先选），每边9选4禁/9选0禁规则',()=>{
 const b=boot();const counts=b.run('JSON.stringify([seqFor("ban_pick"),seqFor("decider_p1first")].map(seq=>({length:seq.length,picks:[1,2].map(p=>seq.filter(x=>x.phase==="pick"&&x.player===p).length),bans:[1,2].map(p=>seq.filter(x=>x.phase==="ban"&&x.player===p).length)})))');
 assert.deepEqual(JSON.parse(counts),[{length:26,picks:[9,9],bans:[4,4]},{length:18,picks:[9,9],bans:[0,0]}]);
});

test('选手端 setFilter 与 setGenFilter 在无全局 event 时可安全调用且不抛错',()=>{
 const b=boot();
 assert.doesNotThrow(()=>b.run("setFilter('Glacio'); setGenFilter(1); setFilter('all');"));
});

test('选手端与旧版看板在字符串角色名或无 img 对象下均解析真实头像且不产生 src=\"undefined\"',()=>{
 const b=boot({p1bans:['弗洛洛'],p2bans:[{name:'嘉贝莉娜'}],p1picks:['今汐'],p2picks:[{name:'散华'}]});
 b.run('choosePlayer(1); renderRosters();');
 for(const id of ['rst-p1-bans','rst-p2-bans','rst-p1-picks','rst-p2-picks']){
  const markup=b.el(id).innerHTML||'';
  assert.doesNotMatch(markup,/undefined/);
  assert.match(markup,/images\/test\.jpg/);
 }
 const idxHtml=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const idxCode=[...idxHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('function renderUI'));
 const idxEls=new Map(),idxEl=id=>{if(!idxEls.has(id))idxEls.set(id,{value:'',textContent:'',innerHTML:'',style:{},classList:{add(){},remove(){},toggle(){}}});return idxEls.get(id);};
 const idxData=new Map([['idx_state',JSON.stringify({p1bans:['弗洛洛'],p2bans:[{name:'嘉贝莉娜'}],p1picks:['今汐'],p2picks:[{name:'散华'}]})]]);
 const idxCtx={window:{BP_STATE_KEY:'idx_state',ALL_CHARACTERS:[],getCharInfo:name=>({name,id:name,img:'images/test.jpg'}),addEventListener(){}},document:{getElementById:idxEl,querySelectorAll:()=>[]},localStorage:{getItem:k=>idxData.get(k)||null,setItem:(k,v)=>idxData.set(k,v)},Date,JSON,Math,console};
 vm.createContext(idxCtx);vm.runInContext(idxCode,idxCtx);
 vm.runInContext("setFilter('Glacio'); setGenFilter(1); setFilter('all');",idxCtx);
 for(const id of ['p1-ban-cards','p2-ban-cards','p1-pick-cards','p2-pick-cards']){
  const markup=idxEl(id).innerHTML||'';
  assert.doesNotMatch(markup,/undefined/);
  assert.match(markup,/images\/test\.jpg/);
 }
});
