const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function inline(page){
 const h=fs.readFileSync(require.resolve('../'+page),'utf8');
 return [...h.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const SEQ_BAN_PICK'));
}
function boot(page,{pending=false,initial={},characters=[],channel='bp_test_safety',snapshot=null}={}){
 const role=page==='player.html'?'player':'control',key='test_state';
 const data=new Map([[key,JSON.stringify(initial)]]);if(pending)data.set('wuwa_bp_pending_'+role+'_'+channel,'1');if(snapshot)data.set(key+'__conflict_snapshot',JSON.stringify(snapshot));
 const els=new Map(),domEvents={},windowEvents={};
 const element=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',style:{},disabled:false,hidden:true,classList:{toggle(){},add(){},remove(){}},dataset:{},getAttribute(){return ''}});return els.get(id);};
 const events={},published=[];const client={connected:false,on(n,f){events[n]=f;return this;},subscribe(topic,options,cb){if(typeof options==='function')cb=options;client.subscriptions=topic;if(cb)cb(null);},publish(topic,body,opts,cb){published.push({topic,body,opts,cb});},end(){client.connected=false;}};
 const document={getElementById:element,querySelectorAll:()=>[],addEventListener:(n,f)=>domEvents[n]=f};
 const window={SYNC_CHANNEL:channel,BP_STATE_KEY:key,ALL_CHARACTERS:characters,getCharInfo:name=>({name,img:'images/test.jpg'}),addEventListener(n,f){windowEvents[n]=f;}};
 const intervals=[];
 const context={window,document,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)},mqtt:{connect(){return client;}},setTimeout(){},clearTimeout(){},setInterval(fn){intervals.push(fn);},Date,JSON,Math,console,confirm:()=>true};
 context.window.JiuyuBPRules = require('../bp-rules.js');
 context.window.getBPPortrait = query => query ? 'images/test.jpg' : '';
 vm.createContext(context);vm.runInContext(inline(page),context);
 return {context,data,events,windowEvents,published,client,element,channel,key,intervals,connect(){client.connected=true;events.connect();},message(topic,value){events.message(topic,Buffer.from(typeof value==='string'?value:JSON.stringify(value)));},run(s){return vm.runInContext(s,context);}};
}
function handshake(b,remote){b.connect();if(remote)b.message(b.channel,remote);const probe=b.published.find(x=>!x.opts.retain);assert.ok(probe);b.message(b.channel,probe.body);}
const timed=(overrides={})=>({step:0,p1bans:[],p2bans:[],p1picks:[],p2picks:[],mode:'ban_pick',done:false,timerStart:Date.now()-10000,timerDuration:5,...overrides});
test('导播在过期禁用阶段只随机一次，排除已使用角色并记录回合',()=>{
 const b=boot('control.html',{initial:timed(),characters:[{name:'已禁用',en:''},{name:'可禁用',en:''}]});
 const state=timed({p2bans:[{name:'已禁用'}]});handshake(b,state);
 b.run('checkBanTimeout();checkBanTimeout()');
 assert.equal(b.run('S.step'),1);assert.equal(b.run('S.p1bans[0].name'),'可禁用');assert.equal(b.run('S.bpTimeline[0].step'),0);
 assert.equal(b.published.filter(x=>x.opts.retain).length,1);
});
test('倒计时到零后选手不能手动禁用；导播也不能覆盖超时动作',()=>{
 for(const page of ['player.html','control.html']){
  const state=timed(),b=boot(page,{initial:state,characters:[{name:'今汐',en:''}]});handshake(b,state);
  if(page==='player.html')b.run('choosePlayer(1);selectHero("今汐");confirmLock()');else b.run('selectChar("今汐");confirmAction()');
  assert.equal(b.run('S.step'),0);assert.equal(b.published.filter(x=>x.opts.retain).length,0);
 }
});
test('选角阶段超时自动随机选角；无限时与同步未就绪均不自动执行',()=>{
 const pickExpired=timed({step:4});
 const pb=boot('control.html',{initial:pickExpired,characters:[{name:'今汐',en:''}]});handshake(pb,pickExpired);pb.run('checkBanTimeout()');
 assert.equal(pb.run('S.step'),5);assert.equal(pb.run('S.p2picks[0].name'),'今汐');assert.equal(pb.published.filter(x=>x.opts.retain).length,1);
 for(const state of [timed({timerDuration:0}),timed({timerStart:null})]){
  const b=boot('control.html',{initial:state,characters:[{name:'今汐',en:''}]});handshake(b,state);b.run('checkBanTimeout()');
  assert.equal(b.run('S.step'),state.step);assert.equal(b.published.filter(x=>x.opts.retain).length,0);
 }
 const state=timed(),offline=boot('control.html',{initial:state,characters:[{name:'今汐',en:''}]});offline.run('checkBanTimeout()');assert.equal(offline.run('S.step'),0);
});
test('在倒计时处理前收到选手锁定，则导播不会再自动禁用上一手',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'今汐',en:''},{name:'长离',en:''}]});handshake(b,state);
 b.message(b.channel,timed({step:1,p1bans:[{name:'今汐'}],timerStart:Date.now()}));b.run('checkBanTimeout()');
 assert.equal(b.run('S.step'),1);assert.equal(b.published.filter(x=>x.opts.retain).length,0);
});
test('时间未到、刚归零和没有合法角色时不自动提交',()=>{
 for(const state of [timed({timerStart:Date.now()}),timed({timerStart:Date.now()-5500})]){
  const b=boot('control.html',{initial:state,characters:[{name:'今汐',en:''}]});handshake(b,state);b.run('checkBanTimeout()');assert.equal(b.run('S.step'),0);
 }
 const state=timed({p2bans:[{name:'今汐'}]}),b=boot('control.html',{initial:state,characters:[{name:'今汐',en:''}]});handshake(b,state);b.run('checkBanTimeout()');assert.equal(b.run('S.step'),0);
});
test('本地模式计时轮询能执行，远端待发或冲突时不会执行',()=>{
 const state=timed(),local=boot('control.html',{initial:state,channel:'',characters:[{name:'今汐',en:''}]});
 assert.ok(local.intervals.length);local.intervals.at(-1)();assert.equal(local.run('S.step'),1);
 for(const status of ['pending','conflict']){
  const b=boot('control.html',{initial:state,characters:[{name:'今汐',en:''}]});handshake(b,state);
  if(status==='pending')b.data.set('wuwa_bp_pending_control_'+b.channel,'1');else b.run('bpConflict=true');
  b.run('checkBanTimeout()');assert.equal(b.run('S.step'),0);assert.equal(b.published.filter(x=>x.opts.retain).length,0);
 }
});
test('超时未能自动提交时显示具体原因；恢复后清除提示',()=>{
 const expired=timed(),offline=boot('control.html',{initial:expired,characters:[{name:'今汐',en:''}]});
 offline.run('checkBanTimeout()');assert.match(offline.element('ban-timeout-status').textContent,/同步/);
 handshake(offline,expired);offline.run('checkBanTimeout()');assert.equal(offline.run('S.step'),1);offline.run('checkBanTimeout()');assert.equal(offline.element('ban-timeout-status').textContent,'');
 const empty=boot('control.html',{initial:expired});handshake(empty,expired);empty.run('checkBanTimeout()');assert.match(empty.element('ban-timeout-status').textContent,/可禁用角色/);
 const grace=timed({timerStart:Date.now()-5500}),wait=boot('control.html',{initial:grace,characters:[{name:'今汐',en:''}]});handshake(wait,grace);wait.run('checkBanTimeout()');assert.match(wait.element('ban-timeout-status').textContent,/2 秒/);
});
test('导播自动禁用发布确认后，晚到的选手同一手不同角色触发冲突而非静默覆盖',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);b.run('checkBanTimeout()');
 const published=b.published.find(x=>x.opts.retain);published.cb(null);assert.equal(b.run('S.p1bans[0].name'),'自动结果');
 const late=timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});b.message(b.channel,late);
 assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpReady'),false);assert.equal(b.run('S.p1bans[0].name'),'自动结果');assert.equal(b.element('bp-recover-remote').hidden,false);
});
test('导播维持超时自动禁用裁决必须立即以 retained 报文发布到节目端并解除挂起状态',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);b.run('checkBanTimeout()');
 const pub1=b.published.find(x=>x.opts.retain);assert.ok(pub1);pub1.cb(null);
 const late=timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});b.message(b.channel,late);
 assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpReady'),false);
 b.run('bpEnforceLocal()');
 assert.equal(b.run('bpConflict'),false);assert.equal(b.run('bpReady'),true);
 assert.match(b.element('sync-status').textContent,/正在同步至节目端/,'确认前必须明确提示未同步，避免误以为已同步');
 assert.equal(b.run('bpCanEdit()'),false,'裁决尚未确认时不能继续修改 BP');
 const retained=b.published.filter(x=>x.opts.retain);
 assert.equal(retained.length,2,'必须新增 retained 发布报文将裁决同步给节目端');
 const arbitrated=JSON.parse(retained.at(-1).body);
 assert.equal(arbitrated.conflict,false);
 assert.ok(arbitrated.arbitrations&&arbitrated.arbitrations[0]);
 assert.equal(arbitrated.arbitrations[0].settledChar,'自动结果');
 assert.equal(arbitrated.arbitrations[0].mode,'local');
 retained.at(-1).cb(null);
 const pendingKey='wuwa_bp_pending_control_'+b.channel;
 assert.equal(b.data.has(pendingKey),false,'裁决发布确认后 pending 标记必须被清除');
 assert.match(b.element('sync-status').textContent,/已维持自动禁用/,'发布确认后方可提示已维持自动禁用');
});
test('导播裁决在发布失败时提示待重试，并在重连后自动重发裁决直至节目端确认',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);b.run('checkBanTimeout()');
 const pub1=b.published.find(x=>x.opts.retain);assert.ok(pub1);pub1.cb(null);
 const late=timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});b.message(b.channel,late);
 assert.equal(b.run('bpConflict'),true);
 b.run('bpEnforceLocal()');
 const pendingKey='wuwa_bp_pending_control_'+b.channel;
 assert.equal(b.data.get(pendingKey),'1');
 assert.match(b.element('sync-status').textContent,/正在同步至节目端/);

 // 1. 模拟网络发布回调失败 (error)
 const retained1=b.published.filter(x=>x.opts.retain);
 assert.equal(retained1.length,2);
 retained1.at(-1).cb(new Error('Broker publish failed'));
 assert.equal(b.data.get(pendingKey),'1','发布失败时 pending 标记必须保留');
 assert.match(b.element('sync-status').textContent,/失败|待重试/,'发布失败时必须提示待重试，不可谎报已同步');

 // 2. 模拟断线并重新连接
 b.connect();
 b.message(b.channel,late); // 远端保留的仍是旧的争议报文
 const probe=b.published.filter(x=>!x.opts.retain).at(-1);
 assert.ok(probe,'重连后必须发出 probe');
 b.message(b.channel,probe.body); // 收到探针回响

 // 3. 探针握手检测到本机有待发的权威仲裁，不应再次误触发冲突，而应自动重发
 assert.equal(b.run('bpConflict'),false,'权威仲裁待发在重连握手时不应误触发冲突');
 assert.equal(b.run('bpReady'),true);
 const retained2=b.published.filter(x=>x.opts.retain);
 assert.equal(retained2.length,3,'重连后必须自动重试发布待发的裁决报文');
 assert.match(b.element('sync-status').textContent,/重新同步裁决至节目端/);

 // 4. 重发成功确认
 retained2.at(-1).cb(null);
 assert.equal(b.data.has(pendingKey),false,'重试成功确认后 pending 标记被清除');
 assert.match(b.element('sync-status').textContent,/已维持/);
});
test('导播采纳选手锁定裁决在竞争冲突下必须以 retained 报文发布到节目端',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);b.run('checkBanTimeout()');
 const pub1=b.published.find(x=>x.opts.retain);assert.ok(pub1);pub1.cb(null);
 const late=timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});b.message(b.channel,late);
 assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpReady'),false);
 b.run('bpAdoptRemote()');
 assert.equal(b.run('bpConflict'),false);assert.equal(b.run('bpReady'),true);
 const retained=b.published.filter(x=>x.opts.retain);
 assert.equal(retained.length,2,'采纳选手锁定必须新增 retained 发布报文将裁决同步给节目端');
 const arbitrated=JSON.parse(retained.at(-1).body);
 assert.equal(arbitrated.conflict,false);
 assert.ok(arbitrated.arbitrations&&arbitrated.arbitrations[0]);
 assert.equal(arbitrated.arbitrations[0].settledChar,'选手结果');
 assert.equal(arbitrated.arbitrations[0].mode,'remote');
 retained.at(-1).cb(null);
 const pendingKey='wuwa_bp_pending_control_'+b.channel;
 assert.equal(b.data.has(pendingKey),false,'裁决发布确认后 pending 标记必须被清除');
});
test('选手手动禁用发布确认后，收到同一手不同自动禁用结果须提示冲突',()=>{
 const state=timed({timerStart:Date.now()}),b=boot('player.html',{initial:state,characters:[{name:'选手结果',en:''}]});handshake(b,state);
 b.run('choosePlayer(1);selectHero("选手结果");confirmLock()');b.published.find(x=>x.opts.retain).cb(null);
 const late=timed({step:1,p1bans:[{name:'自动结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'自动结果'},automatic:true}]});b.message(b.channel,late);
 assert.equal(b.run('bpConflict'),true);assert.equal(b.run('S.p1bans[0].name'),'选手结果');assert.equal(b.element('bp-recover-remote').hidden,false);
});
test('重连接收到冲突结果时，订阅核对结束不能静默解锁',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);b.run('checkBanTimeout()');b.published.find(x=>x.opts.retain).cb(null);
 const late=timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});
 b.connect();b.message(b.channel,late);b.message(b.channel,b.published.filter(x=>!x.opts.retain).at(-1).body);
 assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpReady'),false);assert.equal(b.run('S.p1bans[0].name'),'自动结果');
});
test('检测到冲突后，晚到的旧消息不能覆盖本机结果',()=>{
 for(const page of ['control.html','player.html']){
  const state=timed(),b=boot(page,{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);
  if(page==='control.html'){
   b.run('checkBanTimeout()');b.published.find(x=>x.opts.retain).cb(null);
   b.message(b.channel,timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]}));
  }else{
   const manual=timed({timerStart:Date.now()});b.message(b.channel,manual);b.run('choosePlayer(1);selectHero("选手结果");confirmLock()');b.published.find(x=>x.opts.retain).cb(null);
   b.message(b.channel,timed({step:1,p1bans:[{name:'自动结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'自动结果'},automatic:true}]}));
  }
  assert.equal(b.run('bpConflict'),true);const before=b.data.get(b.key);
  b.message(b.channel,state);assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpReady'),false);assert.equal(b.data.get(b.key),before);assert.equal(b.run('S.step'),1);
  b.connect();b.message(b.channel,state);b.message(b.channel,b.published.filter(x=>!x.opts.retain).at(-1).body);
  assert.equal(b.run('bpConflict'),true);assert.equal(b.run('S.step'),1);
 }
});
test('远程模式下共享存储先被节目端写入时，不得绕过冲突检测；状态草稿独立保留',()=>{
 const state=timed(),b=boot('control.html',{initial:state,characters:[{name:'自动结果',en:''}]});handshake(b,state);b.run('checkBanTimeout()');b.published.find(x=>x.opts.retain).cb(null);
 const snapshot=b.data.get(b.key),late=timed({step:1,p1bans:[{name:'选手结果'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'选手结果'}}]});
 b.data.set(b.key,JSON.stringify(late));b.windowEvents.storage({key:b.key});assert.equal(b.run('S.p1bans[0].name'),'自动结果');
 b.message(b.channel,late);assert.equal(b.run('bpConflict'),true);assert.equal(b.data.get(b.key+'__conflict_snapshot'),snapshot);
 b.data.set(b.key,JSON.stringify(state));b.windowEvents.storage({key:b.key});assert.equal(b.run('S.p1bans[0].name'),'自动结果');
});
test('远程存储先被节目端写入，收到无冲突消息时仍可更新本端状态',()=>{
 for(const page of ['control.html','player.html']){
  const state=timed(),b=boot(page,{initial:state});handshake(b,state);
  const next=timed({step:1,p1bans:[{name:'今汐'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'今汐'}}]});
  b.data.set(b.key,JSON.stringify(next));b.windowEvents.storage({key:b.key});assert.equal(b.run('S.step'),0);b.message(b.channel,next);assert.equal(b.run('S.step'),1);
 }
});
test('刷新页面后仍保留冲突草稿并等待人工选择',()=>{
 for(const page of ['control.html','player.html']){
  const draft=timed({step:1,p1bans:[{name:'草稿'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'草稿'},automatic:true}]}),remote=timed();
  const b=boot(page,{initial:remote,snapshot:draft});b.connect();b.message(b.channel,remote);b.message(b.channel,b.published.filter(x=>!x.opts.retain).at(-1).body);
  assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpReady'),false);assert.equal(b.run('S.p1bans[0].name'),'草稿');
 }
});
for(const page of ['player.html','control.html']){
 test(page+' 重连时不得先发布过期待发状态',()=>{
  const b=boot(page,{pending:true,initial:{step:1,p1bans:[{name:'旧角色'}]}});b.connect();
  assert.equal(b.published.filter(x=>x.topic===b.channel && x.opts.retain).length,0,'不得在接收远端之前覆盖 retained');
 });
 test(page+' 断线时确认操作不可修改 BP',()=>{
  const b=boot(page,{initial:{step:0}});
  if(page==='player.html')b.run('choosePlayer(1); selectHero("今汐"); confirmLock()');
  else b.run('selectChar("今汐"); confirmAction()');
  assert.equal(b.run('S.step'),0);assert.equal(JSON.parse(b.data.get(b.key)).step,0);
 });
}
for(const page of ['player.html','control.html']){
 function handshake(b,remote){b.connect();if(remote)b.message(b.channel,remote);const probe=b.published.find(x=>!x.opts.retain);assert.ok(probe,'订阅后需发出状态核对标记');b.message(b.channel,probe.body);}
 test(page+' 远端已有较新状态时，重连不发布旧待发并保留草稿',()=>{
  const old={step:1,p1bans:[{name:'旧角色'}]},remote={step:2,p1bans:[{name:'正确角色'}]};
  const b=boot(page,{pending:true,initial:old});handshake(b,remote);
  assert.equal(b.published.filter(x=>x.opts.retain).length,0);assert.equal(b.run('bpReady'),false);assert.equal(b.run('bpConflict'),true);assert.deepEqual(JSON.parse(b.data.get(b.key)),old);
  assert.equal(b.element('bp-recover-remote').hidden,false);b.run('bpAdoptRemote()');
  const accepted=JSON.parse(b.data.get(b.key));assert.equal(accepted.step,remote.step);assert.deepEqual(accepted.p1bans,remote.p1bans);
  if(page==='control.html')assert.ok(accepted._bpResolution?.id,'导播裁决必须标记当前争议');
  assert.deepEqual(JSON.parse(b.data.get(b.key+'__conflict_backup')),old);assert.equal(b.run('bpReady'),true);
 });
 test(page+' 待发状态等于远端时恢复；远端为空时暂停',()=>{
  const old={step:1,p1bans:[{name:'角色'}]};
  const same=boot(page,{pending:true,initial:old});handshake(same,old);
  assert.equal(same.run('bpReady'),true);assert.equal(same.data.has('wuwa_bp_pending_'+(page==='player.html'?'player':'control')+'_'+same.channel),false);
  const empty=boot(page,{pending:true,initial:old});handshake(empty,null);
  assert.equal(empty.run('bpReady'),false);assert.equal(empty.run('bpConflict'),true);assert.deepEqual(JSON.parse(empty.data.get(empty.key)),old);
 });
 test(page+' 无待发状态时先接收远端，再允许按回合操作',()=>{
  const b=boot(page,{initial:{step:0}});handshake(b,{step:0,p1bans:[],p2bans:[],p1picks:[],p2picks:[]});
  assert.equal(b.run('bpReady'),true);
  if(page==='player.html')b.run('choosePlayer(1);selectHero("今汐");confirmLock()');else b.run('selectChar("今汐");confirmAction()');
  assert.equal(b.run('S.step'),1);assert.equal(b.published.filter(x=>x.opts.retain).length,1);
 });
}
test('传输层已断开时不能仍显示已连接',()=>{
 for(const page of ['player.html','control.html']){
  const b=boot(page,{initial:timed()});handshake(b,timed());
  b.client.connected=false;assert.equal(b.run('bpCanEdit()'),false);
  const id=page==='player.html'?'sync-dot':'sync-status';assert.match(b.element(id).textContent,/断开|未就绪|重连/);
 }
});
