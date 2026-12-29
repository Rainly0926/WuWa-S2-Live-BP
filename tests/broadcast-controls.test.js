const {test}=require('node:test');const assert=require('node:assert/strict');
const vm=require('node:vm');const fs=require('node:fs');const M=require('../broadcast-model.js');
function boot(overrides={}){
 const elements=new Map(),selectors=new Map(),listeners=[];let state=M.normalize({});
 const el=id=>{if(!elements.has(id))elements.set(id,{_value:'',get value(){return this._value;},set value(v){this._value=String(v);},textContent:'',dataset:{},attributes:{},validity:{badInput:false},setAttribute(k,v){this.attributes[k]=v;},classList:{toggle(){}},events:{},addEventListener(k,fn){this.events[k]=fn;}});return elements.get(id);};
 const rows=(selector,attr,values)=>{const result=values.map(v=>{const e=el(selector+v);e.dataset[attr]=v;return e;});selectors.set(selector,result);return result;};
 rows('[data-scene]','scene',['bp','versus','ready']);rows('[data-source]','source',['1','2']);rows('[data-clear]','clear',['1','2']);rows('[data-quick-go]','quickGo',['1','2']);
 selectors.get('[data-source]').forEach(e=>selectors.set('[data-source="'+e.dataset.source+'"]',[e]));
 selectors.get('[data-quick-go]').forEach(e=>selectors.set('[data-quick-go="'+e.dataset.quickGo+'"]',[e]));
 for(const p of [1,2])for(const a of ['save-source','save-score','save'])selectors.set(`[data-${a}="${p}"]`,[el(a+p)]);
 rows('[data-plat-clear]','platClear',['1:douyin','2:bilibili']);
 const host=el('broadcast-controls');host.querySelectorAll=s=>selectors.get(s)||[];host.querySelector=s=>(selectors.get(s)||[])[0];
 const session={get:()=>state,subscribe:fn=>{listeners.push(fn);fn(state,'本机同步模式');},set:patch=>{state=M.update(state,typeof patch==='function'?patch(M.normalize(state)):patch,Date.now());listeners.forEach(fn=>fn(state,'本机同步模式'));return true;},counter:(kind,action)=>session.set(M.teamCounterPatch(state,state.activeSource,state['squad'+state.activeSource],kind,action))};
 const document={getElementById:el,activeElement:null};const window={BroadcastModel:M,BroadcastSession:session,screen:{availWidth:1920,availHeight:1080}};
 vm.runInNewContext(['broadcast-capacity.js','broadcast-controls.js'].map(f=>fs.readFileSync(require.resolve('../'+f),'utf8')).join('\n'),{window,document,location:{search:'',href:'http://127.0.0.1:8765/studio.html'},URL,URLSearchParams,localStorage:{getItem:()=>null},addEventListener(){},setInterval(){},Date,JSON,Number,...overrides});
 return {el,session,host,document,window,notify:(status='保存失败：本地空间不足或存储不可用')=>listeners.forEach(fn=>fn(state,status))};
}
test('未应用的视频来源草稿不会因切屏或远端同步状态通知而被清空',()=>{
 const b=boot();b.el('source-kind-1').value='room';b.el('source-kind-1').onchange?.({target:b.el('source-kind-1')});
 b.el('source-url-1').value='https://live.bilibili.com/123';b.el('source-url-1').oninput?.({target:b.el('source-url-1')});
 b.session.set({scene:'ready'});
 assert.equal(b.el('source-kind-1').value,'room');assert.equal(b.el('source-url-1').value,'https://live.bilibili.com/123');
});
test('输入比分立即更新，无需保存按钮；场景切换保留分数',()=>{
 const b=boot();b.el('team-score-1-1').value='1234';b.el('team-score-1-1').oninput?.({target:b.el('team-score-1-1')});
 assert.equal(b.session.get().liveScore1,1234);
 b.session.set({activeSource:2});assert.equal(b.el('team-score-1-1').value,'1234');
 assert.ok(!b.host.innerHTML.includes('id="save-live-team-scores"'));
});

