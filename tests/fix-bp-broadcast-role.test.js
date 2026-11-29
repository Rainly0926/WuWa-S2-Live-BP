const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const M=require('../broadcast-model.js');
function boot(role,pending=false){
 const data=new Map(),events={},published=[];const key='jiuyu_broadcast_v2';
 if(pending){const env=M.sync.edit(M.sync.decode({}),{scene:'versus'},'old-director',Date.now());data.set(key,JSON.stringify(M.sync.encode(env,true)));}
 const client={connected:false,on(n,f){events[n]=f;},subscribe(t,o,cb){cb?.(null);},publish(t,raw,o,cb){published.push({t,raw,o});cb?.(null);}};
 const window={SYNC_CHANNEL:'fix_roles',SYNC_AUTH:{role},BroadcastModel:M,mqtt:{connect:()=>client}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../broadcast-session.js'),'utf8'),{window,mqtt:window.mqtt,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v))},addEventListener(){},Date,JSON,Set});
 return {session:window.BroadcastSession,published,client,events};
}
for(const role of ['a','b','obs'])test(`${role} broadcast session cannot edit scores or replay director pending state`,()=>{
 const b=boot(role,true),before=b.session.get();assert.equal(b.session.set({scene:'ready',liveScore1:88}),false);assert.equal(b.session.counter('restart','consume'),false);assert.deepEqual(b.session.get(),before);
 b.client.connected=true;b.events.connect();const probe=b.published.find(p=>JSON.parse(p.raw)._syncProbe);b.events.message('fix_roles_broadcast_v2',Buffer.from(probe.raw));assert.equal(b.published.filter(p=>p.o.retain).length,0);
});
test('director keeps writable broadcast session',()=>{const b=boot('director');assert.equal(b.session.set({scene:'ready'}),true);assert.equal(b.session.get().scene,'ready');});
