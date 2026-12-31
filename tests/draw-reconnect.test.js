const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),vm=require('node:vm');
function makeTimers(){
 const active=new Map();let id=0;
 return {
  active,
  setTimeout(fn,ms){active.set(++id,{fn,ms});return id;},
  clearTimeout(id){active.delete(id);},
  run(ms){const entry=[...active].find(([,t])=>t.ms===ms);assert.ok(entry,'missing timer '+ms);active.delete(entry[0]);entry[1].fn();}
 };
}
function boot(){
 const clients=[],timers=makeTimers(),store=new Map(),states=[];
 const mqtt={connect(){const c={connected:false,events:{},sent:[],on(n,f){this.events[n]=f;return this;},subscribe(t,o,cb){if(typeof o==='function')o(null);else cb?.(null);},publish(...args){this.sent.push(args);const cb=args.at(-1);if(typeof cb==='function')cb(null);},end(){this.ended=true;this.connected=false;}};clients.push(c);return c;}};
 const window={SYNC_CHANNEL:'draw_recheck',MQTT_BROKER:'ws://local',SYNC_AUTH:{role:'director'},mqtt};
 vm.runInNewContext(fs.readFileSync(require.resolve('../draw-sync.js'),'utf8'),{window,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},addEventListener(){},setTimeout:timers.setTimeout,clearTimeout:timers.clearTimeout,JSON,Date,Math});
 const draw=window.DrawSync.connect('A',{onState:s=>states.push(s)});
 const start=()=>{const c=clients.at(-1);c.connected=true;c.events.connect();return c;};
 const handshake=c=>{const probe=c.sent.find(p=>JSON.parse(p[1])._drawSyncProbe);assert.ok(probe,'ordered sync probe required');c.events.message(probe[0],Buffer.from(probe[1]));};
 return {clients,timers,store,states,draw,start,handshake};
}
test('draw waits for retained-state barrier before permitting a new result',()=>{const b=boot(),c=b.start();assert.equal(b.draw.canPublish(),false);assert.equal(b.draw.publishState({group:'A',players:['old'],drawn:[]}),false);b.handshake(c);assert.equal(b.draw.canPublish(),true);});
test('draw closes disconnected transport and ignores stale client messages after reconnect',()=>{const b=boot(),old=b.start();b.handshake(old);old.connected=false;old.events.close();assert.equal(old.ended,true);assert.equal(b.draw.canPublish(),false);b.timers.run(3000);const next=b.start();b.handshake(next);old.events.message('draw_recheck/draw_A',Buffer.from(JSON.stringify({group:'A',players:['stale'],drawn:[]})));assert.equal(b.states.length,0);});
test('draw closes and schedules reconnect on subscribe/socket error with 20s keepalive',()=>{
 const clients=[],timers=makeTimers(),store=new Map(),opts=[];
 const mqtt={connect(url,opt){opts.push(opt);const c={connected:false,events:{},on(n,f){this.events[n]=f;return this;},subscribe(t,o,cb){cb(new Error('sub fail'));},publish(){},end(){this.ended=true;}};clients.push(c);return c;}};
 const window={SYNC_CHANNEL:'draw_err',MQTT_BROKER:'ws://local',SYNC_AUTH:{role:'director'},mqtt};
 vm.runInNewContext(fs.readFileSync(require.resolve('../draw-sync.js'),'utf8'),{window,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},addEventListener(){},setTimeout:timers.setTimeout,clearTimeout:timers.clearTimeout,JSON,Date,Math});
 window.DrawSync.connect('A',{});
 assert.equal(opts[0].keepalive,20);
 clients[0].connected=true;clients[0].events.connect();
 assert.equal(clients[0].ended,true);assert.equal(timers.active.size,1);
 timers.run(3000);assert.equal(clients.length,2);
 clients[1].events.error(new Error('boom'));
 assert.equal(clients[1].ended,true);assert.equal(timers.active.size,1);
});

test('draw reconnects after a missing probe echo without writing a result',()=>{
 const b=boot(),old=b.start();
 b.timers.run(5000);
 assert.equal(old.ended,true);
 assert.equal(b.draw.canPublish(),false);
 b.timers.run(3000);
 const next=b.start();
 b.handshake(old);
 assert.equal(b.draw.canPublish(),false);
 b.handshake(next);
 assert.equal(b.draw.canPublish(),true);
 assert.equal(b.timers.active.size,0);
});
test('draw pauses remote writes after a failed result publication',()=>{
 const b=boot(),client=b.start();
 b.handshake(client);
 client.publish=(_topic,_payload,_opts,cb)=>cb?.(new Error('lost connection'));
 assert.equal(b.draw.publishState({group:'A',players:['a'],drawn:['a']}),false);
 assert.equal(b.draw.canPublish(),false);
 assert.equal(client.ended,true);
});