test('六队输入逐个生效；切队跟随分数，保留其他队比分与最新计次',()=>{
 const b=boot();
 for(const p of [1,2])for(const t of [1,2,3]){const input=b.el('team-score-'+p+'-'+t);input.value=String(p*1000+t*100);input.oninput();}
 assert.equal(b.session.get().teamStats2[2].score,2300);
 b.el('consume-restarts').onclick();assert.equal(b.session.get().teamStats1[0].restartsRemaining,4);
 b.el('team-2-3').onclick();assert.equal(b.session.get().liveScore2,2300);
 b.el('team-score-1-1').value='1350';b.el('team-score-1-1').oninput();
 assert.equal(b.session.get().teamStats1[0].score,1350);assert.equal(b.session.get().teamStats1[0].restartsRemaining,4);
 assert.equal(b.session.get().teamStats1[1].score,1200);assert.equal(b.session.get().teamStats2[2].score,2300);
});
test('零、小数与清空立即生效；负数或输入中的坏数字不覆盖已发布分数',()=>{
 const b=boot(),input=b.el('team-score-1-1');
 for(const value of ['0','12.5','']){input.value=value;input.oninput();assert.equal(b.session.get().liveScore1,value===''?null:Number(value));}
 input.value='500';input.oninput();input.value='-3';input.oninput();
 assert.equal(b.session.get().liveScore1,500);assert.equal(input.attributes['aria-invalid'],'true');
 b.session.set({scene:'versus'});assert.equal(input.value,'-3');
 input.value='';input.validity.badInput=true;input.oninput();assert.equal(b.session.get().liveScore1,500);
 input.validity.badInput=false;input.value='600';input.oninput();assert.equal(b.session.get().liveScore1,600);assert.equal(input.attributes['aria-invalid'],'false');
});
test('正在输入的字段保持光标内容，失焦后显示另一操作台的最新比分',()=>{
 const b=boot(),input=b.el('team-score-1-1');b.document.activeElement=input;
 input.value='150';input.oninput();b.session.set({liveScore1:300});assert.equal(input.value,'150');
 input.onblur();assert.equal(input.value,'300');
});
test('保存失败明确提示，保留输入以便重试，不显示已更新',()=>{
 const b=boot(),input=b.el('team-score-1-1');const save=b.session.set;b.session.set=()=>false;
 input.value='750';input.oninput();assert.equal(input.value,'750');assert.equal(b.session.get().liveScore1,null);
 assert.match(b.el('team-scores-feedback').textContent,/保存失败/);
 b.session.set=save;input.oninput();assert.equal(b.session.get().liveScore1,750);
});
test('当前计次跟随来源与各自队伍，重置不改其他队、不清比分',()=>{
 const b=boot();b.el('team-1-2').onclick();b.el('consume-restarts').onclick();
 assert.equal(b.session.get().teamStats1[1].restartsRemaining,4);assert.equal(b.session.get().teamStats1[0].restartsRemaining,5);
 b.session.set({activeSource:2});b.el('consume-scoreAttempts').onclick();b.el('consume-scoreAttempts').onclick();b.el('consume-scoreAttempts').onclick();
 assert.equal(b.session.get().teamStats2[0].scoreAttemptsRemaining,0);assert.equal(b.el('consume-scoreAttempts').disabled,true);
 b.el('reset-scoreAttempts').onclick();assert.equal(b.session.get().teamStats2[0].scoreAttemptsRemaining,2);assert.equal(b.session.get().teamStats1[1].restartsRemaining,4);
});
test('候场时长草稿不因其他状态更新丢失，应用后可开始暂停重置',()=>{
 const b=boot(),input=b.el('waiting-duration');input.value='90';input.oninput?.();
 b.session.set({activeSource:2});assert.equal(input.value,'90');
 b.el('waiting-apply').onclick();assert.equal(b.session.get().waitingClock.duration,90);
 b.el('waiting-start').onclick();assert.ok(b.session.get().waitingClock.startedAt>0);
 b.el('waiting-pause').onclick();assert.equal(b.session.get().waitingClock.startedAt,null);
 b.el('waiting-reset').onclick();assert.equal(b.session.get().waitingClock.remaining,90);
});

