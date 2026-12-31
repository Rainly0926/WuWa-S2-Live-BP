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
  function tuneSdpBitrate(sdp, maxBps, minBps){
    if(typeof sdp!=='string'||!sdp||!maxBps)return sdp;
    const maxK=Math.max(500,Math.round(maxBps/1000));
    const minK=Math.max(300,Math.round((minBps||Math.round(maxBps*0.45))/1000));
    const startK=Math.min(maxK,Math.max(minK,Math.round(maxK*0.7)));
    const lines=sdp.split('\r\n'),out=[];
    let inVideo=false,addedBand=false;
    for(const line of lines){
      if(line.startsWith('m=')){inVideo=line.startsWith('m=video ');addedBand=false;}
      if(inVideo&&line.startsWith('b=AS:'))continue;
      out.push(line);
      if(inVideo&&!addedBand&&line.startsWith('c=')){out.push('b=AS:'+maxK);addedBand=true;}
      else if(inVideo&&line.startsWith('a=fmtp:')&&!/x-google-max-bitrate/.test(line)){
        out[out.length-1]=line+`;x-google-min-bitrate=${minK};x-google-start-bitrate=${startK};x-google-max-bitrate=${maxK}`;
      }
    }
    return out.join('\r\n');
  }
  function createSender(options){
    const enqueue=serial(),send=options.send,createPeer=options.createPeer||makePeer;
    let stream=null,pc=null,sessionId='',epoch=0,candidates=[],videoEnc=null;
    const notify=()=>options.onState?.(pc?.connectionState||'closed',pc);
    function close(){if(pc){const old=pc;pc=null;old.onicecandidate=null;old.onconnectionstatechange=null;old.close();}candidates=[];}
    async function applyVideoParams(peer){
      const cfg=typeof options.getVideoConfig==='function'?options.getVideoConfig():videoEnc;
      if(!cfg||typeof peer.getSenders!=='function')return;
      try{
        if(typeof peer.getTransceivers==='function'&&typeof RTCRtpSender!=='undefined'&&typeof RTCRtpSender.getCapabilities==='function'){
          const caps=RTCRtpSender.getCapabilities('video')?.codecs||[];
          const preferred=[
            ...caps.filter(c=>/video\/H264/i.test(c.mimeType)),
            ...caps.filter(c=>/video\/VP9/i.test(c.mimeType)),
            ...caps.filter(c=>!/video\/(H264|VP9)/i.test(c.mimeType)),
          ];
          if(preferred.length){
            for(const tr of peer.getTransceivers()){
              if(tr.sender?.track?.kind==='video'&&typeof tr.setCodecPreferences==='function'){
                try{tr.setCodecPreferences(preferred);}catch(_){}
              }
            }
          }
        }
        const vSender=peer.getSenders().find(s=>s.track&&s.track.kind==='video');
        if(vSender&&typeof vSender.getParameters==='function'&&typeof vSender.setParameters==='function'){
          const params=vSender.getParameters()||{};
          if(!Array.isArray(params.encodings)||!params.encodings.length)params.encodings=[{}];
          params.degradationPreference='maintain-resolution';
          if(cfg.bitrate)params.encodings[0].maxBitrate=cfg.bitrate;
          if(cfg.frameRate)params.encodings[0].maxFramerate=cfg.frameRate;
          params.encodings[0].scaleResolutionDownBy=1.0;
          params.encodings[0].networkPriority='high';
          await vSender.setParameters(params);
        }
      }catch(_){}
    }
    async function offer(expectedEpoch){
      if(expectedEpoch!==epoch||!stream)return;
      close();const peer=createPeer();pc=peer;
      sessionId=Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);const id=sessionId;
      const current=()=>pc===peer&&expectedEpoch===epoch;
      try{
        stream.getTracks().forEach(track=>peer.addTrack(track,stream));
        await applyVideoParams(peer);
        if(!current())return;
        peer.onicecandidate=e=>{if(current()&&e.candidate)send({type:'ice',sessionId:id,candidate:e.candidate.toJSON()});};
        peer.onconnectionstatechange=()=>{if(current())notify();};
        const description=await peer.createOffer();if(!current())return;
        const cfg=typeof options.getVideoConfig==='function'?options.getVideoConfig():videoEnc;
        const finalDesc=cfg?.bitrate?{type:description.type,sdp:tuneSdpBitrate(description.sdp,cfg.bitrate,cfg.minBitrate)}:description;
        await peer.setLocalDescription(finalDesc);if(!current())return;
        await applyVideoParams(peer);if(!current())return;
        send({type:'offer',sessionId:id,sdp:peer.localDescription.sdp});
      }catch(err){
        if(current()){close();sessionId='';}
        throw err;
      }
    }
    return {
      start(value,encCfg){epoch++;stream=value;if(encCfg)videoEnc=encCfg;const expected=epoch;close();return enqueue(()=>offer(expected));},
      replaceVideoTrack(track){
        if(!pc||typeof pc.getSenders!=='function'||!track)return Promise.resolve(false);
        const peer=pc,vSender=peer.getSenders().find(s=>s.track?.kind==='video');
        if(!vSender||typeof vSender.replaceTrack!=='function')return Promise.resolve(false);
        return vSender.replaceTrack(track).then(async()=>{
          if(pc!==peer)return false;
          await applyVideoParams(peer);
          return pc===peer;
        }).catch(()=>false);
      },
      getPeer(){return pc;},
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
    function dispose(peer){peer.onicecandidate=null;peer.ontrack=null;peer.onconnectionstatechange=null;peer.close();}
    function close(){if(pc){const old=pc;pc=null;dispose(old);}}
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
            retire(id);pending.delete(id);
            if(pc&&id===sessionId){close();sessionId='';options.onStop?.();}
            return;
          }
          if(data.type==='ice'&&data.candidate){
            if(pc&&id===sessionId&&pc.remoteDescription){try{await pc.addIceCandidate(data.candidate);}catch(_){}}
            else queue(id,data.candidate);
            return;
          }
          if(data.type!=='offer'||typeof data.sdp!=='string')return;
          if(pc&&id&&id===sessionId)return;
          // Keep the current stream while negotiating its replacement.
          const candidate=createPeer();
          const earlyTracks=[],earlyIce=[];
          let swapped=false;
          const isStale=()=>expected!==epoch||(swapped&&pc!==candidate);
          candidate.onicecandidate=e=>{
            if(isStale()||!e.candidate)return;
            const packet={type:'ice',sessionId:id,candidate:e.candidate.toJSON()};
            if(swapped)send(packet);else earlyIce.push(packet);
          };
          candidate.ontrack=e=>{
            if(isStale())return;
            if(swapped)options.onTrack?.(e,candidate);else earlyTracks.push(e);
          };
          candidate.onconnectionstatechange=()=>{if(swapped&&pc===candidate&&expected===epoch)options.onState?.(candidate.connectionState,candidate);};
          try{
            await candidate.setRemoteDescription({type:'offer',sdp:data.sdp});
            if(isStale()){dispose(candidate);return;}
            const queuedIce=pending.get(id)||[];
            pending.delete(id);
            for(const ice of queuedIce){
              try{await candidate.addIceCandidate(ice);}catch(_){}
              if(isStale()){dispose(candidate);return;}
            }
            const answer=await candidate.createAnswer();
            if(isStale()){dispose(candidate);return;}
            await candidate.setLocalDescription(answer);
            if(isStale()){dispose(candidate);return;}
            if(sessionId!==id)retire(sessionId);
            close();
            pc=candidate;sessionId=id;swapped=true;
            options.onConnecting?.();
            if(isStale())return;
            send({type:'answer',sessionId:id,sdp:candidate.localDescription.sdp});
            for(const packet of earlyIce)if(!isStale())send(packet);
            for(const event of earlyTracks)if(!isStale())options.onTrack?.(event,candidate);
            if(!isStale()&&candidate.connectionState!=='new')options.onState?.(candidate.connectionState,candidate);
          }catch(err){
            dispose(candidate);
            if(swapped&&pc===candidate){pc=null;sessionId='';}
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
