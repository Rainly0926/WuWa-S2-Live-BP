const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
test('ending selected video stops sharing even when audio is the first track',async()=>{
 const audio={kind:'audio',stop(){this.stopped=true}},video={kind:'video',stop(){this.stopped=true}};
 const stream={getTracks:()=>[audio,video],getVideoTracks:()=>[video]};
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,{style:{},classList:{add(){},remove(){}},disabled:false,textContent:''});return elements.get(id);};
 let stopped=0;const sender={start:async()=>{},stop(){stopped++},receive:async()=>{}};
 const context={window:{SYNC_CHANNEL:'test',StreamSignaling:{getIceServers:()=>[],createSender:()=>sender}},navigator:{mediaDevices:{getDisplayMedia:async()=>stream}},document:{getElementById:el,querySelectorAll:()=>[]},addEventListener(){},setTimeout(){return 1},clearTimeout(){},console};
 const html=fs.readFileSync(path.join(__dirname,'../stream.html'),'utf8');
 const code=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(x=>x.includes('async function startStream'));
 vm.createContext(context);vm.runInContext(code,context);vm.runInContext('mqttClient={connected:true}',context);
 await vm.runInContext('startStream()',context);
 assert.equal(typeof video.onended,'function','video stop must be observed');
 video.onended();assert.equal(stopped,1);assert.equal(audio.stopped,true);assert.equal(video.stopped,true);
});