function failSavesWithNotification(b){const save=b.session.set;b.session.set=()=>{b.notify();return false;};return ()=>b.session.set=save;}
function sourceDraft(b,kind,url){b.el('source-kind-1').value=kind;b.el('source-kind-1').onchange();b.el('source-url-1').value=url;b.el('source-url-1').oninput();}
function applySource(b){const button=b.el('save-source1');return button.onclick({currentTarget:button});}
test('来源保存失败时不误报成功，失败通知和其他操作保留草稿，恢复后可重试',async()=>{
 const b=boot(),restore=failSavesWithNotification(b);sourceDraft(b,'media','tests/bp-preview-source.mp4');
 await applySource(b);
 assert.match(b.el('source-feedback-1').textContent,/保存失败/);
 assert.equal(b.session.get().source1.kind,'webrtc');assert.equal(b.el('source-kind-1').value,'media');assert.equal(b.el('source-url-1').value,'tests/bp-preview-source.mp4');
 b.notify();assert.equal(b.el('source-url-1').value,'tests/bp-preview-source.mp4');assert.equal(b.el('save-source1').disabled,false);
 restore();await applySource(b);assert.equal(b.session.get().source1.url,'tests/bp-preview-source.mp4');assert.match(b.el('source-feedback-1').textContent,/已应用/);
});
test('解析直播间期间的新来源草稿保留，只有点击时的来源被提交',async()=>{
 let resolve;const b=boot({fetch:()=>new Promise(r=>resolve=r)});sourceDraft(b,'room','https://live.bilibili.com/123');
 const pending=applySource(b);sourceDraft(b,'media','next.mp4');resolve({status:200,ok:true,json:async()=>({title:'测试直播间'})});await pending;
 assert.equal(b.session.get().source1.url,'https://live.bilibili.com/123');assert.equal(b.el('source-kind-1').value,'media');assert.equal(b.el('source-url-1').value,'next.mp4');
 b.session.set({scene:'versus'});assert.equal(b.el('source-url-1').value,'next.mp4');
});
test('头像路径保存失败不误报成功且保留草稿，可在存储恢复后重试',()=>{
 const b=boot(),restore=failSavesWithNotification(b),input=b.el('avatar-path-1');input.value='./aw.jpg';input.oninput?.();b.el('save1').onclick();
 assert.match(b.el('show-message').textContent,/保存失败/);assert.equal(b.session.get().p1avatar,'');assert.equal(input.value,'./aw.jpg');
 b.notify();assert.equal(input.value,'./aw.jpg');restore();b.el('save1').onclick();assert.equal(b.session.get().p1avatar,'./aw.jpg');assert.match(b.el('show-message').textContent,/已保存/);
});
test('上传头像保存失败保留压缩草稿，保存按钮可重试且成功后可清除',async()=>{
 const data='data:image/jpeg;base64,YWJj',revoked=[];
 class ImageMock{constructor(){this.width=640;this.height=480;}async decode(){}}
 class URLMock extends URL{static createObjectURL(){return 'blob:test-avatar';}static revokeObjectURL(url){revoked.push(url);}}
 const b=boot({Image:ImageMock,URL:URLMock});b.document.createElement=()=>({getContext:()=>({drawImage(){}}),toDataURL:()=>data});
 const restore=failSavesWithNotification(b),fileInput=b.el('avatar-file-1');fileInput.files=[{type:'image/png',size:1024}];await fileInput.onchange();
 assert.match(b.el('show-message').textContent,/保存失败/);assert.equal(b.session.get().p1avatar,'');assert.deepEqual(revoked,['blob:test-avatar']);
 restore();b.el('save1').onclick();assert.equal(b.session.get().p1avatar,data);assert.match(b.el('show-message').textContent,/已保存/);
 b.host.querySelectorAll('[data-clear]')[0].onclick();assert.equal(b.session.get().p1avatar,'');assert.equal(b.el('avatar-path-1').value,'');
});
test('候场时长修正后应用成功会替换先前的输入错误',()=>{
 const b=boot(),input=b.el('waiting-duration');input.value='';input.oninput();b.el('waiting-apply').onclick();
 assert.match(b.el('show-message').textContent,/请输入/);
 input.value='15';input.oninput();b.el('waiting-apply').onclick();
 assert.equal(b.session.get().waitingClock.duration,15);assert.equal(input.value,'15');
 assert.match(b.el('show-message').textContent,/已应用/);assert.doesNotMatch(b.el('show-message').textContent,/请输入/);
});
test('候场时长保存失败通知不清空草稿，重试成功后恢复正常同步',()=>{
 const b=boot(),input=b.el('waiting-duration'),restore=failSavesWithNotification(b);
 input.value='45';input.oninput();b.el('waiting-apply').onclick();
 assert.equal(b.session.get().waitingClock.duration,300);assert.equal(input.value,'45');
 assert.match(b.el('show-message').textContent,/保存失败/);b.notify();assert.equal(input.value,'45');
 restore();b.el('waiting-apply').onclick();assert.equal(b.session.get().waitingClock.duration,45);assert.match(b.el('show-message').textContent,/已应用/);
 b.session.set({waitingClock:M.waitingClock({duration:120})});assert.equal(input.value,'120');
});
test('清除头像保存失败后，按提示点击保存按钮仍重试清除而不是恢复旧头像',()=>{
 const b=boot();b.session.set({p1avatar:'./aw.jpg'});const restore=failSavesWithNotification(b);
 b.host.querySelectorAll('[data-clear]')[0].onclick();
 assert.equal(b.session.get().p1avatar,'./aw.jpg');assert.match(b.el('show-message').textContent,/保存失败/);
 restore();b.el('save1').onclick();assert.equal(b.session.get().p1avatar,'');assert.equal(b.el('avatar-path-1').value,'');
});
test('解析完成却保存失败时保留解析期间的新草稿，重试应用新地址',async()=>{
 let resolve;const b=boot({fetch:()=>new Promise(r=>resolve=r)}),restore=failSavesWithNotification(b);
 sourceDraft(b,'room','https://live.bilibili.com/123');const pending=applySource(b);sourceDraft(b,'media','next.mp4');
 resolve({status:200,ok:true,json:async()=>({title:'测试直播间'})});await pending;
 assert.equal(b.session.get().source1.kind,'webrtc');assert.equal(b.el('source-kind-1').value,'media');assert.equal(b.el('source-url-1').value,'next.mp4');
 assert.match(b.el('source-feedback-1').textContent,/保存失败/);restore();await applySource(b);assert.equal(b.session.get().source1.url,'next.mp4');
});
test('头像保存失败后重新输入路径会取代待重试草稿',()=>{
 const b=boot(),input=b.el('avatar-path-1'),restore=failSavesWithNotification(b);input.value='./aw.jpg';input.oninput();b.el('save1').onclick();
 input.value='./1.jpg';input.oninput();restore();b.el('save1').onclick();assert.equal(b.session.get().p1avatar,'./1.jpg');
});
test('解说头像圈配置、大比分与当前选手游戏内分数联动生效',()=>{
 const b=boot();
 b.el('caster-enabled-0').checked=true;b.el('caster-enabled-0').onchange();
 b.el('caster-name-0').value='HHH';b.el('caster-name-0').oninput();
 b.el('caster-handle-0').value='抖音：hhh888';b.el('caster-handle-0').oninput();
 assert.equal(b.session.get().casters[0].enabled,true);
 assert.equal(b.session.get().casters[0].name,'HHH');
 assert.equal(b.session.get().casters[0].handle,'抖音：hhh888');
 enterMatchScore(b,1,'2');enterMatchScore(b,2,'1');
 b.el('apply-match-score').onclick();
 assert.equal(b.session.get().matchScore1,2);assert.equal(b.session.get().matchScore2,1);assert.equal(b.session.get().matchScoreTouched,true);
 b.session.set({promotionData:{stageTitle:'晋级榜',slots:[{group:'A组',player:'粉白',scoreText:'2:0',status:'已晋级',avatar:'./aw.jpg'}]}});
 b.el('promo-slots-text').value='A组 | 粉白 | 2:1 | 已晋级';
 b.el('promo-save-btn').onclick();
 assert.equal(b.session.get().promotionData.slots[0].avatar,'./aw.jpg');
 b.el('cur-team-score-1').value='5000';b.el('cur-team-score-2').value='';
 b.el('apply-cur-team-score').onclick();
 assert.equal(b.session.get().liveScore1,5000);assert.equal(b.session.get().liveScore2,null);
 assert.ok(b.host.innerHTML.includes('data-float-scene="schedule_today"'));
 assert.ok(b.host.innerHTML.includes('data-float-scene="schedule_future"'));
 assert.ok(b.host.innerHTML.includes('data-float-scene="promotion"'));
 assert.ok(b.host.innerHTML.includes('data-float-scene="result"'));
 assert.ok(!b.host.innerHTML.includes('data-scene="draw"'));
});
function enterMatchScore(b, player, value){
 const input=b.el('match-score-'+player);
 b.document.activeElement=input;
 input.value=value;
 input.oninput?.();
}
test('大比分换栏后经过定时刷新与状态推送仍可应用 2:1',()=>{
 let poll;
 const b=boot({setInterval(fn,ms){if(ms===500)poll=fn;}});
 enterMatchScore(b,1,'2');
 enterMatchScore(b,2,'1');
 assert.equal(typeof poll,'function');
 poll();b.session.set({scene:'versus'});poll();
 assert.equal(b.el('match-score-1').value,'2');
 assert.equal(b.el('match-score-2').value,'1');
 assert.equal(b.session.get().matchScore1,0);
 b.document.activeElement=b.el('apply-match-score');
 b.el('apply-match-score').onclick();
 assert.deepEqual([b.session.get().matchScore1,b.session.get().matchScore2],[2,1]);
});
test('大比分保存失败后保留草稿，重试时合并另一栏的最新比分',()=>{
 const b=boot();
 b.session.set({matchScore1:3,matchScore2:1,matchScoreTouched:true});
 enterMatchScore(b,1,'2');
 b.document.activeElement=b.el('apply-match-score');
 const restore=failSavesWithNotification(b);
 b.el('apply-match-score').onclick();
 assert.equal(b.el('match-score-1').value,'2');
 assert.match(b.el('show-message').textContent,/保存失败/);
 assert.deepEqual([b.session.get().matchScore1,b.session.get().matchScore2],[3,1]);
 restore();
 b.session.set({matchScore2:4});
 b.el('apply-match-score').onclick();
 assert.deepEqual([b.session.get().matchScore1,b.session.get().matchScore2],[2,4]);
 b.session.set({matchScore1:5});
 assert.equal(b.el('match-score-1').value,'5');
});
test('工作台应用大比分仅写播出状态，绝不改写BP权威存储或广播jiuyu_bp_bus',()=>{
 const bpWrites=[];let busPosts=0;
 const b=boot({
  localStorage:{getItem:()=>JSON.stringify({step:1,scoreP1:0,scoreP2:0,_revision:1}),setItem:(k)=>{bpWrites.push(k);}},
  BroadcastChannel:class{constructor(){this.name='jiuyu_bp_bus';}postMessage(){busPosts++;}close(){}}
 });
 enterMatchScore(b,1,'2');enterMatchScore(b,2,'1');
 b.el('apply-match-score').onclick();
 assert.equal(b.session.get().matchScore1,2);
 assert.equal(b.session.get().matchScore2,1);
 assert.equal(b.session.get().matchScoreTouched,true);
 assert.deepEqual(bpWrites,[]);
 assert.equal(busPosts,0);
});
test('工作台拒绝不支持的直播间网址，不弹窗也不报假成功，且比分时间戳持续递增',async ()=>{
 const opened=[];
 const b=boot({
  localStorage:{getItem:()=>JSON.stringify({scoreP1:3,scoreP2:1,scoreUpdatedAt:9000000000000}),setItem(){}}
 });
 b.window.open=(u)=>{opened.push(u);return null;};
 b.el('quick-url-1').value='https://example.com/fake-room';
 b.host.querySelector('[data-quick-go="1"]').onclick();
 assert.deepEqual(opened,[]);
 assert.equal(b.session.get().roomUrl1,'');
 assert.equal(b.session.get().source1.kind,'webrtc');
 assert.match(b.el('quick-state-1').textContent,/不支持/);

 b.el('source-kind-1').value='douyin';
 b.el('source-url-1').value='https://example.com/fake-room';
 await b.host.querySelector('[data-save-source="1"]').onclick({currentTarget:{disabled:false}});
 assert.match(b.el('source-feedback-1').textContent,/不受支持|未应用/);

 enterMatchScore(b,1,'2');enterMatchScore(b,2,'1');
 b.el('apply-match-score').onclick();
 assert.ok(b.session.get().matchScoreAt>9000000000000,'re-applying score advances matchScoreAt above BP scoreUpdatedAt');
});
test('重开/计分支持误扣+1撤回，且一键开下一局仅清6队分数与计次并保留大比分和链接',()=>{
 const b=boot({confirm:()=>true});
 b.session.set({matchScore1:2,matchScore2:1,matchScoreTouched:true,roomUrl1:'https://live.douyin.com/111',p1avatar:'./aw.jpg',squad1:2});
 b.el('consume-restarts').onclick();b.el('consume-restarts').onclick();
 assert.equal(b.session.get().teamStats1[1].restartsRemaining,3);
 assert.equal(b.el('restore-restarts').disabled,false);
 b.el('restore-restarts').onclick();
 assert.equal(b.session.get().teamStats1[1].restartsRemaining,4);
 const env0=M.sync.consume(M.sync.decode({}),'restarts','consume','a1',1000,1,1);
 const env1=M.sync.consume(env0,'restarts','restore','a1',2000,1,1);
 assert.equal(env1.state.teamStats1[0].restartsRemaining,5);

 b.el('team-score-1-1').value='5280';b.el('team-score-1-1').oninput();
 b.el('team-score-2-3').value='4910';b.el('team-score-2-3').oninput();
 b.el('consume-scoreAttempts').onclick();
 b.el('next-game-reset').onclick();
 const after=b.session.get();
 assert.equal(after.squad1,1);assert.equal(after.squad2,1);
 assert.deepEqual(after.teamStats1.map(t=>[t.score,t.restartsRemaining,t.scoreAttemptsRemaining]),[[null,5,2],[null,5,2],[null,5,2]]);
 assert.deepEqual(after.teamStats2.map(t=>[t.score,t.restartsRemaining,t.scoreAttemptsRemaining]),[[null,5,2],[null,5,2],[null,5,2]]);
 assert.equal(after.matchScore1,2);assert.equal(after.matchScore2,1);
 assert.equal(after.roomUrl1,'https://live.douyin.com/111');
 assert.equal(after.p1avatar,'./aw.jpg');
});
function typeLink(b,id,value,key){
 const el=b.el('plat-url-'+id);
 if(value!=null){el.value=value;el.events.input();}
 if(key)el.events.keydown({key,preventDefault(){}});
 return el;
}
test('直播间草稿可以按 Esc 恢复最新已保存链接，绝不再发一条消息',()=>{
 const b=boot(),id='1-douyin',a='https://live.douyin.com/123',latest='https://live.douyin.com/456';
 const input=typeLink(b,id,'复制这段分享口令 '+a+'。','Enter');
 assert.equal(b.session.get().source1.url,a);
 typeLink(b,id,'abc','Enter');
 assert.equal(input.attributes['aria-invalid'],'true');
 assert.equal(input.dataset.draft,'true');
 b.session.set({source1:{kind:'douyin',url:latest},platformUrls1:{douyin:latest},roomUrl1:latest});
 const saved=b.session.get();
 assert.equal(input.value,'abc');
 typeLink(b,id,null,'Escape');
 assert.equal(input.value,latest);
 assert.equal(input.dataset.draft,'false');assert.equal(input.attributes['aria-invalid'],'false');
 assert.equal(b.session.get(),saved);
});
test('误粘到已用的输入框时，撤销只清掉草稿，已保存的直播间保持原样',()=>{
 const b=boot(),id='2-bilibili',url='https://live.bilibili.com/9215';
 const input=typeLink(b,id,'9215','Enter');const saved=b.session.get();
 assert.equal(saved.source2.url,url);
 typeLink(b,id,'6618');
 assert.equal(input.dataset.draft,'true');
 b.host.querySelectorAll('[data-plat-clear]')[1].onclick();
 assert.equal(input.value,url);assert.equal(input.dataset.draft,'false');
 assert.equal(b.session.get(),saved);
});
test('赛前候场导入16强抽签：本机无缓存时可跨电脑从同频道 MQTT 保留态拉取8组对阵并关闭临时连接',async()=>{
 const savedStore=new Map();
 let ended=false,subscribedTopic='';
 const fakeMqtt={
  connect(){
   const handlers={};
   const client={
    on(ev,fn){handlers[ev]=fn;if(ev==='connect')setTimeout(()=>fn(),0);return client;},
    subscribe(topic){
     subscribedTopic=topic;
     setTimeout(()=>{
      const slots=Array.from({length:16},(_,i)=>({id:'p'+i,name:'选手'+(i+1)}));
      handlers.message?.(topic,JSON.stringify({version:1,group:'16',slots}));
     },0);
     return client;
    },
    end(){ended=true;return client;}
   };
   return client;
  }
 };
 const b=boot({
  setTimeout,clearTimeout,
  location:{protocol:'http:',search:'',href:'http://127.0.0.1:8765/studio.html'},
  fetch:async()=>({ok:true,json:async()=>({state:null})}),
  localStorage:{getItem:k=>savedStore.get(k)||null,setItem:(k,v)=>savedStore.set(k,v)}
 });
 b.window.SYNC_CHANNEL='jiuyu_cross_pc_test';
 b.window.SYNC_STORAGE_SCOPE='__v3::channel::jiuyu_cross_pc_test';
 b.window.mqtt=fakeMqtt;
 await b.el('pm-import-draw').onclick();
 assert.equal(subscribedTopic,'jiuyu_cross_pc_test/draw_16');
 assert.equal(ended,true,'temporary MQTT client must close cleanly after receiving retained draw_16');
 assert.equal(b.session.get().prematchData.bracket.r16[0],'选手1');
 assert.equal(b.session.get().prematchData.bracket.r16[15],'选手16');
 assert.ok(savedStore.has('jiuyu_draw__v3::channel::jiuyu_cross_pc_test_16'));
});
test('导播工作台可见的每关重开/计分次数控制条支持切 A/B 方与每队独立扣减、撤回和重置',()=>{
 const b=boot();
 assert.equal(b.el('stu-restart-val').textContent,5);
 assert.equal(b.el('stu-score-attempt-val').textContent,2);
 assert.equal(b.el('stu-restore-restarts').disabled,true);
 // A 方第 2 队扣减 2 次重开再撤回 1 次
 b.session.set({squad1:2});
 b.el('stu-consume-restarts').onclick();
 b.el('stu-consume-restarts').onclick();
 assert.equal(b.session.get().teamStats1[1].restartsRemaining,3);
 assert.equal(b.el('stu-restart-val').textContent,3);
 assert.equal(b.el('stu-restore-restarts').disabled,false);
 b.el('stu-restore-restarts').onclick();
 assert.equal(b.session.get().teamStats1[1].restartsRemaining,4);
 // 切到 B 方第 1 队扣减计分并重置，不影响 A 方第 2 队
 b.el('stu-attempt-side-2').onclick();
 assert.equal(b.session.get().activeSource,2);
 assert.equal(b.el('stu-restart-val').textContent,5);
 b.el('stu-consume-scoreAttempts').onclick();
 b.el('stu-consume-scoreAttempts').onclick();
 assert.equal(b.session.get().teamStats2[0].scoreAttemptsRemaining,0);
 assert.equal(b.el('stu-consume-scoreAttempts').disabled,true);
 b.el('stu-reset-scoreAttempts').onclick();
 assert.equal(b.session.get().teamStats2[0].scoreAttemptsRemaining,2);
 assert.equal(b.session.get().teamStats1[1].restartsRemaining,4);
});

