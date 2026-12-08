(function(root){
  'use strict';
  // 画面铺满：来源接近 16:9 时直接铺满面板（不留黑边）；来源比例与面板相差太大（竖屏、超宽屏等）时，
  // 改为“完整显示”，空白处用同一画面的模糊放大图垫底，也不出现黑边，同时不裁掉画面内容。
  const TO_CONTAIN=1.18,TO_COVER=1.12;   // 两个阈值错开，避免临界比例来回跳动
  // 返回 true = 完整显示（垫模糊底）；false = 铺满（裁掉少量边缘）
  function shouldContain(vw,vh,bw,bh,wasContain){
    if(!vw||!vh||!bw||!bh)return !!wasContain;
    const ratio=(vw/vh)/(bw/bh),off=Math.max(ratio,1/ratio);
    return wasContain?off>TO_COVER:off>TO_CONTAIN;
  }
  if(typeof module==='object'&&module.exports){module.exports={shouldContain,TO_CONTAIN,TO_COVER};return;}
  root.JiuyuFeedFit={shouldContain};
  const doc=root.document;
  if(!doc||!doc.getElementById('stage'))return;
  function backdrop(screen){
    let c=screen.querySelector(':scope>canvas.feed-backdrop');
    if(!c){c=doc.createElement('canvas');c.className='feed-backdrop';c.width=64;c.height=36;c.setAttribute('aria-hidden','true');screen.insertBefore(c,screen.firstChild);}
    return c;
  }
  function clearBackdrop(screen){
    if(screen.dataset.fit)delete screen.dataset.fit;
    const c=screen.querySelector(':scope>canvas.feed-backdrop');
    if(c){try{c.getContext('2d').clearRect(0,0,c.width,c.height);}catch(_){}}
  }
  function fit(p){
    const video=doc.getElementById('feed-video-'+p);if(!video||!video.parentElement)return;
    const screen=video.parentElement,vw=video.videoWidth,vh=video.videoHeight,bw=screen.clientWidth,bh=screen.clientHeight;
    if(video.style.display==='none'||!vw||!vh){clearBackdrop(screen);return;}
    if(!bw||!bh)return;      // 面板暂时不可见时保留 fit，待切回后按真实尺寸重算
    const was=screen.dataset.fit==='contain',contain=shouldContain(vw,vh,bw,bh,was);
    if(contain){backdrop(screen);if(!was)screen.dataset.fit='contain';}
    else if(was)clearBackdrop(screen);
  }
  function paint(){
    for(const p of [1,2]){
      const video=doc.getElementById('feed-video-'+p);if(!video||!video.parentElement)continue;
      const screen=video.parentElement;if(screen.dataset.fit!=='contain'||video.readyState<2||video.style.display==='none')continue;
      const c=screen.querySelector(':scope>canvas.feed-backdrop');if(!c)continue;
      try{c.getContext('2d').drawImage(video,0,0,c.width,c.height);}catch(e){}
    }
  }
  setInterval(()=>{fit(1);fit(2);},250);
  setInterval(paint,120);
})(typeof window!=='undefined'?window:globalThis);
