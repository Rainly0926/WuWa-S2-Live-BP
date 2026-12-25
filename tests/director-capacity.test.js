'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const M=require('../broadcast-model.js');
const code=fs.readFileSync(require.resolve('../broadcast-session.js'),'utf8');
const key='jiuyu_broadcast_v2',S=M.sync;
const inline=n=>'data:image/jpeg;base64,'+'a'.repeat(n-23);
function open({data=new Map(),channel='rehearsal',role='director'}={}){
 const listeners={},events={},out=[];
 const client={connected:false,on:(k,f)=>listeners[k]=f,subscribe(t,o,f){f(null);},
   publish(topic,raw,options,ack){if(JSON.parse(raw)._syncProbe){listeners.message(topic,Buffer.from(raw));ack?.();return;}
     out.push({body:raw,ack});}};
 let full=false;
 const win={BroadcastModel:M,SYNC_CHANNEL:channel,SYNC_AUTH:{role},mqtt:{connect:()=>client}};
 vm.runInNewContext(code,{window:win,mqtt:win.mqtt,Date,TextEncoder,JSON,Set,addEventListener:(k,f)=>events[k]=f,
  localStorage:{getItem:k=>data.get(k)||null,setItem(k,v){if(full)throw Error('quota');data.set(k,v);}}});
 return {api:win.BroadcastSession,out,data,events,listeners,connect(){client.connected=true;listeners.connect();},
  fail(on){full=on;},last(){return JSON.parse(data.get(key));}};
}
function initial(images){
 const a=M.normalize({p1avatar:inline(60000),p2avatar:inline(60000),prematchData:{poster:inline(images-120000)}});
 const env=S.edit(S.decode({}),a,'desk',1730000000000);
 return new Map([[key,JSON.stringify(S.encode(env,true))]]);
}
test('图像分项计数包含隐藏的预测嘉宾，忽略素材库，UTF-8 大小等于真正发布的含版本数据包',()=>{
 const d=open();d.data.set('jiuyu_player_avatar_lib_v1','x'.repeat(230000));d.connect();
 d.api.set({p1avatar:inline(2811),p2avatar:'./images/ag.jpg',casters:[{enabled:true,avatar:inline(721)}],
   predictions:[{enabled:false,avatar:inline(3521)}],promotionData:{slots:[{player:'选手🌧',avatar:inline(391)}]},
   prematchData:{title:'周日决赛🎮',poster:inline(5053)},roomUrl1:'https://live.douyin.com/123'});
 const info=d.api.syncInfo();const body=d.out.at(-1).body;
 assert.equal(info.bytes,Buffer.byteLength(body));assert(info.bytes>body.length);
 assert.equal(info.groups.players,2811);assert.equal(info.groups.casters,721);assert.equal(info.groups.predictions,3521);
 assert.equal(info.groups.promotion,391);assert.equal(info.groups.poster,5053);
 assert.equal(info.groups.other,info.bytes-12497);assert.equal(info.tone,'normal');
});
test('离线也拦住过大的新图，拒绝时内存和本地存储都不变，后续切场不受污染',()=>{
 const d=open();d.api.set({p1avatar:inline(65000),p2avatar:inline(63000)});
 const before=d.data.get(key),prior=d.api.get().revision;
 assert.equal(d.api.set({prematchData:{poster:inline(83000)}}),false);
 assert.equal(d.api.get().revision,prior);assert.equal(d.data.get(key),before);assert.equal(d.api.get().prematchData.poster,'');
 assert(d.api.syncInfo().blocked.bytes>200000);
 assert.equal(d.api.set({matchScore1:2,scene:'ready'}),true);d.connect();
 assert.equal(JSON.parse(d.out.at(-1).body).matchScore1,2);assert.equal(JSON.parse(d.out.at(-1).body).prematchData.poster,'');
 assert(!d.api.syncInfo().blocked);
});
test('190 KB 只限制新增内嵌图片，给切换场景、链接和比分保留空间，旧图依然能替换成小图',()=>{
 const d=open({data:initial(186000)});d.connect();const s=d.api;
 assert.equal(s.syncInfo().tone,'critical');
 assert.equal(s.set({casters:[{avatar:inline(1000)}]}),false);
 assert.equal(s.set({matchScore1:1,roomUrl1:'https://live.douyin.com/123',scene:'warmup'}),true);
 assert.equal(s.set({p1avatar:inline(58000)}),true);assert.equal(s.get().p1avatar.length,58000);
 assert.equal(s.set({p2avatar:inline(20000)}),true);assert.equal(s.syncInfo().tone,'normal');
 assert.equal(s.set({casters:[{avatar:inline(12000)}]}),true);assert.equal(s.syncInfo().tone,'warn');
});
test('边界按字节比较，恰好 200000 可发，超过 1 字节不能入库',()=>{
 const base=initial(190000);const st=JSON.parse(base.get(key));
 st.prematchData.poster+= 'A'.repeat(200000-Buffer.byteLength(S.fingerprint(S.decode(st))));
 const data=new Map([[key,JSON.stringify(st)]]),d=open({data});d.connect();
 assert.equal(Buffer.byteLength(d.out.at(-1).body),200000);
 assert.equal(d.api.set({roomUrl1:'https://live.douyin.com/1'}),false);assert.equal(d.out.length,1);
 st.prematchData.poster+='Z';const over=open({data:new Map([[key,JSON.stringify(st)]])});over.connect();
 assert.equal(over.out.length,0);assert.equal(over.api.syncInfo().bytes,200001);
});
test('已超限的旧版配置允许逐步减小，回到限额后继续发送，保留原赛果',()=>{
 const data=initial(213000),st=JSON.parse(data.get(key));st.matchScore1=2;st.prematchData.bracket.champion='测试选手';data.set(key,JSON.stringify(st));
 const d=open({data});d.connect();assert.equal(d.out.length,0);
 assert.equal(d.api.syncInfo().phase,'oversize');assert.equal(d.api.set({p1avatar:inline(51000)}),true);
 assert.equal(d.out.length,0);assert.equal(d.api.set({p2avatar:''}),true);
 const last=JSON.parse(d.out.at(-1).body);assert.equal(last.matchScore1,2);assert.equal(last.prematchData.bracket.champion,'测试选手');
});
test('容量预览无写入与发送副作用，合并其他标签的最新变动后重新判断',()=>{
 const d=open();d.connect();d.api.set({p1avatar:inline(60000)});const other=open({data:d.data});
 const p={prematchData:{poster:inline(90000)}};const raw=d.data.get(key),sent=d.out.length;
 assert(d.api.preview(p).bytes>150000);assert.equal(d.data.get(key),raw);assert.equal(d.out.length,sent);
 other.api.set({p2avatar:inline(64000)});
 assert(d.api.preview(p).blocked);assert.equal(d.api.set(p),false);assert.equal(d.last().p2avatar.length,64000);
});
test('区分本机、等待发送、频道确认、发送失败和存储失败，过期回执不覆盖较新状态',()=>{
 const d=open(),s=d.api;assert.equal(open({channel:''}).api.syncInfo().phase,'local');
 s.set({scene:'warmup'});assert.equal(s.syncInfo().phase,'offline');
 d.connect();assert.equal(s.syncInfo().phase,'sending');const old=d.out.at(-1).ack;
 s.set({matchScore1:1});old(Error('stale'));assert.equal(s.syncInfo().phase,'sending');
 d.out.at(-1).ack(Error('offline'));assert.equal(s.syncInfo().phase,'failed');
 assert.equal(s.retry(),true);d.out.at(-1).ack();assert.equal(s.syncInfo().phase,'sent');
 assert.equal(s.retry(),false);d.fail(true);assert.equal(s.set({matchScore1:2}),false);
 assert.equal(s.syncInfo().phase,'storage');assert.equal(s.get().matchScore1,1);assert.equal(d.last().matchScore1,1);
});
test('只读端不能借助手动重发发布内容，本机演练不对远程频道发包',()=>{
 const d=open({role:'obs',data:initial(130000)});d.connect();assert.equal(d.api.retry(),false);assert.equal(d.out.length,0);
 const local=open({channel:''});assert.equal(local.api.set({p1avatar:inline(70000),p2avatar:inline(70000),prematchData:{poster:inline(71999)}}),true);
 assert.equal(local.out.length,0);assert.equal(local.api.syncInfo().phase,'local');
});
test('同一浏览器的其他标签新保存后，失败重试不能重发旧比分',()=>{
 const d=open();d.connect();d.api.set({matchScore1:1});d.out.at(-1).ack(Error('offline'));
 const other=open({data:d.data});other.api.set({matchScore1:2});
 const sent=d.out.length;assert.equal(d.api.retry(),false);assert.equal(d.out.length,sent);
 assert.equal(d.last().matchScore1,2);
});
test('预览期间换了任何一张图片就阻止覆盖，单纯改分则保留最新比赛数据',()=>{
 const f=__dirname+'/../broadcast-capacity.js';
 const a=fs.existsSync(f)?require(f):null;
 assert(a&&a.imagePatch,'missing capacity image planner');
 const v=M.normalize({p1avatar:inline(6000),predictions:[{avatar:inline(5000)}],prematchData:{poster:inline(9000)}});
 const edits=new Map([[v.p1avatar,inline(3000)],[v.predictions[0].avatar,inline(2300)],[v.prematchData.poster,inline(4200)]]);
 const now=M.normalize({...v,matchScore2:2,predictions:[{...v.predictions[0],name:'新名字'}]});
 const patch=a.imagePatch(v,now,edits);const next=M.normalize({...now,...patch});
 assert.equal(next.matchScore2,2);assert.equal(next.predictions[0].name,'新名字');assert.equal(next.predictions[0].avatar.length,2300);
 assert.equal(next.p1avatar.length,3000);assert.equal(next.prematchData.poster.length,4200);
 assert.equal(v.prematchData.poster.length,9000);
 assert.equal(a.imagePatch(v,{...now,p1avatar:inline(4234)},edits),null);
});
test('压缩预览已过期时，取消事务不得重复保存或广播当前内容',()=>{
 const d=open();d.connect();d.api.set({matchScore2:2});
 const before=d.data.get(key),n=d.out.length;
 assert.equal(d.api.set(()=>null),false);assert.equal(d.out.length,n);assert.equal(d.data.get(key),before);
});
test('BP 标签先存回执后，工作台收到同一条回显仍显示频道确认，刷新时也核对保留帧',()=>{
 const d=open();d.connect();d.api.set({matchScore1:2});const sent=d.out.at(-1),local=d.last();
 local._sync.pending=false;
 d.data.set(key,JSON.stringify(local));d.events.storage({key,newValue:d.data.get(key)});
 assert.equal(d.api.syncInfo().phase,'connected');
 d.listeners.message('rehearsal_broadcast_v2',Buffer.from(sent.body));
 assert.equal(d.api.syncInfo().phase,'sent');
 const fresh=open({data:d.data});fresh.connect();
 assert.equal(fresh.api.syncInfo().phase,'connected');
 fresh.listeners.message('rehearsal_broadcast_v2',Buffer.from(sent.body));
 assert.equal(fresh.api.syncInfo().phase,'sent');assert.equal(fresh.out.length,0);
});
test('另一个标签已存同版本的确认时，当前工作台仍可识别当前自己的成功回执',()=>{
 const d=open();d.connect();d.api.set({matchScore2:2});const sent=d.out.at(-1),local=d.last();
 local._sync.pending=false;d.data.set(key,JSON.stringify(local));d.events.storage({key,newValue:d.data.get(key)});
 sent.ack();assert.equal(d.api.syncInfo().phase,'sent');assert.equal(d.last()._sync.pending,false);
});
