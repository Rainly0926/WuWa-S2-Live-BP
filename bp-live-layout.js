(function(root){
 'use strict';
 function create(stack,host,warmupHost){
  const home=stack.parentNode,next=stack.nextSibling;
  return {setScene(scene){
   host.hidden=true;
   if(scene==='warmup'&&warmupHost){
    warmupHost.hidden=false;
    if(stack.parentNode!==warmupHost)warmupHost.appendChild(stack);
    return;
   }
   if(warmupHost)warmupHost.hidden=true;
   if(stack.parentNode!==home){if(next&&next.parentNode===home)home.insertBefore(stack,next);else home.appendChild(stack);}
  }};
 }
 function shouldMute(scene,sourceAudio,activeSource,player){return !((scene==='ready'||scene==='warmup')&&sourceAudio&&activeSource===player);}
 function configureOutput(iframe,pure){iframe.style.pointerEvents=pure?'none':'';}
 if(typeof module==='object'&&module.exports){module.exports={create,shouldMute,configureOutput};return;}
 root.BPLiveLayout={create,shouldMute,configureOutput};
})(typeof window!=='undefined'?window:globalThis);
