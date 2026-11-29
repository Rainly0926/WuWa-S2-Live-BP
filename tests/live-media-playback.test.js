const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function boot(){
 const elements=new Map(),pending=[];let subscriber;
 const el=id=>{if(!elements.has(id))elements.set(id,{textContent:'',hidden:false,style:{},classList:{toggle(){}},pause(){},load(){},removeAttribute(){},play(){return new Promise((resolve,reject)=>pending.push({resolve,reject}));}});return elements.get(id);};
 vm.runInNewContext(fs.readFileSync(require.resolve('../live-media.js'),'utf8'),{document:{getElementById:el},window:{BroadcastSession:{subscribe(fn){subscriber=fn;}}},AbortController,URL,setTimeout(){return 1;},clearTimeout(){},location:{href:'http://127.0.0.1:8767/broadcast.html',origin:'http://127.0.0.1:8767'},addEventListener(){}});
 const set=url=>subscriber({source1:{kind:'media',url},source2:{kind:'webrtc',url:''}});
 return {el,pending,set};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('无效视频地址不能被误报为需要点击启用播放',async()=>{
 const b=boot();b.set('tests/missing.mp4');b.el('feed-video-1').onerror();
 b.pending[0].reject(Object.assign(new Error('invalid source'),{name:'NotSupportedError'}));await settle();
 assert.match(b.el('feed-status-1').textContent,/播放失败/);assert.doesNotMatch(b.el('feed-status-1').textContent,/点击页面/);
});
test('只有浏览器阻止自动播放时提示点击页面',async()=>{
 const b=boot();b.set('tests/video.mp4');b.pending[0].reject(Object.assign(new Error('gesture required'),{name:'NotAllowedError'}));await settle();
 assert.equal(b.el('feed-status-1').textContent,'点击页面启用视频播放');
});
test('旧来源延迟失败不能覆盖已接入的新来源状态',async()=>{
 const b=boot();b.set('tests/old.mp4');b.set('tests/new.mp4');b.el('feed-video-1').onplaying();
 b.pending[0].reject(Object.assign(new Error('old play failed'),{name:'NotAllowedError'}));await settle();
 assert.equal(b.el('feed-status-1').textContent,'画面已接入');
 b.pending[1].resolve();
});
