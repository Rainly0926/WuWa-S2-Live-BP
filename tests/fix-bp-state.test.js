const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const clone=x=>JSON.parse(JSON.stringify(x));
const base=(extra={})=>({step:0,p1bans:[],p2bans:[],p1picks:[],p2picks:[],bpTimeline:[],mode:'ban_pick',done:false,timerStart:null,timerDuration:0,epoch:10,scoreP1:0,scoreP2:0,p1name:'一',p2name:'二',...extra});
function boot(page,{initial=base(),channel='',role=page==='player.html'?'a':'director',confirm=()=>true,autoAck=true}={}){
 const key='fix_bp',data=new Map([[key,JSON.stringify(initial)]]),els=new Map(),clients=[],events={},published=[];
 let failKey=null;
 const element=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',innerHTML:'',style:{},disabled:false,hidden:true,dataset:{},classList:{toggle(){},add(){},remove(){}},getAttribute(){return '';}});return els.get(id);};
 const window={SYNC_CHANNEL:channel,SYNC_AUTH:{role},BP_STATE_KEY:key,ALL_CHARACTERS:[{name:'今汐',en:'Jinhsi'},{name:'长离',en:'Changli'},...Array.from({length:30},(_,i)=>({name:'角色'+i,en:'Hero'+i}))],getCharInfo:name=>typeof name==='string'?{name,en:name,img:'test.jpg'}:name,addEventListener:(n,f)=>events[n]=f,dispatchEvent:e=>events[e.type]?.(e)};
 const mqtt={connect(url,options){const handlers={},client={options,handlers,connected:false,on(n,f){handlers[n]=f;return this;},subscribe(t,o,cb){client.topics=Array.isArray(t)?t:[t];cb?.(null);},publish(topic,raw,opts,cb){published.push({client,topic,raw,opts,cb});if(autoAck)cb?.(null);},end(){client.connected=false;}};clients.push(client);return client;}};
 const context={window,mqtt,document:{getElementById:element,querySelectorAll:()=>[],addEventListener(){}},localStorage:{getItem:k=>data.get(k)||null,setItem(k,v){if(failKey==='*'||failKey===k)throw Error('test quota');data.set(k,String(v));},removeItem(k){if(failKey==='*'||failKey===k)throw Error('test quota');data.delete(k);}},setTimeout(){},clearTimeout(){},setInterval(){},Date,JSON,Math,console,confirm,StorageEvent:class{constructor(type,args){this.type=type;Object.assign(this,args);}}};
 context.addEventListener=window.addEventListener;context.window.JiuyuBPRules = require('../bp-rules.js');
 context.window.getBPPortrait = query => query ? 'images/test.jpg' : '';
 vm.createContext(context);
 if(fs.existsSync(path.join(root,'bp-authority.js')))vm.runInContext(fs.readFileSync(path.join(root,'bp-authority.js'),'utf8'),context);
 const html=fs.readFileSync(path.join(root,page),'utf8');
 const code=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const SEQ_BAN_PICK')||s.includes('let currentTargetSlot'));
 vm.runInContext(code,context,{filename:page});
 const run=code=>vm.runInContext(code,context);
 const receive=(obj,topic=channel,client=clients.at(-1))=>client.handlers.message(topic,Buffer.from(typeof obj==='string'?obj:JSON.stringify(obj)));
 function handshake(remote=initial){const client=clients.at(-1);client.connected=true;client.handlers.connect();if(remote)receive(remote,channel,client);const probe=published.filter(p=>p.client===client&&JSON.parse(p.raw)._bpSyncProbe).at(-1);if(probe)receive(probe.raw,channel,client);}
 return {run,receive,handshake,clients,published,element,data,key,state:()=>clone(run('S')),fail(k){failKey=k;},claim(){if(run('typeof bpTakeControl')==='function'){run('bpTakeControl()');handshake();}},wire:()=>{const p=published.filter(p=>p.opts.retain&&p.topic===channel).at(-1);return p?JSON.parse(p.raw):clone(initial);}};
}

