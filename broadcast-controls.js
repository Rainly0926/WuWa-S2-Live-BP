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
  ${window.DirectorCapacity.markup}
  <div class="desk-flow-head"><h2>播出流程</h2>
    <div id="stu-bp-director-bar" class="stu-bp-director-bar" hidden role="status"></div>
  </div>
  <nav class="broadcast-nav" aria-label="切换播出画面"><button data-scene="prematch">0 · 赛前候场</button><button data-scene="bp">1 · BP 选角</button><button data-scene="versus">2 · PK 对阵</button><button data-scene="warmup">3 · 双画面热身</button><button data-scene="predict">4 · 比分预测</button><button data-scene="ready">5 · 比赛实况</button><a id="show-output" target="jiuyu-output">打开播出画面</a><a id="show-control" target="jiuyu-bp">BP 选角操作（独立窗口）</a><a id="show-draw" target="jiuyu-draw">16 强抽签</a></nav>

  <div class="stu-dual-grid">
    <section class="stu-card" aria-label="选手头像与本期解说配置">
      <h3 class="stu-card-title">对阵选手</h3>
      <div class="stu-avatar-row">${[1,2].map(p=>`<div class="stu-avatar-box"><strong id="stu-avatar-title-${p}">选手 ${p===1?'A':'B'}</strong><div class="stu-avatar-ring"><span id="avatar-preview-init-${p}">${p===1?'A':'B'}</span><img id="avatar-preview-${p}" alt="" hidden></div><div class="stu-avatar-actions"><button type="button" class="stu-mini-btn" data-avatar-pick="${p}">选择文件</button><button type="button" class="stu-mini-btn" data-clear="${p}">清除</button></div><span class="stu-avatar-status" id="avatar-status-${p}">未选择文件</span><input id="avatar-file-${p}" type="file" accept="image/png,image/jpeg,image/webp" hidden></div>`).join('')}</div>
      <div class="stu-avatar-lib" aria-label="选手头像素材库">
        <div class="stu-avatar-lib-head">
          <strong>选手素材库</strong>
          <div class="stu-avatar-lib-actions">
            <button type="button" class="stu-mini-btn" id="avatar-lib-import-btn">批量导入素材</button>
            <button type="button" class="stu-mini-btn" id="avatar-lib-refresh-btn">刷新文件夹</button>
            <button type="button" class="stu-mini-btn" id="avatar-lib-clear-btn">清空导入</button>
            <input id="avatar-lib-files" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
          </div>
        </div>
        <p class="stu-avatar-lib-tip">批量导入或放进 <code>选手头像/</code> 后刷新。仅入库不占同步用量，设为 A / B 后自动压缩。</p>
        <div class="stu-avatar-lib-grid" id="stu-avatar-lib-grid"></div>
      </div>
      <div class="stu-sub-block">
        <h3 class="stu-card-title">本期解说</h3>
        <div class="stu-caster-list">${[0,1,2].map(i=>`<div class="stu-caster-row"><div class="stu-caster-ring" data-caster-pick="${i}" title="点击上传解说 ${i+1} 头像"><span id="caster-init-${i}">${i+1}</span><img id="caster-preview-${i}" alt="" hidden></div><div class="stu-caster-fields"><div class="stu-caster-top"><label><input type="checkbox" id="caster-enabled-${i}"> 解说 ${i+1} 展示</label><button type="button" class="stu-mini-btn" data-caster-pick="${i}">上传头像</button><button type="button" class="stu-mini-btn" data-caster-clear="${i}">清除</button><input id="caster-file-${i}" type="file" accept="image/png,image/jpeg,image/webp" hidden></div><div class="stu-caster-inputs"><input id="caster-name-${i}" type="text" maxlength="24" placeholder="解说昵称（如 狐狸）"><input id="caster-handle-${i}" type="text" maxlength="40" placeholder="抖音号（选填）"></div></div></div>`).join('')}</div>
      </div>
    </section>

    <section class="stu-card" aria-label="直播画面与比分控制">
      <div class="stu-card-head-row">
        <h3 class="stu-card-title" style="margin:0;">直播间来源</h3>
        <div class="stu-card-head-tools">
          <button type="button" class="stu-mini-btn" data-side-clear="1" title="清空 A 方全部直播间链接并断开画面">清空 A 方</button>
          <button type="button" class="stu-mini-btn" data-side-clear="2" title="清空 B 方全部直播间链接并断开画面">清空 B 方</button>
        </div>
      </div>
      <p class="source-tip">粘贴链接后回车保存，按 Esc 撤销编辑。请在 05 核对音画。</p>
      ${[1,2].map(p=>`<div class="stu-plat-group"><strong id="plat-owner-${p}" data-plat-owner="${p}">玩家${p===1?'一':'二'}</strong>${[['douyin','抖音'],['kuaishou','快手'],['bilibili','B站']].map(([k,lbl])=>`<div class="stu-plat-row"><label for="plat-url-${p}-${k}">${lbl}</label><input autocomplete="off" aria-describedby="plat-feedback-${p}-${k}" id="plat-url-${p}-${k}" type="text" spellcheck="false" aria-label="${p===1?'A':'B'} 方${lbl}直播间" placeholder="粘贴${lbl}直播间链接或纯房间号"><button type="button" data-plat-save="${p}:${k}">保存</button><button type="button" class="stu-plat-open-btn" data-plat-open="${p}:${k}" title="打开该平台直播间">↗</button><button type="button" class="stu-plat-clr-btn" id="plat-clear-${p}-${k}" data-plat-clear="${p}:${k}" title="清除该平台的链接" aria-label="清除${p===1?'A':'B'} 方${lbl}链接">×</button><small class="plat-feedback" role="status" hidden id="plat-feedback-${p}-${k}"></small></div>`).join('')}</div>`).join('')}
      <div class="stu-matrix">${[1,2].flatMap(p=>[['douyin','抖音'],['kuaishou','快手'],['bilibili','B站']].map(([k,lbl])=>`<button type="button" class="stu-matrix-btn" data-plat-switch="${p}:${k}"><b data-plat-owner="${p}">玩家${p===1?'一':'二'}</b><small>${lbl}</small></button>`)).join('')}</div>
      <div class="stu-quick-toggles">
        <label><input type="checkbox" id="quick-audio"> 🔊 播放当前直播间声音</label>
        <label id="quick-auto-open-wrap"><input type="checkbox" id="quick-auto-open"> 🚀 切直播/热身时顺便弹外窗（默认关闭）</label>
      </div>
      <div class="stu-av-controls" aria-label="直播画质与音量调节">
        ${[1,2].map(p=>`<div class="stu-av-row">
          <b class="stu-av-tag ${p===1?'is-a':'is-b'}">${p===1?'A':'B'}方</b>
          <select id="stu-live-quality-${p}" class="stu-av-sel" aria-label="${p===1?'A':'B'}方直播画质">
            <option value="auto">自动最高</option>
            <option value="origin">原画</option>
            <option value="uhd">蓝光</option>
            <option value="hd">超清</option>
            <option value="sd">高清</option>
            <option value="ld">标清</option>
          </select>
          <button type="button" class="stu-av-mute" id="stu-live-mute-${p}" data-av-mute="${p}" title="静音 / 取消静音">🔊</button>
          <input type="range" id="stu-live-vol-${p}" class="stu-av-vol" min="0" max="100" step="1" value="80" aria-label="${p===1?'A':'B'}方直播音量">
          <span class="stu-av-pct" id="stu-live-pct-${p}">80%</span>
          <button type="button" class="stu-mini-btn stu-av-reload" data-av-reload="${p}" title="重新拉取该路直播流">↻ 刷新</button>
        </div>`).join('')}
      </div>

      <h4 class="stu-section-label">当前队伍（<span id="stu-squad-target">当前 A 方</span>）</h4>
      <div class="stu-team-row">${[1,2,3].map(t=>`<button type="button" class="stu-team-btn" data-quick-squad="${t}">第${t}队</button>`).join('')}</div>

      <section class="stu-attempt-card" aria-label="每关重开与计分次数">
        <div class="stu-attempt-head">
          <strong class="stu-attempt-target" id="stu-attempt-target">A · 玩家一 · 第 1 队</strong>
          <div class="stu-attempt-sides" role="group" aria-label="切换编辑选手">
            <button type="button" class="stu-mini-btn" id="stu-attempt-side-1" data-attempt-side="1">A 方</button>
            <button type="button" class="stu-mini-btn" id="stu-attempt-side-2" data-attempt-side="2">B 方</button>
          </div>
        </div>
        <div class="stu-attempt-rows">
          <div class="stu-attempt-row">
            <span class="stu-attempt-lbl">重开剩余</span>
            <strong class="stu-attempt-val"><span id="stu-restart-val">5</span><small>/5</small></strong>
            <div class="stu-attempt-btns">
              <button type="button" class="stu-mini-btn stu-attempt-consume" id="stu-consume-restarts">−1 重开</button>
              <button type="button" class="stu-mini-btn" id="stu-restore-restarts">+1</button>
              <button type="button" class="stu-mini-btn" id="stu-reset-restarts">重置</button>
            </div>
          </div>
          <div class="stu-attempt-row">
            <span class="stu-attempt-lbl">计分剩余</span>
            <strong class="stu-attempt-val"><span id="stu-score-attempt-val">2</span><small>/2</small></strong>
            <div class="stu-attempt-btns">
              <button type="button" class="stu-mini-btn stu-attempt-consume" id="stu-consume-scoreAttempts">−1 计分</button>
              <button type="button" class="stu-mini-btn" id="stu-restore-scoreAttempts">+1</button>
              <button type="button" class="stu-mini-btn" id="stu-reset-scoreAttempts">重置</button>
            </div>
          </div>
        </div>
      </section>

      <h4 class="stu-section-label">大比分（直播端顶部居中展示）</h4>
      <div class="stu-inline-row"><span data-plat-owner="1">玩家一</span><input id="match-score-1" type="number" min="0" max="99" value="0"><span data-plat-owner="2">玩家二</span><input id="match-score-2" type="number" min="0" max="99" value="0"><button type="button" id="apply-match-score">应用比分</button></div>

      <section class="team-score-tools stu-inline-scores" aria-label="三队分数明细">
        <div class="stu-inline-scores-head">
          <h4 class="stu-section-label" style="margin:0;">三队分数明细（矩阵积分 · 实时保存）</h4>
          <div class="stu-inline-scores-btns">
            <button type="button" id="save-matrix-record" class="stu-mini-btn is-primary">💾 记录本局积分</button>
            <button type="button" id="next-game-reset" class="stu-mini-btn" style="border-color:#d4a74a;color:#f5d68a;">🔄 一键开下一局</button>
          </div>
        </div>
        <div class="team-score-sides">${[1,2].map(p=>`<div><strong id="score-player-${p}">${p===1?'A':'B'} · 玩家${p===1?'一':'二'}</strong><div class="team-score-fields">${[1,2,3].map(t=>`<label for="team-score-${p}-${t}">第${t}队<input id="team-score-${p}-${t}" type="number" min="0" step="any" placeholder="— " aria-invalid="false"></label>`).join('')}</div></div>`).join('')}</div>
        <div class="stu-matrix-totals" id="stu-matrix-totals" aria-live="polite">
          <span class="smt-side blue"><small>A 总分</small><strong id="stu-matrix-total-1">—</strong></span>
          <span class="smt-diff" id="stu-matrix-diff">等待录入</span>
          <span class="smt-side red"><small>B 总分</small><strong id="stu-matrix-total-2">—</strong></span>
        </div>
        <div class="team-score-status"><span id="team-scores-feedback" role="status">输入即更新，清空显示 —</span></div>
      </section>

      <section class="stu-matrix-history" id="matrix-history-card" aria-label="矩阵积分记录">
        <div class="stu-matrix-history-head">
          <div class="stu-mh-title">
            <h4 class="stu-section-label" style="margin:0;">📊 矩阵积分记录</h4>
            <span class="stu-mh-badge" id="matrix-history-count">0 局</span>
          </div>
          <div class="stu-mh-actions">
            <button type="button" id="matrix-history-copy" class="stu-mini-btn">📋 复制战报</button>
            <button type="button" id="matrix-history-csv" class="stu-mini-btn">⬇ 导出表格</button>
            <button type="button" id="matrix-history-clear" class="stu-mini-btn">清空</button>
          </div>
        </div>
        <div class="stu-matrix-history-list" id="matrix-history-list"></div>
      </section>
    </section>
  </div>

  <details class="stu-fold" id="stu-schedule-fold"><summary>📅 今日赛程 / 未来赛程管理（可视化填写 · 实时同步 OBS）</summary><div class="stu-ext-box">
    <div class="stu-sched-bar">
      <div class="stu-sched-tabs" role="tablist">
        <button type="button" class="stu-mini-btn is-primary" id="sched-tab-today" data-sched-tab="today">📅 今日赛程 (<span id="sched-tab-count-today">0</span>)</button>
        <button type="button" class="stu-mini-btn" id="sched-tab-future" data-sched-tab="future">🗓 未来赛程 (<span id="sched-tab-count-future">0</span>)</button>
      </div>
      <div class="stu-promo-manual-actions">
        <button type="button" class="stu-mini-btn" id="sched-add-row-btn">+ 添加一场</button>
        <button type="button" class="stu-mini-btn" id="sched-clear-tab-btn">清空本页赛程</button>
        <button type="button" class="stu-mini-btn is-primary" id="sched-save-visual-btn">保存并同步赛程</button>
      </div>
    </div>
    <p class="stu-avatar-lib-tip" id="sched-editor-tip">当前正在编辑：<strong>今日赛程</strong>（最多 8 场；点选手名左侧圆框上传头像，或用右侧下拉选头像库，同名选手自动复用且不重复占同步额度）。</p>
    <div id="sched-visual-list" class="sched-visual-list"></div>
    <details class="stu-sub-fold" style="margin-top:8px;"><summary>批量文本模式（粘贴多行快速导入 · 兼容旧格式）</summary>
      <div class="stu-ext-row" style="margin-top:8px;"><label style="flex:1;min-width:250px;">今日赛程（每行：时间 | 轮次 | A方 | B方 | 解说阵容 | BO3 | 备注）<textarea id="sched-today-text"></textarea></label><label style="flex:1;min-width:250px;">未来赛程（每行：日期时间 | 轮次 | A方 | B方 | 解说阵容 | BO3 | 备注）<textarea id="sched-future-text"></textarea></label><button type="button" id="sched-save-btn" class="stu-mini-btn">按文本覆盖保存</button></div>
    </details>
  </div></details>

  <details class="stu-fold"><summary>赛果胜方 / 选手晋级榜（手动编辑）</summary><div class="stu-ext-box">
    <div class="stu-ext-row"><strong>本场赛果胜方：</strong><button type="button" class="stu-mini-btn" data-res-win="0">按比分自动</button><button type="button" class="stu-mini-btn" data-res-win="1">A方 胜出</button><button type="button" class="stu-mini-btn" data-res-win="2">B方 胜出</button></div>
    <div class="stu-promo-manual">
      <div class="stu-promo-manual-head">
        <label>晋级页标题 <input id="promo-title-in" type="text" maxlength="40" value="选手晋级榜"></label>
        <div class="stu-promo-manual-actions">
          <button type="button" class="stu-mini-btn" id="promo-add-row-btn">+ 添加晋级选手</button>
          <button type="button" class="stu-mini-btn" id="promo-clear-all-btn">清空名单</button>
          <button type="button" class="stu-mini-btn is-primary" id="promo-save-manual-btn">保存并同步晋级页</button>
        </div>
      </div>
      <p class="stu-avatar-lib-tip">手动管理晋级名单：点击每行头像可上传图片（或从右侧下拉选头像库已有选手），支持自由增删和 ↑/↓ 调整排序。</p>
      <div id="promo-manual-list" class="promo-manual-list"></div>
      <details class="stu-sub-fold"><summary>批量文本模式（粘贴多行快速导入）</summary>
        <div class="stu-ext-row" style="margin-top:8px;"><label style="flex:1;min-width:260px;">晋级选手（每行：组别 | 选手名 | 比分/备注 | 状态）<textarea id="promo-slots-text"></textarea></label><button type="button" id="promo-save-btn" class="stu-mini-btn">按文本覆盖保存</button></div>
      </details>
    </div>
  </div></details>

  <details class="stu-fold"><summary>赛前候场大屏（倒计时 + 16 强对阵树 / 海报）&amp; 比分预测（需要时展开）</summary><div class="stu-ext-box">
    <section class="waiting-tools stu-compact-waiting" aria-label="候场倒计时"><strong>开赛 / 候场倒计时</strong><label for="waiting-duration">时长（秒）<input id="waiting-duration" type="number" min="0" max="7200" step="1" value="300"></label><button id="waiting-apply" type="button">应用时长</button><output id="waiting-time">05:00</output><button id="waiting-start" type="button">开始／继续</button><button id="waiting-pause" type="button">暂停</button><button id="waiting-reset" type="button">重置</button></section>
    <section class="stu-prematch-box" aria-label="赛前候场大屏设置">
      <div class="stu-ext-row">
        <label>赛制版式 <select id="pm-format-sel"><option value="double">16 强双败淘汰（胜者组+败者组）</option><option value="single">16 强单败淘汰</option></select></label>
        <label>大屏主标题 <input id="pm-title-in" type="text" maxlength="32" value="旧雨杯 S2"></label>
        <label style="flex:1;min-width:170px;">大屏副标题 <input id="pm-subtitle-in" type="text" maxlength="48" value="鸣潮竞速赛 · 16 强正赛双败淘汰赛"></label>
        <label style="flex:1;min-width:170px;">放映框标题 <input id="pm-label-in" type="text" maxlength="36" value="赛前放映 · 16 强双败晋级对阵图"></label>
        <button type="button" id="pm-meta-save" class="stu-mini-btn is-primary">保存设置</button>
      </div>
      <div class="stu-ext-row" style="margin-top:8px;">
        <button type="button" id="pm-import-draw" class="stu-mini-btn is-primary">🎲 从 16 强抽签一键导入首轮对阵</button>
        <button type="button" id="pm-poster-pick" class="stu-mini-btn">🖼 上传自定义赛前海报</button>
        <button type="button" id="pm-poster-clear" class="stu-mini-btn">切回实时对阵树</button>
        <button type="button" id="pm-bracket-reset" class="stu-mini-btn">清空晋级进度</button>
        <button type="button" id="pm-bracket-clear-all" class="stu-mini-btn">清空全部名单</button>
        <button type="button" id="pm-bracket-save-all" class="stu-mini-btn is-primary">保存全部对阵</button>
        <input id="pm-poster-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
        <span id="pm-poster-status" class="stu-avatar-status">当前显示：实时 16 强双败对阵树</span>
      </div>
      <p class="stu-avatar-lib-tip"><strong>每个格子都能直接手动填写选手名</strong>（回车或移开光标自动保存并同步 OBS，也可点「保存全部对阵」）；点格子旁的「胜」可一键晋级并把败者落入败者组。</p>
      <div id="pm-bracket-editor" class="stu-pm-bracket-editor"></div>
      <details class="stu-sub-fold" style="margin-top:8px;"><summary>批量编辑 16 强首轮 8 组名单（每行：A方 | B方）</summary>
        <div class="stu-ext-row" style="margin-top:8px;"><label style="flex:1;min-width:260px;"><textarea id="pm-r16-text" rows="8"></textarea></label><button type="button" id="pm-r16-save" class="stu-mini-btn">保存首轮 8 组</button></div>
      </details>
    </section>
    <div id="predict-editor" class="predict-editor"></div>
    <label class="source-audio-label"><input id="warmup-cutout" type="checkbox">热身画面透明镂空模式（供 OBS 叠加窗口捕获）</label>
  </div></details>

  <details class="stu-fold"><summary>高级设置（窗口采集 / 手动视频直链 / 头像外链 / 音效调试）</summary><div class="stu-ext-box">
    <section class="quick-source stu-live-ops" aria-label="单路窗口采集控制"><h4 class="stu-section-label" style="margin-top:0;">单路地址接入与窗口采集（支持网页全屏与 OBS 捕获）</h4><div class="quick-rows">${[1,2].map(p=>`<div class="quick-row ${p===1?'blue':'red'}"><div class="quick-head"><b>${p===1?'A':'B'} 方</b><span class="quick-state" id="quick-state-${p}">未接入</span></div><div class="quick-input"><input id="quick-url-${p}" type="text" maxlength="4000" placeholder="填写 ${p===1?'A':'B'} 方直播间链接（抖音/B站/直链）" autocomplete="off"><button type="button" data-quick-go="${p}">保存并接入</button></div><div class="quick-steps" id="quick-steps-${p}" hidden><p id="quick-tip-${p}"></p><button type="button" data-quick-room="${p}">① 打开直播间</button><button type="button" data-quick-capture="${p}">② 采集画面上台</button></div></div>`).join('')}</div></section>
    <div class="source-fields">${[1,2].map(p=>`<div><label for="source-kind-${p}">${p===1?'A':'B'} 方视频来源</label><select id="source-kind-${p}"><option value="webrtc">选手投屏</option><option value="room">B 站直播间链接</option><option value="douyin">抖音直播间</option><option value="media">视频直链（HLS / MP4 / WebM）</option></select><label for="source-url-${p}">直播间链接或视频地址</label><input id="source-url-${p}" type="text" maxlength="4000" placeholder="https://live.douyin.com/房间号 或 B站"><button data-save-source="${p}">应用 ${p===1?'A':'B'} 方来源</button><p id="source-feedback-${p}" role="status"></p></div>`).join('')}</div>
    <label class="source-audio-label"><input id="source-audio" type="checkbox">开启当前直播来源声音（另一来源始终静音）</label>
    <div class="avatar-fields">${[1,2].map(p=>`<div><label for="avatar-path-${p}">P${p} 头像路径或 HTTPS 图片地址</label><input id="avatar-path-${p}" type="text" placeholder="例如 ./aw.jpg" maxlength="2000"><button data-save="${p}">保存 P${p} 头像</button></div>`).join('')}</div>
    <div class="audio-tools"><button id="enable-audio" title="浏览器需要先点击一次才能播放声音">开启播出声音（点一次）</button><button id="try-pick" title="试听已选中角色的出场语音">试听选中角色语音</button><button id="try-ban" title="试听禁用角色的提示音">试听禁用提示音</button><label for="show-volume">音量</label><input id="show-volume" type="range" min="0" max="0.7" step="0.05" value="0.3"></div>
    <div class="stu-legacy-hidden" aria-hidden="true">
      <div class="source-switch"><button data-source="1">A</button><button data-source="2">B</button></div>
      <div class="team-selectors">${[1,2].map(p=>`<section class="team-panel"><strong id="team-player-${p}"></strong><div class="team-buttons">${[1,2,3].map(t=>`<button id="team-${p}-${t}" type="button">第 ${t} 队</button>`).join('')}</div></section>`).join('')}</div>
      <section class="attempt-tools"><p id="current-attempt-target"></p><b id="restart-remaining">5</b><button id="consume-restarts" type="button"></button><button id="restore-restarts" type="button"></button><button id="reset-restarts" type="button"></button><b id="score-attempt-remaining">2</b><button id="consume-scoreAttempts" type="button"></button><button id="restore-scoreAttempts" type="button"></button><button id="reset-scoreAttempts" type="button"></button></section>
      <div class="stu-inline-row"><input id="cur-team-score-1" type="number"><input id="cur-team-score-2" type="number"><button type="button" id="apply-cur-team-score"></button></div>
    </div>
  </div></details>

  <p class="tool-status" id="show-sync" role="status"></p><p class="tool-status" id="show-message" role="status"></p></section></div>`;
  const params = new URLSearchParams(location.search);
  function link(file, extra){ const u = new URL(file,location.href); for(const key of ['local','channel','broker']) if(params.has(key)) u.searchParams.set(key,params.get(key)); if(extra) u.searchParams.set('output','1'); return u.href; }
  document.getElementById('show-output').href=link('broadcast.html',false);
  document.getElementById('show-control').href=link('control.html');
  const drawNavLink=document.getElementById('show-draw');if(drawNavLink)drawNavLink.href=link('draw.html');
  const isNativeDesktop = Boolean(window.JiuyuDesktop?.liveView?.supported);
  if(isNativeDesktop){
    const loginBar=document.getElementById('stu-native-login-bar');if(loginBar)loginBar.hidden=false;
    const capStrip=document.getElementById('stu-cap-strip');if(capStrip)capStrip.hidden=true;
    const autoWrap=document.getElementById('quick-auto-open-wrap');if(autoWrap)autoWrap.hidden=true;
    (host.querySelectorAll?.('[data-native-login]')||[]).forEach(b=>b.onclick=()=>{
      window.JiuyuDesktop.liveView.openLogin(b.dataset.nativeLogin);
      msg('已打开本机原画登录窗口（扫码后关闭窗口即可永久保留本机原画登录态）');
    });
    const clrLoginBtn=document.getElementById('btn-native-clear-login');
    if(clrLoginBtn)clrLoginBtn.onclick=async()=>{
      const res=await window.JiuyuDesktop.liveView.clearLogin();
      msg(res&&res.ok?'已清除本机直播间登录缓存':'已取消清除登录缓存');
    };
  }
  let noticeTimer;
  const msg=text=>{
    const box=document.getElementById('show-message');
    box.textContent=text;
    if(typeof setTimeout==='function'){
      box.classList.toggle('sync-flash',true);
      clearTimeout(noticeTimer);
      noticeTimer=setTimeout(()=>box.classList.toggle('sync-flash',false),4200);
    }
  };
  window.DirectorCapacity.mount(window.BroadcastSession,msg);
  const failed=label=>{
    const reason=window.BroadcastSession.syncInfo?.().blocked;
    msg(label+'保存失败。'+(reason?'请在「同步用量」预览压缩后重试。':'请检查本机存储空间后重试。'));
    return false;
  };
  const encodeImage=window.DirectorCapacity.encode;
  host.querySelectorAll('[data-scene]').forEach(b=>b.onclick=()=>{
    const sc=b.dataset.scene;
    flushPredictDrafts();
    if(window.BroadcastSession.set({scene:sc},{force:true})===false)return failed('场景');
    // 切比赛实况/热身默认绝不自动弹窗跳走；仅非桌面模式且用户显式手动勾选了“弹外窗”时才弹出
    const autoOpen = !isNativeDesktop && document.getElementById('quick-auto-open')?.checked === true;
    if(autoOpen && (sc === 'ready' || sc === 'warmup')){
      const s = window.BroadcastSession.get();
      const sides = sc === 'warmup' ? [1,2] : [s.activeSource];
      sides.forEach(p=>{
        const u = s['roomUrl'+p];
        if(u && classify(u) === 'douyin' && s['source'+p]?.kind !== 'webrtc') quickRoom(p, u);
      });
    }
  });
  host.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>window.BroadcastSession.set({activeSource:Number(b.dataset.source)},{force:true}));
  let waitingDraft=false,latestSessionState=window.BroadcastSession.get();
  document.getElementById('waiting-duration').oninput=()=>waitingDraft=true;
  function waitingDisplay(){
    const c=latestSessionState.waitingClock,left=window.BroadcastModel.waitingRemaining(c);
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
    const p=state.activeSource===2?2:1,team=state['squad'+p]||1,stats=state['teamStats'+p][team-1];
    const name=bp['p'+p+'name']||'玩家'+(p===1?'一':'二');
    const targetTxt=(p===1?'A':'B')+' · '+name+' · 第 '+team+' 队';
    document.getElementById('current-attempt-target').textContent='当前计次：'+targetTxt;
    document.getElementById('restart-remaining').textContent=stats.restartsRemaining;
    document.getElementById('score-attempt-remaining').textContent=stats.scoreAttemptsRemaining;
    document.getElementById('consume-restarts').disabled=stats.restartsRemaining===0;
    document.getElementById('consume-scoreAttempts').disabled=stats.scoreAttemptsRemaining===0;
    const rr=document.getElementById('restore-restarts');if(rr)rr.disabled=stats.restartsRemaining>=5;
    const rs=document.getElementById('restore-scoreAttempts');if(rs)rs.disabled=stats.scoreAttemptsRemaining>=2;
    const vTarget=document.getElementById('stu-attempt-target');if(vTarget)vTarget.textContent=targetTxt;
    const vR=document.getElementById('stu-restart-val');if(vR)vR.textContent=stats.restartsRemaining;
    const vS=document.getElementById('stu-score-attempt-val');if(vS)vS.textContent=stats.scoreAttemptsRemaining;
    const vCR=document.getElementById('stu-consume-restarts');if(vCR)vCR.disabled=stats.restartsRemaining===0;
    const vRR=document.getElementById('stu-restore-restarts');if(vRR)vRR.disabled=stats.restartsRemaining>=5;
    const vCS=document.getElementById('stu-consume-scoreAttempts');if(vCS)vCS.disabled=stats.scoreAttemptsRemaining===0;
    const vRS=document.getElementById('stu-restore-scoreAttempts');if(vRS)vRS.disabled=stats.scoreAttemptsRemaining>=2;
    for(const side of [1,2]){
      const sb=document.getElementById('stu-attempt-side-'+side);
      if(sb){sb.classList?.toggle?.('is-active',p===side);sb.setAttribute?.('aria-pressed',String(p===side));}
    }
  }
  for(const side of [1,2]){
    const sb=document.getElementById('stu-attempt-side-'+side);
    if(sb)sb.onclick=()=>{
      window.BroadcastSession.set({activeSource:side});
      msg('已切至 '+(side===1?'A':'B')+' 方（可继续选第 1/2/3 队调整重开与计分次数）');
    };
  }
  for(const kind of ['restarts','scoreAttempts'])for(const action of ['consume','restore','reset']){
    const runCounter=()=>{
      const current=window.BroadcastSession.get(),player=current.activeSource===2?2:1,team=current['squad'+player]||1;
      if(window.BroadcastSession.counter(kind,action,player,team)===false)return;
      const after=window.BroadcastSession.get()['teamStats'+player][team-1];
      const lbl=kind==='restarts'?'重开':'计分',lim=kind==='restarts'?5:2,val=after[kind+'Remaining'];
      msg((player===1?'A':'B')+' 方第 '+team+' 队'+lbl+'剩余：'+val+'/'+lim);
    };
    const btn=document.getElementById(action+'-'+kind);
    if(btn)btn.onclick=runCounter;
    const vbtn=document.getElementById('stu-'+action+'-'+kind);
    if(vbtn)vbtn.onclick=runCounter;
  }
  function fmtMatrixScore(v){return window.BroadcastModel.formatScore(v);}
  function sumMatrixScores(arr){
    if(typeof window.BroadcastModel.sumTeamScores==='function')return window.BroadcastModel.sumTeamScores(arr);
    const nums=(arr||[]).filter(v=>Number.isFinite(v)&&v>=0);
    return nums.length?Math.round(nums.reduce((a,b)=>a+b,0)*10000)/10000:null;
  }
  function formatLocalStamp(d=new Date()){
    const pad=n=>String(n).padStart(2,'0');
    return `${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function buildCurrentMatrixRecord(s){
    const bp=readBpStateObj();
    const p1name=String(bp.p1name||'玩家一').trim()||'玩家一';
    const p2name=String(bp.p2name||'玩家二').trim()||'玩家二';
    const scores1=(s.teamStats1||[]).map(t=>t?.score??null);
    const scores2=(s.teamStats2||[]).map(t=>t?.score??null);
    const t1=sumMatrixScores(scores1),t2=sumMatrixScores(scores2);
    if(t1===null&&t2===null)return null;
    const restartsUsed1=(s.teamStats1||[]).map(t=>Math.max(0,5-(Number.isFinite(t?.restartsRemaining)?t.restartsRemaining:5)));
    const restartsUsed2=(s.teamStats2||[]).map(t=>Math.max(0,5-(Number.isFinite(t?.restartsRemaining)?t.restartsRemaining:5)));
    const existing=Array.isArray(s.scoreHistory)?s.scoreHistory:[];
    const samePairCount=existing.filter(r=>r&&r.p1name===p1name&&r.p2name===p2name).length;
    const bScoreTs=Math.max(Number(s.matchScoreAt)||0,Number(s._sync?.versions?.matchScore1?.[0])||0,Number(s._sync?.versions?.matchScore2?.[0])||0),bpScoreTs=Number(bp.scoreUpdatedAt)||0;
    const bpScoreWins=bpScoreTs>bScoreTs;
    const touched=!bpScoreWins&&(s.matchScoreTouched===true||(Number(s.matchScore1)||0)>0||(Number(s.matchScore2)||0)>0);
    const ms1=touched?(Number(s.matchScore1)||0):(Number(bp.scoreP1)||0);
    const ms2=touched?(Number(s.matchScore2)||0):(Number(bp.scoreP2)||0);
    const winner=(t1??-1)>(t2??-1)?1:(t2??-1)>(t1??-1)?2:0;
    return {
      id:'m_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,5),
      label:`第 ${samePairCount+1} 局`,
      savedAt:formatLocalStamp(new Date()),
      p1name,p2name,
      matchScore1:ms1,matchScore2:ms2,
      scores1,scores2,restartsUsed1,restartsUsed2,winner,
    };
  }
  function isSameMatrixRecord(a,b){
    if(!a||!b)return false;
    return a.p1name===b.p1name&&a.p2name===b.p2name
      &&JSON.stringify(a.scores1)===JSON.stringify(b.scores1)
      &&JSON.stringify(a.scores2)===JSON.stringify(b.scores2)
      &&a.matchScore1===b.matchScore1&&a.matchScore2===b.matchScore2;
  }
  function appendMatrixRecordToHistory(existingList,rec){
    const list=Array.isArray(existingList)?existingList.slice():[];
    if(!rec)return {list,action:'empty'};
    if(list.length&&isSameMatrixRecord(list[0],rec)){
      const updated={...list[0],savedAt:rec.savedAt,restartsUsed1:rec.restartsUsed1,restartsUsed2:rec.restartsUsed2,winner:rec.winner};
      list[0]=updated;
      return {list,action:'updated',record:updated};
    }
    return {list:[rec,...list].slice(0,30),action:'added',record:rec};
  }
  function renderMatrixTotals(s){
    const t1=sumMatrixScores((s.teamStats1||[]).map(t=>t?.score??null));
    const t2=sumMatrixScores((s.teamStats2||[]).map(t=>t?.score??null));
    const e1=document.getElementById('stu-matrix-total-1'),e2=document.getElementById('stu-matrix-total-2'),ed=document.getElementById('stu-matrix-diff');
    if(e1)e1.textContent=fmtMatrixScore(t1);
    if(e2)e2.textContent=fmtMatrixScore(t2);
    if(ed){
      if(t1===null&&t2===null){ed.textContent='等待录入';ed.dataset.lead='0';}
      else{
        const a=t1??0,b=t2??0,diff=Math.round(Math.abs(a-b)*10000)/10000;
        if(a>b){ed.textContent='A 领先 +'+fmtMatrixScore(diff);ed.dataset.lead='1';}
        else if(b>a){ed.textContent='B 领先 +'+fmtMatrixScore(diff);ed.dataset.lead='2';}
        else{ed.textContent='双方持平';ed.dataset.lead='0';}
      }
    }
  }
  function renderMatrixHistory(s){
    const list=Array.isArray(s.scoreHistory)?s.scoreHistory:[];
    const cntEl=document.getElementById('matrix-history-count');
    if(cntEl)cntEl.textContent=list.length+' 局';
    const box=document.getElementById('matrix-history-list');
    if(!box)return;
    const sig=JSON.stringify(list);
    if(box.dataset.sig===sig&&box.innerHTML)return;
    box.dataset.sig=sig;
    if(typeof document.createElement!=='function'||typeof box.replaceChildren!=='function'){
      box.textContent=list.length?list.map(r=>`${r.label} ${r.p1name} ${fmtMatrixScore(sumMatrixScores(r.scores1))} : ${fmtMatrixScore(sumMatrixScores(r.scores2))} ${r.p2name}`).join('\n'):'暂无矩阵积分记录';
      return;
    }
    box.replaceChildren();
    if(!list.length){
      const empty=document.createElement('div');
      empty.className='stu-mh-empty';
      empty.textContent='暂无已归档局次 · 录完三队分数后点「记录本局积分」，或点「一键开下一局」自动归档并实时同步给所有导播。';
      box.append(empty);
      return;
    }
    list.forEach((rec,idx)=>{
      const t1=sumMatrixScores(rec.scores1),t2=sumMatrixScores(rec.scores2);
      const card=document.createElement('div');
      card.className='stu-mh-item';
      const top=document.createElement('div');
      top.className='stu-mh-row-top';
      const meta=document.createElement('span');
      meta.className='stu-mh-meta';
      const lbl=document.createElement('strong');lbl.textContent=rec.label||`第 ${list.length-idx} 局`;
      const tm=document.createElement('small');tm.textContent=(rec.savedAt?rec.savedAt+' · ':'')+`${rec.p1name} vs ${rec.p2name}（大比分 ${rec.matchScore1}:${rec.matchScore2}）`;
      meta.append(lbl,tm);
      const ops=document.createElement('span');ops.className='stu-mh-row-ops';
      const tag=document.createElement('em');
      tag.className='stu-mh-win side-'+(rec.winner||0);
      tag.textContent=rec.winner===1?'A 胜':rec.winner===2?'B 胜':'平局';
      const restoreBtn=document.createElement('button');restoreBtn.type='button';restoreBtn.className='stu-mini-btn';restoreBtn.textContent='回填';restoreBtn.title='把这局三队分数填回上方输入框';
      restoreBtn.onclick=()=>{
        teamScoreDirty.clear();
        window.BroadcastSession.set(cur=>({
          teamStats1:cur.teamStats1.map((t,i)=>({...t,score:rec.scores1[i]??null})),
          teamStats2:cur.teamStats2.map((t,i)=>({...t,score:rec.scores2[i]??null})),
        }));
        msg(`已将「${rec.label}」矩阵三队积分回填到上方输入框`);
      };
      const delBtn=document.createElement('button');delBtn.type='button';delBtn.className='stu-mini-btn';delBtn.textContent='删除';
      delBtn.onclick=()=>{
        window.BroadcastSession.set(cur=>({scoreHistory:(cur.scoreHistory||[]).filter(x=>x.id!==rec.id)}));
        msg(`已删除「${rec.label}」积分记录`);
      };
      ops.append(tag,restoreBtn,delBtn);
      top.append(meta,ops);

      const grid=document.createElement('div');grid.className='stu-mh-sides';
      const mkSide=(side,name,scores,total,restarts)=>{
        const el=document.createElement('div');el.className='stu-mh-side '+(side===1?'blue':'red');
        const nm=document.createElement('div');nm.className='stu-mh-sname';
        const b=document.createElement('b');b.textContent=(side===1?'A · ':'B · ')+name;
        const tot=document.createElement('strong');tot.textContent='总分 '+fmtMatrixScore(total);
        nm.append(b,tot);
        const det=document.createElement('div');det.className='stu-mh-detail';
        det.textContent=`1队 ${fmtMatrixScore(scores[0])} · 2队 ${fmtMatrixScore(scores[1])} · 3队 ${fmtMatrixScore(scores[2])}`+((restarts||[]).some(n=>n>0)?` · 重开 ${(restarts||[0,0,0]).join('/')}`:'');
        el.append(nm,det);
        return el;
      };
      grid.append(mkSide(1,rec.p1name,rec.scores1,t1,rec.restartsUsed1),mkSide(2,rec.p2name,rec.scores2,t2,rec.restartsUsed2));
      card.append(top,grid);
      box.append(card);
    });
  }
  function formatMatrixHistoryReport(list){
    if(!list.length)return '暂无矩阵积分记录';
    const lines=['【旧雨杯 S2 · 矩阵积分记录】'];
    list.slice().reverse().forEach((r,idx)=>{
      const t1=sumMatrixScores(r.scores1),t2=sumMatrixScores(r.scores2);
      const winTxt=r.winner===1?`${r.p1name} 胜`:r.winner===2?`${r.p2name} 胜`:'平局';
      lines.push(`${idx+1}. ${r.label} (${r.savedAt||'—'}) ${r.p1name} vs ${r.p2name} | 大比分 ${r.matchScore1}:${r.matchScore2} | ${winTxt}`);
      lines.push(`   A方 ${r.p1name}：${r.scores1.map(fmtMatrixScore).join(' / ')} → 总分 ${fmtMatrixScore(t1)}（重开 ${(r.restartsUsed1||[0,0,0]).join('/')}）`);
      lines.push(`   B方 ${r.p2name}：${r.scores2.map(fmtMatrixScore).join(' / ')} → 总分 ${fmtMatrixScore(t2)}（重开 ${(r.restartsUsed2||[0,0,0]).join('/')}）`);
    });
    return lines.join('\n');
  }
  const saveMatrixRecBtn=document.getElementById('save-matrix-record');
  if(saveMatrixRecBtn)saveMatrixRecBtn.onclick=()=>{
    const cur=window.BroadcastSession.get();
    const rec=buildCurrentMatrixRecord(cur);
    if(!rec){msg('请先在上方至少录入一队的矩阵积分，再点「记录本局积分」。');return;}
    let resAction='added';
    const ok=window.BroadcastSession.set(s=>{
      const r=appendMatrixRecordToHistory(s.scoreHistory,rec);
      resAction=r.action;
      return {scoreHistory:r.list};
    });
    if(ok===false){msg('记录保存失败，请检查存储空间后重试。');return;}
    msg(resAction==='updated'?`已更新最新记录「${rec.label}」的矩阵积分。`:`已记录「${rec.label}」矩阵积分并同步给所有导播。`);
  };
  const copyMatrixBtn=document.getElementById('matrix-history-copy');
  if(copyMatrixBtn)copyMatrixBtn.onclick=async()=>{
    const list=window.BroadcastSession.get().scoreHistory||[];
    if(!list.length){msg('当前暂无矩阵积分记录可复制。');return;}
    const text=formatMatrixHistoryReport(list);
    try{
      if(window.JiuyuDesktop?.copyText){await window.JiuyuDesktop.copyText(text);}
      else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);}
      else{throw Error('no clipboard');}
      msg(`已复制 ${list.length} 局矩阵积分战报，可直接粘贴到微信群。`);
    }catch(_){
      try{
        const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';
        document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();
        msg(`已复制 ${list.length} 局矩阵积分战报，可直接粘贴到微信群。`);
      }catch(__){msg('复制失败，请使用「导出表格」保存记录。');}
    }
  };
  const csvMatrixBtn=document.getElementById('matrix-history-csv');
  if(csvMatrixBtn)csvMatrixBtn.onclick=()=>{
    const list=window.BroadcastSession.get().scoreHistory||[];
    if(!list.length){msg('当前暂无矩阵积分记录可导出。');return;}
    const esc=v=>`"${String(v??'').replace(/"/g,'""')}"`;
    const header=['局次','记录时间','A方选手','A第1队','A第2队','A第3队','A总分','A重开(1/2/3队)','B方选手','B第1队','B第2队','B第3队','B总分','B重开(1/2/3队)','大比分','胜方'];
    const rows=[header.map(esc).join(',')];
    list.slice().reverse().forEach(r=>{
      const t1=sumMatrixScores(r.scores1),t2=sumMatrixScores(r.scores2);
      const winTxt=r.winner===1?r.p1name:r.winner===2?r.p2name:'平局';
      rows.push([r.label,r.savedAt,r.p1name,r.scores1[0]??'',r.scores1[1]??'',r.scores1[2]??'',t1??'',(r.restartsUsed1||[0,0,0]).join('/'),r.p2name,r.scores2[0]??'',r.scores2[1]??'',r.scores2[2]??'',t2??'',(r.restartsUsed2||[0,0,0]).join('/'),`${r.matchScore1}:${r.matchScore2}`,winTxt].map(esc).join(','));
    });
    try{
      const blob=new Blob(['\uFEFF'+rows.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8;'});
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');
      const d=new Date();
      a.href=url;a.download=`旧雨杯S2-矩阵积分记录-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.csv`;
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      msg(`已导出 ${list.length} 局矩阵积分表格（CSV）。`);
    }catch(_){msg('导出表格失败，请使用「复制战报」。');}
  };
  const clearMatrixBtn=document.getElementById('matrix-history-clear');
  if(clearMatrixBtn)clearMatrixBtn.onclick=()=>{
    const list=window.BroadcastSession.get().scoreHistory||[];
    if(!list.length){msg('当前已是空的。');return;}
    if(typeof confirm==='function'&&!confirm(`确定清空全部 ${list.length} 条矩阵积分记录吗？清空后无法恢复。`))return;
    window.BroadcastSession.set({scoreHistory:[]});
    msg('已清空矩阵积分记录。');
  };
  const nextGameBtn=document.getElementById('next-game-reset');
  if(nextGameBtn)nextGameBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定开启下一局吗？将先自动把当前三队矩阵积分归档到「矩阵积分记录」，再清空 6 队单局得分并还原重开(5/5)与计分(2/2)；选手姓名、头像、直播间链接与大比分均会保留。'))return;
    const fresh=()=>[1,2,3].map(()=>({score:null,restartsRemaining:5,scoreAttemptsRemaining:2}));
    teamScoreDirty.clear();
    let archivedLabel='';
    const ok=window.BroadcastSession.set(s=>{
      const rec=buildCurrentMatrixRecord(s);
      const merged=rec?appendMatrixRecordToHistory(s.scoreHistory,rec):null;
      if(merged&&merged.record)archivedLabel=merged.record.label;
      return {
        squad1:1,squad2:1,
        teamStats1:fresh(),teamStats2:fresh(),
        resultWinner:0,
        waitingClock:window.BroadcastModel.waitingAction(s.waitingClock,'reset'),
        ...(merged?{scoreHistory:merged.list}:{}),
      };
    });
    if(ok===false){msg('本地保存失败，下一局数据未重置，请检查存储后重试。');return;}
    msg((archivedLabel?`已自动归档「${archivedLabel}」到矩阵积分记录，并`:'已')+'清空 6 队单局分数、还原重开/计分次数（保留大比分与链接）。');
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
      const saved=window.BroadcastSession.set(current=>({['teamStats'+p]:current['teamStats'+p].map((team,i)=>i===t-1?{...team,score}:team)}),{debouncePublish:350});
      if(saved===false){teamScoreDirty.add(id);feedback.textContent='本地保存失败，请检查存储空间后重新输入。';return;}
      feedback.textContent=(p===1?'A':'B')+' 方第 '+t+' 队比分已实时更新'+(score===null?'（未录入）。':'。');
    };
    input.onblur=()=>{
      window.BroadcastSession.flushPublish?.();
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
          successMessage='链接已保存，请在 05 核对播放状态。';
          quickSteps(p,false,'');
          quickState(p,'已保存 · 直连直播流中','ok');
        }else if(kind==='room'){
          if(isNativeDesktop){
            successMessage='已保存 B 站原生直播间：切到「比赛实况 / 双画面热身」即可直出原画。';
          }else{
            const response=await fetch('/api/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
            if([400,404,501].includes(response.status)){
              quickSteps(p,true,'当前模式无内置直链解析：请直接点【① 打开直播间】播放，再用【② 采集上台】或 OBS 窗口采集即可。');
              quickState(p,'已保存 · 请用窗口采集','ok');
              throw Error('当前模式无直链解析服务，请点「① 打开直播间 → ② 采集上台」或使用桌面原画客户端。');
            }
            const result=await response.json();if(!response.ok)throw Error(result.error||'直播间解析失败');
            successMessage='已解析并应用：'+result.title;
          }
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
  // ── 直播间链接识别与清洗（支持抖音/快手/B站分享文案、纯房间号、精选页直链、短链，绝不吞中文标点） ──
  const quickUrl={};
  function pickUrl(text){
    const s=String(text||'').trim();if(!s)return '';
    const m=s.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i);
    if(m)return m[0].replace(/[.,;:!?)}\]'"]+$/,'');
    const bare=s.match(/(?:^|[\s\u4e00-\u9fff「『【（《“‘])((?:live|www|v|m|b23)\.[a-z0-9.-]+\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+)/i);
    return bare?('https://'+bare[1].replace(/[.,;:!?)}\]'"]+$/,'')):'';
  }
  function normalizeRoomLink(raw, platHint){
    const t=String(raw||'').trim();if(!t)return '';
    if(/^\d{3,15}$/.test(t)){
      if(platHint==='douyin')return 'https://live.douyin.com/'+t;
      if(platHint==='bilibili')return 'https://live.bilibili.com/'+t;
      if(platHint==='kuaishou')return 'https://live.kuaishou.com/u/'+t;
    }
    let u=pickUrl(t)||(/^[\w-]+(\.[\w-]+)+\/\S*$/i.test(t)?'https://'+t:'');
    if(!u)return '';
    try{
      const parsed=new URL(u);
      const host=parsed.hostname.toLowerCase();
      if(host==='live.bilibili.com'){
        const bm=parsed.pathname.match(/^\/(?:blanc\/|h5\/)?(\d+)\/?$/i);
        if(bm)return 'https://live.bilibili.com/'+bm[1];
        parsed.protocol='https:';return parsed.href;
      }
      if(host==='m.bilibili.com'){
        const mm=parsed.pathname.match(/^\/live\/(\d+)/i);
        if(mm)return 'https://live.bilibili.com/'+mm[1];
      }
    }catch(_){}
    return u;
  }
  function classify(url){
    let u;try{u=new URL(url);}catch(e){return 'bad';}
    if(!/^https?:$/.test(u.protocol))return 'bad';
    const host=u.hostname.toLowerCase(),path=u.pathname||'';
    if((/(^|\.)live\.bilibili\.com$/i.test(host)&&/^\/(?:blanc\/|h5\/)?\d+\/?$/i.test(path))||host==='b23.tv'||(/(^|\.)bilibili\.com$/i.test(host)&&/^\/live\//i.test(path)))return 'bilibili';
    if(/(^|\.)(douyin|iesdouyin|kuaishou|gifshow|chenzhongtech|kwai|huya|douyu)\.com$/i.test(host)||host==='webcast.amemv.com')return 'douyin';
    if(/\.(m3u8|mp4|webm)$/i.test(path))return 'media';
    return 'unsupported';
  }
  function quickState(p,text,tone){const e=document.getElementById('quick-state-'+p);if(e){e.textContent=text;e.dataset.tone=tone||'';}}
  function quickSteps(p,show,tip){const e=document.getElementById('quick-steps-'+p);if(e)e.hidden=!show;const t=document.getElementById('quick-tip-'+p);if(t)t.textContent=tip||'';}
  function applyViaSettings(p,kind,url){
    document.getElementById('source-kind-'+p).value=kind;document.getElementById('source-url-'+p).value=url;
    host.querySelector('[data-save-source="'+p+'"]').click();
  }
  function watchFeedback(p){
    let n=0;const timer=setInterval(()=>{
      const fb=(document.getElementById('source-feedback-'+p).textContent||'').trim();n++;
      const busy=!fb||/^正在/.test(fb);
      if(!busy||n>70){clearInterval(timer);quickState(p,fb||'没有收到结果，请重试',/已解析|已应用|已切回|已保存/.test(fb)?'ok':'err');}
    },1000);
  }
  function clearLinkState(p, plat){
    const cur=window.BroadcastSession.get();
    const prevPlatUrl=plat?(cur['platformUrls'+p]?.[plat]||''):'';
    const nextPlats=plat?{...(cur['platformUrls'+p]||{}),[plat]:''}:{douyin:'',kuaishou:'',bilibili:''};
    const side=p===1?'A':'B',source=cur['source'+p];
    const current=source.url||cur['roomUrl'+p];
    const shouldClearRoom=!plat||Boolean(prevPlatUrl&&prevPlatUrl===current);
    const onAir=cur.scene==='warmup'||(cur.scene==='ready'&&cur.activeSource===p);
    if(shouldClearRoom&&onAir&&current&&!confirm('清除后 '+side+' 方的当前画面可能中断。确定清除'+(plat?'这个链接':'该方全部链接')+'吗？'))return;
    const patch={['platformUrls'+p]:nextPlats};
    if(shouldClearRoom){
      patch['roomUrl'+p]='';
      patch['source'+p]={kind:'webrtc',url:'',revision:Date.now()};
    }
    if((!plat||prevPlatUrl)&&window.BroadcastSession.set(patch)===false)return failed('链接');
    if(shouldClearRoom){
      delete quickUrl[p];
      delete roomWinUrl[p];
      sourceDirty[p]=false;
      const qi=document.getElementById('quick-url-'+p);if(qi)qi.value='';
      const sk=document.getElementById('source-kind-'+p),su=document.getElementById('source-url-'+p);
      if(sk)sk.value='webrtc';if(su)su.value='';
      quickSteps(p,false,'');quickState(p,'未接入','');
    }
    if(plat){
      markDraft(p,plat,false);
      linkError(p,plat,'');
      const pi=document.getElementById('plat-url-'+p+'-'+plat);if(pi)pi.value='';
    }else{
      for(const k of ['douyin','kuaishou','bilibili']){
        markDraft(p,k,false);
        linkError(p,k,'');
        const pi=document.getElementById('plat-url-'+p+'-'+k);if(pi)pi.value='';
      }
    }
    msg('已清除 '+side+' 方'+(plat?' '+platLabels[plat]+' ':'全部')+'链接。');
  }
  function quickGo(p){
    const input=document.getElementById('quick-url-'+p),raw=input.value.trim();
    if(!raw){quickState(p,'请粘贴直播间链接，原画面已保留','warn');return;}
    const url=normalizeRoomLink(raw, null);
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
      quickSteps(p,false);quickState(p,kind==='bilibili'?(isNativeDesktop?'B 站原生直播间已就绪':'B 站直播间：正在解析…'):'视频地址：正在接入…',isNativeDesktop?'ok':'busy');
      applyViaSettings(p,kind==='bilibili'?'room':'media',url);enableSourceAudio();if(!isNativeDesktop)watchFeedback(p);return;
    }
    // 仅保存并接入来源，不再强行弹走外部浏览器窗口
    quickSteps(p,!isNativeDesktop,isNativeDesktop?'桌面原画版已直接加载，切到实况/热身即显示。':'已保存直播间链接（未自动弹窗）。点【① 打开直播间】→ 点【② 采集上台】即可高清上台。');
    applyViaSettings(p,'douyin',url);
    enableSourceAudio();
  }
  const roomWins={},roomWinUrl={};
  function pickFallbackRoomUrl(p){
    const s=window.BroadcastSession.get();
    const act=String(s.activePlatform||'');
    if(act.startsWith(p+':')){
      const actPlat=act.split(':')[1];
      const v=normalizeRoomLink(document.getElementById('plat-url-'+p+'-'+actPlat)?.value||'',actPlat)||(s['platformUrls'+p]?.[actPlat]||'');
      if(v)return v;
    }
    const cur=s['roomUrl'+p]||quickUrl[p]||pickUrl(document.getElementById('quick-url-'+p)?.value||'');
    if(cur)return cur;
    for(const k of ['douyin','kuaishou','bilibili']){
      const v=normalizeRoomLink(document.getElementById('plat-url-'+p+'-'+k)?.value||'',k)||(s['platformUrls'+p]?.[k]||'');
      if(v)return v;
    }
    return '';
  }
  function quickRoom(p, explicitUrl){
    const url=explicitUrl||pickFallbackRoomUrl(p);
    if(!url){quickState(p,'请先在上方粘贴直播间链接并保存','err');msg('请先在上方粘贴 '+(p===1?'A':'B')+' 方直播间链接');return;}
    quickUrl[p]=url;
    if(window.JiuyuDesktop?.openLiveExternal){
      window.JiuyuDesktop.openLiveExternal(url);
      quickState(p,'已在系统浏览器打开直播间','ok');
      msg('已打开直播间：'+url);
      return;
    }
    const w = window.screen.availWidth || 1920;
    const h = window.screen.availHeight || 1080;
    // 直接使用命名窗口 window.open 导航，避免跨域 old.location.href 抛 SecurityError 静默不跳转
    const win = window.open(url, 'jiuyu_room_' + p, `left=0,top=0,width=${w},height=${h},menubar=no,toolbar=no,location=yes,status=no,resizable=yes,scrollbars=yes`);
    if(!win){quickState(p,'浏览器拦截了弹窗：请允许本页弹窗后再点一次“打开直播间”','err');quickSteps(p,true,'弹窗被拦截：请点地址栏右侧允许弹出窗口，再点“① 打开直播间”。');return;}
    try{win.opener=null;}catch(_){}
    roomWins[p]=win;roomWinUrl[p]=url;
    try{win.focus();}catch(e){}
    quickState(p,'直播间窗口已打开 → 点播放器“网页全屏”，再点“② 采集上台”','warn');
  }
  function quickCapture(p){
    // 采集页由导播身份代选手发送画面；播出端同时自动切到“选手投屏”来源；窗口扩大到 1160×760 让预览与框选清晰
    document.getElementById('source-kind-'+p).value='webrtc';host.querySelector('[data-save-source="'+p+'"]').click();enableSourceAudio();
    const u=new URL(link('stream.html',false));u.searchParams.set('side',String(p));u.searchParams.set('from','director');
    window.open(u.href,'jiuyu_stream_'+p,'width=1160,height=760');
    quickState(p,'高清采集页已打开 → 选择直播间标签页，再点“开始投屏”','warn');
  }
  function enableSourceAudio(){window.BroadcastSession.set({muteLiveAudio:false});}
  document.getElementById('quick-audio').onchange=e=>window.BroadcastSession.set({muteLiveAudio:!e.target.checked});
  for(const p of [1,2]){
    const qSel=document.getElementById('stu-live-quality-'+p);
    if(qSel)qSel.onchange=()=>{
      window.BroadcastSession.set({['liveQuality'+p]:qSel.value});
      msg((p===1?'A':'B')+' 方清晰度已切换为：'+qSel.options[qSel.selectedIndex].text);
    };
    const mBtn=document.getElementById('stu-live-mute-'+p);
    if(mBtn)mBtn.onclick=()=>{
      const s=window.BroadcastSession.get();
      const wasMuted=s['liveMuted'+p]===true||s.muteLiveAudio===true;
      if(wasMuted){
        const nextVol=(Number.isFinite(s['liveVol'+p])&&s['liveVol'+p]>0.02)?s['liveVol'+p]:0.8;
        window.BroadcastSession.set({muteLiveAudio:false,['liveMuted'+p]:false,['liveVol'+p]:nextVol});
        msg((p===1?'A':'B')+' 方直播声音已开启');
      }else{
        window.BroadcastSession.set({['liveMuted'+p]:true});
        msg((p===1?'A':'B')+' 方直播已静音');
      }
    };
    const vIn=document.getElementById('stu-live-vol-'+p);
    if(vIn){
      let volTimer=null;
      const commitVol=()=>{
        if(volTimer!==null){clearTimeout(volTimer);volTimer=null;}
        const pct=Math.max(0,Math.min(100,Number(vIn.value)||0));
        window.BroadcastSession.set({...(pct>0?{muteLiveAudio:false}:{}),['liveVol'+p]:pct/100,['liveMuted'+p]:pct===0});
      };
      vIn.oninput=()=>{
        const pct=Math.max(0,Math.min(100,Number(vIn.value)||0));
        const pctEl=document.getElementById('stu-live-pct-'+p);if(pctEl)pctEl.textContent=pct+'%';
        if(typeof setTimeout==='function'){
          if(volTimer!==null)clearTimeout(volTimer);
          volTimer=setTimeout(commitVol,120);
        }else commitVol();
      };
      vIn.onchange=commitVol;
    }
    const rBtn=host.querySelector('[data-av-reload="'+p+'"]');
    if(rBtn)rBtn.onclick=()=>{
      const s=window.BroadcastSession.get(),src=s['source'+p];
      if(!src||src.kind==='webrtc'){msg((p===1?'A':'B')+' 方尚未保存直播间链接');return;}
      window.BroadcastSession.set({['source'+p]:{...src,revision:Date.now()}});
      msg('已向播出端发送 '+(p===1?'A':'B')+' 方直播流刷新指令');
    };
  }
  const autoOpenCb=document.getElementById('quick-auto-open');
  if(autoOpenCb){
    try{autoOpenCb.checked=localStorage.getItem('jiuyu_auto_open_room')==='1';}catch(_){autoOpenCb.checked=false;}
    autoOpenCb.onchange=()=>{try{localStorage.setItem('jiuyu_auto_open_room',autoOpenCb.checked?'1':'0');}catch(_){}};
  }
  host.querySelectorAll('[data-quick-go]').forEach(b=>b.onclick=()=>quickGo(Number(b.dataset.quickGo)));
  host.querySelectorAll('[data-quick-room]').forEach(b=>b.onclick=()=>quickRoom(Number(b.dataset.quickRoom)));
  host.querySelectorAll('[data-quick-capture]').forEach(b=>b.onclick=()=>quickCapture(Number(b.dataset.quickCapture)));
  for(const p of [1,2]){
    const input=document.getElementById('quick-url-'+p);
    input.addEventListener('keydown',e=>{if(e.key==='Enter')quickGo(p);});
  }
  for(const p of [1,2]){
    const input = document.getElementById('avatar-path-'+p);
    input.oninput=()=>{avatarDirty[p]=true;delete avatarPending[p];};
    const saveAvatar=(src,successMessage)=>{
      avatarDirty[p]=true;avatarPending[p]=src;
      if(window.BroadcastSession.set({['p'+p+'avatar']:src})===false)return failed((p===1?'A':'B')+' 方头像');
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
        url=URL.createObjectURL(file);
        const value=await encodeImage(url,'players');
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
      const src = await encodeImage(item.src,'players');
      if(window.BroadcastSession.set({['p'+player+'avatar']: src}) === false){
        return failed((player===1?'A':'B')+' 方头像');
      }
      msg('已将素材「'+item.name+'」设为 '+(player===1?'A':'B')+' 方选手头像。');
    }catch(err){
      msg('应用素材「'+item.name+'」失败：'+(err?.message||err));
    }
  }
  function renderAvatarLibrary(){
    const grid = document.getElementById('stu-avatar-lib-grid');
    if(!grid || typeof grid.appendChild !== 'function' || typeof document.createElement !== 'function') return;
    const localItems = readLocalAvatarLib().map((x, idx) => ({...x, source: 'local', localIdx: idx}));
    const diskItems = folderAvatars.map(x => ({name: x.name, src: x.url, source: 'folder'}));
    const merged = [...diskItems, ...localItems];
    grid.replaceChildren?.();
    if(!merged.length){
      const empty = document.createElement('div');
      empty.className = 'stu-avatar-lib-empty';
      empty.textContent = '暂无素材：点击上方「批量导入素材」或把图片放进同目录 选手头像/ 后点「刷新文件夹」';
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
      const folderLabel = (data && typeof data.folder === 'string' && data.folder) ? data.folder : 'images/players';
      folderAvatars = Array.isArray(data?.items) ? data.items : [];
      renderAvatarLibrary();
      if(typeof renderPromoManualEditor==='function'&&!promoManualDirty)renderPromoManualEditor();
      if(typeof renderScheduleVisual==='function'&&!schedDirty.today&&!schedDirty.future&&!(schedListEl?.contains?.(document.activeElement)))renderScheduleVisual();
      if(!quiet) msg(folderAvatars.length ? ('已扫描 ' + folderLabel + '/：加载 ' + folderAvatars.length + ' 张选手头像素材。') : (folderLabel + '/ 文件夹中暂无图片，可放入 PNG/JPG/WebP 或点「批量导入素材」。'));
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
        if(typeof renderPromoManualEditor==='function'&&!promoManualDirty)renderPromoManualEditor();
      if(typeof renderScheduleVisual==='function'&&!schedDirty.today&&!schedDirty.future&&!(schedListEl?.contains?.(document.activeElement)))renderScheduleVisual();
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
    let statusText = '';
    if(fresh && hb.owned && hb.connected && !hb.frozen){
      bar.dataset.tone = 'ok';
      statusText = 'BP 主导播在线';
    }else if(fresh && hb.frozen){
      bar.dataset.tone = 'err';
      statusText = 'BP 冲突已暂停，请到 BP 控台与裁判核对。';
    }else if(fresh && !hb.owned){
      bar.dataset.tone = 'warn';
      statusText = 'BP 控台为只读，请接管主导播。';
    }else{
      bar.dataset.tone = 'err';
      statusText = '未检测到 BP 主导播，选手暂时无法锁定角色。';
    }
    if(bar.dataset.message===statusText)return;
    bar.dataset.message=statusText;
    if(typeof document.createElement === 'function' && typeof bar.replaceChildren === 'function'){
      const span = document.createElement('span');
      span.textContent = statusText;
      const a = document.createElement('a');
      a.className = 'stu-bp-bar-link';
      a.href = link('control.html');
      a.target = 'jiuyu-bp';
      a.textContent = (fresh && hb.owned && hb.connected && !hb.frozen) ? '切到 BP 控台 ↗' : '打开 BP 控台 ↗';
      bar.replaceChildren(span, a);
    }else{
      bar.textContent = statusText;
    }
  }
  // 比分预测编辑器（文本/数字输入 350ms 防抖，避免每打一个字就发 200KB 全量包阻塞切场；勾选项/失焦/切场立刻提交）
  const predictEditor=document.getElementById('predict-editor');
  const predictState={dirty:false};
  let predictDebounceTimer=null;
  const predictPendingRows=new Map();
  function predictBuild(list){
    predictEditor.innerHTML=list.map((it,i)=>`<div class="predict-row" data-i="${i}"><label><input type="checkbox" data-f="enabled"${it.enabled?' checked':''}>显示</label><input data-f="name" type="text" maxlength="24" placeholder="名字"><input data-f="handle" type="text" maxlength="40" placeholder="抖音号"><input data-f="avatar" type="text" placeholder="头像路径或 https 地址"><input data-f="avatarfile" type="file" accept="image/png,image/jpeg,image/webp"><input data-f="score1" type="number" min="0" max="99"><b>:</b><input data-f="score2" type="number" min="0" max="99"></div>`).join('');
    (predictEditor.querySelectorAll?.('.predict-row')||[]).forEach((row,i)=>{
      row.querySelector('[data-f=name]').value=list[i].name;row.querySelector('[data-f=handle]').value=list[i].handle;
      row.querySelector('[data-f=avatar]').value=list[i].avatar.startsWith('data:')?'':list[i].avatar;
      row.querySelector('[data-f=score1]').value=list[i].score1;row.querySelector('[data-f=score2]').value=list[i].score2;
    });
  }
  function flushPredictDrafts(){
    if(predictDebounceTimer){clearTimeout(predictDebounceTimer);predictDebounceTimer=null;}
    if(!predictPendingRows.size)return true;
    const updates=new Map(predictPendingRows);
    predictPendingRows.clear();
    predictState.dirty=false;
    return window.BroadcastSession.set(s=>({predictions:s.predictions.map((x,k)=>updates.has(k)?{...x,...updates.get(k)}:x)}));
  }
  function predictCommit(row,patch,immediate=true){
    const i=Number(row.dataset.i);
    if(immediate){
      predictPendingRows.delete(i);
      if(!predictPendingRows.size&&predictDebounceTimer){clearTimeout(predictDebounceTimer);predictDebounceTimer=null;}
      predictState.dirty=predictPendingRows.size>0;
      return window.BroadcastSession.set(s=>({predictions:s.predictions.map((x,k)=>k===i?{...x,...patch}:x)}));
    }
    predictPendingRows.set(i,{...(predictPendingRows.get(i)||{}),...patch});
    predictState.dirty=true;
    if(predictDebounceTimer)clearTimeout(predictDebounceTimer);
    predictDebounceTimer=setTimeout(()=>flushPredictDrafts(),350);
    return true;
  }
  predictEditor.addEventListener('input',e=>{
    const f=e.target.dataset.f,row=e.target.closest('.predict-row');if(!f||!row||f==='avatarfile')return;
    if(f==='enabled')return predictCommit(row,{enabled:e.target.checked},true);
    if(f==='score1'||f==='score2'){const n=Math.max(0,Math.min(99,Math.trunc(Number(e.target.value)||0)));return predictCommit(row,{[f]:n},false);}
    if(f==='avatar'){const v=window.BroadcastModel.safeAvatar(e.target.value);if(e.target.value.trim()===''||v)predictCommit(row,{avatar:v},false);return;}
    predictCommit(row,{[f]:e.target.value},false);
  });
  predictEditor.addEventListener('focusout',()=>flushPredictDrafts());
  predictEditor.addEventListener('change',async e=>{
    if(e.target.dataset.f==='enabled'){predictCommit(e.target.closest('.predict-row'),{enabled:e.target.checked},true);return;}
    if(e.target.dataset.f!=='avatarfile'){flushPredictDrafts();return;}
    const file=e.target.files[0],row=e.target.closest('.predict-row');if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12 MB 内的 JPG、PNG 或 WebP 图片。');return;}
    let url='';try{
      url=URL.createObjectURL(file);
      const value=await encodeImage(url,'predictions');
      if(predictCommit(row,{avatar:value},true)===false)return failed('嘉宾头像');
      msg('嘉宾头像已保存。');
    }catch(err){msg('无法加载头像：'+err.message);}finally{if(url)URL.revokeObjectURL(url);e.target.value='';}
  });
  const cutout=document.getElementById('warmup-cutout');if(cutout)cutout.onchange=()=>window.BroadcastSession.set({warmupCutout:cutout.checked});
  {
    const showVolEl=document.getElementById('show-volume');
    let showVolTimer=null;
    const commitShowVol=()=>{
      if(showVolTimer!==null){clearTimeout(showVolTimer);showVolTimer=null;}
      window.BroadcastSession.set({volume:Number(showVolEl.value)});
    };
    showVolEl.oninput=()=>{
      if(typeof setTimeout==='function'){
        if(showVolTimer!==null)clearTimeout(showVolTimer);
        showVolTimer=setTimeout(commitShowVol,120);
      }else commitShowVol();
    };
    showVolEl.onchange=commitShowVol;
  }
  document.getElementById('enable-audio').onclick=async()=>{
    try{await window.JiuyuSFX.unlock();window.dispatchEvent(new Event('jiuyu-audio-unlock'));msg('本页面音效已启用；纯净播出页也需单独启用。');}catch(e){msg('音效未能启用，请检查浏览器设置。');}
  };
  document.getElementById('try-pick').onclick=()=>window.JiuyuSFX.play('pick');
  document.getElementById('try-ban').onclick=()=>window.JiuyuSFX.play('ban');

  let lastFlowScene='ready';
  const flowScenes=new Set(['prematch','bp','versus','warmup','predict','ready']);
  (host.querySelectorAll?.('[data-float-scene]')||[]).forEach(b=>b.onclick=()=>{
    const sc=b.dataset.floatScene;
    flushPredictDrafts();
    if(sc==='follow'){
      window.BroadcastSession.set({scene:flowScenes.has(lastFlowScene)?lastFlowScene:'ready'},{force:true});
      msg('已切回跟随比赛流程画面');
      return;
    }
    window.BroadcastSession.set({scene:sc},{force:true});
    if(sc==='schedule_today'||sc==='schedule_future'){
      const fold=document.getElementById('stu-schedule-fold');
      if(fold){fold.open=true;fold.scrollIntoView?.({behavior:'smooth',block:'nearest'});}
      if(typeof switchSchedTab==='function')switchSchedTab(sc==='schedule_future'?'future':'today');
    }
  });

  const platDirty={};
  function markDraft(p,k,on){
    platDirty[p+':'+k]=on;
    const input=document.getElementById('plat-url-'+p+'-'+k);
    const button=document.getElementById('plat-clear-'+p+'-'+k);
    if(input)input.dataset.draft=String(on);
    if(button){
      button.textContent=on?'↶':'×';
      button.title=on?'撤销编辑，恢复已保存的链接（Esc）':'清除该平台的链接';
      button.setAttribute('aria-label',(on?'撤销编辑，恢复':'清除')+(p===1?'A':'B')+' 方'+platLabels[k]+'链接');
    }
  }
  function undoLink(p,k){
    if(!platDirty[p+':'+k])return false;
    // The other director tab may have updated this link since editing began.
    const current=window.BroadcastSession.get()['platformUrls'+p]?.[k]||'';
    document.getElementById('plat-url-'+p+'-'+k).value=current;
    markDraft(p,k,false);linkError(p,k,'');
    return true;
  }
  const normPlatInput=(raw,platHint)=>normalizeRoomLink(raw,platHint);
  for(const p of [1,2])for(const k of ['douyin','kuaishou','bilibili']){
    const pi=document.getElementById('plat-url-'+p+'-'+k);
    if(pi){
      pi.addEventListener?.('input',()=>{
        const saved=window.BroadcastSession.get()['platformUrls'+p]?.[k]||'';
        markDraft(p,k,pi.value!==saved);
        linkError(p,k,'');
      });
      pi.addEventListener?.('keydown',e=>{
        if(e.isComposing)return;
        if(e.key==='Enter'){e.preventDefault();saveLink(p,k,false);}
        if(e.key==='Escape'&&undoLink(p,k)){e.preventDefault();e.stopPropagation?.();}
      });
    }
  }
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
        url=URL.createObjectURL(file);
        const value=await encodeImage(url,'casters');
        if(commitCasterPatch(i,{avatar:value,enabled:true})===false)return failed('解说头像');
        msg('解说 '+(i+1)+' 头像已保存。');
      }catch(err){msg('无法加载解说头像：'+err.message);}finally{if(url)URL.revokeObjectURL(url);cf.value='';}
    };
  }
  (host.querySelectorAll?.('[data-caster-pick]')||[]).forEach(b=>b.onclick=()=>document.getElementById('caster-file-'+b.dataset.casterPick)?.click?.());
  (host.querySelectorAll?.('[data-caster-clear]')||[]).forEach(b=>b.onclick=()=>{
    if(commitCasterPatch(Number(b.dataset.casterClear),{avatar:''})===false)return failed('解说头像');
    msg('已清除解说头像。');
  });

  const platLabels={douyin:'抖音',kuaishou:'快手',bilibili:'B站'};
  function linkError(p,plat,reason){
    const id=p+'-'+plat,input=document.getElementById('plat-url-'+id),note=document.getElementById('plat-feedback-'+id);
    input?.setAttribute('aria-invalid',String(!!reason));
    if(note){
      const draft=platDirty[p+':'+plat];
      note.hidden=!reason&&!draft;
      note.dataset.tone=reason?'error':'draft';
      note.textContent=reason||(draft?'尚未保存。回车保存，Esc 撤销。':'');
    }
    if(reason)input?.focus?.({preventScroll:false});
  }
  function saveLink(p,plat,switchSide){
    const key=p+':'+plat,input=document.getElementById('plat-url-'+p+'-'+plat);
    const val=normPlatInput(input.value,plat);
    if(!input.value.trim())return linkError(p,plat,'请先粘贴链接或房间号。要清除请点右侧 ×。');
    if(val.length>4000)return linkError(p,plat,'链接太长，请复制不带分享文案的直播间地址。原链接已保留。');
    const cls=classify(val);
    if(!val||cls==='bad'||cls==='unsupported')return linkError(p,plat,'无法识别直播间。请粘贴完整链接或纯数字房间号。');
    const cur=window.BroadcastSession.get(),source=cur['source'+p];
    const srcKind=cls==='bilibili'?'room':(cls==='media'?'media':'douyin');
    const config=window.BroadcastModel.sourceConfig({kind:srcKind,url:val,revision:Date.now()});
    if(!config.url)return linkError(p,plat,'此链接无效或过长，原画面已保留。');
    // One transaction keeps the selected side, URL and source consistent on 05.
    // 若链接与来源均未改变（例如仅点击矩阵按钮在已保存的 A/B 直播间之间切画面），只写入极小 activeSource/activePlatform 补丁，绝不重发整组链接或触发重连。
    const keepCapture=switchSide&&!isNativeDesktop&&source.kind==='webrtc'&&cur['roomUrl'+p]===val;
    const samePlatUrl=cur['platformUrls'+p]?.[plat]===val;
    const sameRoomUrl=cur['roomUrl'+p]===val;
    const sameSource=keepCapture||(source.url===val&&source.kind===config.kind);
    const patch={};
    if(!samePlatUrl)patch['platformUrls'+p]={...cur['platformUrls'+p],[plat]:val};
    if(!sameRoomUrl)patch['roomUrl'+p]=val;
    if(!sameSource)patch['source'+p]=config;
    if(switchSide&&cur.activeSource!==p)patch.activeSource=p;
    if((switchSide||cur.activeSource===p)&&cur.activePlatform!==key)patch.activePlatform=key;
    markDraft(p,plat,true);
    if(Object.keys(patch).length>0&&window.BroadcastSession.set(patch)===false){
      linkError(p,plat,'未保存，已保留输入。请查看上方同步状态。');
      return;
    }
    input.value=val;markDraft(p,plat,false);linkError(p,plat,'');quickUrl[p]=val;
    msg((switchSide?'已选择 ':'已保存 ')+(p===1?'A':'B')+' 方'+(keepCapture?'，保留原投屏。':'链接，请在 05 核对画面。'));
  }
  (host.querySelectorAll?.('[data-plat-save]')||[]).forEach(b=>b.onclick=()=>{
    const [side,plat]=b.dataset.platSave.split(':');saveLink(Number(side),plat,false);
  });
  (host.querySelectorAll?.('[data-plat-open]')||[]).forEach(b=>b.onclick=()=>{
    const [pStr,plat]=String(b.dataset.platOpen||'').split(':'),p=Number(pStr);
    const raw=document.getElementById('plat-url-'+p+'-'+plat)?.value||'';
    const cur=window.BroadcastSession.get();
    const url=normPlatInput(raw,plat)||(cur['platformUrls'+p]?.[plat]||'');
    if(!url){msg('请先在 '+(p===1?'A':'B')+'方 '+(platLabels[plat]||plat)+' 框里填好链接再打开');return;}
    quickRoom(p,url);
  });
  (host.querySelectorAll?.('[data-plat-clear]')||[]).forEach(b=>b.onclick=()=>{
    const [pStr,plat]=String(b.dataset.platClear||'').split(':'),p=Number(pStr);
    if(!undoLink(p,plat))clearLinkState(p,plat);
  });
  (host.querySelectorAll?.('[data-side-clear]')||[]).forEach(b=>b.onclick=()=>{
    clearLinkState(Number(b.dataset.sideClear),null);
  });
  (host.querySelectorAll?.('[data-plat-switch]')||[]).forEach(b=>b.onclick=()=>{
    const [side,plat]=b.dataset.platSwitch.split(':');saveLink(Number(side),plat,true);
  });
  (host.querySelectorAll?.('[data-quick-squad]')||[]).forEach(b=>b.onclick=()=>{
    const t=Number(b.dataset.quickSquad)||1,s=window.BroadcastSession.get(),p=s.activeSource===2?2:1;
    window.BroadcastSession.set({['squad'+p]:t});
    msg((p===1?'A':'B')+' 方当前队伍已设为第 '+t+' 队');
  });
  let cachedBpRaw=null,cachedBpObj={};
  function readBpStateObj(){
    try{
      const raw=localStorage.getItem((window.BP_STATE_KEY||'wuwa_bp_state'));
      if(!raw){cachedBpRaw=null;cachedBpObj={};return cachedBpObj;}
      if(raw===cachedBpRaw)return cachedBpObj;
      const parsed=JSON.parse(raw);
      cachedBpRaw=raw;cachedBpObj=parsed&&typeof parsed==='object'?parsed:{};
      return cachedBpObj;
    }catch(e){return {};}
  }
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
    if(window.BroadcastSession.set(patch)===false)return failed('队伍分数');
    msg('当前选手游戏内分数已应用。');
  };
  (host.querySelectorAll?.('[data-res-win]')||[]).forEach(b=>b.onclick=()=>window.BroadcastSession.set({resultWinner:Number(b.dataset.resWin)||0}));
  const parseLines=(text,cols)=>String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>l.split(/[|｜]/).map(x=>x.trim()).slice(0,cols));
  // ── 可视化「今日赛程 / 未来赛程」双 Tab 编辑器（含草稿保护，失焦绝不冲刷） ──
  let schedActiveTab='today';
  const schedDraft={today:[],future:[]};
  const schedDirty={today:false,future:false};
  const schedTextDirty={today:false,future:false};
  const schedListEl=document.getElementById('sched-visual-list');
  const stTextEl=document.getElementById('sched-today-text');
  const sfTextEl=document.getElementById('sched-future-text');
  if(stTextEl)stTextEl.addEventListener?.('input',()=>{schedTextDirty.today=true;});
  if(sfTextEl)sfTextEl.addEventListener?.('input',()=>{schedTextDirty.future=true;});
  function commitScheduleVisual(silent=false){
    const cleanList=list=>list.slice(0,8).map((m,i)=>({
      time:String(m.time||'').trim().slice(0,24),
      round:String(m.round||'').trim().slice(0,24)||('第 '+(i+1)+' 场'),
      p1:String(m.p1||'').trim().slice(0,24),
      p2:String(m.p2||'').trim().slice(0,24),
      caster:String(m.caster||'').trim().slice(0,40),
      bo:String(m.bo||'BO3').trim().slice(0,12)||'BO3',
      note:String(m.note||'').trim().slice(0,48),
      p1avatar:window.BroadcastModel.safeAvatar(m.p1avatar||''),
      p2avatar:window.BroadcastModel.safeAvatar(m.p2avatar||''),
    }));
    const payload={todayMatches:cleanList(schedDraft.today),futureMatches:cleanList(schedDraft.future)};
    if(window.BroadcastSession.set({scheduleData:payload})===false){
      msg('赛程保存失败（可能超出 200 KB 同步上限，请先压缩或清除部分头像），草稿已保留。');return false;
    }
    schedDirty.today=false;schedDirty.future=false;schedTextDirty.today=false;schedTextDirty.future=false;
    if(!silent)msg('已保存赛程（今日 '+payload.todayMatches.length+' 场 · 未来 '+payload.futureMatches.length+' 场）。');
    return true;
  }
  function switchSchedTab(tab){
    schedActiveTab=tab==='future'?'future':'today';
    const tBtn=document.getElementById('sched-tab-today'),fBtn=document.getElementById('sched-tab-future');
    if(tBtn)tBtn.classList.toggle('is-primary',schedActiveTab==='today');
    if(fBtn)fBtn.classList.toggle('is-primary',schedActiveTab==='future');
    const tip=document.getElementById('sched-editor-tip');
    if(tip)tip.innerHTML='当前正在编辑：<strong>'+(schedActiveTab==='future'?'未来赛程预告':'今日赛程')+'</strong>（最多 8 场；点选手名左侧圆框上传头像，或用右侧下拉选头像库，同名选手自动复用且不重复占同步额度）。';
    renderScheduleVisual();
  }
  function resolveSchedPreviewAvatar(name,explicit){
    if(explicit)return {src:explicit,reused:false};
    const t=String(name||'').trim();
    if(!t||t==='选手待定'||t==='TBD'||t==='待定')return {src:'',reused:false};
    const cur=window.BroadcastSession?.get?.();
    if(cur){
      const bp1=String(document.getElementById('plat-owner-1')?.textContent||'玩家一').trim();
      const bp2=String(document.getElementById('plat-owner-2')?.textContent||'玩家二').trim();
      if(t===bp1&&cur.p1avatar)return {src:cur.p1avatar,reused:true};
      if(t===bp2&&cur.p2avatar)return {src:cur.p2avatar,reused:true};
    }
    for(const m of [...schedDraft.today,...schedDraft.future]){
      if(!m)continue;
      if(String(m.p1||'').trim()===t&&m.p1avatar)return {src:m.p1avatar,reused:true};
      if(String(m.p2||'').trim()===t&&m.p2avatar)return {src:m.p2avatar,reused:true};
    }
    return {src:'',reused:false};
  }
  function buildSchedPlayerControl(m,side,pool){
    const nameKey=side===1?'p1':'p2',avKey=side===1?'p1avatar':'p2avatar';
    const cell=document.createElement('div');
    cell.className='sched-player-cell '+(side===1?'is-a':'is-b');
    const avWrap=document.createElement('button');
    avWrap.type='button';
    avWrap.className='promo-manual-av sched-av-btn';
    const refreshAv=()=>{
      const st=resolveSchedPreviewAvatar(m[nameKey],m[avKey]);
      avWrap.replaceChildren?.();
      avWrap.classList?.toggle?.('is-reused',st.reused);
      avWrap.title=st.reused?'已自动复用同名选手头像（点击上传可单独替换）':(st.src?'点击更换该选手头像':'点击上传该选手头像（PNG/JPG/WebP）');
      if(st.src){
        const img=document.createElement('img');img.src=st.src;img.alt=m[nameKey]||'';
        img.onerror=()=>{img.remove?.();const sp=document.createElement('span');sp.textContent=Array.from(m[nameKey]||(side===1?'A':'B')).slice(0,1).join('');avWrap.appendChild(sp);};
        avWrap.appendChild(img);
      }else{
        const sp=document.createElement('span');sp.textContent=Array.from(m[nameKey]||(side===1?'A':'B')).slice(0,1).join('');
        avWrap.appendChild(sp);
      }
    };
    refreshAv();
    const fileIn=document.createElement('input');
    fileIn.type='file';fileIn.accept='image/png,image/jpeg,image/webp';fileIn.hidden=true;
    avWrap.onclick=()=>fileIn.click?.();
    fileIn.onchange=async()=>{
      const file=fileIn.files?.[0];if(!file)return;
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){msg('请选择 12MB 内的 PNG/JPG/WebP 头像。');fileIn.value='';return;}
      let url='',prev=m[avKey]||'';
      try{
        url=URL.createObjectURL(file);
        const encoded=await encodeImage(url,'schedule');
        m[avKey]=encoded;
        schedDirty[schedActiveTab]=true;
        if(!commitScheduleVisual(false)){m[avKey]=prev;}
        renderScheduleVisual();
      }catch(err){msg('头像加载失败：'+(err?.message||err));}
      finally{if(url)URL.revokeObjectURL(url);fileIn.value='';}
    };
    const nmIn=document.createElement('input');
    nmIn.type='text';nmIn.dataset.sf=nameKey;nmIn.maxLength=24;nmIn.value=m[nameKey]||'';
    nmIn.placeholder=(side===1?'A方选手':'B方选手');
    nmIn.oninput=()=>{m[nameKey]=nmIn.value;schedDirty[schedActiveTab]=true;refreshAv();};
    nmIn.onchange=nmIn.oninput;
    const selAv=document.createElement('select');
    selAv.className='promo-av-pick sched-av-pick';
    selAv.title='从头像库选择或清除';
    const defOpt=document.createElement('option');defOpt.value='';defOpt.textContent=m[avKey]?'换头像':'头像库';
    selAv.appendChild(defOpt);
    if(m[avKey]){
      const clrOpt=document.createElement('option');clrOpt.value='__clear__';clrOpt.textContent='清除头像';
      selAv.appendChild(clrOpt);
    }
    pool.forEach((pItem,pi)=>{
      const opt=document.createElement('option');opt.value=String(pi);opt.textContent=pItem.name;
      selAv.appendChild(opt);
    });
    selAv.onchange=async()=>{
      const val=selAv.value;selAv.value='';
      if(!val)return;
      if(val==='__clear__'){
        const prev=m[avKey]||'';
        m[avKey]='';schedDirty[schedActiveTab]=true;
        if(!commitScheduleVisual(true)){m[avKey]=prev;}
        renderScheduleVisual();return;
      }
      const picked=pool[Number(val)];if(!picked)return;
      const prev=m[avKey]||'',prevName=m[nameKey]||'';
      try{
        const encoded=await encodeImage(picked.src,'schedule');
        m[avKey]=encoded;
        if(!String(m[nameKey]||'').trim())m[nameKey]=picked.name.slice(0,24);
        schedDirty[schedActiveTab]=true;
        if(!commitScheduleVisual(false)){m[avKey]=prev;m[nameKey]=prevName;}
        renderScheduleVisual();
      }catch(err){msg('读取头像库图片失败：'+(err?.message||err));}
    };
    cell.append(avWrap,fileIn,nmIn,selAv);
    return cell;
  }
  function renderScheduleVisual(){
    const cToday=document.getElementById('sched-tab-count-today'),cFut=document.getElementById('sched-tab-count-future');
    if(cToday)cToday.textContent=String(schedDraft.today.length);
    if(cFut)cFut.textContent=String(schedDraft.future.length);
    if(!schedListEl)return;
    const list=schedDraft[schedActiveTab];
    const addBtn=document.getElementById('sched-add-row-btn');
    if(addBtn)addBtn.disabled=list.length>=8;
    if(!list.length){
      schedListEl.innerHTML='<div class="promo-manual-empty">当前暂无场次 · 点上方「+ 添加一场」开始填写'+(schedActiveTab==='future'?'未来赛程':'今日赛程')+'。</div>';
      return;
    }
    const escAttr=v=>String(v||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
    const timePh=schedActiveTab==='future'?'日期时间（如 12月25日 20:00）':'时间（如 19:00）';
    if(typeof document.createElement==='function'&&typeof schedListEl.appendChild==='function'){
      const pool=getAvatarPoolForPromo();
      schedListEl.replaceChildren?.();
      list.forEach((m,i)=>{
        const row=document.createElement('div');row.className='sched-manual-row has-avatars';row.dataset.si=String(i);
        const meta=document.createElement('div');meta.className='sched-row-meta';
        const idxEl=document.createElement('span');idxEl.className='sched-row-idx';idxEl.textContent='#'+String(i+1).padStart(2,'0');
        const mkIn=(key,max,ph)=>{
          const inp=document.createElement('input');inp.type='text';inp.dataset.sf=key;inp.maxLength=max;inp.value=m[key]||'';inp.placeholder=ph;
          const h=()=>{schedDirty[schedActiveTab]=true;m[key]=inp.value;};
          inp.oninput=h;inp.onchange=h;return inp;
        };
        const boSel=document.createElement('select');boSel.dataset.sf='bo';
        ['BO1','BO3','BO5','BO7'].forEach(b=>{const opt=document.createElement('option');opt.value=b;opt.textContent=b;if((m.bo||'BO3')===b)opt.selected=true;boSel.appendChild(opt);});
        boSel.onchange=()=>{schedDirty[schedActiveTab]=true;m.bo=boSel.value;};
        const ops=document.createElement('div');ops.className='sched-row-ops';
        const mkOp=(lbl,ti,dis,fn)=>{const btn=document.createElement('button');btn.type='button';btn.className='stu-mini-btn';btn.textContent=lbl;btn.title=ti;btn.disabled=dis;btn.onclick=fn;return btn;};
        ops.append(
          mkOp('↑','上移',i===0,()=>{[list[i-1],list[i]]=[list[i],list[i-1]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}),
          mkOp('↓','下移',i===list.length-1,()=>{[list[i],list[i+1]]=[list[i+1],list[i]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}),
          mkOp('×','删除本场',false,()=>{list.splice(i,1);schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);})
        );
        meta.append(idxEl,mkIn('time',24,timePh),mkIn('round',24,'轮次（如 16强第1场）'),boSel,mkIn('caster',40,'解说阵容'),mkIn('note',48,'备注（选填）'),ops);
        const players=document.createElement('div');players.className='sched-row-players';
        const vs=document.createElement('b');vs.className='sched-row-vs';vs.textContent='VS';
        players.append(buildSchedPlayerControl(m,1,pool),vs,buildSchedPlayerControl(m,2,pool));
        row.append(meta,players);
        schedListEl.appendChild(row);
      });
      return;
    }
    schedListEl.innerHTML=list.map((m,i)=>`<div class="sched-manual-row" data-si="${i}">
      <span class="sched-row-idx">#${String(i+1).padStart(2,'0')}</span>
      <input type="text" data-sf="time" maxlength="24" value="${escAttr(m.time)}" placeholder="${timePh}">
      <input type="text" data-sf="round" maxlength="24" value="${escAttr(m.round)}" placeholder="轮次（如 16强第1场）">
      <input type="text" data-sf="p1" maxlength="24" value="${escAttr(m.p1)}" placeholder="A方选手">
      <b class="sched-row-vs">VS</b>
      <input type="text" data-sf="p2" maxlength="24" value="${escAttr(m.p2)}" placeholder="B方选手">
      <select data-sf="bo">${['BO1','BO3','BO5','BO7'].map(b=>`<option value="${b}"${(m.bo||'BO3')===b?' selected':''}>${b}</option>`).join('')}</select>
      <input type="text" data-sf="caster" maxlength="40" value="${escAttr(m.caster)}" placeholder="解说阵容">
      <input type="text" data-sf="note" maxlength="48" value="${escAttr(m.note)}" placeholder="备注（选填）">
      <div class="sched-row-ops">
        <button type="button" class="stu-mini-btn" data-sched-up="${i}" ${i===0?'disabled':''} title="上移">↑</button>
        <button type="button" class="stu-mini-btn" data-sched-dn="${i}" ${i===list.length-1?'disabled':''} title="下移">↓</button>
        <button type="button" class="stu-mini-btn" data-sched-del="${i}" title="删除本场">×</button>
      </div>
    </div>`).join('');
    (schedListEl.querySelectorAll?.('.sched-manual-row')||[]).forEach(row=>{
      const idx=Number(row.dataset.si);
      (row.querySelectorAll?.('[data-sf]')||[]).forEach(el=>{
        const handler=()=>{
          schedDirty[schedActiveTab]=true;
          if(schedDraft[schedActiveTab][idx])schedDraft[schedActiveTab][idx][el.dataset.sf]=el.value;
        };
        el.oninput=handler;el.onchange=handler;
      });
    });
    (schedListEl.querySelectorAll?.('[data-sched-up]')||[]).forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.schedUp),arr=schedDraft[schedActiveTab];
      if(i>0){[arr[i-1],arr[i]]=[arr[i],arr[i-1]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}
    });
    (schedListEl.querySelectorAll?.('[data-sched-dn]')||[]).forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.schedDn),arr=schedDraft[schedActiveTab];
      if(i<arr.length-1){[arr[i],arr[i+1]]=[arr[i+1],arr[i]];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);}
    });
    (schedListEl.querySelectorAll?.('[data-sched-del]')||[]).forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.schedDel);
      schedDraft[schedActiveTab].splice(i,1);schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(true);
    });
  }
  (host.querySelectorAll?.('[data-sched-tab]')||[]).forEach(b=>b.onclick=()=>switchSchedTab(b.dataset.schedTab));
  const schedAddBtn=document.getElementById('sched-add-row-btn');
  if(schedAddBtn)schedAddBtn.onclick=()=>{
    const arr=schedDraft[schedActiveTab];
    if(arr.length>=8){msg('单页赛程最多支持 8 场。');return;}
    arr.push({time:schedActiveTab==='future'?'日期时间':'19:00',round:'第 '+(arr.length+1)+' 场',p1:'',p2:'',caster:'待定',bo:'BO3',note:'',p1avatar:'',p2avatar:''});
    schedDirty[schedActiveTab]=true;renderScheduleVisual();
  };
  const schedClearBtn=document.getElementById('sched-clear-tab-btn');
  if(schedClearBtn)schedClearBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定清空当前页（'+(schedActiveTab==='future'?'未来赛程':'今日赛程')+'）全部场次？'))return;
    schedDraft[schedActiveTab]=[];schedDirty[schedActiveTab]=true;renderScheduleVisual();commitScheduleVisual(false);
  };
  const schedSaveVisualBtn=document.getElementById('sched-save-visual-btn');
  if(schedSaveVisualBtn)schedSaveVisualBtn.onclick=()=>commitScheduleVisual(false);
  const schedSaveBtn=document.getElementById('sched-save-btn');
  if(schedSaveBtn)schedSaveBtn.onclick=()=>{
    const carryAvMap=new Map();
    const keepAv=(nm,av)=>{const t=String(nm||'').trim();if(t&&av&&!carryAvMap.has(t))carryAvMap.set(t,av);};
    [...schedDraft.today,...schedDraft.future].forEach(m=>{if(m){keepAv(m.p1,m.p1avatar);keepAv(m.p2,m.p2avatar);}});
    const mapTextRows=(raw,prev)=>{
      const seen=new Set();
      return parseLines(raw,7).map(([time,round,p1,p2,caster,bo,note],idx)=>{
        const p1n=p1||'',p2n=p2||'';
        const getAv=(nm,oldAv)=>{
          const t=String(nm||'').trim();if(!t)return '';
          if(seen.has(t))return '';
          const av=oldAv||carryAvMap.get(t)||'';
          if(av)seen.add(t);
          return av;
        };
        const old=prev[idx]||{};
        return {time:time||'',round:round||'',p1:p1n,p2:p2n,caster:caster||'',bo:bo||'BO3',note:note||'',
          p1avatar:getAv(p1n,old.p1===p1n?old.p1avatar:''),
          p2avatar:getAv(p2n,old.p2===p2n?old.p2avatar:'')};
      });
    };
    const todayMatches=mapTextRows(document.getElementById('sched-today-text')?.value,schedDraft.today);
    const futureMatches=mapTextRows(document.getElementById('sched-future-text')?.value,schedDraft.future);
    schedDraft.today=todayMatches;schedDraft.future=futureMatches;
    commitScheduleVisual(false);renderScheduleVisual();
  };
  // 手动晋级选手可视化管理（逐行增删、排序、手动编辑与选头像）
  let promoManualSlots = [];
  let promoManualDirty = false;
  function getAvatarPoolForPromo(){
    const localItems = readLocalAvatarLib().map(x => ({name: x.name, src: x.src}));
    const diskItems = folderAvatars.map(x => ({name: x.name, src: x.url}));
    return [...diskItems, ...localItems];
  }
  function commitPromoManual(silent=false){
    const stageTitle = document.getElementById('promo-title-in')?.value || '选手晋级榜';
    const slots = promoManualSlots.map(x => ({
      group: String(x.group || '').trim().slice(0, 24),
      player: String(x.player || '').trim().slice(0, 32),
      scoreText: String(x.scoreText || '').trim().slice(0, 32),
      status: String(x.status || '已晋级').trim().slice(0, 16) || '已晋级',
      avatar: window.BroadcastModel.safeAvatar(x.avatar || ''),
    })).filter(x => x.player || x.group);
    if(slots.length>8){msg('晋级榜最多展示 8 位，请先移除多余的条目。');return false;}
    promoManualDirty = true;
    if(window.BroadcastSession.set({promotionData: {stageTitle, slots}})===false)return failed('晋级榜');
    promoManualDirty = false;
    if(!silent) msg('已保存 ' + slots.length + ' 位晋级选手。');
    return true;
  }
  function renderPromoManualEditor(){
    const listEl = document.getElementById('promo-manual-list');
    if(!listEl || typeof listEl.appendChild !== 'function' || typeof document.createElement !== 'function') return;
    const add=document.getElementById('promo-add-row-btn');
    if(add){add.disabled=promoManualSlots.length>=8;add.textContent=add.disabled?'已满 8 位':'+ 添加晋级选手';}
    const pool = getAvatarPoolForPromo();
    listEl.replaceChildren?.();
    if(!promoManualSlots.length){
      const empty = document.createElement('div');
      empty.className = 'stu-avatar-lib-empty';
      empty.textContent = '暂无晋级选手：点击上方「+ 添加晋级选手」手动录入';
      listEl.appendChild(empty);
      return;
    }
    promoManualSlots.forEach((slot, idx) => {
      const row = document.createElement('div');
      row.className = 'promo-manual-row';

      const avWrap = document.createElement('div');
      avWrap.className = 'promo-manual-av';
      avWrap.title = '点击上传该选手头像';
      if(slot.avatar){
        const img = document.createElement('img'); img.src = slot.avatar; img.alt = slot.player || '';
        avWrap.appendChild(img);
      }else{
        const sp = document.createElement('span'); sp.textContent = Array.from(slot.player || String(idx + 1)).slice(0, 1).join('');
        avWrap.appendChild(sp);
      }
      const fileIn = document.createElement('input');
      fileIn.type = 'file'; fileIn.accept = 'image/png,image/jpeg,image/webp'; fileIn.hidden = true;
      avWrap.onclick = () => fileIn.click?.();
      fileIn.onchange = async () => {
        const file = fileIn.files?.[0]; if(!file) return;
        if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12*1024*1024){ msg('请选择 12MB 内的 PNG/JPG/WebP 头像。'); return; }
        let url = '';
        try{
          url = URL.createObjectURL(file);
          slot.avatar = await encodeImage(url,'promotion');
          promoManualDirty = true;
          renderPromoManualEditor();
          commitPromoManual(false);
        }catch(err){ msg('头像加载失败：' + err.message); }
        finally{ if(url) URL.revokeObjectURL(url); fileIn.value = ''; }
      };

      const inGroup = document.createElement('input');
      inGroup.type = 'text'; inGroup.placeholder = '组别(如 直邀/A组)'; inGroup.maxLength = 24; inGroup.value = slot.group || '';
      inGroup.oninput = () => { slot.group = inGroup.value; promoManualDirty = true; };

      const inPlayer = document.createElement('input');
      inPlayer.type = 'text'; inPlayer.placeholder = '选手名'; inPlayer.maxLength = 32; inPlayer.value = slot.player || '';
      inPlayer.oninput = () => { slot.player = inPlayer.value; promoManualDirty = true; };

      const inScore = document.createElement('input');
      inScore.type = 'text'; inScore.placeholder = '成绩/备注(如 3胜0负)'; inScore.maxLength = 32; inScore.value = slot.scoreText || '';
      inScore.oninput = () => { slot.scoreText = inScore.value; promoManualDirty = true; };

      const selStatus = document.createElement('select');
      ['已晋级','直邀','待定','淘汰'].forEach(st => {
        const opt = document.createElement('option'); opt.value = st; opt.textContent = st;
        if((slot.status || '已晋级') === st) opt.selected = true;
        selStatus.appendChild(opt);
      });
      selStatus.onchange = () => { slot.status = selStatus.value; promoManualDirty = true; };

      const selAv = document.createElement('select');
      selAv.className = 'promo-av-pick';
      const defOpt = document.createElement('option'); defOpt.value = ''; defOpt.textContent = slot.avatar ? '更换头像…' : '选头像库…';
      selAv.appendChild(defOpt);
      if(slot.avatar){
        const clrOpt = document.createElement('option'); clrOpt.value = '__clear__'; clrOpt.textContent = '清除头像';
        selAv.appendChild(clrOpt);
      }
      pool.forEach((pItem, pi) => {
        const opt = document.createElement('option'); opt.value = String(pi); opt.textContent = pItem.name;
        selAv.appendChild(opt);
      });
      selAv.onchange = async () => {
        const val = selAv.value; selAv.value = '';
        if(!val) return;
        if(val === '__clear__'){ slot.avatar = ''; promoManualDirty = true; renderPromoManualEditor(); commitPromoManual(true); return; }
        const picked = pool[Number(val)]; if(!picked) return;
        try{
          slot.avatar = await encodeImage(picked.src,'promotion');
          if(!slot.player) slot.player = picked.name;
          promoManualDirty = true; renderPromoManualEditor(); commitPromoManual(false);
        }catch(err){ msg('读取头像库图片失败：' + err.message); }
      };

      const tools = document.createElement('div');
      tools.className = 'promo-manual-tools';
      const upBtn = document.createElement('button'); upBtn.type = 'button'; upBtn.className = 'stu-mini-btn'; upBtn.textContent = '↑'; upBtn.disabled = idx === 0;
      upBtn.onclick = () => { if(idx > 0){ [promoManualSlots[idx-1], promoManualSlots[idx]] = [promoManualSlots[idx], promoManualSlots[idx-1]]; promoManualDirty = true; renderPromoManualEditor(); } };
      const dnBtn = document.createElement('button'); dnBtn.type = 'button'; dnBtn.className = 'stu-mini-btn'; dnBtn.textContent = '↓'; dnBtn.disabled = idx === promoManualSlots.length - 1;
      dnBtn.onclick = () => { if(idx < promoManualSlots.length - 1){ [promoManualSlots[idx+1], promoManualSlots[idx]] = [promoManualSlots[idx], promoManualSlots[idx+1]]; promoManualDirty = true; renderPromoManualEditor(); } };
      const rmBtn = document.createElement('button'); rmBtn.type = 'button'; rmBtn.className = 'stu-mini-btn'; rmBtn.textContent = '×'; rmBtn.title = '删除此行';
      rmBtn.onclick = () => { promoManualSlots.splice(idx, 1); promoManualDirty = true; renderPromoManualEditor(); };
      tools.append(upBtn, dnBtn, rmBtn);

      row.append(avWrap, fileIn, inGroup, inPlayer, inScore, selStatus, selAv, tools);
      listEl.appendChild(row);
    });
  }
  const promoAddBtn = document.getElementById('promo-add-row-btn');
  if(promoAddBtn) promoAddBtn.onclick = () => {
    if(promoManualSlots.length>=8){msg('晋级榜最多 8 位，删除一行后可以继续添加。');return;}
    promoManualSlots.push({group: '', player: '', scoreText: '', status: '已晋级', avatar: ''});
    promoManualDirty = true;
    renderPromoManualEditor();
  };
  const promoClearBtn = document.getElementById('promo-clear-all-btn');
  if(promoClearBtn) promoClearBtn.onclick = () => {
    if(typeof confirm === 'function' && !confirm('确定清空全部晋级选手名单？')) return;
    promoManualSlots = [];
    commitPromoManual(false);
    renderPromoManualEditor();
  };
  const promoSaveManualBtn = document.getElementById('promo-save-manual-btn');
  if(promoSaveManualBtn) promoSaveManualBtn.onclick = () => commitPromoManual(false);

  const promoSaveBtn=document.getElementById('promo-save-btn');
  if(promoSaveBtn)promoSaveBtn.onclick=()=>{
    const stageTitle=document.getElementById('promo-title-in')?.value||'选手晋级榜';
    const prevSlots=window.BroadcastSession.get().promotionData?.slots||[];
    const slots=parseLines(document.getElementById('promo-slots-text')?.value,4).map(([group,player,scoreText,status],idx)=>({group:group||'',player:player||'',scoreText:scoreText||'',status:status||'已晋级',avatar:prevSlots[idx]?.avatar||''}));
    if(slots.length>8){msg('晋级榜最多 8 位，本次未覆盖名单。');return;}
    if(window.BroadcastSession.set({promotionData:{stageTitle,slots}})===false)return failed('晋级名单');
    promoManualDirty=false;
    msg('选手晋级名单已保存。');
  };

  // 赛前候场大屏（P1 同款 + 16 强双败自动落位）控制
  function resetBracketProgress(b){
    b.qf=Array(8).fill('TBD');b.sf=Array(4).fill('TBD');b.final=Array(2).fill('TBD');
    b.ub2=Array(8).fill('TBD');b.ub3=Array(4).fill('TBD');b.ub4=Array(2).fill('TBD');
    b.lb1=Array(8).fill('TBD');b.lb2=Array(8).fill('TBD');b.lb3=Array(4).fill('TBD');
    b.lb4=Array(4).fill('TBD');b.lb5=Array(2).fill('TBD');b.lb6=Array(2).fill('TBD');
    b.gf=Array(2).fill('TBD');b.champion='待定冠军';
  }
  function updatePrematch(mutator){
    return window.BroadcastSession.set(cur=>{
      const pm=JSON.parse(JSON.stringify(cur.prematchData||{}));
      if(!pm.bracket)pm.bracket={};
      mutator(pm);
      return {prematchData:pm};
    });
  }
  function renderPrematchBracketEditor(pm){
    const box=document.getElementById('pm-bracket-editor');
    if(!box||typeof box.appendChild!=='function')return;
    if(box.contains?.(document.activeElement))return;
    const fmt=pm?.format==='single'?'single':'double';
    const bk=pm?.bracket||{};
    const r16=Array.isArray(bk.r16)?bk.r16:[];
    const champ=bk.champion||'待定冠军';
    const sig=JSON.stringify([fmt,bk]);
    if(box.dataset.sig===sig&&box.children?.length)return;
    box.dataset.sig=sig;
    if(typeof box.replaceChildren==='function')box.replaceChildren();else box.innerHTML='';
    const placeholderFor=key=>key==='r16'?'待定':key==='champion'?'待定冠军':'TBD';
    const isEmptyName=(val,key)=>{const t=String(val||'').trim();return !t||t==='TBD'||t==='待定'||(key==='champion'&&t==='待定冠军');};
    const saveSlot=(arrKey,idx,raw)=>{
      const fb=placeholderFor(arrKey);
      const val=String(raw||'').trim().slice(0,arrKey==='champion'?24:20)||fb;
      updatePrematch(p=>{
        if(arrKey==='champion')p.bracket.champion=val;
        else if(Array.isArray(p.bracket[arrKey]))p.bracket[arrKey][idx]=val;
      });
    };
    const addStage=(title,pairs,winners,onAdvance,tone,extraChamp)=>{
      const sec=document.createElement('div');sec.className='stu-pm-stage'+(tone?' is-'+tone:'');
      const h=document.createElement('strong');h.textContent=title;sec.appendChild(h);
      pairs.forEach(([slotA,slotB],i)=>{
        const row=document.createElement('div');row.className='stu-pm-pair';
        const mk=(slot,otherSlot)=>{
          const wrap=document.createElement('div');wrap.className='stu-pm-slot';
          const arrKey=slot.key,idx=slot.idx,curVal=String(slot.val||'').trim();
          const ph=placeholderFor(arrKey);
          const inp=document.createElement('input');
          inp.type='text';inp.maxLength=20;inp.placeholder=ph;
          inp.value=isEmptyName(curVal,arrKey)?'':curVal;
          inp.dataset.pmKey=arrKey;inp.dataset.pmIdx=String(idx);
          const winBtn=document.createElement('button');winBtn.type='button';winBtn.className='stu-mini-btn stu-pm-win-btn';
          winBtn.textContent='胜';
          const refreshWin=()=>{
            const live=inp.value.trim();
            const dis=isEmptyName(live,arrKey);
            winBtn.disabled=dis;
            winBtn.title=dis?'请先填写选手名':'将此选手标为本场胜者并自动晋级';
            if(!dis&&winners[i]===live)winBtn.classList?.add?.('is-primary');
            else winBtn.classList?.remove?.('is-primary');
          };
          refreshWin();
          inp.oninput=refreshWin;
          inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveSlot(arrKey,idx,inp.value);inp.blur?.();}};
          inp.onchange=()=>saveSlot(arrKey,idx,inp.value);
          winBtn.onclick=()=>{
            const w=inp.value.trim();
            if(isEmptyName(w,arrKey))return;
            const otherInp=row.querySelector?.(`[data-pm-key="${otherSlot.key}"][data-pm-idx="${otherSlot.idx}"]`);
            const l=otherInp?otherInp.value.trim():String(otherSlot.val||'').trim();
            onAdvance(i,w,l,slot,otherSlot);
          };
          wrap.append(inp,winBtn);
          return wrap;
        };
        const vs=document.createElement('span');vs.textContent='vs';
        row.append(mk(slotA,slotB),vs,mk(slotB,slotA));
        sec.appendChild(row);
      });
      if(extraChamp){
        const crow=document.createElement('div');crow.className='stu-pm-champ-row';
        const lbl=document.createElement('small');lbl.textContent='🏆 总冠军';
        const cinp=document.createElement('input');cinp.type='text';cinp.maxLength=24;cinp.placeholder='待定冠军';
        cinp.value=isEmptyName(champ,'champion')?'':champ;
        cinp.dataset.pmKey='champion';cinp.dataset.pmIdx='0';
        cinp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveSlot('champion',0,cinp.value);cinp.blur?.();}};
        cinp.onchange=()=>saveSlot('champion',0,cinp.value);
        crow.append(lbl,cinp);sec.appendChild(crow);
      }
      box.appendChild(sec);
    };
    const slot=(key,arr,idx)=>({key,idx,val:arr[idx]});
    if(fmt==='double'){
      const ub2=bk.ub2||[],ub3=bk.ub3||[],ub4=bk.ub4||[],lb1=bk.lb1||[],lb2=bk.lb2||[],lb3=bk.lb3||[],lb4=bk.lb4||[],lb5=bk.lb5||[],lb6=bk.lb6||[],gf=bk.gf||[];
      const setSrc=(p,s,v)=>{if(Array.isArray(p.bracket[s.key]))p.bracket[s.key][s.idx]=String(v||'').trim().slice(0,20)||placeholderFor(s.key);};
      addStage('胜者组 16强（手填·点「胜」进8强/败R1）',Array.from({length:8},(_,i)=>[slot('r16',r16,i*2),slot('r16',r16,i*2+1)]),ub2,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.ub2[i]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb1[i]=l;}),'upper');
      addStage('胜者组 8强（手填·点「胜」进半决/败R2）',Array.from({length:4},(_,i)=>[slot('ub2',ub2,i*2),slot('ub2',ub2,i*2+1)]),ub3,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.ub3[i]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb2[(3-i)*2]=l;}),'upper');
      addStage('胜者组半决（手填·点「胜」进胜决/败R4）',Array.from({length:2},(_,i)=>[slot('ub3',ub3,i*2),slot('ub3',ub3,i*2+1)]),ub4,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.ub4[i]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb4[(1-i)*2]=l;}),'upper');
      addStage('胜者组决赛 & 总决赛（可直接填冠军）',[[slot('ub4',ub4,0),slot('ub4',ub4,1)],[slot('gf',gf,0),slot('gf',gf,1)]],[gf[0],champ],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);if(i===0){p.bracket.gf[0]=w;if(l&&l!=='TBD'&&l!=='待定')p.bracket.lb6[0]=l;}else{p.bracket.champion=w;}}),'final',true);
      addStage('败者组 R1（手填·点「胜」进败R2）',Array.from({length:4},(_,i)=>[slot('lb1',lb1,i*2),slot('lb1',lb1,i*2+1)]),[lb2[1],lb2[3],lb2[5],lb2[7]],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.lb2[i*2+1]=w;}),'lower');
      addStage('败者组 R2（手填·点「胜」进败R3）',Array.from({length:4},(_,i)=>[slot('lb2',lb2,i*2),slot('lb2',lb2,i*2+1)]),lb3,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.lb3[i]=w;}),'lower');
      addStage('败者组 R3 & R4（手填）',[[slot('lb3',lb3,0),slot('lb3',lb3,1)],[slot('lb3',lb3,2),slot('lb3',lb3,3)],[slot('lb4',lb4,0),slot('lb4',lb4,1)],[slot('lb4',lb4,2),slot('lb4',lb4,3)]],[lb4[1],lb4[3],lb5[0],lb5[1]],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);if(i<2)p.bracket.lb4[i*2+1]=w;else p.bracket.lb5[i-2]=w;}),'lower');
      addStage('败者组半决 & 败者组决赛（手填）',[[slot('lb5',lb5,0),slot('lb5',lb5,1)],[slot('lb6',lb6,0),slot('lb6',lb6,1)]],[lb6[1],gf[1]],(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);if(i===0)p.bracket.lb6[1]=w;else p.bracket.gf[1]=w;}),'lower');
    }else{
      const qf=bk.qf||[],sf=bk.sf||[],fn=bk.final||[];
      const setSrc=(p,s,v)=>{if(Array.isArray(p.bracket[s.key]))p.bracket[s.key][s.idx]=String(v||'').trim().slice(0,20)||placeholderFor(s.key);};
      addStage('16 强（手填·点「胜」进 8 强）',Array.from({length:8},(_,i)=>[slot('r16',r16,i*2),slot('r16',r16,i*2+1)]),qf,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.qf[i]=w;}));
      addStage('8 强（手填·点「胜」进 4 强）',Array.from({length:4},(_,i)=>[slot('qf',qf,i*2),slot('qf',qf,i*2+1)]),sf,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.sf[i]=w;}));
      addStage('半决赛（手填·点「胜」进决赛）',Array.from({length:2},(_,i)=>[slot('sf',sf,i*2),slot('sf',sf,i*2+1)]),fn,(i,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.final[i]=w;}));
      addStage('决赛（手填·可直接填冠军）',[[slot('final',fn,0),slot('final',fn,1)]],[champ],(_,w,l,ws,ls)=>updatePrematch(p=>{setSrc(p,ws,w);if(l)setSrc(p,ls,l);p.bracket.champion=w;}),'final',true);
    }
  }
  const pmFmtSel=document.getElementById('pm-format-sel');
  if(pmFmtSel)pmFmtSel.onchange=()=>{
    const nextFmt=pmFmtSel.value==='single'?'single':'double';
    updatePrematch(p=>{
      p.format=nextFmt;
      if(nextFmt==='double'){
        if(!p.subtitle||p.subtitle==='鸣潮竞速赛 · 16 强正赛淘汰赛')p.subtitle='鸣潮竞速赛 · 16 强正赛双败淘汰赛';
        if(!p.screenLabel||p.screenLabel==='赛前放映 · 16 强晋级对阵图')p.screenLabel='赛前放映 · 16 强双败晋级对阵图';
      }else{
        if(!p.subtitle||p.subtitle==='鸣潮竞速赛 · 16 强正赛双败淘汰赛')p.subtitle='鸣潮竞速赛 · 16 强正赛淘汰赛';
        if(!p.screenLabel||p.screenLabel==='赛前放映 · 16 强双败晋级对阵图')p.screenLabel='赛前放映 · 16 强晋级对阵图';
      }
    });
    msg('赛前候场对阵图已切换为：'+(nextFmt==='double'?'16 强双败淘汰赛':'16 强单败淘汰赛'));
  };
  const pmMetaBtn=document.getElementById('pm-meta-save');
  if(pmMetaBtn)pmMetaBtn.onclick=()=>{
    updatePrematch(p=>{
      p.format=document.getElementById('pm-format-sel')?.value==='single'?'single':'double';
      p.title=document.getElementById('pm-title-in')?.value||'旧雨杯 S2';
      p.subtitle=document.getElementById('pm-subtitle-in')?.value||'鸣潮竞速赛 · 16 强正赛双败淘汰赛';
      p.screenLabel=document.getElementById('pm-label-in')?.value||'赛前放映 · 16 强双败晋级对阵图';
    });
    msg('赛前候场大屏设置已保存。');
  };
  const pmImportBtn=document.getElementById('pm-import-draw');
  if(pmImportBtn)pmImportBtn.onclick=async()=>{
    try{
      const candidates=[
        'jiuyu_draw16_state'+(window.SYNC_STORAGE_SCOPE||'__v3::local'),
        'jiuyu_draw16_state::'+(window.SYNC_CHANNEL||'local'),
        'jiuyu_draw16_state::local',
        'jiuyu_draw'+(window.SYNC_STORAGE_SCOPE||'__v3_local')+'_16',
        'jiuyu_draw16_state_v1'
      ];
      let d=null;
      for(const k of candidates){
        const raw=localStorage.getItem(k);
        if(raw){try{const parsed=JSON.parse(raw);if(Array.isArray(parsed?.slots)&&parsed.slots.some(x=>x&&x.name)){d=parsed;break;}}catch(_){}}
      }
      if(!d&&typeof fetch==='function'&&/^https?:$/i.test(location.protocol)){
        try{
          const ch=(window.SYNC_CHANNEL&&!String(window.SYNC_CHANNEL).includes('填入'))?String(window.SYNC_CHANNEL):'default';
          const resp=await fetch('/api/draw-state?channel='+encodeURIComponent(ch)+'&group=16',{cache:'no-store'});
          if(resp.ok){const j=await resp.json();if(Array.isArray(j?.state?.slots)&&j.state.slots.some(x=>x&&x.name))d=j.state;}
        }catch(_){}
      }
      if(!d&&window.SYNC_CHANNEL&&!String(window.SYNC_CHANNEL).includes('填入')&&window.mqtt&&typeof window.mqtt.connect==='function'){
        d=await new Promise(resolve=>{
          let settled=false,client=null,timer=null;
          const finish=val=>{
            if(settled)return;
            settled=true;
            if(timer)clearTimeout(timer);
            try{client?.end?.(true);}catch(_){}
            resolve(val||null);
          };
          timer=setTimeout(()=>finish(null),2400);
          try{
            const topic=String(window.SYNC_CHANNEL)+'/draw_16';
            client=window.mqtt.connect(window.MQTT_BROKER||'wss://broker.emqx.io:8084/mqtt',{
              clientId:'wuwa_draw_imp_'+(Math.random()*1e9|0).toString(36),
              reconnectPeriod:0,connectTimeout:2200,clean:true
            });
            client.on('connect',()=>{try{client.subscribe(topic,{qos:1});}catch(_){finish(null);}});
            client.on('message',(t,payload)=>{
              if(t!==topic)return;
              try{
                const parsed=JSON.parse(typeof payload==='string'?payload:payload.toString());
                if(parsed&&parsed._drawSyncProbe)return;
                if(Array.isArray(parsed?.slots)&&parsed.slots.some(x=>x&&x.name)){
                  try{localStorage.setItem('jiuyu_draw'+(window.SYNC_STORAGE_SCOPE||'__v3::local')+'_16',JSON.stringify(parsed));}catch(_){}
                  finish(parsed);
                }
              }catch(_){}
            });
            client.on('error',()=>finish(null));
          }catch(_){finish(null);}
        });
      }
      const slots=Array.isArray(d?.slots)?d.slots:null;
      if(!slots||!slots.some(x=>x&&x.name)){msg('本机尚未检测到 16 强抽签数据，请先在「16 强抽签」填好选手并抽签。');return;}
      const names=Array.from({length:16},(_,i)=>slots[i]?.name||'待定');
      updatePrematch(p=>{
        p.poster='';
        p.bracket.r16=names;
        resetBracketProgress(p.bracket);
      });
      msg('已从 16 强抽签导入 8 组对阵至赛前候场大屏。');
    }catch(_){msg('读取 16 强抽签数据失败，请重试。');}
  };
  const pmResetBtn=document.getElementById('pm-bracket-reset');
  if(pmResetBtn)pmResetBtn.onclick=()=>{
    updatePrematch(p=>{resetBracketProgress(p.bracket);});
    msg('已清空胜/败者组晋级进度（保留首轮 16 人名单）。');
  };
  const pmClearAllBtn=document.getElementById('pm-bracket-clear-all');
  if(pmClearAllBtn)pmClearAllBtn.onclick=()=>{
    if(typeof confirm==='function'&&!confirm('确定清空 16 强全部首轮名单与晋级进度？'))return;
    updatePrematch(p=>{p.bracket.r16=Array(16).fill('待定');resetBracketProgress(p.bracket);});
    msg('已清空 16 强全部名单，可直接逐格手动填写。');
  };
  const pmSaveAllBtn=document.getElementById('pm-bracket-save-all');
  if(pmSaveAllBtn)pmSaveAllBtn.onclick=()=>{
    const box=document.getElementById('pm-bracket-editor');
    const inputs=box?.querySelectorAll?.('input[data-pm-key]')||[];
    updatePrematch(p=>{
      inputs.forEach(inp=>{
        const key=inp.dataset.pmKey,idx=Number(inp.dataset.pmIdx)||0;
        const fb=key==='r16'?'待定':key==='champion'?'待定冠军':'TBD';
        const val=String(inp.value||'').trim().slice(0,key==='champion'?24:20)||fb;
        if(key==='champion')p.bracket.champion=val;
        else if(Array.isArray(p.bracket[key])&&idx>=0&&idx<p.bracket[key].length)p.bracket[key][idx]=val;
      });
    });
    msg('已保存并同步 16 强全部对阵名单。');
  };
  const pmR16Btn=document.getElementById('pm-r16-save');
  if(pmR16Btn)pmR16Btn.onclick=()=>{
    const lines=String(document.getElementById('pm-r16-text')?.value||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,8);
    if(!lines.length){msg('请至少填写一组对阵（格式：A方 | B方）');return;}
    const names=Array(16).fill('待定');
    lines.forEach((line,i)=>{
      const parts=line.split(/[|｜]|(?:\s+vs\s+)/i).map(x=>x.trim());
      if(parts[0])names[i*2]=parts[0];
      if(parts[1])names[i*2+1]=parts[1];
    });
    updatePrematch(p=>{p.bracket.r16=names;});
    msg('已保存 16 强首轮 8 组对阵名单。');
  };
  const pmPosterPick=document.getElementById('pm-poster-pick'),pmPosterFile=document.getElementById('pm-poster-file'),pmPosterClear=document.getElementById('pm-poster-clear');
  if(pmPosterPick&&pmPosterFile)pmPosterPick.onclick=()=>pmPosterFile.click();
  if(pmPosterClear)pmPosterClear.onclick=()=>{if(updatePrematch(p=>{p.poster='';})===false)return failed('候场海报');msg('已切回实时 16 强晋级对阵树。');};
  if(pmPosterFile)pmPosterFile.onchange=async()=>{
    const file=pmPosterFile.files?.[0];if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024){msg('请选择 16 MB 内的 JPG、PNG 或 WebP 海报图。');return;}
    let url='';
    try{
      url=URL.createObjectURL(file);
      const val=await encodeImage(url,'poster');
      if(updatePrematch(p=>{p.poster=val;})===false)return failed('候场海报');
      msg('候场海报已保存。');
    }catch(err){msg('海报加载失败：'+err.message);}finally{if(url)URL.revokeObjectURL(url);pmPosterFile.value='';}
  };

  window.BroadcastSession.subscribe((s,status)=>{
    latestSessionState=s;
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
      const active=Boolean(u&&b.dataset.platSwitch===s.activePlatform&&s.activeSource===p&&s['roomUrl'+p]===u);
      b.classList?.toggle?.('is-active',active);
      b.setAttribute('aria-pressed',String(active));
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
    const fmtSchedLine=m=>[m.time,m.round,m.p1,m.p2,m.caster,m.bo,...(m.note?[m.note]:[])].join(' | ');
    if(stText&&!schedTextDirty.today&&document.activeElement!==stText)stText.value=(s.scheduleData?.todayMatches||[]).map(fmtSchedLine).join('\n');
    if(sfText&&!schedTextDirty.future&&document.activeElement!==sfText)sfText.value=(s.scheduleData?.futureMatches||[]).map(fmtSchedLine).join('\n');
    if(schedListEl&&!(schedListEl.contains?.(document.activeElement))){
      const nextT=(s.scheduleData?.todayMatches||[]).map(m=>({...m,note:m.note||'',p1avatar:m.p1avatar||'',p2avatar:m.p2avatar||''}));
      const nextF=(s.scheduleData?.futureMatches||[]).map(m=>({...m,note:m.note||'',p1avatar:m.p1avatar||'',p2avatar:m.p2avatar||''}));
      let changed=false;
      if(!schedDirty.today){const sigT=JSON.stringify(nextT);if(schedListEl.dataset.sigT!==sigT){schedListEl.dataset.sigT=sigT;schedDraft.today=nextT;changed=true;}}
      if(!schedDirty.future){const sigF=JSON.stringify(nextF);if(schedListEl.dataset.sigF!==sigF){schedListEl.dataset.sigF=sigF;schedDraft.future=nextF;changed=true;}}
      if(changed||!schedListEl.innerHTML)renderScheduleVisual();
    }
    const ptIn=document.getElementById('promo-title-in'),psText=document.getElementById('promo-slots-text');
    if(ptIn&&document.activeElement!==ptIn)ptIn.value=s.promotionData?.stageTitle||'';
    if(psText&&document.activeElement!==psText)psText.value=(s.promotionData?.slots||[]).map(x=>[x.group,x.player,x.scoreText,x.status].join(' | ')).join('\n');
    const promoListEl=document.getElementById('promo-manual-list');
    if(promoListEl&&!promoManualDirty&&!(promoListEl.contains?.(document.activeElement))){
      const nextSlots=(s.promotionData?.slots||[]).map(x=>({group:x.group||'',player:x.player||'',scoreText:x.scoreText||'',status:x.status||'已晋级',avatar:x.avatar||''}));
      const sig=JSON.stringify(nextSlots);
      if(JSON.stringify(promoManualSlots)!==sig||!promoListEl.children?.length){
        promoManualSlots=nextSlots;
        renderPromoManualEditor();
      }
    }

    for(const p of [1,2]){
      const el=document.getElementById('avatar-path-'+p);if(!avatarDirty[p]&&document.activeElement!==el)el.value=s['p'+p+'avatar'].startsWith('data:')?'':s['p'+p+'avatar'];
      const pImg=document.getElementById('avatar-preview-'+p),pStat=document.getElementById('avatar-status-'+p);
      if(pImg){if(s['p'+p+'avatar']){pImg.src=s['p'+p+'avatar'];pImg.hidden=false;}else{pImg.hidden=true;pImg.removeAttribute?.('src');}}
      if(pStat)pStat.textContent=s['p'+p+'avatar']?'已设置头像':'未选择文件';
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
          quickSteps(p,false,'');
          if(isStatic)quickState(p,config.kind==='webrtc'?'已预填 · 投屏中':'已保存直播间链接','ok');
        }else if(saved&&isStatic){quickState(p,'已预填','ok');}
        else if(!saved){quickSteps(p,false,'');if(isStatic)quickState(p,'未接入','');}
      }
      const capPill=document.getElementById('stu-cap-pill-'+p);
      if(capPill){
        const hasDy=Boolean((s['platformUrls'+p]?.douyin)||(s['platformUrls'+p]?.kuaishou)||(s['roomUrl'+p]&&classify(s['roomUrl'+p])==='douyin'));
        const hasBili=Boolean(config.kind==='room'||(s['roomUrl'+p]&&classify(s['roomUrl'+p])==='bilibili'));
        if(hasDy&&config.kind==='douyin'){
          capPill.textContent='链接已设';capPill.className='stu-cap-pill live';
        }else if(isNativeDesktop&&(hasDy||hasBili)){
          capPill.textContent='原生原画';capPill.className='stu-cap-pill live';
        }else if(hasDy&&config.kind==='webrtc'&&s['roomUrl'+p]&&document.getElementById('quick-state-'+p)?.textContent?.includes('采集页')){
          capPill.textContent='采集中';capPill.className='stu-cap-pill live';
        }else if(hasDy){
          capPill.textContent='待连接';capPill.className='stu-cap-pill wait';
        }else if(hasBili){
          capPill.textContent='B站直连';capPill.className='stu-cap-pill bili';
        }else{
          capPill.textContent='未填链接';capPill.className='stu-cap-pill empty';
        }
      }
      const qSel=document.getElementById('stu-live-quality-'+p);
      if(qSel&&document.activeElement!==qSel)qSel.value=s['liveQuality'+p]||'auto';
      const vIn=document.getElementById('stu-live-vol-'+p),vPct=document.getElementById('stu-live-pct-'+p),mBtn=document.getElementById('stu-live-mute-'+p);
      const sideVol=Number.isFinite(s['liveVol'+p])?s['liveVol'+p]:0.8;
      const sideMuted=s['liveMuted'+p]===true||s.muteLiveAudio===true||sideVol<=0.001;
      const pct=Math.round(sideVol*100);
      if(vIn&&document.activeElement!==vIn)vIn.value=String(sideMuted?0:pct);
      if(vPct)vPct.textContent=(sideMuted?0:pct)+'%';
      if(mBtn)mBtn.textContent=sideMuted?'🔇':(pct<45?'🔉':'🔊');
      for(const t of [1,2,3]){
        document.getElementById('team-'+p+'-'+t).setAttribute('aria-pressed',String(t===s['squad'+p]));
        const id='team-score-'+p+'-'+t,input=document.getElementById(id);
        if(!teamScoreDirty.has(id)&&document.activeElement!==input)input.value=s['teamStats'+p][t-1].score??'';
      }
      const button=host.querySelector('[data-source="'+p+'"]');button.setAttribute('aria-pressed',String(s.activeSource===p));
    }
    if(predictEditor&&!predictPendingRows.size&&!(predictEditor.contains?.(document.activeElement))){const sig=JSON.stringify(s.predictions.map(x=>[x.enabled,x.name,x.handle,x.avatar.slice(0,40),x.score1,x.score2]));if(predictEditor.dataset.sig!==sig||!predictEditor.innerHTML){predictEditor.dataset.sig=sig;predictBuild(s.predictions);}}
    if(cutout)cutout.checked=s.warmupCutout===true;
    renderAttemptContext(s);renderMatrixTotals(s);renderMatrixHistory(s);waitingDisplay();
    document.getElementById('source-audio').checked=s.sourceAudio;
    const qa=document.getElementById('quick-audio');if(qa&&document.activeElement!==qa)qa.checked=s.sourceAudio;

    const pmData=s.prematchData||{};
    const pmFmtEl=document.getElementById('pm-format-sel');
    if(pmFmtEl&&document.activeElement!==pmFmtEl)pmFmtEl.value=pmData.format==='single'?'single':'double';
    const pmTi=document.getElementById('pm-title-in'),pmSu=document.getElementById('pm-subtitle-in'),pmLa=document.getElementById('pm-label-in');
    if(pmTi&&document.activeElement!==pmTi)pmTi.value=pmData.title||'旧雨杯 S2';
    if(pmSu&&document.activeElement!==pmSu)pmSu.value=pmData.subtitle||'鸣潮竞速赛 · 16 强正赛双败淘汰赛';
    if(pmLa&&document.activeElement!==pmLa)pmLa.value=pmData.screenLabel||'赛前放映 · 16 强双败晋级对阵图';
    const pmPs=document.getElementById('pm-poster-status');
    if(pmPs)pmPs.textContent=pmData.poster?'当前显示：自定义赛前放映海报':(pmData.format==='single'?'当前显示：实时 16 强单败对阵树':'当前显示：实时 16 强双败对阵树');
    const pmR16El=document.getElementById('pm-r16-text');
    if(pmR16El&&document.activeElement!==pmR16El){
      const arr=pmData.bracket?.r16||[];
      pmR16El.value=Array.from({length:8},(_,i)=>(arr[i*2]||'待定')+' | '+(arr[i*2+1]||'待定')).join('\n');
    }
    renderPrematchBracketEditor(pmData);
    document.getElementById('show-volume').value=s.volume;
    document.getElementById('show-sync').textContent=status+' · 当前：'+({prematch:'赛前候场大屏',bp:'BP 选角',versus:'BP结束 PK页面',warmup:'选手热身',predict:'比分预测',ready:'比赛实况',result:'本场赛果',schedule_today:'今日赛程',schedule_future:'未来赛程',promotion:'选手晋级'}[s.scene]||s.scene);
  });
  let lastSourceNamesSig='';
  function setTextIfChanged(el,val){if(el&&el.textContent!==val)el.textContent=val;}
  function updateSourceNames(force=false){try{const s=readBpStateObj(),bs=latestSessionState,sig=[cachedBpRaw||'',bs?.activeSource||'',bs?.matchScore1??'',bs?.matchScore2??'',bs?.matchScoreTouched?'1':'0',s?.scoreP1??'',s?.scoreP2??''].join('|');if(!force&&sig===lastSourceNamesSig)return;lastSourceNamesSig=sig;renderMatchScoreInputs(bs,s);for(const p of [1,2]){const name=s['p'+p+'name']||'玩家'+(p===1?'一':'二');const b=host.querySelector('[data-source="'+p+'"]');setTextIfChanged(b,(p===1?'A':'B')+' · '+name+' · '+(bs.activeSource===p?'当前直播':'切换直播'));setTextIfChanged(document.getElementById('team-player-'+p),(p===1?'A':'B')+' · '+name);setTextIfChanged(document.getElementById('score-player-'+p),(p===1?'A':'B')+' · '+name);setTextIfChanged(document.getElementById('stu-avatar-title-'+p),(p===1?'A':'B')+' 方 · '+name);setTextIfChanged(document.getElementById('avatar-preview-init-'+p),Array.from(name).slice(0,1).join(''));(host.querySelectorAll?.('[data-plat-owner="'+p+'"]')||[]).forEach(el=>{setTextIfChanged(el,(p===1?'A':'B')+' 方 · '+name);});}}catch(e){}}
  function updateNamesAndContext(){updateSourceNames();renderAttemptContext(latestSessionState);updateBpDirectorBanner();}
  window.BroadcastSession.subscribe(s=>{latestSessionState=s;updateNamesAndContext();});addEventListener('storage',updateNamesAndContext);setInterval(updateNamesAndContext,500);
})();
