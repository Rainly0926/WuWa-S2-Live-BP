const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const settle=()=>new Promise(r=>setImmediate(r));
function boot({deferRenew=false}={}){
 const elements=new Map(),players=[],requests=[],timers=new Map();let subscriber,renewResolve,nextTimer=0;
 const el=id=>{if(!elements.has(id))elements.set(id,{textContent:'',hidden:false,style:{},classList:{toggle(){}},pause(){},load(){},removeAttribute(){},play(){return Promise.resolve();}});return elements.get(id);};
 class Hls{static Events={ERROR:'error',MANIFEST_PARSED:'parsed'};static ErrorTypes={NETWORK_ERROR:'network',MEDIA_ERROR:'media'};static isSupported(){return true;}
 constructor(){this.handlers={};this.loads=0;this.destroyed=false;players.push(this);}on(event,fn){this.handlers[event]=fn;}loadSource(url){this.url=url;}attachMedia(){}startLoad(){this.loads++;}recoverMediaError(){}destroy(){this.destroyed=true;}error(code=410){this.handlers.error(null,{fatal:true,type:'network',response:{code}});}}
 const fetch=async(url,options)=>{requests.push({url,options});if(deferRenew&&requests.length===2)return new Promise(r=>{renewResolve=r;});return {ok:true,status:200,json:async()=>({playback:'/api/video/'+requests.length+'.m3u8'})};};
 vm.runInNewContext(fs.readFileSync(require.resolve('../live-media.js'),'utf8'),{document:{getElementById:el},window:{Hls,BroadcastSession:{subscribe(fn){subscriber=fn;}}},Hls,fetch,AbortController,URL,setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);},location:{href:'http://127.0.0.1:8767/broadcast.html',origin:'http://127.0.0.1:8767'},addEventListener(){}});
 const set=url=>subscriber({source1:{kind:'room',url},source2:{kind:'webrtc',url:''}});
 return {set,el,requests,players,advance(ms){for(const [id,t] of [...timers])if(t.ms<=ms){timers.delete(id);t.fn();}},get renewResolve(){return renewResolve;}};
}
test('expired HLS token automatically re-resolves and destroys previous player',async()=>{
 const b=boot();b.set('https://live.bilibili.com/123');await settle();const old=b.players[0];old.error();await settle();
 assert.equal(b.requests.length,2);assert.equal(old.destroyed,true);assert.equal(b.players[1].url,'/api/video/2.m3u8');assert.equal(old.loads,0);
});
test('410 recovery retains shared retry budget across fresh players',async()=>{
 const b=boot();b.set('https://live.bilibili.com/123');await settle();
 b.players[0].error(502);b.players[0].error(502);assert.equal(b.players[0].loads,2);
 b.players[0].error(410);await settle();assert.equal(b.players.length,2);
 b.players[1].error(410);await settle();assert.equal(b.requests.length,2);assert.equal(b.players[1].destroyed,true);assert.match(b.el('feed-status-1').textContent,/断开/);
});
test('repeated expiry is bounded to three renewals',async()=>{
 const b=boot();b.set('https://live.bilibili.com/123');await settle();
 for(let i=0;i<4;i++){b.players.at(-1).error();await settle();}
 assert.equal(b.requests.length,4);assert.match(b.el('feed-status-1').textContent,/断开/);
});
test('source switching aborts renewal and ignores late renewal or old errors',async()=>{
 const b=boot({deferRenew:true});b.set('https://live.bilibili.com/123');await settle();const old=b.players[0];old.error();await settle();
 b.set('https://live.bilibili.com/456');await settle();assert.equal(b.requests[1].options.signal.aborted,true);
 b.renewResolve({ok:true,status:200,json:async()=>({playback:'/late.m3u8'})});await settle();old.error();await settle();
 assert.equal(b.requests.length,3);assert.equal(b.players.length,2);assert.equal(b.players[1].url,'/api/video/3.m3u8');
});

test('stable playback restores retry budget after earlier transient failures',async()=>{
 const b=boot();b.set('https://live.bilibili.com/123');await settle();
 const player=b.players[0];for(let i=0;i<3;i++)player.error(502);assert.equal(player.loads,3);
 b.el('feed-video-1').onplaying();b.advance(30000);player.error(410);await settle();
 assert.equal(b.requests.length,2,'expiry after stable playback should renew');
});
