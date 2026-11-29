const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const M=require('../broadcast-model.js');
const config=fs.readFileSync(require.resolve('../sync-config.js'),'utf8');
const sessionCode=fs.readFileSync(require.resolve('../broadcast-session.js'),'utf8');
function boot(search,data=new Map()){
 const events={};const mqttEvents={};const client={connected:false,on:(n,fn)=>mqttEvents[n]=fn,subscribe(){},publish(){}};
 const window={BroadcastModel:M,mqtt:{connect:()=>client}};
 const ctx={window,location:{search},URLSearchParams,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},addEventListener:(n,fn)=>events[n]=fn,Date,JSON,Set,mqtt:window.mqtt};
 vm.runInNewContext(config,ctx);vm.runInNewContext(sessionCode,ctx);
 return {window,data,events,session:window.BroadcastSession};
}
test('不同频道不会读取或覆盖另一场比赛的播出配置',()=>{
 const a=boot('?channel=audit_match_a');a.session.set({scene:'ready',liveScore1:123});
 const b=boot('?channel=audit_match_b',a.data);
 assert.equal(b.session.get().scene,'bp');assert.equal(b.session.get().liveScore1,null);
 b.session.set({scene:'versus'});const reread=boot('?channel=audit_match_a',a.data);assert.equal(reread.session.get().scene,'ready');
});
test('源码默认离线且不载入旧默认远程数据；独立远程频道与本机隔离',()=>{
 const legacy=new Map([['wuwa_bp_state','{"p1name":"正式选手"}']]);
 const a=boot('',legacy);assert.equal(a.window.SYNC_CHANNEL,'');assert.notEqual(a.window.BP_STATE_KEY,'wuwa_bp_state');assert.equal(a.data.get(a.window.BP_STATE_KEY),undefined);a.session.set({scene:'versus'});
 const b=boot('?local=1',legacy);assert.equal(b.window.BP_STATE_KEY,a.window.BP_STATE_KEY);assert.equal(b.session.get().scene,'versus');
 const remote=boot('?channel=another_room',legacy);assert.equal(remote.session.get().scene,'bp');assert.notEqual(remote.window.BP_STATE_KEY,a.window.BP_STATE_KEY);assert.equal(legacy.get('wuwa_bp_state'),'{"p1name":"正式选手"}');
});
test('不同频道的 BP key 与 storage 事件隔离，相同频道刷新恢复',()=>{
 const a=boot('?channel=audit_match_a');a.session.set({scene:'ready'});
 const b=boot('?channel=audit_match_b',a.data);
 b.events.storage({key:a.window.BROADCAST_STATE_KEY,newValue:JSON.stringify({...M.normalize({scene:'versus'}),revision:Date.now()+1000})});
 assert.equal(b.session.get().scene,'bp');
 assert.notEqual(a.window.BP_STATE_KEY,b.window.BP_STATE_KEY);
 assert.equal(boot('?channel=audit_match_a',a.data).session.get().scene,'ready');
});
test('BroadcastChannel BP 总线按 BP_STATE_KEY 隔离，本机彩排绝不污染正式频道播出画面',()=>{
 for(const file of ['control.html','player.html','obs.html','broadcast.js','broadcast-runtime.js']){
  const src=fs.readFileSync(require.resolve('../'+file),'utf8');
  assert.doesNotMatch(src,/new BroadcastChannel\(['"]jiuyu_bp_bus['"]\)/,`${file} 不得使用未按频道隔离的全局 jiuyu_bp_bus`);
  assert.match(src,/jiuyu_bp_bus::'\+\(window\.BP_STATE_KEY\|\|'wuwa_bp_state'\)/,`${file} 必须按 BP_STATE_KEY 隔离 BroadcastChannel`);
 }
});