test('R02 cancel mode switch leaves memory, sequence, storage and publication untouched',()=>{
 const s=base({step:1,p1bans:[{name:'今汐'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'今汐'}}]});
 const b=boot('control.html',{initial:s,confirm:()=>false});const before=b.state(),raw=b.data.get(b.key),seq=b.run('JSON.stringify(SEQ)');
 b.run('setMode("decider_p1first")');assert.deepEqual(b.state(),before);assert.equal(b.data.get(b.key),raw);assert.equal(b.run('JSON.stringify(SEQ)'),seq);assert.equal(b.published.length,0);
});
for(const page of ['control.html','player.html'])test(`R10 ${page} failed storage leaves BP uncommitted and later save cannot leak it`,()=>{
 const b=boot(page);if(page==='control.html')b.run('selectChar("今汐")');else b.run('choosePlayer(1);selectHero("今汐")');
 const before=b.state(),raw=b.data.get(b.key);b.fail('*');assert.doesNotThrow(()=>b.run(page==='control.html'?'confirmAction()':'confirmLock()'));
 assert.deepEqual(b.state(),before);assert.equal(b.data.get(b.key),raw);b.fail(null);
 if(page==='control.html'){b.run('adjScore(1,1)');assert.equal(b.state().step,0);assert.equal(b.state().p1bans.length,0);assert.equal(b.state().scoreP1,1);}
});
test('R10 pending-marker write failure does not commit state or increment epoch',()=>{
 const b=boot('control.html',{channel:'fix_channel'});b.handshake();b.claim();const before=b.state(),raw=b.data.get(b.key);
 // New authority stores pending together with state, so failure of its single atomic write covers the same boundary.
 b.fail(b.run('typeof bpAuthoritySession!=="undefined" && bpAuthoritySession')?b.key:'wuwa_bp_pending_control_fix_channel');
 assert.doesNotThrow(()=>b.run('selectChar("今汐");confirmAction()'));assert.equal(b.state().step,before.step);assert.equal(b.state().epoch,before.epoch);assert.equal(b.data.get(b.key),raw);
});
test('R11 legacy index editor cannot mutate arrays or timeline',()=>{
 const s=base({step:1,p1bans:[{name:'今汐'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'今汐'}}]});const b=boot('index.html',{initial:s});
 const raw=b.data.get(b.key);b.run('openSlotModal("p1","ban",0);selectHero("长离")');assert.equal(b.data.get(b.key),raw);assert.equal(b.state().p1bans[0].name,'今汐');
});
test('R01 player locks send command only; director metadata and lock are serialized without losing either',()=>{
 const c=boot('control.html',{channel:'fix_channel'});c.handshake();c.claim();const initial=c.wire?(()=>{try{return c.wire();}catch{return base();}})():base();
 const p=boot('player.html',{channel:'fix_channel',initial,role:'a'});p.handshake(initial);p.run('choosePlayer(1);selectHero("今汐");confirmLock()');
 const command=p.published.find(x=>x.topic==='fix_channel_bp_cmd_p1'&&JSON.parse(x.raw)._bpCommand);assert.ok(command,'player must publish a command rather than a retained whole-state snapshot');assert.equal(command.opts.retain,false);assert.equal(p.published.filter(x=>x.opts.retain).length,0);assert.equal(p.state().step,0,'not committed until director result arrives');
 c.element('p1-name-in').value='新名字';c.run('syncNames()');c.receive(command.raw,command.topic);const state=c.wire();assert.equal(state.step,1);assert.equal(state.p1name,'新名字');assert.equal(state.p1bans[0].name,'今汐');
 p.receive(state);assert.equal(p.state().step,1);assert.equal(p.state().p1name,'新名字');
 const count=c.published.filter(x=>x.opts.retain).length;c.receive(command.raw,command.topic);assert.equal(c.state().step,1);assert.equal(c.published.filter(x=>x.opts.retain).length,count,'duplicate command must not publish a second commit');
});
test('single director ownership is explicit, observers cannot edit, disconnect cannot auto reclaim',()=>{
 const c=boot('control.html',{channel:'fix_channel'});c.handshake();assert.equal(c.run('bpCanEdit()'),false,'connecting does not take over existing match');c.claim();assert.equal(c.run('bpCanEdit()'),true);
 const state=c.wire(),other=boot('control.html',{channel:'fix_channel',initial:state});other.handshake(state);assert.equal(other.run('bpCanEdit()'),false);other.run('adjScore(1,1)');assert.equal(other.state().scoreP1,0);
 const owner=c.clients.at(-1);owner.connected=false;owner.handlers.close();assert.equal(c.run('bpCanEdit()'),false);assert.match(c.element('sync-status').textContent,/接管|恢复|断开/);
});
test('stale player command cannot overwrite a later BP step and command with wrong player is rejected',()=>{
 const c=boot('control.html',{channel:'fix_channel'});c.handshake();c.claim();const state=c.wire(),p=boot('player.html',{channel:'fix_channel',initial:state});p.handshake(state);p.run('choosePlayer(1);selectHero("今汐");confirmLock()');
 const command=p.published.find(x=>x.topic==='fix_channel_bp_cmd_p1'&&JSON.parse(x.raw)._bpCommand);assert.ok(command);c.run('selectChar("长离");confirmAction()');c.receive(command.raw,command.topic);assert.equal(c.state().step,1);assert.equal(c.state().p1bans[0].name,'长离');
 const bad={...JSON.parse(command.raw),id:'wrong-player',player:2};c.receive(bad,'fix_channel_bp_cmd_p1');assert.equal(c.state().step,1);
});
test('authority replay guards reject an older snapshot and freeze equal-version different content',()=>{
 const c=boot('control.html',{channel:'fix_channel'});c.handshake();c.claim();const old=c.wire();c.run('adjScore(1,1)');const next=c.wire();c.receive(old);assert.equal(c.state().scoreP1,1);
 c.receive({...next,p1bans:[],step:0,scoreP1:9});assert.equal(c.state().scoreP1,1);assert.equal(c.run('bpCanEdit()'),false);
});
module.exports={boot,base};
test('R10 failed arbitration keeps conflict, committed state and recovery snapshot intact',()=>{
 const b=boot('control.html');b.run('selectChar("今汐");confirmAction();markBPConflict("test-conflict",0,false)');
 const before=b.state(),raw=b.data.get(b.key),snapshot=b.data.get(b.key+'__conflict_snapshot');b.fail(b.key);
 assert.doesNotThrow(()=>b.run('bpEnforceLocal()'));assert.deepEqual(b.state(),before);assert.equal(b.run('bpConflict'),true);assert.equal(b.data.get(b.key),raw);assert.equal(b.data.get(b.key+'__conflict_snapshot'),snapshot);
});
test('R10 remote player command-storage failure sends no lock and leaves selection intact',()=>{
 const c=boot('control.html',{channel:'fix_channel'});c.handshake();c.claim();const state=c.wire(),p=boot('player.html',{channel:'fix_channel',initial:state});p.handshake(state);p.run('choosePlayer(1);selectHero("今汐")');
 p.fail('*');p.run('confirmLock()');assert.equal(p.state().step,0);assert.equal(p.run('selectedHero.name'),'今汐');assert.equal(p.published.filter(x=>x.topic.includes('_bp_cmd_')&&JSON.parse(x.raw)._bpCommand).length,0);
});
test('published but unacknowledged director state freezes rather than being replaced after takeover',()=>{
 const c=boot('control.html',{channel:'fix_channel'});c.handshake();c.claim();c.run('adjScore(1,1)');const before=c.state();
 // Simulate browser restart with an atomic pending state whose broker ACK never reached local storage.
 const stored={...c.wire(),_bpLocalPending:true},b=boot('control.html',{channel:'fix_channel',initial:stored});
 const remote={...stored,_bpLocalPending:false,_authority:{owner:'other-director',term:stored._authority.term+1},_revision:stored._revision+1,scoreP1:0};
 b.handshake(remote);assert.equal(b.state().scoreP1,before.scoreP1);assert.equal(b.run('bpConflict'),true);assert.equal(b.run('bpCanEdit()'),false);
});
test('26 BP commands interleaved with metadata and both scores survive duplicate and out-of-order snapshots',()=>{
 const c=boot('control.html',{channel:'fix_26'});c.handshake();c.claim();const initial=c.wire();
 const players=[null,boot('player.html',{channel:'fix_26',initial,role:'a'}),boot('player.html',{channel:'fix_26',initial,role:'b'})];
 for(const p of players.slice(1))p.handshake(initial);
 let stale=initial;
 for(let step=0;step<26;step++){
  const who=c.run('SEQ[S.step].player'),p=players[who];p.run(`choosePlayer(${who});selectHero("角色${step}");confirmLock()`);
  const command=p.published.filter(x=>x.topic.endsWith('_bp_cmd_p'+who)).at(-1);assert.ok(command,'command at step '+step);
  c.element('p1-name-in').value='选手一-'+step;c.element('p2-name-in').value='选手二-'+step;c.run('syncNames();adjScore(1,1);adjScore(2,1)');
  const metadata=c.wire();c.receive(command.raw,command.topic);c.receive(command.raw,command.topic);
  const latest=c.wire();assert.equal(latest.step,step+1);assert.equal(latest.scoreP1,step+1);assert.equal(latest.scoreP2,step+1);assert.equal(latest.p1name,'选手一-'+step);assert.equal(latest.bpTimeline.length,step+1);
  for(const observer of [c,...players.slice(1)]){observer.receive(latest);observer.receive(stale);observer.receive(metadata);observer.receive(latest);assert.equal(observer.state().step,step+1);assert.equal(observer.state().scoreP1,step+1);assert.equal(observer.run('bpConflict'),false);}
  stale=latest;
 }
 const final=c.state();assert.equal(final.done,true);assert.deepEqual([final.p1picks.length,final.p2picks.length,final.p1bans.length,final.p2bans.length],[9,9,4,4]);
});
test('explicit takeover uses the same director MQTT client ID and stops old owner writes',()=>{
 const a=boot('control.html',{channel:'fix_takeover'});a.handshake();a.claim();const old=a.wire(),b=boot('control.html',{channel:'fix_takeover',initial:old});b.handshake(old);b.claim();
 assert.equal(a.clients.at(-1).options.clientId,b.clients.at(-1).options.clientId);assert.notEqual(a.wire()._authority.owner,b.wire()._authority.owner);assert.equal(b.wire()._authority.term,old._authority.term+1);
 a.receive(b.wire());assert.equal(a.run('bpCanEdit()'),false);const before=a.state();a.run('adjScore(2,1)');assert.deepEqual(a.state(),before);assert.equal(b.run('bpCanEdit()'),true);
});
test('signed a/b identity cannot choose the other player',()=>{
 for(const [role,player] of [['a',1],['b',2]]){const b=boot('player.html',{channel:'fix_identity',role});b.run('choosePlayer('+(player===1?2:1)+')');assert.equal(b.run('myPlayer'),player);}
});
test('authority arbitration remains blocked until retained result is acknowledged',()=>{
 const c=boot('control.html',{channel:'fix_arb_ack',autoAck:false});c.handshake();c.claim();c.receive(c.wire());
 const state=c.wire();c.receive({...state,scoreP1:9});assert.equal(c.run('bpConflict'),true);c.run('bpEnforceLocal()');assert.equal(c.run('bpConflict'),false);assert.equal(c.run('bpCanEdit()'),false);
 const publication=c.published.filter(p=>p.opts.retain).at(-1);publication.cb(Error('offline'));assert.equal(c.run('bpCanEdit()'),false);publication.cb(null);assert.equal(c.run('bpCanEdit()'),true);
});
test('matching newer authority resolution releases a frozen player and preserves arbitration history',()=>{
 const c=boot('control.html',{channel:'fix_arb_player'});c.handshake();c.claim();c.run('selectChar("今汐");confirmAction()');const state=c.wire(),p=boot('player.html',{channel:'fix_arb_player',initial:state,role:'b'});p.handshake(state);
 const bad={...state,p1bans:[{name:'长离'}],bpTimeline:[{step:0,player:1,phase:'ban',char:{name:'长离'}}]};c.receive(bad);p.receive(bad);assert.equal(p.run('bpConflict'),true);c.run('bpEnforceLocal()');p.receive(c.wire());assert.equal(p.run('bpConflict'),false);assert.equal(p.run('bpCanEdit()'),true);assert.equal(p.state().p1bans[0].name,'今汐');assert.equal(p.state().arbitrations[0].settledChar,'今汐');
});
test('a newer shared cache prevents a still-connected obsolete director from committing stale state',()=>{
 const c=boot('control.html',{channel:'fix_shared_cache'});c.handshake();c.claim();const before=c.state(),wire=c.wire(),count=c.published.filter(p=>p.opts.retain).length;
 const cached={...wire,_authority:{owner:'new-director',term:wire._authority.term+1},_revision:wire._revision+1,scoreP1:8};c.data.set(c.key,JSON.stringify(cached));c.run('adjScore(1,1)');assert.deepEqual(c.state(),before);assert.equal(c.published.filter(p=>p.opts.retain).length,count);assert.equal(c.run('bpCanEdit()'),false);
});
test('player freezes instead of applying a late state older than newer shared cache',()=>{
 const c=boot('control.html',{channel:'fix_cache_player'});c.handshake();c.claim();const start=c.wire();
 const p=boot('player.html',{channel:'fix_cache_player',initial:start});p.handshake(start);
 const late={...start,step:1,_revision:start._revision+1,_bpVersion:start._bpVersion+1};
 const newer={...late,step:2,_revision:late._revision+1,_bpVersion:late._bpVersion+1};
 p.data.set(p.key,JSON.stringify(newer));p.receive(late);
 assert.notEqual(p.state().step,1,'late state must not replace page state');
 assert.equal(JSON.parse(p.data.get(p.key)).step,2,'newer cache must remain');
 assert.equal(p.run('bpCanEdit()'),false,'player must stop until state is reconciled');
});
test('player refuses a lock when another tab has a newer cached state even without a new message',()=>{
 const c=boot('control.html',{channel:'cache_idle'});c.handshake();c.claim();const s=c.wire();
 const p=boot('player.html',{channel:'cache_idle',initial:s});p.handshake(s);
 p.run('choosePlayer(1);selectHero("今汐");');
 const newer={...s,step:2,_revision:s._revision+2,_bpVersion:s._bpVersion+2};p.data.set(p.key,JSON.stringify(newer));
 p.run('confirmLock()');
 assert.equal(p.published.filter(x=>x.topic.endsWith('_bp_cmd_p1')&&JSON.parse(x.raw)._bpCommand).length,0);
 assert.equal(p.run('bpCanEdit()'),false);assert.equal(JSON.parse(p.data.get(p.key)).step,2);
});
test('director cannot overwrite divergent shared cache at the same version',()=>{
 const c=boot('control.html',{channel:'cache_diverged'});c.handshake();c.claim();const s=c.wire();
 c.data.set(c.key,JSON.stringify({...s,scoreP1:9}));const count=c.published.filter(x=>x.opts.retain).length;
 c.run('adjScore(2,1)');assert.equal(c.published.filter(x=>x.opts.retain).length,count);
 assert.equal(JSON.parse(c.data.get(c.key)).scoreP1,9);assert.equal(c.run('bpCanEdit()'),false);
});
test('observer refuses same-term different-owner cache even when receiving a newer revision',()=>{
 const c=boot('control.html',{channel:'cache_owner'});c.handshake();c.claim();const s=c.wire();
 const p=boot('player.html',{channel:'cache_owner',initial:s});p.handshake(s);
 const divergent={...s,_authority:{owner:'other',term:s._authority.term},scoreP1:7};p.data.set(p.key,JSON.stringify(divergent));
 p.receive({...s,scoreP2:2,_revision:s._revision+1});
 assert.equal(JSON.parse(p.data.get(p.key))._authority.owner,'other');assert.equal(p.run('bpCanEdit()'),false);
});
test('automatic ban reports failure when local storage rejects the commit',()=>{
 const b=boot('control.html',{initial:base({timerStart:Date.now()-10000,timerDuration:3})});
 b.fail(b.key);b.run('checkBanTimeout()');
 assert.equal(b.state().step,0);
 assert.doesNotMatch(b.element('toast').textContent,/已随机禁用/);
 assert.match(b.element('ban-timeout-status').textContent,/未提交|失败/);
});

