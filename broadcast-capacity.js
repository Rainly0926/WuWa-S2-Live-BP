/* The director's desk only. No new topics, assets or fields are sent to the receivers. */
(function(root){
  'use strict';
  const groupNames={players:'对阵选手',casters:'本期解说',predictions:'预测嘉宾',promotion:'晋级选手',schedule:'赛程头像',poster:'候场海报',other:'赛程、比分、链接等'};
  const normalLimits={players:14500,casters:7000,predictions:7000,promotion:6300,schedule:4500,poster:34500};
  const smallLimits={players:9200,casters:4500,predictions:4500,promotion:4000,schedule:2800,poster:25500};
  const kb=n=>(n/1000).toFixed(1);
  const bytes=n=>n.toLocaleString('zh-CN')+' 字节';
  const schedAvatarList=s=>[...(s.scheduleData?.todayMatches||[]),...(s.scheduleData?.futureMatches||[])].flatMap(x=>[x.p1avatar||'',x.p2avatar||'']);
  const groups=s=>({players:[s.p1avatar,s.p2avatar],casters:s.casters.map(x=>x.avatar),
    predictions:s.predictions.map(x=>x.avatar),promotion:s.promotionData.slots.map(x=>x.avatar),
    schedule:schedAvatarList(s),poster:[s.prematchData.poster]});
  // Re-read the latest state before applying a preview. A different image or row
  // arrangement invalidates it. Live scores, names and bracket updates survive.
  function imagePatch(before,now,edits){
    const a=groups(before),b=groups(now);
    if(Object.keys(a).some(k=>a[k].length!==b[k].length||a[k].some((v,i)=>v!==b[k][i])))return null;
    const patch={};
    for(const k of ['p1avatar','p2avatar'])if(edits.has(now[k]))patch[k]=edits.get(now[k]);
    const rep=rows=>rows.map(v=>edits.has(v.avatar)?{...v,avatar:edits.get(v.avatar)}:v);
    for(const k of ['casters','predictions'])if(b[k].some(v=>edits.has(v)))patch[k]=rep(now[k]);
    if(b.promotion.some(v=>edits.has(v)))patch.promotionData={...now.promotionData,slots:rep(now.promotionData.slots)};
    const repSched=rows=>rows.map(v=>{
      const next={};
      if(edits.has(v.p1avatar))next.p1avatar=edits.get(v.p1avatar);
      if(edits.has(v.p2avatar))next.p2avatar=edits.get(v.p2avatar);
      return Object.keys(next).length?{...v,...next}:v;
    });
    if(b.schedule.some(v=>edits.has(v)))patch.scheduleData={...now.scheduleData,todayMatches:repSched(now.scheduleData.todayMatches),futureMatches:repSched(now.scheduleData.futureMatches)};
    if(edits.has(now.prematchData.poster))patch.prematchData={...now.prematchData,poster:edits.get(now.prematchData.poster)};
    return patch;
  }
  // JPEG/PNG/WebP in, WebP out. Never fetch third-party URLs for optimisation.
  // Try the highest quality first, reduce dimensions only if the budget requires it.
  async function encode(src,group='players',compact=false){
    const poster=group==='poster',limit=(compact?smallLimits:normalLimits)[group];
    if(src.startsWith('data:image/')&&src.length<=limit&&!compact)return src;
    const im=new Image();im.src=src;await im.decode();
    const canvas=document.createElement('canvas');
    const w=im.naturalWidth||im.width,h=im.naturalHeight||im.height;
    if(!w||!h)throw Error('图片没有有效尺寸');
    const edge=Math.min(w,h);
    const bounds=poster?[960,540]:group==='players'?[240,240]:group==='schedule'?[128,128]:[160,160];
    const sw=poster?w:edge,sh=poster?h:edge;
    const scale=Math.min(1,bounds[0]/sw,bounds[1]/sh);
    let best=src.startsWith('data:image/')?src:'';
    for(const factor of [1,.83,.68,.54]){
      canvas.width=Math.max(1,Math.round(sw*scale*factor));
      canvas.height=Math.max(1,Math.round(sh*scale*factor));
      const ctx=canvas.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(im,(w-sw)/2,(h-sh)/2,sw,sh,0,0,canvas.width,canvas.height);
      for(const q of compact?[.68,.55,.42]:[.87,.78,.68,.57,.47]){
        let result=canvas.toDataURL('image/webp',q);
        if(!result.startsWith('data:image/webp;'))result=canvas.toDataURL('image/jpeg',q);
        if(!/^data:image\/(webp|jpeg);base64,.+/.test(result))continue;
        if(!best||result.length<best.length)best=result;
        if(best.length<=limit)return best;
      }
    }
    if(compact&&best)return best;
    throw Error('图片压缩后仍过大，请换用细节更少的图片');
  }
  const markup=`
    <div id="sync-strip" class="sync-strip" aria-label="播出同步">
      <div class="sync-row">
        <div class="sync-channel"><span class="sync-signal" aria-hidden="true"></span><strong id="sync-phase" role="status">正在读取频道</strong></div>
        <div class="sync-sources" aria-label="已保存的画面来源">
          <span id="sync-a">A 方未设链接</span><span id="sync-b">B 方未设链接</span>
        </div>
        <button type="button" id="sync-retry" hidden>重试发送</button>
        <button type="button" id="sync-capacity-open" aria-haspopup="dialog" aria-controls="sync-dialog">
          <span>同步用量</span><span class="sync-track" aria-hidden="true"><i id="sync-usage"></i></span>
          <strong id="sync-total">… / 200 KB</strong><span class="sync-more">明细</span>
        </button>
      </div>
      <div id="sync-notice" role="alert" hidden></div>
    </div>
    <dialog id="sync-dialog" aria-labelledby="sync-title">
      <div class="sync-dialog-header">
        <h2 id="sync-title">同步用量</h2><button type="button" id="sync-close" aria-label="关闭同步用量" autofocus>×</button>
      </div>
      <div class="sync-stat">
        <div><strong id="sync-used">0</strong><span> / 200 KB</span></div>
        <strong id="sync-space"></strong>
      </div>
      <div class="sync-track" role="meter" aria-label="播出消息字节数" aria-valuemin="0" aria-valuemax="200000" id="sync-meter"><i id="sync-bar"></i></div>
      <div id="sync-precise"></div>
      <div class="sync-groups">${Object.entries(groupNames).map(([key,text])=>`<div class="sync-group"><span>${text}</span><span class="sync-track" aria-hidden="true"><i id="sync-group-bar-${key}"></i></span><span id="sync-group-${key}"></span></div>`).join('')}</div>
      <div class="sync-tips" id="sync-help">
        <strong>哪些内容会占用额度？</strong>
        <p>已设置的头像和海报都会随比分发送，包括隐藏的嘉宾头像。素材库中未使用的图片、角色动画和直播视频不计入用量。</p>
        <p id="sync-rule">新增图片最多用到 190 KB，另留 10 KB 给比分、切场和直播间链接。</p>
      </div>
      <section id="sync-sample" hidden aria-label="图片压缩对比">
        <div class="sync-pick"><label for="sync-image-select">画质对比</label><select id="sync-image-select"></select></div>
        <div class="sync-images">
          <figure><img id="sync-original" alt="当前播出副本"><figcaption id="sync-original-size"></figcaption></figure>
          <figure><img id="sync-compressed" alt="压缩预览"><figcaption id="sync-compressed-size"></figcaption></figure>
        </div>
      </section>
      <div class="sync-optimize">
        <div id="sync-outcome" role="status"></div>
        <div class="sync-actions">
          <button type="button" id="sync-preview">预览压缩</button>
          <button type="button" id="sync-apply" hidden>应用压缩</button>
        </div>
      </div>
    </dialog>
  `;
  function mount(session,feedback){
    const el=id=>document.getElementById(id);
    const strip=el('sync-strip'),panel=el('sync-dialog'),open=el('sync-capacity-open'),preview=el('sync-preview'),apply=el('sync-apply');
    const outcome=el('sync-outcome');
    if(!strip||!session.syncInfo)return;
    let version=0,plan=null,working=false;
    const names={offline:'暂未连接频道',local:'仅本机同步',connected:'频道已连接',sending:'本机已保存，发送中',sent:'已发至频道',
      failed:'本机已保存，发送失败',oversize:'同步暂停 · 数据超限',storage:'保存失败'};
    const phases={offline:'warn',local:'muted',connected:'ok',sending:'busy',sent:'ok',failed:'err',oversize:'err',storage:'err'};
    const phaseEl=el('sync-phase');
    const text=(target,value)=>{if(target.textContent!==value)target.textContent=value;};
    const meter=(target,n)=>{target.style.width=Math.min(100,n)+'%';};
    function source(v){
      if(!v?.url)return '未设链接';
      if(v.kind==='room')return 'B站';
      if(v.kind==='media')return '视频直链';
      try{
        const host=new URL(v.url).hostname;
        if(/(kuaishou|gifshow|chenzhongtech|kwai)\./.test(host))return '快手';
        if(/huya\./.test(host))return '虎牙';
        if(/douyu\./.test(host))return '斗鱼';
        if(/douyin|amemv/.test(host))return '抖音';
      }catch(_){}
      return '已填链接';
    }
    function hint(c){
      if(c.phase==='storage')return '未能保存。请检查本机存储空间，再重新提交。';
      if(c.phase==='oversize')return '当前超过上限 '+bytes(c.bytes-c.limit)+'。请打开明细预览压缩，恢复后再核对 05。';
      if(c.blocked)return '本次未应用，原配置已保留。预计需要 '+bytes(c.blocked.bytes)+'，请打开明细压缩图片后重试。';
      if(c.phase==='failed')return '请重试发送，并查看 05 播出窗是否更新。';
      if(c.phase==='offline'&&c.pending)return '本机有待发内容，连接恢复后会尝试补发。请保留导播窗口。';
      if(c.remote&&c.tone==='critical')return '剩余空间较少，建议先压缩图片。比分与场景仍可在额度内更新。';
      if(c.remote&&c.tone==='warn')return '已用超过八成。继续添加头像或海报前，可先查看用量明细。';
      return '';
    }
    function render(s){
      const c=session.syncInfo(),phase=c.phase,pct=100*c.bytes/c.limit;
      strip.dataset.phase=phases[phase];
      panel.dataset.tone=strip.dataset.tone=c.remote?c.tone:'normal';
      text(phaseEl,names[phase]);
      phaseEl.title=c.remote?'仅表示与同步频道的连接和发送状态。画面与声音请在 05 播出窗确认。':'本机模式下不会发送到比赛频道';
      for(const p of [1,2]){
        const tag=el(p===1?'sync-a':'sync-b'),src=s['source'+p];
        tag.dataset.link=src.url?'yes':'no';
        text(tag,(p===1?'A':'B')+' · '+source(src));
        tag.title=src.url?'已保存来源，播放状态请在 05 核对':'尚未保存直播间或视频链接';
      }
      const warn=hint(c);
      text(el('sync-notice'),warn);el('sync-notice').hidden=!warn;
      el('sync-retry').hidden=phase!=='failed';
      text(el('sync-total'),kb(c.bytes)+' / 200 KB');
      meter(el('sync-usage'),pct);open.title=bytes(c.bytes)+'，点击查看各项占用';
      if(!panel.open)return;
      text(el('sync-used'),kb(c.bytes));
      text(el('sync-space'),(c.bytes>c.limit?'已超出 ':'还可用 ')+kb(Math.abs(c.limit-c.bytes))+' KB');
      const track=el('sync-meter');
      track.setAttribute('aria-valuenow',Math.min(c.bytes,c.limit));
      track.setAttribute('aria-valuetext',bytes(c.bytes)+' / 200,000 字节');
      meter(el('sync-bar'),pct);
      text(el('sync-precise'),bytes(c.bytes)+' / 200,000 字节 · '+pct.toFixed(1)+'%');
      for(const k in groupNames){
        const n=c.groups[k],v=el('sync-group-'+k);
        text(v,n?kb(n)+' KB':'—');v.title=bytes(n);
        meter(el('sync-group-bar-'+k),100*n/c.limit);
      }
      text(el('sync-rule'),c.remote?'新增图片后总量需在 190 KB 以内，给改分、切场和链接留 10 KB。':'当前为本机模式，200 KB 仅作为远程同步的参考上限。');
      if(!plan&&!working){
        preview.disabled=!c.images;
        text(outcome,c.images?'仅压缩当前播出副本，原始文件和素材库不变。':'暂无内嵌图片，无需压缩。');
      }
    }
    const sample=el('sync-sample'),picker=el('sync-image-select');
    function showSample(){
      const item=plan?.samples[picker.selectedIndex];if(!item)return;
      el('sync-original').src=item.src;
      el('sync-compressed').src=item.next;
      text(el('sync-original-size'),'当前 '+kb(item.src.length)+' KB');
      text(el('sync-compressed-size'),'压缩后 '+kb(item.next.length)+' KB');
    }
    picker.onchange=showSample;
    function showComparison(before,edits){
      const samples=[];
      for(const [k,items] of Object.entries(groups(before))){
        const todayLen=(before.scheduleData?.todayMatches||[]).length;
        items.forEach((src,i)=>{
          if(!edits.has(src))return;
          let label=k==='players'?(i===0?'A 方头像':'B 方头像'):groupNames[k]+(k==='poster'?'':' '+(i+1));
          if(k==='schedule'){
            const isToday=i<todayLen*2;
            const local=isToday?i:i-todayLen*2;
            label=(isToday?'今日赛程':'未来赛程')+' #'+(Math.floor(local/2)+1)+(local%2===0?' A方':' B方');
          }
          samples.push({src,next:edits.get(src),label});
        });
      }
      plan={before,edits,samples};
      samples.forEach((item,i)=>{
        const option=document.createElement('option');
        option.textContent=item.label+'  ·  '+(i+1)+' / '+samples.length;
        option.value=String(i);picker.appendChild(option);
      });
      el('sync-help').hidden=true;sample.hidden=false;
      showSample();
    }
    function reset(){
      el('sync-help').hidden=false;sample.hidden=true;
      picker.replaceChildren();
      el('sync-original').removeAttribute('src');
      el('sync-compressed').removeAttribute('src');
      version++;plan=null;working=false;apply.hidden=true;
      preview.disabled=false;preview.textContent='预览压缩';
    }
    el('sync-close').onclick=()=>panel.close();
    panel.addEventListener('close',reset);
    open.onclick=()=>{reset();panel.showModal();panel.scrollTop=0;render(session.get());};
    el('sync-retry').onclick=()=>{if(!session.retry())feedback('当前状态有变化，请核对最新的保存内容。');};
    preview.onclick=async()=>{
      reset();const id=version;
      const before=session.get(),edits=new Map(),requests=new Map();
      for(const [k,items] of Object.entries(groups(before))){
        for(const src of items){
          if(!src.startsWith('data:image/'))continue;
          // A shared image is encoded once at the largest requested size.
          if(!requests.has(src)||smallLimits[requests.get(src)]<smallLimits[k])requests.set(src,k);
        }
      }
      working=true;preview.disabled=true;
      let i=0,skipped=0;
      for(const [src,k] of requests){
        if(id!==version)return;
        text(outcome,'正在本机分析图片 '+(++i)+' / '+requests.size);
        try{
          const tiny=await encode(src,k,true);
          if(tiny.length<src.length&&tiny.length>32)edits.set(src,tiny);
        }catch(_){skipped++;}
      }
      if(id!==version)return;
      const patch=imagePatch(before,session.get(),edits);
      const current=session.syncInfo();
      const estimate=patch&&session.preview(state=>imagePatch(before,state,edits)||{});
      working=false;preview.disabled=false;
      if(!patch||!estimate||!edits.size||estimate.bytes>=current.bytes){
        text(outcome,!patch?'图片已变化，请重新预览。':skipped?'部分图片无法读取，其余图片无需压缩。':'当前图片已足够小，未做修改。');return;
      }
      const saved=current.bytes-estimate.bytes;
      text(outcome,kb(current.bytes)+' → '+kb(estimate.bytes)+' KB，预计节省 '+kb(saved)+' KB。'+
        (estimate.bytes>current.limit?'仍会超限，还需要减少图片。':'')+(skipped?'无法读取的图片将保留。':'')+'应用后画质可能略有下降。');
      showComparison(before,edits);apply.hidden=false;
      preview.textContent='重新预览';
      if(panel.scrollHeight>panel.clientHeight)apply.scrollIntoView({block:'nearest'});
    };
    apply.onclick=()=>{
      if(!plan)return;
      // The actual transaction checks the merged storage snapshot synchronously.
      // If a different tab replaced an image, the reviewed plan is no longer valid.
      const {before,edits}=plan;
      let stale=false;
      const ok=session.set(current=>{
        const patch=imagePatch(before,current,edits);
        if(!patch)stale=true;
        return patch;
      });
      if(stale){reset();text(outcome,'图片已变化，本次未应用。请重新预览。');return;}
      if(!ok){text(outcome,'保存失败，原图保持不变。请检查存储空间或重试。');return;}
      panel.close();
      feedback('已应用压缩，当前用量 '+kb(session.syncInfo().bytes)+' KB。');
    };
    session.subscribe(render);
  }
  const api={markup,mount,encode,imagePatch};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DirectorCapacity=api;
})(typeof window!=='undefined'?window:globalThis);
