const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const filename=path.join(__dirname,'../sync-security.js');
// The unmodified application sends and accepts plaintext MQTT payloads.
const S=fs.existsSync(filename)?require(filename):{allowed:()=>true,seal:async(t,p)=>p,open:async(t,p)=>p};
const roles=['director','a','b','obs'],keys={};for(const role of roles){const p=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});keys[role]={publicKey:p.publicKey.export({format:'jwk'}),privateKey:p.privateKey.export({format:'jwk'})};}
const readKey=crypto.randomBytes(32).toString('base64'),channel='repair_test_20261104';
const config=role=>({version:1,role,readKey,publicKeys:Object.fromEntries(roles.map(r=>[r,keys[r].publicKey])),privateKey:keys[role].privateKey});
const body=JSON.stringify({scene:'bp',revision:1,p1name:'禁止公开的选手名'});
test('签名传输默认不允许选手发布权威BP或六队比分',()=>{assert.equal(S.allowed('a',channel,{step:1},{retain:true},channel),false);assert.equal(S.allowed('b',channel+'_broadcast_v2',{scene:'ready'},{retain:true},channel),false);});
test('节目端不得写比分，但合法订阅屏障探针可发送',()=>{assert.equal(S.allowed('obs',channel+'_broadcast_v2',{scene:'ready'},{retain:true},channel),false);assert.equal(S.allowed('obs',channel+'_broadcast_v2',{_syncProbe:'echo_1'},{retain:false},channel),true);});
test('选手命令只能发自己的主题与身份',()=>{assert.equal(S.allowed('a',channel+'_bp_cmd_p1',{_bpCommand:true,player:1,id:'cmd1'},{},channel),true);assert.equal(S.allowed('a',channel+'_bp_cmd_p2',{_bpCommand:true,player:2,id:'cmd1'},{},channel),false);});
test('抽签状态仅导播可发布',()=>{assert.equal(S.allowed('director',channel+'/draw_A',{drawn:[]},{retain:true},channel),true);assert.equal(S.allowed('obs',channel+'/draw_A',{drawn:[]},{retain:true},channel),false);});
test('投屏接收端不允许停止选手采集，所有会话消息必须有sessionId',()=>{assert.equal(S.allowed('obs',channel+'_stream_obs_p1',{type:'stop'},{},channel),false);assert.equal(S.allowed('a',channel+'_stream_p1',{type:'stop'},{},channel),false);});
test('合法数据加密签名后可跨角色解包，broker看不到姓名',async()=>{const wire=await S.seal(channel,body,{retain:true},config('director'),channel);assert.equal(wire.includes('禁止公开的选手名'),false);assert.equal(await S.open(channel,wire,config('obs'),channel,{retain:true}),body);});
test('原始明文与无签名消息被拒绝',async()=>{await assert.rejects(()=>S.open(channel,body,config('obs'),channel,{}));});
test('消息不可跨比赛频道重放',async()=>{const wire=await S.seal(channel,body,{retain:true},config('director'),channel);await assert.rejects(()=>S.open('other_room',wire,config('obs'),'other_room',{retain:true}));});
test('被改动的密文被拒绝',async()=>{const wire=await S.seal(channel,body,{retain:true},config('director'),channel);const data=JSON.parse(wire);data.data='AAAA'+String(data.data||'').slice(4);await assert.rejects(()=>S.open(channel,JSON.stringify(data),config('obs'),channel,{retain:true}));});
test('持有选手私钥不能假冒导播签名',async()=>{const c=config('a');c.role='director';await assert.rejects(async()=>{const wire=await S.seal(channel,body,{retain:true},c,channel);await S.open(channel,wire,config('obs'),channel,{retain:true});});});
test('探针必须是纯探针，不能携带旁路状态',()=>{assert.equal(S.allowed('a',channel,{_bpSyncProbe:'echo',step:123},{},channel),false);});
test('a message still decrypting when connection closes must not reach page handlers',async()=>{
 const {EventEmitter}=require('node:events');const source=new EventEmitter();source.connected=true;source.end=()=>{};source.publish=()=>{};source.subscribe=()=>{};
 const mqtt={connect:()=>source};const auth=config('obs');S.install(mqtt,{auth:()=>auth,channel:()=>channel});const client=mqtt.connect('ws://test');let received=0;client.on('message',()=>received++);
 const wire=await S.seal(channel,body,{retain:true},config('director'),channel);
 const subtle=crypto.webcrypto.subtle,original=subtle.decrypt;let entered;const started=new Promise(r=>entered=r);let release;const gate=new Promise(r=>release=r);
 subtle.decrypt=async function(...args){entered();await gate;return original.apply(this,args);};
 try{source.emit('message',channel,Buffer.from(wire),{retain:true});await started;source.connected=false;source.emit('close');release();await new Promise(r=>setTimeout(r,20));assert.equal(received,0);}finally{subtle.decrypt=original;}
});

test('draw observers may send only non-retained pure handshake probes',()=>{
 for(const role of roles){assert.equal(S.allowed(role,channel+'/draw_A',{_drawSyncProbe:'echo'},{retain:false},channel),true);assert.equal(S.allowed(role,channel+'/draw_A',{_drawSyncProbe:'echo'},{retain:true},channel),false);assert.equal(S.allowed(role,channel+'/draw_A',{_drawSyncProbe:'echo',drawn:[]},{retain:false},channel),false);}
});
test('player preview is permitted on own _bp_cmd topic non-retained and obs probe is permitted non-retained',()=>{
 assert.equal(S.allowed('a',channel+'_bp_cmd_p1',{_bpPreview:true,player:1,id:'pv1'},{retain:false},channel),true);
 assert.equal(S.allowed('a',channel+'_bp_cmd_p2',{_bpPreview:true,player:2,id:'pv1'},{retain:false},channel),false);
 assert.equal(S.allowed('obs',channel,{_bpSyncProbe:'obs_probe'},{retain:false},channel),true);
 assert.equal(S.allowed('obs',channel,{_bpSyncProbe:'obs_probe'},{retain:true},channel),false);
});
