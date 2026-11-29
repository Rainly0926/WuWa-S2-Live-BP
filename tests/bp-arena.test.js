const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
let A;
try{A=require('../bp-arena.js');}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
const html=fs.readFileSync(require.resolve('../obs.html'),'utf8');
const source=html.match(/const SEQ_BAN_PICK = (\[[\s\S]*?\]);/)[1];
const pickSource=html.match(/const SEQ_PICK_ONLY = (\[[\s\S]*?\]);/)[1];
const seq=vm.runInNewContext(source),picks=vm.runInNewContext(pickSource);
test('展示模块可加载且不改变原有9选4禁序列',()=>{
 assert.ok(A,'BP arena presentation module missing');
 for(const player of [1,2]){
  assert.equal(seq.filter(s=>s.player===player&&s.phase==='pick').length,9);
  assert.equal(seq.filter(s=>s.player===player&&s.phase==='ban').length,4);
 }
});
test('首轮次轮禁用显示真实选手与轮次，撤销后摘要回到上一操作',()=>{
 assert.ok(A);const input={p1name:'左方选手',p2name:'右方选手',step:10,mode:'ban_pick'};
 const before=JSON.stringify(input),v=A.describe(input,seq);
 assert.equal(v.player,2);assert.equal(v.name,'右方选手');assert.equal(v.round,2);assert.equal(v.phase,'ban');
 assert.equal(A.describe({...input,step:9},seq).phase,'pick');
 assert.equal(A.describe({...input,step:0},seq).round,1);
 assert.equal(JSON.stringify(input),before);
});
test('三轮选角以及仅选模式的轮次沿用真实顺序',()=>{
 assert.ok(A);
 assert.equal(A.describe({step:4},seq).round,1);
 assert.equal(A.describe({step:14},seq).round,2);
 assert.equal(A.describe({step:20},seq).round,3);
 assert.equal(A.describe({step:12,mode:'pick_only'},picks).round,3);
 assert.equal(A.describe({step:25},seq).player,1);
});
test('BP完成不显示虚假的下一手，长姓名和文字保持原样',()=>{
 assert.ok(A);const name='<script>长姓名</script>';
 assert.equal(A.describe({step:0,p1name:name},seq).name,name);
 for(const state of [{step:seq.length},{step:2,done:true}]){
  const v=A.describe(state,seq);assert.equal(v.done,true);assert.equal(v.player,null);assert.equal(v.label,'双方阵容已锁定');
 }
});
test('重复轮询不重建相同的角色DOM，保持动效连续',()=>{
 let writes=0,value='';const element={get innerHTML(){return value;},set innerHTML(v){value=v;writes++;}};
 A.updateMarkup(element,'角色一');A.updateMarkup(element,'角色一');assert.equal(writes,1);
 A.updateMarkup(element,'角色二');assert.equal(writes,2);assert.equal(value,'角色二');
});
test('首次读取已有阵容不重播历史出场，只响应新确认',()=>{
 const s={p1bans:['今汐'],p2bans:[],p1picks:['吟霖'],p2picks:[]};
 const first=A.actionSince(null,s);assert.equal(first.action,null);
 const unchanged=A.actionSince(first.counts,s);assert.equal(unchanged.action,null);
 const next=A.actionSince(first.counts,{...s,p1picks:['吟霖','忌炎']});assert.deepEqual(next.action,{char:'忌炎',type:'pick-p1'});
 assert.equal(A.actionSince(next.counts,s).action,null);
});

test('轮询合并连续确认时按实际时间线展示最新角色，不固定优先A方',()=>{
 const before={p1picks:[],p2picks:['今汐'],step:1,mode:'pick_only'};
 const previous=A.actionSince(null,before).counts;
 const latest={...before,p1picks:['长离'],p2picks:['今汐','吟霖'],step:3,bpTimeline:[
  {step:0,player:2,phase:'pick',char:'今汐'},
  {step:1,player:1,phase:'pick',char:'长离'},
  {step:2,player:2,phase:'pick',char:{name:'吟霖',id:'yl'}}
 ]};
 assert.deepEqual(A.actionSince(previous,latest).action,{char:'吟霖',type:'pick-p2'});
 assert.equal(A.actionSince(A.actionSince(previous,latest).counts,latest).action,null);
});
test('禁选跨阶段合并优先新选角，忽略与当前阵容不符或越界的时间线',()=>{
 const previous={p1bans:1,p2bans:1,p1picks:0,p2picks:0};
 const state={p1bans:['今汐','忌炎'],p2bans:['长离','安可'],p1picks:[],p2picks:[{name:'吟霖',id:'yl'}],step:5,bpTimeline:[
  {step:2,player:1,phase:'ban',char:'忌炎'},
  {step:3,player:2,phase:'ban',char:'安可'},
  {step:4,player:2,phase:'pick',char:'吟霖'},
  {step:5,player:1,phase:'ban',char:'忌炎'},
  {step:4,player:1,phase:'ban',char:'不存在'}
 ]};
 assert.deepEqual(A.actionSince(previous,state).action,{char:{name:'吟霖',id:'yl'},type:'pick-p2'});
 assert.deepEqual(A.actionSince(previous,{...state,bpTimeline:null}).action,{char:'忌炎',type:'ban'});
});
test('从已确认的时间线恢复最近选中角色，而不把禁用当作选角',()=>{
 const s={step:4,p1bans:[{name:'安可'}],p1picks:[{name:'今汐'}],p2picks:[{name:'忌炎'}],bpTimeline:[{step:0,player:1,phase:'pick',char:{name:'今汐'}},{step:1,player:2,phase:'pick',char:{name:'忌炎'}},{step:2,player:1,phase:'ban',char:{name:'安可'}}]};
 assert.deepEqual(A.latestPick(s),{char:{name:'忌炎'},type:'pick-p2'});
 assert.equal(A.latestPick({step:0,p1picks:[],p2picks:[],bpTimeline:[]}),null);
 const wrong={...s,p2picks:[],bpTimeline:[...s.bpTimeline,{step:9,player:2,phase:'pick',char:{name:'伪造'}}]};
 assert.deepEqual(A.latestPick(wrong),{char:{name:'今汐'},type:'pick-p1'});
});
test('describe 省略 sequence 时使用对应赛制默认序列，第二轮禁用刷新恢复上一选中角色',()=>{
 const v=A.describe({step:10,p2name:'乙方',mode:'ban_pick'});
 assert.equal(v.done,false);assert.equal(v.phase,'ban');assert.equal(v.round,2);assert.equal(v.player,2);assert.equal(v.name,'乙方');
 const phase2BanState={step:12,mode:'ban_pick',p1bans:[{name:'散华'},{name:'白芷'},{name:'安可'}],p2bans:[{name:'维里奈'},{name:'丹瑾'},{name:'桃祈'}],p1picks:[{name:'今汐'},{name:'长离'},{name:'折枝'}],p2picks:[{name:'忌炎'},{name:'吟霖'},{name:'相里要'}],bpTimeline:[
  {step:4,player:2,phase:'pick',char:{name:'忌炎'}},{step:9,player:1,phase:'pick',char:{name:'今汐'}},
  {step:10,player:2,phase:'ban',char:{name:'桃祈'}},{step:11,player:1,phase:'ban',char:{name:'安可'}}
 ]};
 assert.deepEqual(A.latestPick(phase2BanState),{char:{name:'今汐'},type:'pick-p1'});
});
