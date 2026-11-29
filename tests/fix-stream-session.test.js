const{test}=require('node:test');const assert=require('node:assert/strict');const S=require('../stream-signaling.js');
class Peer{constructor(){this.signalingState='stable';this.localDescription=null;this.remoteDescription=null;}addTrack(){}async createOffer(){return{type:'offer',sdp:'offer'};}async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==='offer'?'have-local-offer':'stable';}async setRemoteDescription(d){this.remoteDescription=d;this.signalingState='stable';}async addIceCandidate(){}async createAnswer(){return{type:'answer',sdp:'answer'};}close(){this.closed=true;}}
test('sender ignores stop without exact session instead of stopping capture',async()=>{let stopped=0;const sender=S.createSender({createPeer:()=>new Peer(),send(){},onStop(){stopped++;}});await sender.start({getTracks:()=>[{}]});await sender.receive({type:'stop'});assert.equal(stopped,0);});
test('sender rejects sessionless answer',async()=>{const peer=new Peer();const sender=S.createSender({createPeer:()=>peer,send(){}});await sender.start({getTracks:()=>[{}]});await sender.receive({type:'answer',sdp:'injected'});assert.equal(peer.remoteDescription,null);});
test('receiver rejects sessionless offers before allocating peer',async()=>{let peers=0;const receiver=S.createReceiver({createPeer:()=>{peers++;return new Peer();},send(){}});await receiver.receive({type:'offer',sdp:'injected'});assert.equal(peers,0);});
test('player screen sender uses configured ICE servers',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'../stream.html'),'utf8');
 assert.match(html,/iceServers\s*:\s*window\.StreamSignaling\.getIceServers\(\)/);
});