test('矩阵积分记录支持实时总分计算、手动记录去重、一键开下一局自动归档与跨端同步合并',()=>{
 const bpRaw=JSON.stringify({p1name:'An',p2name:'千江',scoreP1:1,scoreP2:0});
 const b=boot({confirm:()=>true,localStorage:{getItem:k=>k==='wuwa_bp_state'?bpRaw:null}});
 // 录入双方三队矩阵积分
 [3626,4120,3980].forEach((v,i)=>{const el=b.el('team-score-1-'+(i+1));el.value=String(v);el.oninput();});
 [3500,3890,4010].forEach((v,i)=>{const el=b.el('team-score-2-'+(i+1));el.value=String(v);el.oninput();});
 assert.equal(b.el('stu-matrix-total-1').textContent,'11,726');
 assert.equal(b.el('stu-matrix-total-2').textContent,'11,400');
 assert.match(b.el('stu-matrix-diff').textContent,/A 领先 \+326/);

 // 手动记录第 1 局
 b.el('save-matrix-record').onclick();
 assert.equal(b.session.get().scoreHistory.length,1);
 assert.equal(b.session.get().scoreHistory[0].label,'第 1 局');
 assert.equal(b.session.get().scoreHistory[0].p1name,'An');
 assert.equal(b.session.get().scoreHistory[0].p2name,'千江');
 assert.equal(b.session.get().scoreHistory[0].winner,1);
 assert.equal(b.el('matrix-history-count').textContent,'1 局');

 // 相同分数重复点击「记录本局积分」不产生重复垃圾记录
 b.el('save-matrix-record').onclick();
 assert.equal(b.session.get().scoreHistory.length,1);

 // 修改分数后点「一键开下一局」自动归档为第 2 局并清空 6 队单局分
 b.el('team-score-2-1').value='4300';b.el('team-score-2-1').oninput();
 b.el('next-game-reset').onclick();
 assert.equal(b.session.get().scoreHistory.length,2);
 assert.equal(b.session.get().scoreHistory[0].label,'第 2 局');
 assert.equal(b.session.get().scoreHistory[0].winner,2);
 assert.equal(b.session.get().teamStats1[0].score,null);
 assert.equal(b.session.get().teamStats2[0].score,null);

 // 验证 BroadcastModel.sync 跨端合并保留 scoreHistory 且支持 _fastPatch
 const envA=M.sync.decode(M.normalize({}));
 const envB=M.sync.edit(envA,{scoreHistory:b.session.get().scoreHistory},'dir1',5000);
 const patch=M.sync.extractPatch(envA,envB);
 assert.ok(patch&&patch._fastPatch===1&&Array.isArray(patch.values.scoreHistory));
 const applied=M.sync.applyPatch(envA,patch);
 assert.equal(applied.state.scoreHistory.length,2);
 assert.equal(applied.state.scoreHistory[0].scores2[0],4300);

 // 清空记录
 b.el('matrix-history-clear').onclick();
 assert.equal(b.session.get().scoreHistory.length,0);
 assert.equal(b.el('matrix-history-count').textContent,'0 局');
});