test('player offline or pending command never falls through to legacy local write on Ban/Pick',()=>{
 const c=boot('control.html',{channel:'fix_no_fall'});c.handshake();c.claim();const s=c.wire();
 const p=boot('player.html',{channel:'fix_no_fall',initial:s,role:'a'});
 p.run('choosePlayer(1);selectHero("今汐");confirmLock()');
 assert.equal(p.state().step,0,'must not fall through before ready');
 assert.equal(JSON.parse(p.data.get(p.key)).step,0);
 assert.equal(p.published.filter(x=>x.opts.retain).length,0);
});

test('player bpAdoptRemote clears authority freeze and restores Ban submission; skewed _sentAt does not block active Ban',()=>{
 const c=boot('control.html',{channel:'fix_adopt'});c.handshake();c.claim();
 const state={...c.wire(),timerStart:Date.now()-5000,timerDuration:30,_sentAt:Date.now()-60000};
 const p=boot('player.html',{channel:'fix_adopt',initial:state,role:'a'});p.handshake(state);
 assert.equal(p.run('bpCanEdit()'),true);
 p.run('choosePlayer(1);selectHero("今汐");confirmLock()');
 assert.equal(p.published.filter(x=>x.topic==='fix_adopt_bp_cmd_p1'&&JSON.parse(x.raw)._bpCommand).length,1,'clock skew must not block valid Ban');
 const bad={...state,_authority:{...state._authority},_revision:state._revision,scoreP1:99};
 p.receive(bad);
 assert.equal(p.run('bpConflict'),true);assert.equal(p.run('bpCanEdit()'),false);
 p.run('bpAdoptRemote()');
 assert.equal(p.run('bpConflict'),false);assert.equal(p.run('bpCanEdit()'),true);
});

