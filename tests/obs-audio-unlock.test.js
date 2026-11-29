const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),vm=require('node:vm');
test('纯净播出页点击内嵌 BP 画面能启用音效并通知外层启用角色语音',async()=>{
 const html=fs.readFileSync(require.resolve('../obs.html'),'utf8');
 const block=html.match(/\(function\(\)\{\s*const btn=document\.getElementById\('sfx-unlock'\);[\s\S]*?\n\}\)\(\);/);
 assert.ok(block,'应存在音频启用处理');let unlocks=0;const events={},messages=[];
 const btn={classList:{add(){}},textContent:''},parent={postMessage:(v)=>messages.push(v)};
 const window={JiuyuSFX:{unlock:async()=>{unlocks++;}}};
 const context={window,parent,location:{origin:'http://localhost'},document:{getElementById:()=>btn},addEventListener:(n,fn)=>{events[n]=fn;}};
 vm.runInNewContext(block[0],context);assert.equal(typeof events.click,'function');events.click();await new Promise(r=>setImmediate(r));
 assert.equal(unlocks,1);assert.equal(messages[0].type,'jiuyu-audio-enabled');
});
