(function(){
  'use strict';
  const tools=document.getElementById('viewer-tools'),button=document.getElementById('viewer-fullscreen');
  // OBS 使用 output=1，始终保持纯净画面。
  if(!tools||new URLSearchParams(location.search).get('output')==='1')return;
  tools.hidden=false;
  const root=document.documentElement,message=document.getElementById('viewer-message');
  const active=()=>Boolean(document.fullscreenElement||document.webkitFullscreenElement);
  // 全屏时工具按钮在静止约 2.5 秒后自动隐藏，移动鼠标或按键即重新显示，避免遮挡画面。
  let idleTimer=null;
  function showTools(){
    tools.classList.remove('idle-fade');
    clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>tools.classList.add('idle-fade'),1200);
  }
  function render(){
    button.textContent=active()?'⛶ 退出全屏':'⛶ 全屏';button.setAttribute('aria-pressed',String(active()));
    message.textContent='';window.dispatchEvent(new Event('resize'));
    showTools();
  }
  ['mousemove','pointerdown','keydown','touchstart'].forEach(ev=>document.addEventListener(ev,showTools,{passive:true}));
  button.onclick=async()=>{
    message.textContent='';
    try{
      if(active()){
        const exit=document.exitFullscreen||document.webkitExitFullscreen;if(exit)await exit.call(document);
      }else{
        const enter=root.requestFullscreen||root.webkitRequestFullscreen;
        if(!enter)throw Error('当前浏览器不支持网页全屏，请使用 Chrome。');
        await enter.call(root);button.blur();
      }
      render();
    }catch(error){message.textContent=error.message||'未能进入全屏，请重试。';}
  };
  document.addEventListener('fullscreenchange',render);document.addEventListener('webkitfullscreenchange',render);
  render();
})();
