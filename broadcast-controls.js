(function(){
  const host = document.getElementById('broadcast-controls');
  if(!host) return;
  host.innerHTML = `<div class="stu-workspace"><section class="broadcast-tools" aria-label="播出操作">
  <aside class="stu-float-nav" aria-label="直播端展示">
    <strong>直播端展示</strong>
    <button type="button" class="stu-float-btn" data-float-scene="follow">跟随流程</button>
    <button type="button" class="stu-float-btn" data-float-scene="result">本场赛果</button>
    <button type="button" class="stu-float-btn" data-float-scene="schedule_today">今日赛程</button>
    <button type="button" class="stu-float-btn" data-float-scene="schedule_future">未来赛程</button>
    <button type="button" class="stu-float-btn" data-float-scene="promotion">选手晋级</button>
  </aside>
  <h2>播出流程</h2>
  <div id="stu-bp-director-bar" class="stu-bp-director-bar" hidden role="status"></div>
  <nav class="broadcast-nav" aria-label="切换播出画面"><button data-scene="bp">1 · BP 选角</button><button data-scene="versus">2 · BP结束 PK页面</button><button data-scene="warmup">3 · 选手热身(双画面)</button><button data-scene="predict">4 · 比分预测</button><button data-scene="ready">5 · 比赛实况</button><a id="show-output" target="jiuyu-output">打开播出画面</a><a id="show-control" target="_blank">BP 选角操作</a></nav>
  <p>这里是操作台。先点击“打开播出画面”打开独立播出页，再在这里切换 BP、阵容对阵／候场、比赛实况，或右侧一键切换赛果与赛程展示。</p>

  <div class="stu-dual-grid">
    <section class="stu-card" aria-label="选手头像与本期解说配置">
      <h3 class="stu-card-title">选手头像（可添加 / 修改，直播端展示）</h3>
      <div class="stu-avatar-row">${[1,2].map(p=>`<div class="stu-avatar-box"><strong id="stu-avatar-title-${p}">选手 ${p===1?'A':'B'}</strong><div class="stu-avatar-ring"><span id="avatar-preview-init-${p}">${p===1?'A':'B'}</span><img id="avatar-preview-${p}" alt="" hidden></div><div class="stu-avatar-actions"><button type="button" class="stu-mini-btn" data-avatar-pick="${p}">选择文件</button><button type="button" class="stu-mini-btn" data-clear="${p}">清除</button></div><span class="stu-avatar-status" id="avatar-status-${p}">未选择文件</span><input id="avatar-file-${p}" type="file" accept="image/png,image/jpeg,image/webp" hidden></div>`).join('')}</div>
      <div class="stu-avatar-lib" aria-label="选手头像素材库">
        <div class="stu-avatar-lib-head">
          <strong>选手头像素材库（一键设为 A / B 方）</strong>
          <div class="stu-avatar-lib-actions">
            <button type="button" class="stu-mini-btn" id="avatar-lib-import-btn">批量导入素材</button>
            <button type="button" class="stu-mini-btn" id="avatar-lib-refresh-btn">刷新文件夹</button>
            <button type="button" class="stu-mini-btn" id="avatar-lib-clear-btn">清空导入</button>
            <input id="avatar-lib-files" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
          </div>
        </div>
        <p class="stu-avatar-lib-tip">把选手图片（PNG/JPG/WebP，建议用选手名命名）放进 <code>images/players/</code> 点「刷新文件夹」，或点「批量导入素材」一次选多张；点「设A / 设B」自动压缩并同步至远端 OBS。</p>
        <div class="stu-avatar-lib-grid" id="stu-avatar-lib-grid"></div>
      </div>
      <details><summary>高级：用图片地址代替（选手头像链接）</summary><div class="avatar-fields">${[1,2].map(p=>`<div><label for="avatar-path-${p}">P${p} 头像路径或 HTTPS 图片地址</label><input id="avatar-path-${p}" type="text" placeholder="例如 ./aw.jpg" maxlength="2000"><button data-save="${p}">保存 P${p} 头像</button></div>`).join('')}</div></details>
      <div class="stu-sub-block">
        <h3 class="stu-card-title">本期解说（1—3 位 · 圆形头像圈 + 抖音号）</h3>
        <div class="stu-caster-list">${[0,1,2].map(i=>`<div class="stu-caster-row"><div class="stu-caster-ring" data-caster-pick="${i}" title="点击上传解说 ${i+1} 头像"><span id="caster-init-${i}">${i+1}</span><img id="caster-preview-${i}" alt="" hidden></div><div class="stu-caster-fields"><div class="stu-caster-top"><label><input type="checkbox" id="caster-enabled-${i}"> 解说 ${i+1} 展示</label><button type="button" class="stu-mini-btn" data-caster-pick="${i}">上传头像</button><button type="button" class="stu-mini-btn" data-caster-clear="${i}">清除</button><input id="caster-file-${i}" type="file" accept="image/png,image/jpeg,image/webp" hidden></div><div class="stu-caster-inputs"><input id="caster-name-${i}" type="text" maxlength="24" placeholder="解说昵称（如 HHH）"><input id="caster-handle-${i}" type="text" maxlength="40" placeholder="抖音号（选填）"></div></div></div>`).join('')}</div>
      </div>
    </section>

    <section class="stu-card" aria-label="多平台直播地址与快捷控制">
      <h3 class="stu-card-title">直播地址（抖音 / 快手 / B站，保存后可一键切换画面）</h3>
      ${[1,2].map(p=>`<div class="stu-plat-group"><strong id="plat-owner-${p}" data-plat-owner="${p}">玩家${p===1?'一':'二'}</strong>${[['douyin','抖音'],['kuaishou','快手'],['bilibili','B站']].map(([k,lbl])=>`<div class="stu-plat-row"><span>${lbl}</span><input id="plat-url-${p}-${k}" type="text" maxlength="4000" placeholder="粘贴该平台直播间地址"><button type="button" data-plat-save="${p}:${k}">保存</button></div>`).join('')}</div>`).join('')}
      <h4 class="stu-section-label">当前直播画面切换</h4>
      <div class="stu-matrix">${[1,2].flatMap(p=>[['douyin','抖音'],['kuaishou','快手'],['bilibili','B站']].map(([k,lbl])=>`<button type="button" class="stu-matrix-btn" data-plat-switch="${p}:${k}"><b data-plat-owner="${p}">玩家${p===1?'一':'二'}</b><small>${lbl}</small></button>`)).join('')}</div>
      <h4 class="stu-section-label">当前队伍（独立标记，不与直播地址联动 · <span id="stu-squad-target">当前 A 方</span>）</h4>
      <div class="stu-team-row">${[1,2,3].map(t=>`<button type="button" class="stu-team-btn" data-quick-squad="${t}">第${t}队</button>`).join('')}</div>
      <h4 class="stu-section-label">当前比分（手动修改）</h4>
      <div class="stu-inline-row"><span data-plat-owner="1">玩家一</span><input id="match-score-1" type="number" min="0" max="99" value="0"><span data-plat-owner="2">玩家二</span><input id="match-score-2" type="number" min="0" max="99" value="0"><button type="button" id="apply-match-score">应用比分</button></div>
      <h4 class="stu-section-label">当前选手分数（游戏内队伍得分，如 5000，留空清除）</h4>
      <div class="stu-inline-row"><span data-plat-owner="1">玩家一</span><input id="cur-team-score-1" type="number" min="0" step="any" placeholder="留空"><span data-plat-owner="2">玩家二</span><input id="cur-team-score-2" type="number" min="0" step="any" placeholder="留空"><button type="button" id="apply-cur-team-score">应用分数</button></div>
    </section>
  </div>

  <section class="quick-source stu-live-ops" aria-label="直播窗口打开与采集控制"><h3>⚡ 单路地址接入与窗口采集（支持网页全屏与 OBS 捕获）</h3><div class="quick-rows">${[1,2].map(p=>`<div class="quick-row ${p===1?'blue':'red'}"><div class="quick-head"><b>${p===1?'A':'B'} 方</b><span class="quick-state" id="quick-state-${p}">未接入</span></div><div class="quick-input"><input id="quick-url-${p}" type="text" maxlength="4000" placeholder="填写 ${p===1?'A':'B'} 方直播间链接（抖音/B站/直链）" autocomplete="off"><button type="button" data-quick-go="${p}">保存并接入</button></div><div class="quick-steps" id="quick-steps-${p}" hidden><p id="quick-tip-${p}"></p><button type="button" data-quick-room="${p}">① 打开直播间</button><button type="button" data-quick-capture="${p}">② 采集画面上台</button></div></div>`).join('')}</div><div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap;margin-top:12px;"><label class="quick-audio"><input type="checkbox" id="quick-auto-open" checked><span>🚀 <strong>切到实况/热身时自动打开直播间窗口</strong> <small>（按屏幕大小打开；请在窗口里点播放器的“网页全屏”，再点“② 采集画面上台”）</small></span></label><label class="quick-audio"><input type="checkbox" id="quick-audio"><span>🔊 播放直播间声音 <small>（当前播出方出声，另一方静音）</small></span></label></div></section>
  <div class="console-ops-grid"><div class="console-live-column">
  <div class="source-switch"><strong>直播来源</strong><button data-source="1">A · 玩家一 · 切换直播</button><button data-source="2">B · 玩家二 · 切换直播</button></div>
  <div class="team-selectors">${[1,2].map(p=>`<section class="team-panel ${p===1?'blue':'red'}" aria-label="${p===1?'A':'B'} 方当前队伍"><strong id="team-player-${p}">${p===1?'A':'B'} · 玩家${p===1?'一':'二'}</strong><div class="team-buttons">${[1,2,3].map(t=>`<button id="team-${p}-${t}" type="button">第 ${t} 队</button>`).join('')}</div></section>`).join('')}</div>
  <section class="attempt-tools" aria-label="当前队伍计次"><p id="current-attempt-target">当前计次：A · 玩家一 · 第 1 队</p><div class="attempt-grid"><div><span>10 秒重开剩余</span><strong><b id="restart-remaining">5</b><small>/ 5</small></strong><button id="consume-restarts" type="button">消耗 1 次重开</button><button id="restore-restarts" type="button" class="secondary-action" disabled>误扣 +1（撤回重开）</button><button id="reset-restarts" type="button" class="secondary-action">重置本队重开</button></div><div><span>计分剩余</span><strong><b id="score-attempt-remaining">2</b><small>/ 2</small></strong><button id="consume-scoreAttempts" type="button">消耗 1 次计分</button><button id="restore-scoreAttempts" type="button" class="secondary-action" disabled>误扣 +1（撤回计分）</button><button id="reset-scoreAttempts" type="button" class="secondary-action">重置本队计分</button></div></div><p class="attempt-hint">计次仅作用于上方“当前计次”的选手与队伍；消耗、撤回或重置次数不会更改比分。</p></section>
  </div><div class="console-wait-column">
  <section class="waiting-tools" aria-label="候场倒计时"><strong>阵容对阵／候场倒计时</strong><label for="waiting-duration">时长（秒）<input id="waiting-duration" type="number" min="0" max="7200" step="1" value="300"></label><button id="waiting-apply" type="button">应用候场时长</button><output id="waiting-time">05:00</output><button id="waiting-start" type="button">开始／继续候场</button><button id="waiting-pause" type="button">暂停候场</button><button id="waiting-reset" type="button">重置候场</button><p>倒计时结束后仍由导播手动切换比赛实况；可先设置直播来源，再切屏。</p></section>
  </div></div>
  <details open><summary>比分预测嘉宾设置（头像／名字／抖音号／比分）</summary><div id="predict-editor" class="predict-editor"></div><label class="source-audio-label"><input id="warmup-cutout" type="checkbox">热身画面透明镂空模式（供 OBS 叠加窗口捕获）</label></details>
  <details><summary>赛果 / 今日赛程 / 未来赛程 / 选手晋级 配置</summary><div class="stu-ext-box">
    <div class="stu-ext-row"><strong>本场赛果胜方：</strong><button type="button" class="stu-mini-btn" data-res-win="0">按比分自动</button><button type="button" class="stu-mini-btn" data-res-win="1">A方 胜出</button><button type="button" class="stu-mini-btn" data-res-win="2">B方 胜出</button></div>
    <div class="stu-ext-row"><label style="flex:1;min-width:250px;">今日赛程（每行：时间 | 轮次 | A方 | B方 | 解说阵容 | BO3）<textarea id="sched-today-text"></textarea></label><label style="flex:1;min-width:250px;">未来赛程（每行：日期时间 | 轮次 | A方 | B方 | 解说阵容 | BO3）<textarea id="sched-future-text"></textarea></label><button type="button" id="sched-save-btn" class="stu-mini-btn">保存赛程预告</button></div>
    <div class="stu-ext-row"><label>晋级页标题 <input id="promo-title-in" type="text" maxlength="40" value="选手晋级榜"></label><label style="flex:1;min-width:260px;">晋级选手（每行：组别 | 选手名 | 比分/备注 | 状态）<textarea id="promo-slots-text"></textarea></label><button type="button" id="promo-save-btn" class="stu-mini-btn">保存晋级名单</button></div>
  </div></details>
  <section class="team-score-tools" aria-label="直播比分"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;"><h3 style="margin:0;">三队分数明细</h3><button type="button" id="next-game-reset" class="stu-mini-btn" style="border-color:#d4a74a;color:#f5d68a;">🔄 一键开下一局（清 6 队分数与重开/计分次数）</button></div><div class="team-score-sides">${[1,2].map(p=>`<div><strong id="score-player-${p}">${p===1?'A':'B'} · 玩家${p===1?'一':'二'}</strong><div class="team-score-fields">${[1,2,3].map(t=>`<label for="team-score-${p}-${t}">第 ${t} 队<input id="team-score-${p}-${t}" type="number" min="0" step="any" placeholder="未录入" aria-invalid="false"></label>`).join('')}</div></div>`).join('')}</div><div class="team-score-status"><span id="team-scores-feedback" role="status">实时保存，输入即更新；清空显示 —</span></div></section>
  <details><summary>高级：手动配置直播链接</summary><div class="source-fields">${[1,2].map(p=>`<div><label for="source-kind-${p}">${p===1?'A':'B'} 方视频来源</label><select id="source-kind-${p}"><option value="webrtc">选手投屏</option><option value="room">B 站直播间链接</option><option value="douyin">抖音直播间</option><option value="media">视频直链（HLS / MP4 / WebM）</option></select><label for="source-url-${p}">直播间链接或视频地址</label><input id="source-url-${p}" type="text" maxlength="4000" placeholder="https://live.douyin.com/房间号 或 B站"><button data-save-source="${p}">应用 ${p===1?'A':'B'} 方来源</button><p id="source-feedback-${p}" role="status"></p></div>`).join('')}</div><p>B 站房间由后台解析，抖音房间打开后由 OBS 窗口捕获。未开播和解析失败会显示原因。</p><label class="source-audio-label"><input id="source-audio" type="checkbox">开启当前直播来源声音（另一来源始终静音）</label></details>
  <details><summary>播出音效与音量调试</summary><div class="audio-tools"><button id="enable-audio" title="浏览器需要先点击一次才能播放声音">开启播出声音（点一次）</button><button id="try-pick" title="试听已选中角色的出场语音">试听选中角色语音</button><button id="try-ban" title="试听禁用角色的提示音">试听禁用提示音</button><label for="show-volume">音量</label><input id="show-volume" type="range" min="0" max="0.7" step="0.05" value="0.3"></div><p>浏览器需点击启用音效，OBS 需打开浏览器源音频。</p></details>
  <p class="tool-status" id="show-sync" role="status"></p><p class="tool-status" id="show-message" role="status"></p></section></div>`;
  const params = new URLSearchParams(location.search);
  function link(file, extra){ const u = new URL(file,location.href); for(const key of ['local','channel','broker']) if(params.has(key)) u.searchParams.set(key,params.get(key)); if(extra) u.searchParams.set('output','1'); return u.href; }
  document.getElementById('show-output').href=link('broadcast.html',false);
  document.getElementById('show-control').href=link('control.html');
  const msg = text=>document.getElementById('show-message').textContent=text;
  host.querySelectorAll('[data-scene]').forEach(b=>b.onclick=()=>{
    const sc=b.dataset.scene;
    window.BroadcastSession.set({scene:sc});
    const autoOpen = document.getElementById('quick-auto-open')?.checked !== false;
    if(autoOpen && (sc === 'ready' || sc === 'warmup')){
      const s = window.BroadcastSession.get();
      const sides = sc === 'warmup' ? [1,2] : [s.activeSource];
      sides.forEach((p,i)=>{
        const u = s['roomUrl'+p];
        if(u && classify(u) === 'douyin') setTimeout(()=>quickRoom(p), i*300);
      });
    }
  });
  host.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>window.BroadcastSession.set({activeSource:Number(b.dataset.source)}));
  let waitingDraft=false;
  document.getElementById('waiting-duration').oninput=()=>waitingDraft=true;
  function waitingDisplay(){
    const c=window.BroadcastSession.get().waitingClock,left=window.BroadcastModel.waitingRemaining(c);
    document.getElementById('waiting-time').textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
    document.getElementById('waiting-start').disabled=c.startedAt!==null&&left>0;
    document.getElementById('waiting-pause').disabled=c.startedAt===null||left===0;
    const input=document.getElementById('waiting-duration');if(!waitingDraft&&document.activeElement!==input)input.value=c.duration;
  }
  document.getElementById('waiting-apply').onclick=()=>{
    const input=document.getElementById('waiting-duration'),seconds=Number(input.value);
    if(input.value.trim()===''||!Number.isInteger(seconds)||seconds<0||seconds>7200){msg('候场时长请输入0—7200的整数秒数');return;}
    waitingDraft=true;
    if(window.BroadcastSession.set(s=>({waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,'configure',Date.now(),seconds)}))===false){msg('候场时长保存失败，草稿已保留，请检查存储空间后重试。');return;}
    waitingDraft=false;waitingDisplay();msg('候场时长已应用：'+seconds+' 秒。');
  };
  for(const action of ['start','pause','reset'])document.getElementById('waiting-'+action).onclick=()=>window.BroadcastSession.set(s=>({waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,action)}));
  setInterval(waitingDisplay,250);
  document.getElementById('source-audio').onchange=e=>window.BroadcastSession.set({muteLiveAudio:!e.target.checked});
  const sourceDirty={},avatarDirty={},avatarPending={},teamScoreDirty=new Set();
  function renderAttemptContext(state){
    let bp={};try{bp=JSON.parse(localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'))||'{}')||{};}catch(e){}
    const p=state.activeSource,team=state['squad'+p],stats=state['teamStats'+p][team-1];
    const name=bp['p'+p+'name']||'玩家'+(p===1?'一':'二');
    document.getElementById('current-attempt-target').textContent='当前计次：'+(p===1?'A':'B')+' · '+name+' · 第 '+team+' 队';
    document.getElementById('restart-remaining').textContent=stats.restartsRemaining;
    document.getElementById('score-attempt-remaining').textContent=stats.scoreAttemptsRemaining;
    document.getElementById('consume-restarts').disabled=stats.restartsRemaining===0;
    document.getElementById('consume-scoreAttempts').disabled=stats.scoreAttemptsRemaining===0;
    const rr=document.getElementById('restore-restarts');if(rr)rr.disabled=stats.restartsRemaining>=5;
    const rs=document.getElementById('restore-scoreAttempts');if(rs)rs.disabled=stats.scoreAttemptsRemaining>=2;
  }
  for(const kind of ['restarts','scoreAttempts'])for(const action of ['consume','restore','reset']){
    const btn=document.getElementById(action+'-'+kind);
    if(btn)btn.onclick=()=>{
      const current=window.BroadcastSession.get(),player=current.activeSource;
      window.BroadcastSession.counter(kind,action,player,current['squad'+player]);
    };
  }
  const nextGameBtn=document.getElementById('next-game-reset');
  if(nextGameBtn)nextGameBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定开启下一局吗？将清空双方 6 个队的单局得分，并将重开(5/5)与计分(2/2)全部还原；选手姓名、头像、直播间链接与大比分均会保留。'))return;
    const fresh=()=>[1,2,3].map(()=>({score:null,restartsRemaining:5,scoreAttemptsRemaining:2}));
    teamScoreDirty.clear();
    const ok=window.BroadcastSession.set(s=>({
      squad1:1,squad2:1,
      teamStats1:fresh(),teamStats2:fresh(),
      resultWinner:0,
      waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,'reset')
    }));
    if(ok===false){msg('本地保存失败，下一局数据未重置，请检查存储后重试。');return;}
    msg('已清空 6 队单局分数并还原重开/计分次数（保留大比分与链接）；如需重新选角请在 BP 页点「重置整场 BP」。');
  };
  for(const p of [1,2])for(const t of [1,2,3]){
    document.getElementById('team-'+p+'-'+t).onclick=()=>window.BroadcastSession.set({['squad'+p]:t});
    const id='team-score-'+p+'-'+t,input=document.getElementById(id);
    input.oninput=()=>{
      const raw=input.value.trim(),score=raw===''?null:Number(raw),feedback=document.getElementById('team-scores-feedback');
      teamScoreDirty.add(id);
      if(input.validity?.badInput||(score!==null&&(!Number.isFinite(score)||score<0))){
        input.setAttribute('aria-invalid','true');
        feedback.textContent=(p===1?'A':'B')+' 方第 '+t+' 队请输入完整的非负数，原比分保持不变。';return;
      }
      input.setAttribute('aria-invalid','false');teamScoreDirty.delete(id);
      const saved=window.BroadcastSession.set(current=>({['teamStats'+p]:current['teamStats'+p].map((team,i)=>i===t-1?{...team,score}:team)}));
      if(saved===false){teamScoreDirty.add(id);feedback.textContent='本地保存失败，请检查存储空间后重新输入。';return;}
      feedback.textContent=(p===1?'A':'B')+' 方第 '+t+' 队比分已实时更新'+(score===null?'（未录入）。':'。');
    };
    input.onblur=()=>{
      if(!teamScoreDirty.has(id))input.value=window.BroadcastSession.get()['teamStats'+p][t-1].score??'';
    };
  }
  // 来源失败时把原因直接显示在播出舞台上，而不是只写在折叠的配置面板里。
  function showStageSourceError(p,message){
    const el=document.getElementById('feed-status-'+p);
    if(el){el.textContent='来源未接入：'+message;el.classList?.toggle?.('source-error',true);}
  }
  for(const p of [1,2]){
    document.getElementById('source-kind-'+p).onchange=()=>sourceDirty[p]=true;
    document.getElementById('source-url-'+p).oninput=()=>sourceDirty[p]=true;
    host.querySelector('[data-save-source="'+p+'"]').onclick=async e=>{
      const kind=document.getElementById('source-kind-'+p).value,url=document.getElementById('source-url-'+p).value.trim(),feedback=document.getElementById('source-feedback-'+p);
      const config=window.BroadcastModel.sourceConfig({kind,url,revision:Date.now()});
      if(kind!=='webrtc'&&config.kind==='webrtc'){
        const errText='链接不受支持或格式无效（仅支持抖音/快手/虎牙/斗鱼/B站直播间或 .m3u8/.mp4/.webm 直链；暂不支持 .flv），未应用。';
        feedback.textContent=errText;showStageSourceError(p,errText);return;
      }
      e.currentTarget.disabled=true;const button=e.currentTarget;feedback.textContent=config.kind==='douyin'?'已识别直播间…':config.kind==='room'?'正在解析直播间…':'正在应用来源…';
      try{
        let successMessage=kind==='webrtc'?'已切回选手投屏，等待信号。':'地址已应用，请查看画面接入状态。';
        if(config.kind==='douyin'){
          successMessage='已保存直播间链接！点击下方「① 打开直播间」弹出页面，OBS中添加窗口采集即可。';
          quickSteps(p,true,'已识别直播间：点击下方【① 打开直播间】弹窗播放，在 OBS 添加【窗口采集】此窗口即可。');
          quickState(p,'已预填 · 待采集','ok');
        }else if(kind==='room'){
          const response=await fetch('/api/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
          if(response.status===501||response.status===404)throw Error('请先启动角色文件夹中的“启动-Mac.command”或“启动-Windows.bat”，普通静态服务器不能解析房间。');
          const result=await response.json();if(!response.ok)throw Error(result.error||'直播间解析失败');
          successMessage='已解析并应用：'+result.title;
        }
        // 保存可能同步通知失败状态，提交期间先保护草稿，成功后再解除。
        const changedDraft=document.getElementById('source-kind-'+p).value!==kind||document.getElementById('source-url-'+p).value.trim()!==url;
        sourceDirty[p]=true;
        if(window.BroadcastSession.set({['source'+p]:config})===false){feedback.textContent='保存失败：来源未应用，草稿已保留，请检查存储空间后重试。';return;}
        sourceDirty[p]=changedDraft;
        if(!changedDraft){document.getElementById('source-kind-'+p).value=config.kind;document.getElementById('source-url-'+p).value=config.url;}
        feedback.textContent=successMessage;
      }catch(error){feedback.textContent=error.message;showStageSourceError(p,error.message);}finally{button.disabled=false;}
    };
  }
  // ── 直播间快速接入：粘贴链接 → 自动识别 → 能自动的自动；抖音等平台走“① 打开直播间 ② 采集画面上台” ──
  const quickUrl={};
  function pickUrl(text){
    const m=String(text||'').match(/https?:\/\/[^\s<>"'，。、）)】]+/i);
    return m?m[0].replace(/[.,;:!?，。；：！？]+$/,''):'';
  }
  function classify(url){
    let u;try{u=new URL(url);}catch(e){return 'bad';}
    if(!/^https?:$/.test(u.protocol))return 'bad';
    if(/(^|\.)live\.bilibili\.com$/i.test(u.hostname)&&/^\/(?:blanc\/)?\d+\/?$/.test(u.pathname))return 'bilibili';
    if(/(^|\.)(douyin|iesdouyin|kuaishou|huya|douyu)\.com$/i.test(u.hostname))return 'douyin';
    if(/\.(m3u8|mp4|webm)$/i.test(u.pathname))return 'media';
    return 'unsupported';
  }
  function quickState(p,text,tone){const e=document.getElementById('quick-state-'+p);e.textContent=text;e.dataset.tone=tone||'';}
  function quickSteps(p,show,tip){document.getElementById('quick-steps-'+p).hidden=!show;document.getElementById('quick-tip-'+p).textContent=tip||'';}
  function applyViaSettings(p,kind,url){
    document.getElementById('source-kind-'+p).value=kind;document.getElementById('source-url-'+p).value=url;
    host.querySelector('[data-save-source="'+p+'"]').click();
  }
  function watchFeedback(p){
    let n=0;const timer=setInterval(()=>{
      const fb=(document.getElementById('source-feedback-'+p).textContent||'').trim();n++;
      const busy=!fb||/^正在/.test(fb);
      if(!busy||n>70){clearInterval(timer);quickState(p,fb||'没有收到结果，请重试',/已解析|已应用|已切回/.test(fb)?'ok':'err');}
    },1000);
  }
  function quickGo(p){
    const input=document.getElementById('quick-url-'+p),raw=input.value.trim();
    const url=pickUrl(raw)||(/^[\w-]+(\.[\w-]+)+\/\S*$/i.test(raw)?'https://'+raw:'');
    if(!url){quickSteps(p,false);quickState(p,'没有找到链接，请粘贴完整的直播间链接','err');return;}
    const kind=classify(url);
    if(kind==='bad'){quickSteps(p,false);quickState(p,'链接格式不对，请粘贴完整 http/https 链接','err');return;}
    if(kind==='unsupported'){
      quickSteps(p,false);
      quickState(p,'不支持该网址（仅支持抖音/快手/虎牙/斗鱼/B站直播间，或 .m3u8/.mp4/.webm 直链）','err');
      msg('网址不受支持，未保存也未弹窗');
      return;
    }
    input.value=url;quickUrl[p]=url;
    window.BroadcastSession.set({['roomUrl'+p]:url});
    if(kind==='bilibili'||kind==='media'){
      quickSteps(p,false);quickState(p,kind==='bilibili'?'B 站直播间：正在解析…':'视频地址：正在接入…','busy');
      applyViaSettings(p,kind==='bilibili'?'room':'media',url);enableSourceAudio();watchFeedback(p);return;
    }
    // 抖音或外部直播平台：保存配置并弹窗打开直播间，导播直接 OBS 窗口捕获！
    quickSteps(p,true,'已保存直播间链接。用法：① 打开直播间窗口，点播放器的“网页全屏”；② 点“采集画面上台”，在选择框里选这个直播间窗口/标签页并勾选分享音频；开始后可在采集页“框选”只留直播画面。（也可以在 OBS 里对这个窗口做窗口采集）');
    applyViaSettings(p,'douyin',url);
    quickRoom(p);
  }
  const roomWins={},roomWinUrl={};
  function quickRoom(p){
    const url=window.BroadcastSession.get()['roomUrl'+p]||quickUrl[p]||pickUrl(document.getElementById('quick-url-'+p).value);if(!url)return;
    quickUrl[p]=url;
    const old=roomWins[p];
    if(old&&!old.closed){
      if(roomWinUrl[p]!==url){try{old.location.href=url;roomWinUrl[p]=url;}catch(e){}}
      try{old.focus();}catch(e){}
      quickState(p,'直播间窗口已打开 → 点播放器“网页全屏”，再点“② 采集画面上台”','warn');return;
    }
    const w = window.screen.availWidth || 1920;
    const h = window.screen.availHeight || 1080;
    const win = window.open(url, 'jiuyu_room_' + p, `left=0,top=0,width=${w},height=${h},menubar=no,toolbar=no,location=yes,status=no,resizable=yes,scrollbars=yes`);
    if(!win){quickState(p,'浏览器拦截了弹窗：请点右边“① 打开直播间”，或允许本页弹窗','err');quickSteps(p,true,'弹窗被拦截。点下方“① 打开直播间”即可（需要在地址栏右侧允许弹出窗口）。');return;}
    roomWins[p]=win;roomWinUrl[p]=url;
    try{win.moveTo(0,0);win.resizeTo(w,h);win.focus();}catch(e){}
    quickState(p,'直播间窗口已打开 → 点播放器“网页全屏”，再点“② 采集画面上台”','warn');
  }
  function quickCapture(p){
    // 采集页由导播身份代选手发送画面；播出端同时自动切到“选手投屏”来源
    document.getElementById('source-kind-'+p).value='webrtc';host.querySelector('[data-save-source="'+p+'"]').click();enableSourceAudio();
    const u=new URL(link('stream.html',false));u.searchParams.set('side',String(p));u.searchParams.set('from','director');
    window.open(u.href,'jiuyu_stream_'+p,'width=560,height=860');
    quickState(p,'采集页已打开 → 选择直播间标签页，再点“开始投屏”','warn');
  }
  function enableSourceAudio(){window.BroadcastSession.set({muteLiveAudio:false});}
  document.getElementById('quick-audio').onchange=e=>window.BroadcastSession.set({muteLiveAudio:!e.target.checked});
  host.querySelectorAll('[data-quick-go]').forEach(b=>b.onclick=()=>quickGo(Number(b.dataset.quickGo)));
  host.querySelectorAll('[data-quick-room]').forEach(b=>b.onclick=()=>quickRoom(Number(b.dataset.quickRoom)));
  host.querySelectorAll('[data-quick-capture]').forEach(b=>b.onclick=()=>quickCapture(Number(b.dataset.quickCapture)));
  for(const p of [1,2]){
    const input=document.getElementById('quick-url-'+p);
    input.addEventListener('keydown',e=>{if(e.key==='Enter')quickGo(p);});
    input.addEventListener('paste',()=>setTimeout(()=>quickGo(p),60));
  }
  for(const p of [1,2]){
    const input = document.getElementById('avatar-path-'+p);
    input.oninput=()=>{avatarDirty[p]=true;delete avatarPending[p];};
    const saveAvatar=(src,successMessage)=>{
      avatarDirty[p]=true;avatarPending[p]=src;
      if(window.BroadcastSession.set({['p'+p+'avatar']:src})===false){msg('P'+p+' 头像保存失败，草稿已保留；请检查存储空间后点击“保存 P'+p+' 头像”重试。');return false;}
      avatarDirty[p]=false;delete avatarPending[p];
      if(document.activeElement!==input)input.value=src.startsWith('data:')?'':src;
      msg(successMessage);return true;
    };
    const savePath=()=>{
      const src=avatarPending[p]??window.BroadcastModel.safeAvatar(input.value);
      if(avatarPending[p]===undefined&&input.value.trim()&&!src){avatarDirty[p]=true;msg('请使用本地 JPG/PNG/WebP 路径或 HTTPS 图片地址。');return;}
      saveAvatar(src,'P'+p+' 头像已保存。');
    };
    [...host.querySelectorAll('[data-clear]')].find(b=>Number(b.dataset.clear)===p).onclick=()=>saveAvatar('','P'+p+' 头像已清除。');
    // 点击上传按钮直接打开选图框；选图后由下方 change 事件自动压缩并保存。
    const pickBtn=[...(host.querySelectorAll?.('[data-avatar-pick]')||[])].find(b=>Number(b.dataset.avatarPick)===p);
    if(pickBtn)pickBtn.onclick=()=>document.getElementById('avatar-file-'+p).click();
    input.onchange=savePath;
    host.querySelector('[data-save="'+p+'"]').onclick=savePath;
    const fileInput=document.getElementById('avatar-file-'+p);
    fileInput.onchange=async()=>{
      const file=fileInput.files[0]; if(!file)return;
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
      let url='';
      try{
        url=URL.createObjectURL(file);const image=new Image();image.src=url;await image.decode();
        const canvas=document.createElement('canvas');canvas.width=canvas.height=240;
        const edge=Math.min(image.width,image.height);canvas.getContext('2d').drawImage(image,(image.width-edge)/2,(image.height-edge)/2,edge,edge,0,0,240,240);
        let value=canvas.toDataURL('image/jpeg',0.72);
        if(value.length>26000)value=canvas.toDataURL('image/jpeg',0.42);
        if(!window.BroadcastModel.safeAvatar(value))throw new Error('图片压缩后仍过大，请换一张图片');
        avatarPending[p]=value;saveAvatar(value,'P'+p+' 头像已压缩并保存。');
      }catch(e){msg('无法加载头像：'+e.message);}finally{if(url)URL.revokeObjectURL(url);fileInput.value='';}
    };
  }
  // ── 选手头像素材库：支持扫描 images/players/ 文件夹 + 浏览器多图批量导入，一键设为 A/B 方（自动压缩同步远端） ──
  const AVATAR_LIB_KEY = 'jiuyu_player_avatar_lib_v1';
  let folderAvatars = [];
  function readLocalAvatarLib(){
    try{
      const arr = JSON.parse(localStorage.getItem(AVATAR_LIB_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter(x => x && typeof x.name === 'string' && typeof x.src === 'string' && x.src) : [];
    }catch(_){ return []; }
  }
  function saveLocalAvatarLib(items){
    try{ localStorage.setItem(AVATAR_LIB_KEY, JSON.stringify(items)); return true; }
    catch(_){ msg('本地素材库存储空间不足，请删除部分旧导入素材或把图片直接放进 images/players/ 文件夹。'); return false; }
  }
  async function compressImageUrlToData(srcUrl, size=240, maxLen=26000){
    const image = new Image();
    image.src = srcUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const edge = Math.min(image.width, image.height);
    canvas.getContext('2d').drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge, 0, 0, size, size);
    let value = canvas.toDataURL('image/jpeg', 0.72);
    if(value.length > maxLen) value = canvas.toDataURL('image/jpeg', 0.42);
    if(!window.BroadcastModel.safeAvatar(value)) throw new Error('图片压缩后仍过大');
    return value;
  }
  async function applyLibraryAvatar(player, item){
    try{
      const src = item.src.startsWith('data:') ? item.src : await compressImageUrlToData(item.src, 240, 26000);
      if(window.BroadcastSession.set({['p'+player+'avatar']: src}) === false){
        msg('P'+player+' 头像保存失败，请检查浏览器存储空间后重试。'); return;
      }
      msg('已将素材「'+item.name+'」设为 '+(player===1?'A':'B')+' 方选手头像并同步。');
    }catch(err){
      msg('应用素材「'+item.name+'」失败：'+(err?.message||err));
    }
  }
  function renderAvatarLibrary(){
    const grid = document.getElementById('stu-avatar-lib-grid');
    if(!grid || typeof document.createElement !== 'function') return;
    const localItems = readLocalAvatarLib().map((x, idx) => ({...x, source: 'local', localIdx: idx}));
    const diskItems = folderAvatars.map(x => ({name: x.name, src: x.url, source: 'folder'}));
    const merged = [...diskItems, ...localItems];
    grid.replaceChildren?.();
    if(!merged.length){
      const empty = document.createElement('div');
      empty.className = 'stu-avatar-lib-empty';
      empty.textContent = '暂无素材：点击上方「批量导入素材」或把图片放进 images/players/ 后点「刷新文件夹」';
      grid.appendChild(empty);
      return;
    }
    merged.forEach(item => {
      const card = document.createElement('div');
      card.className = 'stu-avatar-lib-item';
      const img = document.createElement('img');
      img.src = item.src; img.alt = item.name;
      const nm = document.createElement('span');
      nm.className = 'stu-avatar-lib-name'; nm.textContent = item.name; nm.title = item.name;
      const acts = document.createElement('div');
      acts.className = 'stu-avatar-lib-btns';
      const b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'stu-mini-btn is-a'; b1.textContent = '设A';
      b1.onclick = () => applyLibraryAvatar(1, item);
      const b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'stu-mini-btn is-b'; b2.textContent = '设B';
      b2.onclick = () => applyLibraryAvatar(2, item);
      acts.append(b1, b2);
      if(item.source === 'local'){
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'stu-mini-btn is-del'; del.textContent = '×'; del.title = '移除该导入素材';
        del.onclick = () => {
          const cur = readLocalAvatarLib();
          cur.splice(item.localIdx, 1);
          saveLocalAvatarLib(cur);
          renderAvatarLibrary();
        };
        acts.append(del);
      }
      card.append(img, nm, acts);
      grid.appendChild(card);
    });
  }
  async function refreshFolderAvatars(quiet=false){
    if(typeof fetch !== 'function' || location.protocol === 'file:'){
      if(!quiet) msg('当前为离线网页预览：请点「批量导入素材」多选图片，或通过启动脚本打开后再扫描文件夹。');
      renderAvatarLibrary();
      return;
    }
    try{
      const resp = await fetch('/api/player-avatars', {cache: 'no-store'});
      if(!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      folderAvatars = Array.isArray(data?.items) ? data.items : [];
      renderAvatarLibrary();
      if(!quiet) msg(folderAvatars.length ? ('已扫描 images/players/：加载 ' + folderAvatars.length + ' 张选手头像素材。') : 'images/players/ 文件夹中暂无图片，可放入 PNG/JPG/WebP 或点「批量导入素材」。');
    }catch(_){
      renderAvatarLibrary();
      if(!quiet) msg('未能连接本机素材接口（仅在启动脚本服务下可用），可直接点「批量导入素材」。');
    }
  }
  const libImportBtn = document.getElementById('avatar-lib-import-btn');
  const libFiles = document.getElementById('avatar-lib-files');
  const libRefreshBtn = document.getElementById('avatar-lib-refresh-btn');
  const libClearBtn = document.getElementById('avatar-lib-clear-btn');
  if(libImportBtn && libFiles) libImportBtn.onclick = () => libFiles.click?.();
  if(libRefreshBtn) libRefreshBtn.onclick = () => refreshFolderAvatars(false);
  if(libClearBtn) libClearBtn.onclick = () => {
    saveLocalAvatarLib([]);
    renderAvatarLibrary();
    msg('已清空浏览器批量导入的选手头像素材（文件夹中的原图不受影响）。');
  };
  if(libFiles){
    libFiles.onchange = async () => {
      const files = Array.from(libFiles.files || []);
      if(!files.length) return;
      const current = readLocalAvatarLib();
      let added = 0;
      for(const file of files){
        if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12*1024*1024) continue;
        let url = '';
        try{
          url = URL.createObjectURL(file);
          const dataUrl = await compressImageUrlToData(url, 200, 22000);
          const baseName = file.name.replace(/\.[^.]+$/, '').trim() || '选手';
          const existIdx = current.findIndex(x => x.name === baseName);
          if(existIdx >= 0) current[existIdx] = {name: baseName, src: dataUrl};
          else current.push({name: baseName, src: dataUrl});
          added++;
        }catch(_){}
        finally{ if(url) URL.revokeObjectURL(url); }
      }
      libFiles.value = '';
      if(added && saveLocalAvatarLib(current)){
        renderAvatarLibrary();
        msg('已批量导入 ' + added + ' 张选手头像素材，点击「设A / 设B」即可一键切换。');
      }else if(!added){
        msg('未导入有效图片，请选择 12MB 内的 PNG/JPG/WebP 文件。');
      }
    };
  }
  refreshFolderAvatars(true);

  function updateBpDirectorBanner(){
    const bar = document.getElementById('stu-bp-director-bar');
    if(!bar) return;
    const remote = !!(window.SYNC_CHANNEL && !String(window.SYNC_CHANNEL).includes('填入'));
    if(!remote){ bar.hidden = true; return; }
    let hb = null;
    try{ hb = JSON.parse(localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state') + '__director_hb') || 'null'); }catch(_){}
    const fresh = !!(hb && Number.isFinite(hb.at) && Date.now() - hb.at < 12000);
    bar.hidden = false;
    if(fresh && hb.owned && hb.connected && !hb.frozen){
      bar.dataset.tone = 'ok';
      bar.textContent = '● BP 主导播在线运行中（后台自动保活已开启） · ' + window.SYNC_CHANNEL;
    }else if(fresh && hb.frozen){
      bar.dataset.tone = 'err';
      bar.textContent = '⚠️ BP 存在状态冲突已暂停：请切到「选手与 BP」页面与裁判核对并裁决';
    }else if(fresh && !hb.owned){
      bar.dataset.tone = 'warn';
      bar.textContent = '⚠️ 「选手与 BP」页当前处于只读模式：请切过去点击「成为 / 接管主导播」，否则选手点击锁定会一直等待';
    }else{
      bar.dataset.tone = 'err';
      bar.textContent = '⚠️ 未检测到「选手与 BP」主导播在线：请打开「选手与 BP」标签页并保持开启（已支持后台保活），否则选手无法锁定角色';
    }
  }
  // 比分预测编辑器
  const predictEditor=document.getElementById('predict-editor');
  const predictState={dirty:false};
  function predictBuild(list){
    predictEditor.innerHTML=list.map((it,i)=>`<div class="predict-row" data-i="${i}"><label><input type="checkbox" data-f="enabled"${it.enabled?' checked':''}>显示</label><input data-f="name" type="text" maxlength="24" placeholder="名字"><input data-f="handle" type="text" maxlength="40" placeholder="抖音号"><input data-f="avatar" type="text" placeholder="头像路径或 https 地址"><input data-f="avatarfile" type="file" accept="image/png,image/jpeg,image/webp"><input data-f="score1" type="number" min="0" max="99"><b>:</b><input data-f="score2" type="number" min="0" max="99"></div>`).join('');
    (predictEditor.querySelectorAll?.('.predict-row')||[]).forEach((row,i)=>{
      row.querySelector('[data-f=name]').value=list[i].name;row.querySelector('[data-f=handle]').value=list[i].handle;
      row.querySelector('[data-f=avatar]').value=list[i].avatar.startsWith('data:')?'':list[i].avatar;
      row.querySelector('[data-f=score1]').value=list[i].score1;row.querySelector('[data-f=score2]').value=list[i].score2;
    });
  }
  function predictCommit(row,patch){
    const i=Number(row.dataset.i);
    window.BroadcastSession.set(s=>({predictions:s.predictions.map((x,k)=>k===i?{...x,...patch}:x)}));
  }
  predictEditor.addEventListener('input',e=>{
    const f=e.target.dataset.f,row=e.target.closest('.predict-row');if(!f||!row||f==='avatarfile')return;
    if(f==='enabled')return predictCommit(row,{enabled:e.target.checked});
    if(f==='score1'||f==='score2'){const n=Math.max(0,Math.min(99,Math.trunc(Number(e.target.value)||0)));return predictCommit(row,{[f]:n});}
    if(f==='avatar'){const v=window.BroadcastModel.safeAvatar(e.target.value);if(e.target.value.trim()===''||v)predictCommit(row,{avatar:v});return;}
    predictCommit(row,{[f]:e.target.value});
  });
  predictEditor.addEventListener('change',async e=>{
    if(e.target.dataset.f==='enabled'){predictCommit(e.target.closest('.predict-row'),{enabled:e.target.checked});return;}
    if(e.target.dataset.f!=='avatarfile')return;
    const file=e.target.files[0],row=e.target.closest('.predict-row');if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
    let url='';try{url=URL.createObjectURL(file);const image=new Image();image.src=url;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=160;const edge=Math.min(image.width,image.height);
      canvas.getContext('2d').drawImage(image,(image.width-edge)/2,(image.height-edge)/2,edge,edge,0,0,160,160);
      let value=canvas.toDataURL('image/jpeg',0.68);if(value.length>16000)value=canvas.toDataURL('image/jpeg',0.38);
      if(!window.BroadcastModel.safeAvatar(value))throw new Error('图片过大');predictCommit(row,{avatar:value});msg('嘉宾头像已保存。');
    }catch(err){msg('无法加载头像：'+err.message);}finally{if(url)URL.revokeObjectURL(url);e.target.value='';}
  });
  const cutout=document.getElementById('warmup-cutout');if(cutout)cutout.onchange=()=>window.BroadcastSession.set({warmupCutout:cutout.checked});
  document.getElementById('show-volume').oninput=e=>window.BroadcastSession.set({volume:Number(e.target.value)});
  document.getElementById('enable-audio').onclick=async()=>{
    try{await window.JiuyuSFX.unlock();window.dispatchEvent(new Event('jiuyu-audio-unlock'));msg('本页面音效已启用；纯净播出页也需单独启用。');}catch(e){msg('音效未能启用，请检查浏览器设置。');}
  };
  document.getElementById('try-pick').onclick=()=>window.JiuyuSFX.play('pick');
  document.getElementById('try-ban').onclick=()=>window.JiuyuSFX.play('ban');

  let lastFlowScene='ready';
  const flowScenes=new Set(['bp','versus','warmup','predict','ready']);
  (host.querySelectorAll?.('[data-float-scene]')||[]).forEach(b=>b.onclick=()=>{
    const sc=b.dataset.floatScene;
    if(sc==='follow'){
      window.BroadcastSession.set({scene:flowScenes.has(lastFlowScene)?lastFlowScene:'ready'});
      msg('已切回跟随比赛流程画面');
      return;
    }
    window.BroadcastSession.set({scene:sc});
  });

  const platDirty={};
  const normPlatInput=raw=>{
    const t=String(raw||'').trim();if(!t)return '';
    return pickUrl(t)||(/^[\w-]+(\.[\w-]+)+\/\S*$/i.test(t)?'https://'+t:'');
  };
  for(const p of [1,2])for(const k of ['douyin','kuaishou','bilibili']){
    const pi=document.getElementById('plat-url-'+p+'-'+k);
    if(pi)pi.addEventListener?.('input',()=>{platDirty[p+':'+k]=true;});
  }
  const warnIfPayloadHeavy=()=>{
    try{
      if(JSON.stringify(window.BroadcastSession.get()).length>220000){
        msg('提示：当前已上传头像较多（接近远程同步体积上限），建议清除不用的旧头像以免远端同步丢包。');
      }
    }catch(_){}
  };
  const commitCasterPatch=(idx,patch)=>window.BroadcastSession.set(s=>({
    casters:(s.casters||[]).map((c,i)=>i===idx?{...c,...patch}:c)
  }));
  for(const i of [0,1,2]){
    const en=document.getElementById('caster-enabled-'+i);
    if(en)en.onchange=()=>commitCasterPatch(i,{enabled:en.checked===true});
    const nm=document.getElementById('caster-name-'+i);
    if(nm)nm.oninput=()=>commitCasterPatch(i,{name:nm.value});
    const hd=document.getElementById('caster-handle-'+i);
    if(hd)hd.oninput=()=>commitCasterPatch(i,{handle:hd.value});
    const cf=document.getElementById('caster-file-'+i);
    if(cf)cf.onchange=async()=>{
      const file=cf.files?.[0];if(!file)return;
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
      let url='';
      try{
        url=URL.createObjectURL(file);const image=new Image();image.src=url;await image.decode();
        const canvas=document.createElement('canvas');canvas.width=canvas.height=160;
        const edge=Math.min(image.width,image.height);
        canvas.getContext('2d').drawImage(image,(image.width-edge)/2,(image.height-edge)/2,edge,edge,0,0,160,160);
        let value=canvas.toDataURL('image/jpeg',0.68);
        if(value.length>14000)value=canvas.toDataURL('image/jpeg',0.38);
        if(!window.BroadcastModel.safeAvatar(value))throw new Error('图片压缩后仍过大，请换一张小图');
        if(commitCasterPatch(i,{avatar:value,enabled:true})===false){msg('解说头像保存失败，可能超出存储限制。');return;}
        msg('解说 '+(i+1)+' 头像已保存。');warnIfPayloadHeavy();
      }catch(err){msg('无法加载解说头像：'+err.message);}finally{if(url)URL.revokeObjectURL(url);cf.value='';}
    };
  }
  (host.querySelectorAll?.('[data-caster-pick]')||[]).forEach(b=>b.onclick=()=>document.getElementById('caster-file-'+b.dataset.casterPick)?.click?.());
  (host.querySelectorAll?.('[data-caster-clear]')||[]).forEach(b=>b.onclick=()=>{
    commitCasterPatch(Number(b.dataset.casterClear),{avatar:''});
    msg('已清除解说头像。');
  });

  const platLabels={douyin:'抖音',kuaishou:'快手',bilibili:'B站'};
  (host.querySelectorAll?.('[data-plat-save]')||[]).forEach(b=>b.onclick=()=>{
    const [pStr,plat]=String(b.dataset.platSave||'').split(':'),p=Number(pStr),key=p+':'+plat;
    const raw=document.getElementById('plat-url-'+p+'-'+plat)?.value||'';
    const val=normPlatInput(raw);
    if(raw.trim()&&!val){msg('直播地址格式不正确，请粘贴完整链接');return;}
    if(val&&['bad','unsupported'].includes(classify(val))){msg('该网址不受支持，仅支持抖音/快手/虎牙/斗鱼/B站直播间或直链地址');return;}
    platDirty[key]=false;
    const cur=window.BroadcastSession.get();
    const patch={['platformUrls'+p]:{...(cur['platformUrls'+p]||{}),[plat]:val}};
    if(cur.activePlatform===key&&val)patch['roomUrl'+p]=val;
    window.BroadcastSession.set(patch);
    msg('已保存 '+(p===1?'A':'B')+'方 '+(platLabels[plat]||plat)+' 直播地址');
  });
  (host.querySelectorAll?.('[data-plat-switch]')||[]).forEach(b=>b.onclick=()=>{
    const [pStr,plat]=String(b.dataset.platSwitch||'').split(':'),p=Number(pStr),key=p+':'+plat;
    const cur=window.BroadcastSession.get();
    const inVal=normPlatInput(document.getElementById('plat-url-'+p+'-'+plat)?.value||'');
    const url=inVal||(cur['platformUrls'+p]?.[plat]||'');
    platDirty[key]=false;
    const keepWebRTC=Boolean(url&&cur['source'+p]?.kind==='webrtc'&&cur['roomUrl'+p]===url);
    const patch={activeSource:p,activePlatform:key};
    if(inVal)patch['platformUrls'+p]={...(cur['platformUrls'+p]||{}),[plat]:inVal};
    window.BroadcastSession.set(patch);
    if(keepWebRTC){
      msg('已切到 '+(p===1?'A':'B')+'方 · '+(platLabels[plat]||plat)+'（保持当前投屏信号）');
      return;
    }
    if(url){
      const qi=document.getElementById('quick-url-'+p);if(qi)qi.value=url;
      quickGo(p);
    }else{
      msg('已切换到 '+(p===1?'A':'B')+'方 · '+(platLabels[plat]||plat)+'（暂未填写该平台地址）');
    }
  });
  (host.querySelectorAll?.('[data-quick-squad]')||[]).forEach(b=>b.onclick=()=>{
    const t=Number(b.dataset.quickSquad)||1,s=window.BroadcastSession.get(),p=s.activeSource===2?2:1;
    window.BroadcastSession.set({['squad'+p]:t});
    msg((p===1?'A':'B')+' 方当前队伍已设为第 '+t+' 队');
  });
  function readBpStateObj(){try{return JSON.parse(localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'))||'{}')||{};}catch(e){return {};}}
  function effectiveMatchScores(s,bp){
    const bTs=Number(s?.matchScoreAt)||0,bpTs=Number(bp?.scoreUpdatedAt)||0;
    if(bpTs>bTs)return [Number(bp?.scoreP1)||0,Number(bp?.scoreP2)||0];
    const touched=s?.matchScoreTouched===true||(Number(s?.matchScore1)||0)>0||(Number(s?.matchScore2)||0)>0;
    if(touched)return [Number(s?.matchScore1)||0,Number(s?.matchScore2)||0];
    return [Number(bp?.scoreP1)||0,Number(bp?.scoreP2)||0];
  }
  const matchScoreInputs=[1,2].map(p=>document.getElementById('match-score-'+p));
  const matchScoreDirty=new Set();
  matchScoreInputs.forEach((input,index)=>{
    if(input)input.oninput=()=>matchScoreDirty.add(index);
  });
  function renderMatchScoreInputs(state,bp){
    const scores=effectiveMatchScores(state,bp);
    matchScoreInputs.forEach((input,index)=>{
      if(input&&!matchScoreDirty.has(index)&&document.activeElement!==input)input.value=String(scores[index]);
    });
  }
  const applyMatchBtn=document.getElementById('apply-match-score');
  if(applyMatchBtn)applyMatchBtn.onclick=()=>{
    const draft=new Map();
    for(const index of matchScoreDirty){
      const input=matchScoreInputs[index],raw=input.value.trim(),score=Number(raw);
      if(!raw||input.validity?.badInput||!Number.isInteger(score)||score<0||score>99){
        msg((index===0?'A':'B')+' 方大比分请输入 0–99 的整数。');return;
      }
      draft.set(index,score);
    }
    let applied;
    if(window.BroadcastSession.set(state=>{
      const bp=readBpStateObj(),scores=effectiveMatchScores(state,bp);
      applied=scores.map((score,index)=>draft.has(index)?draft.get(index):score);
      const [matchScore1,matchScore2]=applied;
      const matchScoreAt=Math.max(Date.now(),(state.matchScoreAt||0)+1,(Number(bp.scoreUpdatedAt)||0)+1);
      return {matchScore1,matchScore2,matchScoreTouched:true,matchScoreAt};
    })===false){msg('大比分保存失败，草稿已保留，请重试。');return;}
    matchScoreDirty.clear();
    renderMatchScoreInputs(window.BroadcastSession.get(),readBpStateObj());
    msg('当前比分已更新为 '+applied.join(' : '));
  };
  const applyTeamScoreBtn=document.getElementById('apply-cur-team-score');
  if(applyTeamScoreBtn)applyTeamScoreBtn.onclick=()=>{
    const cur=window.BroadcastSession.get(),patch={};
    for(const p of [1,2]){
      const raw=String(document.getElementById('cur-team-score-'+p)?.value||'').trim();
      const score=raw===''?null:Number(raw);
      if(score!==null&&(!Number.isFinite(score)||score<0)){msg((p===1?'A':'B')+' 方分数请输入非负数或留空');return;}
      const sq=cur['squad'+p]||1;
      teamScoreDirty.delete('team-score-'+p+'-'+sq);
      patch['teamStats'+p]=cur['teamStats'+p].map((t,i)=>i===sq-1?{...t,score}:t);
    }
    window.BroadcastSession.set(patch);
    msg('当前选手游戏内分数已应用。');
  };
  (host.querySelectorAll?.('[data-res-win]')||[]).forEach(b=>b.onclick=()=>window.BroadcastSession.set({resultWinner:Number(b.dataset.resWin)||0}));
  const parseLines=(text,cols)=>String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>l.split(/[|｜]/).map(x=>x.trim()).slice(0,cols));
  const schedSaveBtn=document.getElementById('sched-save-btn');
  if(schedSaveBtn)schedSaveBtn.onclick=()=>{
    const todayMatches=parseLines(document.getElementById('sched-today-text')?.value,6).map(([time,round,p1,p2,caster,bo])=>({time:time||'',round:round||'',p1:p1||'',p2:p2||'',caster:caster||'',bo:bo||'BO3'}));
    const futureMatches=parseLines(document.getElementById('sched-future-text')?.value,6).map(([time,round,p1,p2,caster,bo])=>({time:time||'',round:round||'',p1:p1||'',p2:p2||'',caster:caster||'',bo:bo||'BO3'}));
    window.BroadcastSession.set({scheduleData:{todayMatches,futureMatches}});
    msg('今日与未来赛程已保存。');
  };
  const promoSaveBtn=document.getElementById('promo-save-btn');
  if(promoSaveBtn)promoSaveBtn.onclick=()=>{
    const stageTitle=document.getElementById('promo-title-in')?.value||'选手晋级榜';
    const prevSlots=window.BroadcastSession.get().promotionData?.slots||[];
    const slots=parseLines(document.getElementById('promo-slots-text')?.value,4).map(([group,player,scoreText,status],idx)=>({group:group||'',player:player||'',scoreText:scoreText||'',status:status||'已晋级',avatar:prevSlots[idx]?.avatar||''}));
    window.BroadcastSession.set({promotionData:{stageTitle,slots}});
    msg('选手晋级名单已保存。');
  };

  window.BroadcastSession.subscribe((s,status)=>{
    if(flowScenes.has(s.scene))lastFlowScene=s.scene;
    host.querySelectorAll('[data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scene===s.scene)));
    (host.querySelectorAll?.('[data-float-scene]')||[]).forEach(b=>{
      const target=b.dataset.floatScene;
      const active=target==='follow'?flowScenes.has(s.scene):s.scene===target;
      b.classList?.toggle?.('is-active',active);
      b.setAttribute?.('aria-pressed',String(active));
    });
    (host.querySelectorAll?.('[data-plat-switch]')||[]).forEach(b=>{
      const [pStr,plat]=String(b.dataset.platSwitch||'').split(':'),p=Number(pStr),u=s['platformUrls'+p]?.[plat]||'';
      b.classList?.toggle?.('has-url',Boolean(u));
      b.classList?.toggle?.('is-active',b.dataset.platSwitch===s.activePlatform);
    });
    const actSq=s['squad'+(s.activeSource===2?2:1)]||1;
    const sqTag=document.getElementById('stu-squad-target');if(sqTag)sqTag.textContent='当前 '+(s.activeSource===2?'B':'A')+' 方 · 第'+actSq+'队';
    (host.querySelectorAll?.('[data-quick-squad]')||[]).forEach(b=>b.classList?.toggle?.('is-active',Number(b.dataset.quickSquad)===actSq));
    (host.querySelectorAll?.('[data-res-win]')||[]).forEach(b=>b.classList?.toggle?.('is-active',Number(b.dataset.resWin)===(s.resultWinner||0)));
    renderMatchScoreInputs(s,readBpStateObj());
    for(const i of [0,1,2]){
      const c=(s.casters||[])[i]||{};
      const en=document.getElementById('caster-enabled-'+i),nm=document.getElementById('caster-name-'+i),hd=document.getElementById('caster-handle-'+i);
      if(en&&document.activeElement!==en)en.checked=c.enabled===true;
      if(nm&&document.activeElement!==nm)nm.value=c.name||'';
      if(hd&&document.activeElement!==hd)hd.value=c.handle||'';
      const cImg=document.getElementById('caster-preview-'+i),cIni=document.getElementById('caster-init-'+i);
      if(cImg){if(c.avatar){cImg.src=c.avatar;cImg.hidden=false;}else{cImg.hidden=true;cImg.removeAttribute?.('src');}}
      if(cIni)cIni.textContent=Array.from(c.name||String(i+1)).slice(0,1).join('');
    }
    const stText=document.getElementById('sched-today-text'),sfText=document.getElementById('sched-future-text');
    if(stText&&document.activeElement!==stText)stText.value=(s.scheduleData?.todayMatches||[]).map(m=>[m.time,m.round,m.p1,m.p2,m.caster,m.bo].join(' | ')).join('\n');
    if(sfText&&document.activeElement!==sfText)sfText.value=(s.scheduleData?.futureMatches||[]).map(m=>[m.time,m.round,m.p1,m.p2,m.caster,m.bo].join(' | ')).join('\n');
    const ptIn=document.getElementById('promo-title-in'),psText=document.getElementById('promo-slots-text');
    if(ptIn&&document.activeElement!==ptIn)ptIn.value=s.promotionData?.stageTitle||'';
    if(psText&&document.activeElement!==psText)psText.value=(s.promotionData?.slots||[]).map(x=>[x.group,x.player,x.scoreText,x.status].join(' | ')).join('\n');

    for(const p of [1,2]){
      const el=document.getElementById('avatar-path-'+p);if(!avatarDirty[p]&&document.activeElement!==el)el.value=s['p'+p+'avatar'].startsWith('data:')?'':s['p'+p+'avatar'];
      const pImg=document.getElementById('avatar-preview-'+p),pStat=document.getElementById('avatar-status-'+p);
      if(pImg){if(s['p'+p+'avatar']){pImg.src=s['p'+p+'avatar'];pImg.hidden=false;}else{pImg.hidden=true;pImg.removeAttribute?.('src');}}
      if(pStat)pStat.textContent=s['p'+p+'avatar']?'已上传（直播端展示）':'未选择文件';
      for(const k of ['douyin','kuaishou','bilibili']){
        const pi=document.getElementById('plat-url-'+p+'-'+k);
        if(pi&&!platDirty[p+':'+k]&&document.activeElement!==pi)pi.value=s['platformUrls'+p]?.[k]||'';
      }
      const curScoreIn=document.getElementById('cur-team-score-'+p),sq=s['squad'+p]||1;
      if(curScoreIn&&document.activeElement!==curScoreIn){
        const scVal=s['teamStats'+p]?.[sq-1]?.score;
        curScoreIn.value=scVal===null||scVal===undefined?'':String(scVal);
      }
      const config=s['source'+p],kind=document.getElementById('source-kind-'+p),url=document.getElementById('source-url-'+p);
      if(!sourceDirty[p]){if(document.activeElement!==kind)kind.value=config.kind;if(document.activeElement!==url)url.value=config.url;}
      const qInput=document.getElementById('quick-url-'+p);
      if(qInput&&document.activeElement!==qInput){
        // 预填链接独立保存（roomUrl），与“来源类型”无关；刷新、采集上台后都还在。
        const saved=s['roomUrl'+p]||'';
        if(qInput.value!==saved){qInput.value=saved;}
        quickUrl[p]=saved||undefined;
        const stEl=document.getElementById('quick-state-'+p),cur=stEl?stEl.textContent:'';
        const isStatic=cur==='未接入'||/^已预填/.test(cur);   // 只改静态提示，不冲掉“窗口已打开/错误”等动态提示
        if(saved&&classify(saved)==='douyin'){
          quickSteps(p,true,'已预填直播间：① 打开直播间窗口，点播放器“网页全屏”；② 点“采集画面上台”（也可以在 OBS 里对这个窗口做窗口采集）。');
          if(isStatic)quickState(p,config.kind==='webrtc'?'已预填 · 待采集':'已预填 · 切到实况/热身时自动打开','ok');
        }else if(saved&&isStatic){quickState(p,'已预填','ok');}
      }
      for(const t of [1,2,3]){
        document.getElementById('team-'+p+'-'+t).setAttribute('aria-pressed',String(t===s['squad'+p]));
        const id='team-score-'+p+'-'+t,input=document.getElementById(id);
        if(!teamScoreDirty.has(id)&&document.activeElement!==input)input.value=s['teamStats'+p][t-1].score??'';
      }
      const button=host.querySelector('[data-source="'+p+'"]');button.setAttribute('aria-pressed',String(s.activeSource===p));
    }
    if(predictEditor&&!(predictEditor.contains?.(document.activeElement))){const sig=JSON.stringify(s.predictions.map(x=>[x.enabled,x.name,x.handle,x.avatar.slice(0,40),x.score1,x.score2]));if(predictEditor.dataset.sig!==sig||!predictEditor.innerHTML){predictEditor.dataset.sig=sig;predictBuild(s.predictions);}}
    if(cutout)cutout.checked=s.warmupCutout===true;
    renderAttemptContext(s);waitingDisplay();
    document.getElementById('source-audio').checked=s.sourceAudio;
    const qa=document.getElementById('quick-audio');if(qa&&document.activeElement!==qa)qa.checked=s.sourceAudio;

    document.getElementById('show-volume').value=s.volume;
    document.getElementById('show-sync').textContent=status+' · 当前：'+({bp:'BP 选角',versus:'BP结束 PK页面',warmup:'选手热身',predict:'比分预测',ready:'比赛实况',result:'本场赛果',schedule_today:'今日赛程',schedule_future:'未来赛程',promotion:'选手晋级'}[s.scene]||s.scene);
  });
  function updateSourceNames(){try{const s=readBpStateObj(),bs=window.BroadcastSession.get();renderMatchScoreInputs(bs,s);for(const p of [1,2]){const name=s['p'+p+'name']||'玩家'+(p===1?'一':'二');const b=host.querySelector('[data-source="'+p+'"]');b.textContent=(p===1?'A':'B')+' · '+name+' · '+(bs.activeSource===p?'当前直播':'切换直播');document.getElementById('team-player-'+p).textContent=(p===1?'A':'B')+' · '+name;document.getElementById('score-player-'+p).textContent=(p===1?'A':'B')+' · '+name;const at=document.getElementById('stu-avatar-title-'+p);if(at)at.textContent='选手 '+(p===1?'A':'B')+' · '+name;const ai=document.getElementById('avatar-preview-init-'+p);if(ai)ai.textContent=Array.from(name).slice(0,1).join('');(host.querySelectorAll?.('[data-plat-owner="'+p+'"]')||[]).forEach(el=>{el.textContent=name;});}}catch(e){}}
  function updateNamesAndContext(){updateSourceNames();renderAttemptContext(window.BroadcastSession.get());updateBpDirectorBanner();}
  window.BroadcastSession.subscribe(updateNamesAndContext);addEventListener('storage',updateNamesAndContext);setInterval(updateNamesAndContext,500);
})();