test('control.html arbitration via BpAuthority breaks cache-ahead & foreign-term deadlocks and toggles ownership banner',()=>{
 const c=boot('control.html',{channel:'fix_ctrl_arb'});c.handshake();
 assert.equal(c.element('bp-ownership-banner').hidden,false,'read-only banner visible before claim');
 c.claim();
 assert.equal(c.element('bp-ownership-banner').hidden,true,'read-only banner hides after claim');
 const s=c.wire();
 const alien={...s,scoreP1:7,_authority:{owner:'other-dir',term:s._authority.term+2},_revision:s._revision+5};
 c.data.set(c.key,JSON.stringify(alien));
 c.run('adjScore(2,1)');
 assert.equal(c.run('bpConflict'),true);assert.equal(c.run('bpCanEdit()'),false);
 assert.equal(c.run('bpEnforceLocal()'),true);
 assert.equal(c.run('bpConflict'),false);assert.equal(c.run('bpCanEdit()'),true);
 assert.ok(c.wire()._authority.term>=alien._authority.term+1);
});

test('player preview publishes on signed _bp_cmd topic and updates director preview',()=>{
 const Security=require(path.join(root,'sync-security.js'));
 const ch='fix_preview_acl';
 const c=boot('control.html',{channel:ch});c.handshake();c.claim();
 const state=c.wire(),p=boot('player.html',{channel:ch,initial:state,role:'a'});
 p.handshake(state);
 p.run('choosePlayer(1);selectHero("今汐")');
 const pv=p.published.filter(x=>x.topic===ch+'_bp_cmd_p1').find(x=>JSON.parse(x.raw)._bpPreview===true);
 assert.ok(pv,'preview must publish onto _bp_cmd_p1 so sync-security permits it');
 assert.equal(Security.allowed('a',pv.topic,JSON.parse(pv.raw),pv.opts,ch),true);
 c.receive(pv.raw,pv.topic);
 assert.equal(c.state().preview?.char?.name,'今汐');
});

