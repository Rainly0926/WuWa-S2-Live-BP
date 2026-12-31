const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
class Peer{
  static peers=[];
  constructor(){this.signalingState='stable';this.connectionState='new';this.remoteDescription=null;this.localDescription=null;this.added=[];this.closed=false;this.id=Peer.peers.push(this);}
  addTrack(){}
  async createOffer(){if(this.offerGate)await this.offerGate;return {type:'offer',sdp:'offer-'+this.id};}
  async createAnswer(){return {type:'answer',sdp:'answer-'+this.id};}
  async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==='offer'?'have-local-offer':'stable';}
  async setRemoteDescription(d){if(this.remoteGate)await this.remoteGate;if(this.closed)throw Error('closed');if(d.type==='answer'&&this.signalingState!=='have-local-offer')throw Error('remote answer in stable');this.remoteDescription=d;this.signalingState=d.type==='answer'?'stable':'have-remote-offer';}
  async addIceCandidate(c){if(!this.remoteDescription)throw Error('remoteDescription missing');this.added.push(c);}
  close(){this.closed=true;this.signalingState='closed';}
}
function setupSender(){
  Peer.peers=[];const sent=[],stream={getTracks:()=>[{readyState:'live',stop(){}}]};
  const sender=require('../stream-signaling.js').createSender({createPeer:()=>new Peer(),send:d=>sent.push(d)});
  return {sent,stream,sender,start:()=>sender.start(stream)};
}
test('刷新接收端和 media 切回投屏均建立新 offer，保留捕获流',async()=>{
  const h=setupSender();await h.start();const first=h.sent.find(d=>d.type==='offer');
  await h.sender.receive({type:'answer',sdp:'answer-one',sessionId:first.sessionId});
  await h.sender.receive({type:'receiver-ready'});const offers=h.sent.filter(d=>d.type==='offer');
  assert.equal(offers.length,2);assert.notEqual(offers[1].sdp,first.sdp,'刷新时必须创建新 PC/offer');
  await h.sender.receive({type:'answer',sdp:'answer-two',sessionId:offers[1].sessionId});
  await h.sender.receive({type:'receiver-ready'});assert.equal(h.sent.filter(d=>d.type==='offer').length,3);
});
test('answer 前提前到达的 ICE 在 remoteDescription 完成后回放',async()=>{
  const h=setupSender();await h.start();const offer=h.sent.find(d=>d.type==='offer'),candidate={candidate:'early'};
  await h.sender.receive({type:'ice',candidate,sessionId:offer.sessionId});
  await h.sender.receive({type:'answer',sdp:'answer',sessionId:offer.sessionId});
  assert.deepEqual(Peer.peers.at(-1).added,[candidate]);
});
test('异步应用 answer 与 ICE 并发时不丢候选',async()=>{
  const h=setupSender();await h.start();const offer=h.sent.find(d=>d.type==='offer'),pc=Peer.peers.at(-1),gate=deferred();pc.remoteGate=gate.promise;
  const answer=h.sender.receive({type:'answer',sdp:'answer',sessionId:offer.sessionId});
  const ice=h.sender.receive({type:'ice',candidate:{candidate:'during-answer'},sessionId:offer.sessionId});
  gate.resolve();await Promise.all([answer,ice]);assert.equal(pc.added.length,1);
});
function setupReceiver(){
  Peer.peers=[];const sent=[];
  const receiver=require('../stream-signaling.js').createReceiver({createPeer:()=>new Peer(),send:d=>sent.push(d)});
  return {sent,receiver};
}
test('接收端保留在 offer 前到达的同一会话 ICE',async()=>{
  const h=setupReceiver(),candidate={candidate:'before-offer'};
  await h.receiver.receive({type:'ice',sessionId:'session-one',candidate});
  await h.receiver.receive({type:'offer',sessionId:'session-one',sdp:'offer'});
  assert.deepEqual(Peer.peers.at(-1).added,[candidate]);
});
test('接收端不把上一会话迟到 ICE 应用到刷新后的新 PC',async()=>{
  const h=setupReceiver();await h.receiver.receive({type:'offer',sessionId:'old',sdp:'old-offer'});
  await h.receiver.receive({type:'offer',sessionId:'new',sdp:'new-offer'});
  await h.receiver.receive({type:'ice',sessionId:'old',candidate:{candidate:'stale'}});
  assert.deepEqual(Peer.peers.at(-1).added,[]);
});
test('重新协商后忽略旧 answer 与旧 ICE，重复 answer 不破坏连接',async()=>{
  const h=setupSender();await h.start();const first=h.sent.find(d=>d.type==='offer');
  await h.sender.receive({type:'receiver-ready'});const current=h.sent.filter(d=>d.type==='offer').at(-1),pc=Peer.peers.at(-1);
  await h.sender.receive({type:'answer',sessionId:first.sessionId,sdp:'stale-answer'});
  await h.sender.receive({type:'ice',sessionId:first.sessionId,candidate:{candidate:'stale'}});
  assert.equal(pc.remoteDescription,null);assert.deepEqual(pc.added,[]);
  await h.sender.receive({type:'answer',sessionId:current.sessionId,sdp:'current-answer'});
  await h.sender.receive({type:'answer',sessionId:current.sessionId,sdp:'duplicate-answer'});
  assert.equal(pc.remoteDescription.sdp,'current-answer');
});
test('停止发生在 createOffer 期间时不会发出迟到 offer 或继续分享',async()=>{
  const {createSender}=require('../stream-signaling.js'),gate=deferred(),sent=[],pc=new Peer();pc.offerGate=gate.promise;
  let added=false;pc.addTrack=()=>{added=true;};
  const sender=createSender({createPeer:()=>pc,send:d=>sent.push(d)});
  const starting=sender.start({getTracks:()=>[{}]});await Promise.resolve();assert.equal(added,true);
  sender.stop();gate.resolve();await starting;
  assert.equal(sent.some(d=>d.type==='offer'),false);assert.equal(pc.closed,true);
});
test('接收端切换 media/reset 时取消正在应用的旧 offer',async()=>{
  const {createReceiver}=require('../stream-signaling.js'),gate=deferred(),sent=[],pc=new Peer();pc.remoteGate=gate.promise;
  const receiver=createReceiver({createPeer:()=>pc,send:d=>sent.push(d)});
  const receiving=receiver.receive({type:'offer',sessionId:'reset-during-offer',sdp:'old'});
  await Promise.resolve();receiver.reset();gate.resolve();await receiving.catch(e=>assert.equal(e.message,'closed'));
  assert.equal(sent.some(d=>d.type==='answer'),false);assert.equal(pc.closed,true);
});
test('接收端串行处理 offer 与同时到达 ICE，只向当前会话答复',async()=>{
  const {createReceiver}=require('../stream-signaling.js'),gate=deferred(),sent=[],pc=new Peer();pc.remoteGate=gate.promise;
  const receiver=createReceiver({createPeer:()=>pc,send:d=>sent.push(d)});
  const offer=receiver.receive({type:'offer',sessionId:'concurrent',sdp:'offer'});
  const ice=receiver.receive({type:'ice',sessionId:'concurrent',candidate:{candidate:'concurrent'}});
  gate.resolve();await Promise.all([offer,ice]);
  assert.deepEqual(pc.added,[{candidate:'concurrent'}]);assert.equal(sent.find(d=>d.type==='answer').sessionId,'concurrent');
});
test('真实投屏页与合成测试页均接入相同共享协商模块',()=>{
  for(const file of ['stream.html','tests/stream-smoke.html']){
    const html=fs.readFileSync(path.join(root,file),'utf8');assert.match(html,/src="(?:\.\/|\.\.\/)stream-signaling\.js/);assert.match(html,/StreamSignaling\.createSender/);
    for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new vm.Script(script[1]));
  }
});

