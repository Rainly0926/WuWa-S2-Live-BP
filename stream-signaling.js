(function(root){
  'use strict';
  const DEFAULT_ICE_SERVERS=[
    {urls:'stun:stun.qq.com:3478'},
    {urls:'stun:stun.miwifi.com:3478'},
    {urls:'stun:stun.cloudflare.com:3478'},
    {urls:'stun:stun.l.google.com:19302'}
  ];
  const getIceServers=()=>{
    if(Array.isArray(root?.ICE_SERVERS)&&root.ICE_SERVERS.length)return root.ICE_SERVERS;
    return DEFAULT_ICE_SERVERS;
  };
  const makePeer=()=>new RTCPeerConnection({iceServers:getIceServers()});
  const sessionKey=d=>typeof d.sessionId==='string'?d.sessionId:'';
  function serial(){let pending=Promise.resolve();return task=>{const result=pending.then(task);pending=result.catch(()=>{});return result;};}
  function createSender(options){
    const enqueue=serial(),send=options.send,createPeer=options.createPeer||makePeer;
    let stream=null,pc=null,sessionId='',epoch=0,candidates=[];
    const notify=()=>options.onState?.(pc?.connectionState||'closed',pc);
    function close(){if(pc){const old=pc;pc=null;old.close();}candidates=[];}
    async function offer(expectedEpoch){
      if(expectedEpoch!==epoch||!stream)return;
      close();const peer=createPeer();pc=peer;
      sessionId=Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);const id=sessionId;
      const current=()=>pc===peer&&expectedEpoch===epoch;
      stream.getTracks().forEach(track=>peer.addTrack(track,stream));
      peer.onicecandidate=e=>{if(current()&&e.candidate)send({type:'ice',sessionId:id,candidate:e.candidate.toJSON()});};
      peer.onconnectionstatechange=()=>{if(current())notify();};
      try{
        const description=await peer.createOffer();if(!current())return;
        await peer.setLocalDescription(description);if(!current())return;
        send({type:'offer',sessionId:id,sdp:peer.localDescription.sdp});
      }catch(err){
        if(current()){close();sessionId='';}
        throw err;
      }
    }
    return {
      start(value){epoch++;stream=value;const expected=epoch;close();return enqueue(()=>offer(expected));},
      receive(data){
        if(!data||typeof data!=='object')return Promise.resolve();
        const expected=epoch;
        return enqueue(async()=>{
          if(expected!==epoch||!stream)return;
          if(data.type==='receiver-ready'){await offer(expected);return;}
          if(!pc||!sessionKey(data)||sessionKey(data)!==sessionId)return;
          const peer=pc;
          if(data.type==='answer'&&typeof data.sdp==='string'){
            if(peer.signalingState!=='have-local-offer')return;
            await peer.setRemoteDescription({type:'answer',sdp:data.sdp});
            if(peer!==pc||expected!==epoch)return;
            for(const candidate of candidates){try{await peer.addIceCandidate(candidate);}catch(_){}if(peer!==pc||expected!==epoch)return;}
            candidates=[];options.onAnswer?.(peer);
          }else if(data.type==='ice'&&data.candidate){
            if(peer.remoteDescription){try{await peer.addIceCandidate(data.candidate);}catch(_){}}
            else if(candidates.length<256)candidates.push(data.candidate);
          }else if(data.type==='stop')options.onStop?.();
        });
      },
      stop(){epoch++;stream=null;const id=sessionId;close();sessionId='';if(id)send({type:'stop',sessionId:id});}
    };
  }
  function createReceiver(options){
    const enqueue=serial(),send=options.send,createPeer=options.createPeer||makePeer;
    let pc=null,sessionId='',epoch=0;
    const pending=new Map(),retired=new Set();
    function retire(id){if(id){retired.add(id);if(retired.size>32)retired.delete(retired.values().next().value);}}
    function close(){if(pc){const old=pc;pc=null;old.close();}}
    function queue(id,candidate){
      if(retired.has(id))return;
      if(!pending.has(id)){if(pending.size>=8)pending.delete(pending.keys().next().value);pending.set(id,[]);}
      const list=pending.get(id);if(list.length<256)list.push(candidate);
    }
    return {
      receive(data){
        if(!data||typeof data!=='object')return Promise.resolve();
        const expected=epoch;
        return enqueue(async()=>{
          if(expected!==epoch)return;
          const id=sessionKey(data);if(!id||retired.has(id))return;
          if(data.type==='stop'){
            if(pc&&(!id||id===sessionId)){retire(sessionId);close();sessionId='';options.onStop?.();}return;
          }
          if(data.type==='ice'&&data.candidate){
            if(pc&&id===sessionId&&pc.remoteDescription){try{await pc.addIceCandidate(data.candidate);}catch(_){}}
            else queue(id,data.candidate);
            return;
          }
          if(data.type!=='offer'||typeof data.sdp!=='string')return;
          if(pc&&id&&id===sessionId)return;
          if(sessionId!==id)retire(sessionId);close();sessionId=id;
          const peer=createPeer();pc=peer;const current=()=>pc===peer&&expected===epoch;
          peer.onicecandidate=e=>{if(current()&&e.candidate)send({type:'ice',sessionId:id,candidate:e.candidate.toJSON()});};
          peer.ontrack=e=>{if(current())options.onTrack?.(e,peer);};
          peer.onconnectionstatechange=()=>{if(current())options.onState?.(peer.connectionState,peer);};
          options.onConnecting?.();
          try{
            await peer.setRemoteDescription({type:'offer',sdp:data.sdp});if(!current())return;
            for(const candidate of pending.get(id)||[]){try{await peer.addIceCandidate(candidate);}catch(_){}if(!current())return;}pending.delete(id);
            const answer=await peer.createAnswer();if(!current())return;
            await peer.setLocalDescription(answer);if(!current())return;
            send({type:'answer',sessionId:id,sdp:peer.localDescription.sdp});
          }catch(err){
            if(current()){close();sessionId='';}
            throw err;
          }
        });
      },
      reset(){epoch++;retire(sessionId);close();sessionId='';pending.clear();}
    };
  }
  const api={createSender,createReceiver,getIceServers,DEFAULT_ICE_SERVERS};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.StreamSignaling=api;
})(typeof window!=='undefined'?window:globalThis);