test('retained handshake and retained replay do not poison player or obs clock offset, while live skewed update calibrates accurately',()=>{
 const ch='fix_clock_retain';
 const c=boot('control.html',{channel:ch});c.handshake();c.claim();
 const aged={...c.wire(),timerStart:Date.now()-40000,timerDuration:60,_sentAt:Date.now()-40000};
 const p=boot('player.html',{channel:ch,initial:aged,role:'a'});
 p.handshake(aged);
 assert.equal(p.run('bpClockOffset'),0,'initial non-live snapshot must not rewind clock offset by retained age');
 const replayed={...aged,_revision:aged._revision+1,_sentAt:Date.now()-40000};
 p.clients.at(-1).handlers.message(ch,Buffer.from(JSON.stringify(replayed)),{retain:true});
 assert.equal(p.run('bpClockOffset'),0,'retained message delivered after ready must not rewind clock offset');
 const skewed={...aged,_revision:aged._revision+2,timerStart:Date.now()-65000,timerDuration:30,_sentAt:Date.now()-60000};
 p.clients.at(-1).handlers.message(ch,Buffer.from(JSON.stringify(skewed)),{retain:false});
 assert.ok(Math.abs(p.run('bpClockOffset')+60000)<3000,'live skewed message calibrates bpClockOffset');
 p.run('choosePlayer(1);selectHero("今汐");confirmLock()');
 assert.equal(p.published.filter(x=>x.topic===ch+'_bp_cmd_p1'&&JSON.parse(x.raw)._bpCommand).length,1);

 // Standalone OBS MQTT clock skew calibration ignores retained snapshots and uses live updates
 const obsHtml=fs.readFileSync(path.join(root,'obs.html'),'utf8');
 const mqttScript=obsHtml.match(/\/\/ 远程 MQTT 同步与权威裁决保护[\s\S]*?\}\)\(\);/)[0];
 const obsData=new Map(),obsPublished=[],obsHandlers={};
 const obsWin={SYNC_CHANNEL:ch,BP_STATE_KEY:'obs_clock_test',dispatchEvent(){}};
 const obsCtx={window:obsWin,parent:{postMessage(){}},location:{origin:'http://localhost'},localStorage:{getItem:k=>obsData.get(k)||null,setItem:(k,v)=>obsData.set(k,String(v)),removeItem:k=>obsData.delete(k)},document:{getElementById:()=>null,createElement:()=>({id:'',style:{},dataset:{},setAttribute(){}}),body:{appendChild(){}},addEventListener(){}},mqtt:{connect:()=>({connected:true,on(n,f){obsHandlers[n]=f;},subscribe(){},publish(t,r,o){obsPublished.push({t,r,o});}})},StorageEvent:class{constructor(t,o){Object.assign(this,o);}},console:{log(){},warn(){}},JSON,Number,Array,Date,Math};
 vm.createContext(obsCtx);vm.runInContext(mqttScript,obsCtx);
 obsHandlers.connect();
 obsHandlers.message(ch,Buffer.from(JSON.stringify(aged)),{retain:true});
 assert.equal(obsWin._bpObsClockOffset,0,'OBS retained message on connect must not poison timer clock');
 const probe=obsPublished.find(x=>{try{return JSON.parse(x.r)._bpSyncProbe;}catch(_){return false;}});
 assert.ok(probe,'OBS publishes non-retained _bpSyncProbe on connect');
 obsHandlers.message(ch,Buffer.from(probe.r),{retain:false});
 obsHandlers.message(ch,Buffer.from(JSON.stringify(skewed)),{retain:false});
 assert.ok(Math.abs(obsWin._bpObsClockOffset+60000)<3000,'OBS live skewed message calibrates _bpObsClockOffset');
});