test('接收端与发送端协商抛出异常时释放破损连接并允许恢复',async()=>{
  const {createReceiver}=require('../stream-signaling.js'),sent=[];
  let failCount=1;
  class BrokenPeer extends Peer{
    async setRemoteDescription(desc){
      if(failCount-->0) throw new Error('SDP parse error');
      return super.setRemoteDescription(desc);
    }
  }
  const receiver=createReceiver({createPeer:()=>new BrokenPeer(),send:d=>sent.push(d)});
  await receiver.receive({type:'offer',sessionId:'fail-then-recover',sdp:'bad'}).catch(e=>assert.equal(e.message,'SDP parse error'));
  // Second offer for same or new session should not be blocked and should produce answer
  await receiver.receive({type:'offer',sessionId:'fail-then-recover',sdp:'good'});
  assert.equal(sent.some(d=>d.type==='answer'&&d.sessionId==='fail-then-recover'),true);
});

test('发送端在最后一轮异步编码设置期间停止时不发旧 offer',async()=>{
  const {createSender}=require('../stream-signaling.js');
  const started=deferred(),gate=deferred(),sent=[],pc=new Peer();
  let calls=0;
  pc.getSenders=()=>[{track:{kind:'video'},getParameters:()=>({encodings:[{}]}),setParameters:()=>{
    if(++calls===2){started.resolve();return gate.promise;}
    return Promise.resolve();
  }}];
  const sender=createSender({createPeer:()=>pc,send:data=>sent.push(data)});
  const starting=sender.start({getTracks:()=>[{}]},{bitrate:1000000});
  await started.promise;
  sender.stop();
  gate.resolve();
  await starting;
  assert.equal(sent.some(data=>data.type==='offer'),false);
  assert.ok(pc.closed);
});

test('投屏接收端转发协商期间提前到达的轨道，同时保留协商失败前的画面',async()=>{
  const {createReceiver}=require('../stream-signaling.js');
  const events=[],pc1=new Peer(),pc2=new Peer(),candidates=[pc1,pc2];
  pc1.setRemoteDescription=async desc=>{
    await Peer.prototype.setRemoteDescription.call(pc1,desc);
    pc1.ontrack({track:{id:'early-video'}});
  };
  pc2.createAnswer=async()=>{throw new Error('answer failed');};
  const receiver=createReceiver({
    createPeer:()=>candidates.shift(),send:data=>events.push(data.type),
    onConnecting:()=>events.push('connecting'),onTrack:event=>events.push(event.track.id),
  });
  await receiver.receive({type:'offer',sessionId:'one',sdp:'first'});
  assert.ok(events.includes('early-video'));
  assert.ok(events.indexOf('connecting')<events.indexOf('early-video'));
  await assert.rejects(receiver.receive({type:'offer',sessionId:'two',sdp:'second'}),/answer failed/);
  assert.equal(pc1.closed,false,'active picture must survive failed renegotiation');
  assert.equal(pc2.closed,true);
  assert.equal(events.filter(x=>x==='connecting').length,1);
});

test('stop 先于同会话 offer 到达时不会启动已结束的投屏',async()=>{
  const {createReceiver}=require('../stream-signaling.js'),sent=[];
  const receiver=createReceiver({createPeer:()=>new Peer(),send:data=>sent.push(data)});
  await receiver.receive({type:'stop',sessionId:'stopped'});
  await receiver.receive({type:'offer',sessionId:'stopped',sdp:'late-offer'});
  assert.deepEqual(sent,[]);
});
