(function(root){
 'use strict';
function resumeVideos(stack){
  if(!stack||typeof stack.querySelectorAll!=='function')return;
  stack.querySelectorAll('video').forEach(v=>{
   if((v.src||v.srcObject)&&v.style?.display!=='none'&&!v.ended){
    try{const p=v.play?.();if(p&&typeof p.catch==='function')p.catch(()=>{});}catch(_){}
   }
  });
 }
 function create(stack,host,warmupHost){
  const home=stack.parentNode,next=stack.nextSibling;
  return {setScene(scene){
   host.hidden=true;
   if(scene==='warmup'&&warmupHost){
    warmupHost.hidden=false;
    if(stack.parentNode!==warmupHost){warmupHost.appendChild(stack);resumeVideos(stack);}
    return;
   }
   if(warmupHost)warmupHost.hidden=true;
   if(stack.parentNode!==home){if(next&&next.parentNode===home)home.insertBefore(stack,next);else home.appendChild(stack);resumeVideos(stack);}
  }};
 }
 function shouldMute(scene,sourceAudio,activeSource,player){return !((scene==='ready'||scene==='warmup')&&sourceAudio&&activeSource===player);}
 function configureOutput(iframe,pure){iframe.style.pointerEvents=pure?'none':'';}
 if(typeof module==='object'&&module.exports){module.exports={create,shouldMute,configureOutput};return;}
 root.BPLiveLayout={create,shouldMute,configureOutput};
})(typeof window!=='undefined'?window:globalThis);