test('control.html read-only operator controls notify instead of silently ignoring, and syncNames updates p2name',()=>{
 const c=boot('control.html',{channel:'fix_readonly_notify'});
 c.handshake(base({_authority:{owner:'other-director',term:1},_revision:1,_bpVersion:0}));
 const actions=['setMode("decider_p1first")','syncNames()','setTimerDur(30)','selectCharUI("今汐")','randomPick()','skipAction()','resetBP()','adjScore(1,1)','saveHolo()','defeatEnemy()','challengerDied()','resetHolo()'];
 for(const expr of actions){
  c.element('toast').textContent='';
  c.run('lastNotCommitted=0;'+expr);
  assert.match(c.element('toast').textContent,/只读模式|成为.*主导播/,expr+' should notify in read-only mode');
 }
 assert.equal(c.run('S.selected'),null,'selectCharUI in read-only mode must not leave stale selection');
 c.claim();
 c.element('p1-name-in').value='测试甲';
 c.element('p2-name-in').value='测试乙';
 c.run('syncNames()');
 assert.equal(c.state().p1name,'测试甲');
 assert.equal(c.state().p2name,'测试乙');
});

test('broadcast-model anchors live.bilibili.com hostname against lookalike domains',()=>{
 const {sourceConfig}=require(path.join(root,'broadcast-model.js'));
 assert.equal(sourceConfig({url:'https://live.bilibili.com/123'}).kind,'room');
 assert.notEqual(sourceConfig({url:'https://live.bilibili.com.evil.com/123'}).kind,'room');
 assert.equal(sourceConfig({url:'https://live.douyin.com/456'}).kind,'douyin');
});

