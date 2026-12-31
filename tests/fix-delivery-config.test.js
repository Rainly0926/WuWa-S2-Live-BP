const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),cp=require('node:child_process');
const {consoleLink}=require('../console-ui.js');
const config=fs.readFileSync(require.resolve('../sync-config.js'),'utf8');
function boot(search,data=new Map()){
 const window={}; const location={search,href:'http://127.0.0.1:8765/本端入口.html'+search};
 const localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
 vm.runInNewContext(config,{window,location,localStorage,URL,URLSearchParams,JSON});return {window,data,location,localStorage};
}
test('local rehearsal cannot share storage with a remote channel named local',()=>{
 const local=boot('?local=1'),remote=boot('?channel=local');
 for(const k of ['BP_STATE_KEY','BROADCAST_STATE_KEY','BROADCAST_LEGACY_STATE_KEY'])assert.notEqual(local.window[k],remote.window[k]);
});
test('unambiguous old channel data is copied once without deleting the original',()=>{
 const old='{"p1name":"old room"}',data=new Map([['wuwa_bp_state__match_alpha',old]]);
 const a=boot('?channel=match_alpha',data);assert.notEqual(a.window.BP_STATE_KEY,'wuwa_bp_state__match_alpha');
 assert.equal(data.get(a.window.BP_STATE_KEY),old);assert.equal(data.get('wuwa_bp_state__match_alpha'),old);
 data.set(a.window.BP_STATE_KEY,'new');boot('?channel=match_alpha',data);assert.equal(data.get(a.window.BP_STATE_KEY),'new');
});
test('ambiguous legacy __local data is preserved but never silently assigned to either scope',()=>{
 const raw='{"p1name":"unknown origin"}',data=new Map([['wuwa_bp_state__local',raw]]);
 for(const q of ['?local=1','?channel=local']){const a=boot(q,data);assert.equal(data.has(a.window.BP_STATE_KEY),false);}
 assert.equal(data.get('wuwa_bp_state__local'),raw);
});
test('navigation retains broker together with local and channel, without leaking output mode',()=>{
 const broker='wss://private.example/mqtt?tenant=rain&transport=ws';
 const url=new URL(consoleLink('player.html','http://127.0.0.1/control.html?local=1&channel=room&broker='+encodeURIComponent(broker)+'&output=1'));
 assert.equal(url.searchParams.get('broker'),broker);assert.equal(url.searchParams.get('local'),'1');assert.equal(url.searchParams.has('output'),false);
});
function entryHtml(role){return cp.execFileSync('python3',['-c','import delivery.build_handoff as b; print(b.entry("'+role+'", "test"))'],{cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8'});}
function entryLinks(role,search){
 const html=entryHtml(role),app=boot(search),targets=[...html.matchAll(/data-target="([^"]+)"/g)].map(m=>({dataset:{target:m[1].replace(/&amp;/g,'&')}}));
 const elements={'channel':{},'output-address':{},'copy-output':{addEventListener(){}},'copy-status':{}};
 const document={querySelectorAll:()=>targets,getElementById:id=>elements[id]};
 const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
 vm.runInNewContext(script,{window:app.window,location:app.location,URL,URLSearchParams,document,navigator:{}});
 return {targets,output:elements['output-address'].textContent};
}
test('all role entry buttons and OBS address preserve local scope and broker',()=>{
 const broker='wss://private.example/mqtt?tenant=a&x=1',search='?local=1&channel=rehearsal&broker='+encodeURIComponent(broker);
 for(const role of ['director','a','b','obs']){
  const result=entryLinks(role,search);for(const href of [...result.targets.map(t=>t.href),...(result.output?[result.output]:[])]){
   const u=new URL(href);assert.equal(u.searchParams.get('local'),'1',role+' '+href);assert.equal(u.searchParams.get('broker'),broker,role+' '+href);
  }
 }
});
test('broadcast navigation and legacy index entry forward broker',()=>{
 for(const name of ['broadcast-controls.js','broadcast.js','index.html']){
  const code=fs.readFileSync(require.resolve('../'+name),'utf8');assert.match(code,/\['local','channel','broker'\]/,name);
 }
});
test('legacy draw pages use bundled signed transport and unified config',()=>{
 for(const name of ['draw_A.html','draw_B.html','draw_A_obs.html','draw_B_obs.html']){
  const html=fs.readFileSync(require.resolve('../'+name),'utf8');assert.doesNotMatch(html,/https:\/\/unpkg\.com|fonts\.googleapis|114514/);
  const scripts=[...html.matchAll(/src="([^"]+)"/g)].map(match=>match[1].split('?')[0]);
  for(const file of ['mqtt.min.js','sync-security.js','sync-config.js','draw-sync.js'])assert.ok(scripts.includes(file),name+' '+file);
  assert.ok(html.includes('DrawSync.'),name);
 }
});
test('draw local transport restores state, isolates groups, and never opens MQTT',()=>{
 const code=fs.readFileSync(require('node:path').join(__dirname,'../draw-sync.js'),'utf8'),data=new Map(),listeners=[];
 let connects=0;
 function drawBoot(){const window={SYNC_CHANNEL:'',SYNC_STORAGE_SCOPE:'__v3_local',mqtt:{connect(){connects++;throw Error('must stay local');}}};
  vm.runInNewContext(code,{window,localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v);for(const cb of listeners)cb({key:k,newValue:v});}},addEventListener:(name,fn)=>listeners.push(fn),JSON,Date,Math});return window.DrawSync;}
 const producer=drawBoot().connect('A',{});producer.publishState({group:'A',players:['Rain'],drawn:[],complete:false});
 let received=null,other=null;drawBoot().connect('A',{onState:s=>received=s});drawBoot().connect('B',{onState:s=>other=s});
 assert.equal(received.players[0],'Rain');assert.equal(other,null);assert.equal(connects,0);
});
test('draw remote transport uses unified broker and channel topics',()=>{
 const code=fs.readFileSync(require('node:path').join(__dirname,'../draw-sync.js'),'utf8'),events={},sent=[],sub=[];
 const client={connected:true,on:(n,f)=>events[n]=f,subscribe:(topics,opts,cb)=>{sub.push(...topics);cb(null);},publish:(...args)=>sent.push(args)};
 let address='';const window={SYNC_CHANNEL:'fixed_channel',MQTT_BROKER:'wss://private.example/mqtt',SYNC_STORAGE_SCOPE:'__v3_channel_fixed_channel',mqtt:{connect:url=>{address=url;return client;}}};
 vm.runInNewContext(code,{window,localStorage:{getItem:()=>null,setItem(){}},addEventListener(){},JSON,Date,Math});
 const draw=window.DrawSync.connect('B',{});events.connect();assert.equal(draw.canPublish(),false);const probe=sent[0];events.message(probe[0],Buffer.from(probe[1]));assert.equal(draw.canPublish(),true);draw.publishState({group:'B',players:[],drawn:[]});draw.publishEvent({event:'rolling'});
 assert.equal(address,window.MQTT_BROKER);assert.deepEqual(sub,['fixed_channel/draw_B','fixed_channel/draw_B/event']);assert.equal(sent[1][0],'fixed_channel/draw_B');assert.equal(sent[2][0],'fixed_channel/draw_B/event');
});
test('offline draw updates are rejected and never replayed over newer retained state',()=>{
 const code=fs.readFileSync(require('node:path').join(__dirname,'../draw-sync.js'),'utf8'),events={},sent=[],store=new Map();
 const client={connected:false,on:(n,f)=>events[n]=f,subscribe(){},publish:(...args)=>sent.push(args)};
 const window={SYNC_CHANNEL:'fixed_channel',MQTT_BROKER:'local',mqtt:{connect:()=>client}};
 vm.runInNewContext(code,{window,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},addEventListener(){},JSON,Date,Math});
 const draw=window.DrawSync.connect('A',{});assert.equal(draw.publishState({group:'A',players:['old'],drawn:[]}),false);assert.equal(store.size,0);
 client.connected=true;events.connect();assert.equal(sent.length,0);
});
test('draw_A_obs matches 8-player draw terminology and auxiliary pages load sync-config',()=>{
 const drawAObs=fs.readFileSync(require.resolve('../draw_A_obs.html'),'utf8');
 assert.match(drawAObs,/8\s*强/);
 assert.doesNotMatch(drawAObs,/入选 A 组/);
 for(const name of ['vote.html','countdown.html','stats.html','replay.html','result.html','lineup.html']){
  const html=fs.readFileSync(require.resolve('../'+name),'utf8');
  assert.match(html,/sync-config\.js/,name);
  assert.doesNotMatch(html,/鸣\s*潮\s*娱\s*乐\s*赛/,name);
 }
});