test('player cache_ahead during persist recovers automatically once matching newer state arrives',()=>{
 const c=boot('control.html',{channel:'fix_cache_recover'});c.handshake();c.claim();const s=c.wire();
 const p=boot('player.html',{channel:'fix_cache_recover',initial:s,role:'a'});p.handshake(s);
 const late={...s,step:1,_revision:s._revision+1,_bpVersion:s._bpVersion+1};
 const newer={...late,step:2,_revision:late._revision+1,_bpVersion:late._bpVersion+1};
 p.data.set(p.key,JSON.stringify(newer));
 p.receive(late);
 assert.equal(p.run('bpConflict'),true);assert.equal(p.run('bpCanEdit()'),false);
 p.receive(newer);
 assert.equal(p.run('bpConflict'),false);assert.equal(p.run('bpCanEdit()'),true);
 assert.equal(p.state().step,2);
});

test('player running with director bundle keys acts as player watcher rather than read-only director',()=>{
 const c=boot('control.html',{channel:'fix_dir_bundle'});c.handshake();c.claim();const s=c.wire();
 const p=boot('player.html',{channel:'fix_dir_bundle',initial:s,role:'director'});p.handshake(s);
 assert.match(p.element('sync-dot').textContent,/已连接主导播/);
 assert.doesNotMatch(p.element('sync-dot').textContent,/接管主导播/);
 p.run('choosePlayer(2);bpAuthoritySession.setPlayer(2);');
 const ok=p.run('bpAuthoritySession.submit(2,{name:"今汐"})');
 assert.equal(ok,true);
 assert.equal(p.published.filter(x=>x.topic==='fix_dir_bundle_bp_cmd_p2'&&JSON.parse(x.raw)._bpCommand).length,1);
});

test('player disables selection and lock button when ban timer expired, and calibrates 3s skew + control renders countdown',()=>{
 const c=boot('control.html',{channel:'fix_timer_sync'});c.handshake();c.claim();
 c.run('confirmAction=()=>false;setTimerDur(30);');
 assert.match(c.element('bp-timer-readout').textContent,/^(29|30)s$/);
 const liveBase=c.wire();
 const p=boot('player.html',{channel:'fix_timer_sync',initial:liveBase,role:'a'});p.handshake(liveBase);
 const skewed={...liveBase,_revision:liveBase._revision+1,_sentAt:Date.now()-3200};
 p.clients.at(-1).handlers.message('fix_timer_sync',Buffer.from(JSON.stringify(skewed)),{retain:false});
 assert.ok(Math.abs(p.run('bpClockOffset')+3200)<500,'3.2s live skew calibrates within 500ms');

 const expired={...liveBase,_revision:liveBase._revision+2,timerStart:Date.now()-45000,timerDuration:20,_sentAt:Date.now()};
 p.clients.at(-1).handlers.message('fix_timer_sync',Buffer.from(JSON.stringify(expired)),{retain:false});
 p.run('choosePlayer(1);selectHero("今汐");');
 assert.equal(p.run('selectedHero'),null,'expired ban blocks hero selection');
 assert.equal(p.element('lock-btn').disabled,true,'expired ban disables lock button');
 assert.equal(p.element('ph-timer-num').textContent,'0s');
 assert.match(p.element('pab-phase-hint').textContent,/已等待/);
});

test('decider mode blocks same-side duplicate picks while allowing cross-side mirror picks',()=>{
 const c=boot('control.html',{channel:'fix_decider_dup'});c.handshake();c.claim();
 c.run('setMode("decider_p1first");selectCharUI("今汐");confirmAction();');
 assert.equal(c.state().step,1);
 assert.deepEqual(c.state().p1picks.map(x=>x.name),['今汐']);
 assert.equal(c.run('isCharUsed("今汐")'),true,'P1 must not pick 今汐 twice');
 c.run('selectCharUI("今汐");confirmAction();');
 assert.equal(c.state().step,1,'duplicate pick on P1 must be rejected');

 const p1=boot('player.html',{channel:'fix_decider_dup',initial:c.wire(),role:'a'});p1.handshake(c.wire());
 p1.run('choosePlayer(1);bpAuthoritySession.setPlayer(1);');
 assert.equal(p1.run('isCharUsed("今汐")'),true,'player P1 must see 今汐 as used');
 const dupCmd={_bpCommand:true,id:'dup_1',player:1,owner:c.wire()._authority.owner,term:c.wire()._authority.term,expectedStep:1,expectedBpVersion:c.wire()._bpVersion,char:'今汐'};
 c.clients.at(-1).handlers.message('fix_decider_dup_bp_cmd_p1',Buffer.from(JSON.stringify(dupCmd)));
 assert.equal(c.state().step,1,'bp-authority must reject duplicate same-side decider pick');
 assert.equal(c.state()._bpResults?.[1]?.accepted,false);

 c.run('selectCharUI("长离");confirmAction();selectCharUI("守岸人");confirmAction();');
 assert.equal(c.state().step,3,'turn switches to P2 at step 3');
 assert.equal(c.run('isCharUsed("今汐")'),false,'P2 must be allowed to mirror-pick 今汐');
 c.run('selectCharUI("今汐");confirmAction();');
 assert.equal(c.state().step,4);
 assert.deepEqual(c.state().p2picks.map(x=>x.name),['今汐']);
 assert.equal(c.run('isCharUsed("今汐")'),true,'P2 must not pick 今汐 twice either');
});

test('undoStep reverses bans, picks, and skipped turns cleanly through BpAuthority',()=>{
 const c=boot('control.html',{channel:'fix_undo_step'});c.handshake();c.claim();
 assert.equal(c.run('undoStep()'),false,'cannot undo at step 0');
 c.run('selectCharUI("长离");confirmAction();selectCharUI("今汐");confirmAction();skipAction();');
 assert.equal(c.state().step,3);
 assert.deepEqual(c.state().p1bans.map(x=>x.name),['长离']);
 assert.deepEqual(c.state().p2bans.map(x=>x.name),['今汐']);
 assert.equal(c.run('undoStep()'),true,'undo skipped step 2');
 assert.equal(c.state().step,2);
 assert.deepEqual(c.state().p2bans.map(x=>x.name),['今汐'],'undoing skipped turn must not pop prior ban');
 assert.equal(c.run('undoStep()'),true,'undo P2 ban 今汐');
 assert.equal(c.state().step,1);
 assert.deepEqual(c.state().p2bans,[]);
 assert.equal(c.state().bpTimeline.length,1);
 assert.equal(c.run('undoStep()'),true,'undo P1 ban 长离');
 assert.equal(c.state().step,0);
 assert.deepEqual(c.state().p1bans,[]);
 assert.equal(c.state().bpTimeline.length,0);
 assert.equal(c.element('undo-btn').disabled,true);
});
