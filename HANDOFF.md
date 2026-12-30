# 旧雨杯 S2 赛事直播 BP 系统 · Agent 交接文档（HANDOFF）

> 更新时间：2026-12-30 09:20 (Asia/Shanghai)
> 本次交接范围：已完成 **2026-12-29~30 全部修复（导播重开/计分条、05 抖音 H.264 原画防卡顿与快速切换、比分预测切场强同步、矩阵积分记录、全 62 名角色属性/世代/别名全量排查、控台/OBS 同机防误冻结与置顶冲突横幅、选手端卡片原地确认/Enter 秒锁/连选预选/锁定音效）**，全五端重新打包到桌面并推送至 GitHub 源码仓库与私有交付 Release（未改动 `/Volumes/Soft/` 备份）。

---

## 1. 项目目标、技术栈与核心架构

### 项目目标
为《鸣潮》「旧雨杯第二季 S2」提供完整赛事工具链，涵盖：
1. **BP 禁选与实时同步**（导播台 + A/B 选手端 + OBS 播出端）
2. **多场景导播播出台**（赛前候场 16 强双败对阵树、BP 选角、PK 对阵、双画面热身、比分预测、比赛实况、赛果、今日/未来赛程、晋级名单）
3. **16 强抽签与 OBS 播出**（内置于 `01`/`04`，另有独立 Go 抽签应用）
4. **原画网页内嵌直播窗（`05`）**（在 A/B 槽位内直接嵌入抖音 / 快手 / B站 / 虎牙 / 斗鱼真实网页，支持画面内直接调画质/音量/扫码登录）
5. **赛前二创激励自动结算系统**（独立于主仓库，位于桌面 `旧雨杯赛前二创激励-自动结算系统/`）

### 技术栈
- **前端**：原生 HTML / CSS / JavaScript（无构建框架依赖）；`broadcast-runtime.js` 由 `python3 -B build-broadcast.py` 合并 10 个源模块生成。
- **实时同步与安全**：MQTT over WSS（`wss://broker.emqx.io:8084/mqtt` 默认），`sync-security.js` 实现 AES-GCM 加密 + ECDSA P-256 签名 + AAD 校验 + 重放窗口防护 + `retain` 策略校验；本机多标签页走 `localStorage` + `BroadcastChannel`。
- **本机 HTTP 服务**：
  - `01–04` 端：`live_server.py`（Python 3 标准库 `ThreadingHTTPServer`，含 SSRF/DNS 钉扎代理、`/api/draw-state` 分桶同步、`/api/player-avatars` 外部头像扫描）。
  - `05` 端：Electron 33.4.11（`packaging/electron/main.js`、`server.js`、`live-resolver.js`、`live-view-manager.js`、`preload.js`）。
- **Windows 打包**：Go 自解压壳体（`packaging/jiuyu-launcher/`、`packaging/jiuyu-draw-standalone/`）+ `packaging/build_windows_sfx_exes.py` + `packaging/electron/patch_exe_meta.js`（`resedit` 写入图标与版本信息）。

### 交付架构（五端完全绑定同一比赛频道）
正式比赛频道由私有交付配置注入（五端共享同一 `readKey` 与全部 4 个公钥，各端仅持本角色私钥，角色隔离；公开源码仓库默认留空离线）。
- `01-导播与组织者-旧雨杯.exe`（`director`）：导播台、BP 控台、抽签、赛前候场、同机 OBS、转场。
- `02-A方选手-旧雨杯.exe`（`a`）：锁定 P1 选角与 P1 投屏，双击即用。
- `03-B方选手-旧雨杯.exe`（`b`）：锁定 P2 选角与 P2 投屏，双击即用。
- `04-OBS单独电脑-旧雨杯.exe`（`obs`）：独立 OBS 电脑浏览器源（纯净播出、抽签播出、转场）。
- `05-导播原画网页播出窗/旧雨杯S2-原画网页播出窗.exe`（`obs`）：Electron 原生 16:9 播出窗，直接内嵌真实直播网页供 OBS/直播伴侣窗口采集。

---

## 2. 当前开发进度与已完成功能

### 主仓库 Round 1 + Round 2 + Round 3 安全与稳定性修复（已完成并通过全套测试，已推送 GitHub）
1. **服务端与代理安全加固**：
   - `packaging/electron/server.js`：将隐藏段与黑名单校验移至 `fs.realpathSync` 之后，修复根内符号链接逃逸（如 `innocent.py -> live_server.py` 返回 `403`）；拒绝反斜杠路径；`drawBucketKey` 仅接受字符串 `channel`/`group`；`/api/health` 不再泄露本机绝对路径。
   - `packaging/electron/live-resolver.js`：修复 IPv6 NAT64（`64:ff9b::/96`、`64:ff9b:1::/48`）、6to4（`2002::/16`）、Teredo（`2001::/32`）、`fec0::/10`、`100::/64`、`2001:2::/48`、`2001:10::/28`、`2001:20::/28`（补齐 `(b[3] & 0xf0) === 0x20` 掩码）、`192.88.99.0/24`、`::/96` 拦截；`assertPublicUrl` 剥离末尾点；严格校验 `rewriteManifest` 的 AES-128 key 与 `#EXT-X-MAP` 的 `data:` URI；修复 `serveProxy` 重定向回调中误用 `await` 导致的语法错误（改为 `.then().catch()`）。
   - `live_server.py`：`_is_json_content_type()` 前移至 `_reject_413()` 之前（覆盖 `/api/draw-state`、`/api/resolve`、`/api/media`）；`_reject_413()` 增加 `0.5s` 超时与 `read1` 循环避免慢速请求挂起线程；拦截 NAT64 / `::/96`；`_draw_bucket_key` 增加字符串类型校验；移除已废弃的死变量 `DRAW_STATE`。
2. **`05` 原画网页播出窗加固**：
   - `packaging/electron/live-view-manager.js`：跟踪并限制授权弹窗数量（上限 2），强制 `will-navigate`/`will-redirect` 白名单；`about:blank` 仅在登录窗活跃或刚关闭时允许；`destroyForWindow()`/`closeAll()` 统一调用 `destroyAuthPopups()`；`F5`/`Ctrl+R`/`Cmd+R`（不含 `Alt`）改为仅重载当前槽位 `wc.reload()`，避免误杀 A/B 双路直播；导出异步 Fail-Closed 的 `confirmAndClearLoginData(parentWin)`。
   - `packaging/electron/main.js`：加固 `appendCrashLog`（安全序列化、8KB 上限、rename 失败截断回退）；按 `getDisplayMatching` 与边框差值计算 DPI 自适应 `clampSizeToWorkArea`；`clearLogin` 接入原生确认框。
   - `broadcast-controls.js`：移除与原生弹窗重复的 `confirm()`，并按 `res?.ok` 反馈清除结果。
3. **BP 引擎与多端同步修复**：
   - `obs.html`：`hasAuth` 增加 `_bpVersion` 校验；校验 `bpTimeline` 数组；`normCanon` 剥离 `selected`/`_bpLocalPending`/`_bpLocalArbitration`/`_sentAt` 并使用 `Object.create(null)`，消除同源下的误冻结。
   - `player.html`：`bpAdoptRemote()` 改用 `conflictSnapshotKey()`，不再误删 `control.html` 的 `__conflict_snapshot`；`onStatus` 处理 `publishFailed`/`turnChanged`/`connected===false` 并刷新渲染；`discardBtn.hidden = true` 移入 `if (optimisticLock)` 分支；本地 `confirmLock()` 校验 epoch/mode/timer。
   - `control.html`：`bpResolveChoice('remote')` 保留默认队伍/时长字段。
   - `bp-authority.js`：`canonical()` 使用 `Object.create(null)`；`valid()` 校验 `s.step <= seqFn(s).length`。
   - `sync-security.js`：移除 `pruneSeen` 中提前 `break`，支持时钟回拨后完整清理过期项；UTF-8 字节上限校验与 `Uint8Array` 解码。
   - `sync-config.js`：拒绝 `ws://` 降级，仅透传合法 `wss://` 的 `?broker=`；迁移循环补齐 `__conflict_snapshot_p1`、`__conflict_snapshot_p2`；`broadcast.html` 由 `broadcast.js` 在将 `location.hash` 传给 `obs.html` iframe 后再执行 `history.replaceState` 剥离 `#auth=`。
   - `draw-sync.js` / `draw.html` / `draw_obs.html` / `broadcast-controls.js` / `packaging/jiuyu-draw-standalone/main.go`：修复 `group === '16'` 形状校验、`raw.length > 100000` 先行拦截；全链路 `/api/draw-state` 按 `channel` + `group=16` + `events[]` + `afterEventSeq` 同步；`btn-sync-prematch` 修复 LWW 时钟并保留旧字段版本。
   - `start.html`：`btn-copy-draw-host` 改为 `buildPageUrl('draw.html', {}, 'director')` 携带导播凭证；`prompt` 取消时不误报已复制。
   - `live-media.js` / `broadcast.js`：`#voice-unlock-tip` 显隐均触发 `jiuyu-stage-layout-change`。
   - `packaging/build_windows_sfx_exes.py`：未包含 `05` 时 README 自动切换四端说明。
   - `packaging/electron/patch_exe_meta.js`：支持可选第 6 参数 `version`。
   - `packaging/jiuyu-launcher/main.go`：重试解压前清理残留目录，GC 清理 24h 前的 `.tmp-` 目录。
   - 已通过 `python3 -B build-broadcast.py` 重新生成 `broadcast-runtime.js`。
4. **Round 3 全面复盘审核修复（`100a171`）**：
   - `packaging/electron/live-view-manager.js` & `packaging/electron/main.js`：为 `05` 直播槽位 `WebContentsView` 补齐 `will-navigate`/`will-redirect` 域名白名单拦截，并为剩余全部 IPC 处理器（`jiuyu:get-info`、`open-window`、`copy-text`、`open-avatar-folder`、`open-external`、`quit-app`）补齐 `isAllowedLocalUrl` 来源校验。
   - `packaging/electron/live-resolver.js` & `packaging/electron/server.js`：`/api/resolve` 补齐 `forceRefresh`（`Boolean(payload?.refresh)`）支持。
   - `draw.html` / `draw_obs.html` / `packaging/jiuyu-draw-standalone/main.go`：修复独立 Go EXE（`http://127.0.0.1:<port>`）点击「同步候场大屏」误写隔离 `localStorage` 的问题（无集成导播台时自动回退复制 8 组对阵文本）；修复 `draw_obs.html` `.just-updated` 高亮边框定时清除；独立抽签服务对 `/mqtt.min.js`、`/sync-security.js`、`/sync-config.js` 返回 `200` 离线占位注释消除 404。
   - `obs.html` & 打包说明模板：统一「蓝桉互娱」为 `主办支持`、「螃蟹账号」为唯一商业 `赞助支持`；修正使用说明中无死锁「首轮同组回避」描述；`packaging/build_windows_sfx_exes.py` 自动将 `01` 构建码同步写入 `00-导播工作台上手图解.html`。
5. **2026-12-28~29 联调新增功能与延迟/白屏修复（`5322f7c` → `652a10e`）**：
   - `5322f7c`：今日/未来赛程支持每场选手头像上传、素材库下拉复用、同名自动复用及 200 KB `DirectorCapacity` 统计与压缩；新增 `tests/schedule-avatars.test.js`。
   - `7b4a852`：赛前候场 16 强双败/单败对阵树（`#pm-bracket-editor`）全部槽位开放手动编辑，新增槽位旁「胜」按钮、`🏆 总冠军` 输入、「清空全部名单」与「保存全部对阵」。
   - `691e997`：定位并修复 `05` 在 Electron 33.4.11 下打开抖音直播间白屏卡死（拦截 `lf-webcast-platform.bytetos.com` 上死锁渲染线程的 `*webcodecs-flv-player*` 脚本，回退 MSE 播放；设置 `#06101c` 深色背景；过滤 `about:blank` 假就绪；右键新增槽位 DevTools 与 `jiuyu-05.log` 日志）；新增 `tests/live-douyin-freeze.test.js`。
   - `c292809`：`packaging/electron/main.js` 注入 `disable-background-timer-throttling`、`disable-renderer-backgrounding`、`disable-backgrounding-occluded-windows` 防止 `05` 被 KOOK/OBS 遮挡后降速，并透传 `--no-proxy-server`。
   - `652a10e`：根治现场录屏观测到的 46 秒导播切场延迟与 35 秒「本机已保存，发送中 ↔ 频道已连接」互踢死循环——`broadcast-model.js` 新增 CRDT 增量 `extractPatch`/`applyPatch`，`broadcast-session.js` 新增 ~101 B 明文（加密 ~400 B）`_fastPatch` 极速通道、同机多标签 4.5s 兜底禁止抢发重复大图包、在途去重与 `>12KB` 重包排队合并、`isStaleLiveEcho` 迟到旧回显免疫防护，并重建 `broadcast-runtime.js`；新增 `tests/broadcast-fast-sync.test.js`。

6. **2026-12-29~30 联调全量修复（`4dfe01c` → `42730f1`，已推送 GitHub 源码与私有 Release）**：
   - `4dfe01c`：导播台恢复可见的每队重开(5/5)与计分(2/2)控制条（`.stu-attempt-card`，A/B 方切换），保留 `.stu-legacy-hidden` 与 `.attempt-tools{display:none!important}` 测试契约。
   - `b65fe34` + `2e9d241`（05）：新增 `packaging/electron/live-preload.js`（document-start 注入：常驻 `visibilityState=visible`；抖音域名下隐藏 `VideoDecoder`、让 `MediaSource.isTypeSupported`/`canPlayType`/`mediaCapabilities` 对 HEVC 返回不支持，使抖音始终选通用 H.264 原画，并清理 `IS_SUPPORT_HEVC*`/`live_h265*` 旧缓存，不动登录态；8 秒台前无画面兜底自动降档蓝光/超清）；`live-view-manager.js` 待命槽位在 `loadURL` 前就 `setBounds` 非零舞台尺寸（`ensureSlot` 内先 `setBounds` 再 `setVisible(false)`），切场先显示新路再隐藏旧路；`build_windows_client.py` 与 `build_windows_sfx_exes.py` 已把 `live-preload.js` 纳入 `resources/app`。macOS Electron 33.4.11 实测 BP 隐藏待命后 A/B 切换 ~82–91ms 无灰底暂停。
   - `f1ba8c3`（比分预测/切场漏同步）：`broadcast-model.js` `sync.edit(base,patch,actor,now,forceFields)` 支持强制提升字段版本；`broadcast-session.js` 的 `set(patch,{force:true})` 令重复点击当前场景也会重发；`_fastPatch` 升级为 QoS1 并在 `pendingFastPatch` 队列里重连后优先补发；>12KB 重包 15 秒无回执看门狗自动断线重连；`jiuyu-sync-rejected` 显示到状态栏；`broadcast-controls.js` 场景/来源按钮用 `{force:true}`，嘉宾预测输入 350ms 防抖、失焦/切场前 `flushPredictDrafts()`；`broadcast.js` `subscribe` 各渲染步骤独立 try/catch，`switchScene` 优先执行。
   - `b1fadc7`（矩阵积分记录）：状态新增 `scoreHistory`（≤30 局，同步字段，走全量包不走 `_fastPatch`）；导播台新增实时 A/B 总分与领先差值、`💾 记录本局积分`（同数据去重更新）、`🔄 一键开下一局` 自动归档后清空六队、记录回填/删除/清空、`📋 复制战报`、`⬇ 导出表格(CSV, BOM)`；`#result-view` 新增 `#res-matrix-1/2` 矩阵积分条（优先实时分，清空后读最新归档局）。
   - `a4a0b85` + `593d20d`（全 62 角色全量排查与选角搜索交互优化）：逐一核对全部 62 名角色官方属性/版本世代/星级/图片/立绘/语音——修正 **尤诺**（`Glacio`→`Aero` 气动）、**达妮娅**（`Glacio`→`Fusion` 热熔）；修正 5 名角色版本世代（**珂莱塔** / **漂泊者·气动** `gen:1→2`，**琳奈** / **莫宁** / **露西** `gen:2→3`）；`characters-data.js` 补齐全部 62 人的高频俗称/简称/同音错字字典 `CHAR_SEARCH_ALIASES`（含优诺、达尼亚/达妮亚/达尼娅、心月狐、光主/暗主/风主/雷主、秧秧sp、蕾贝卡、洛瑟拉等）与 `matchCharSearch`（支持中文属性名搜索）；`player.html`/`control.html`/`index.html` 全面接入全局别名搜索、切换标签与锁定后自动清空搜索框、搜索空态一键清空按钮，并为选角卡片左上角加上属性色标；新增 62 人真值表回归测试 `tests/characters-search-elements.test.js`。
   - `42730f1`（BP 控台防误冻结 + 选手端快准狠秒锁升级）：`bp-authority.js` 引入 `contentPart`（忽略纯 `preview` 与版本元数据差异），消除同机只读控台 `cache_ahead`、纯预览 pending 重连及同进度/旧任期接管误冻结，仍严格冻结真实比分或异手禁选分歧，并将 `_bpOps` 窗口收紧至 64 减小报文体积；`obs.html` 保护同机 `_bpLocalPending` 不被 MQTT 覆盖且不再因缓存保护跳过即时渲染；`control.html` 刷新无真实分歧时自动清理陈旧 `__conflict_snapshot`，真冲突时在视口顶部置顶悬浮红色横幅 `#bp-conflict-banner` 提供一键裁决；`player.html` 新增选中卡片原地赤红「禁用」/冰蓝「确认」按钮、高饱和实心顶栏按钮、`Enter` 键与搜索单结果双回车秒锁、`Esc` 清空/取消、0ms Web Audio 锁定音效与操作栏光效、以及连选（1→1 / 2→2 / 决胜局三连选）同步期无缝预选 `queuedNextHero`（回包毫秒级自动就绪不吞点击）；新增 `tests/bp-fast-lock-and-conflict.test.js`。

### 已完成的桌面重打包产物（2026-12-30 最新，已同步私有交付 Release；`/Volumes/Soft/` 保持原备份未动）
- 交付目录：`/Users/macbook/Desktop/旧雨杯S2-Windows五端EXE-正式版/`
- 压缩包：`/Users/macbook/Desktop/旧雨杯S2-Windows五端EXE-正式版.zip`（对应提交 `42730f1`）
  - 大小：`464,356,788` bytes（416 文件，CRC 全通过）
  - SHA-256：`6a6dc68d744f54c929850e625aa0d17a1eb5db154e0f657cf344791d3cfa7037`
- 包内文件（沿用既有正式赛事频道与全部角色签名密钥，全五端已完成更新重打包与 100% 清单校验）：
  - `01-导播与组织者-旧雨杯.exe`：`102,895,652 B`（`build=20261230-A2CD84`，manifest `1501/1501`，已同步 `00-导播工作台上手图解.html`）
  - `02-A方选手-旧雨杯.exe`：`37,071,929 B`（`build=20261230-2CC9C0`，manifest `1332/1332`）
  - `03-B方选手-旧雨杯.exe`：`37,071,936 B`（`build=20261230-6EA2E4`，manifest `1332/1332`）
  - `04-OBS单独电脑-旧雨杯.exe`：`102,720,101 B`（`build=20261230-258354`，manifest `1476/1476`）
  - `05-导播原画网页播出窗/旧雨杯S2-原画网页播出窗.exe`（Electron 33.4.11，`build=20261230-61947C`，已同步 `resources/app` 全部改动）
  - `常见报错一键修复工具/`（集成 `01`–`07` 共 7 个 Windows CRLF `.bat` 工具及使用说明，含备用同步服务器 `test.mosquitto.org` 切换与单文件版 `07-一键诊断05延迟原因.bat`）
  - `00-导播工作台上手图解.html`、`使用说明-Windows-EXE版.txt`、`选手头像/`
- 桌面辅助核对图：`/Users/macbook/Desktop/旧雨杯S2-全62角色六属性核对图.png`（全 62 人六属性与修正标注总览图）
- 独立抽签单文件压缩包：`/Users/macbook/Desktop/旧雨杯S2-独立抽签应用.zip`
  - 大小：`3,073,028` bytes
  - SHA-256：`1752db1bb5e22a9bef08346c080931dc4c841b73f237dcb9e99577acd517f733`

### 桌面二创激励结算系统（独立目录，已同步归档至私有交付仓库）
- 路径：`/Users/macbook/Desktop/旧雨杯赛前二创激励-自动结算系统/`（Release 包 `JiuyuCup-S2-Creator-Incentive.zip`，`42333` bytes，SHA-256 `3778af4e67c6521af4c0a3a0025e99f30ea19e18f3f4da09fa578b49e928c857`）
  - `旧雨杯赛前二创激励-自动结算器.html`：已完成 Round 2 + Round 3 修复（`floor1000` 未满池差额按 `effectiveCountedViews` 计算、粘贴覆盖 `confirm()` 二次确认、删空最后一条视频重置 `views=0`、配置项输入中途不提前钳制到 `1` 并自动规范化起止日期）。
  - `旧雨杯赛前二创激励-自动结算表.xlsx`：共 210 个原生公式；新增隐藏辅助列 `K`（`ROUND(G,2)` + `SUM`）消除 `18 × 55,555 = 3000.06` 临界未封顶尾差，补齐非负数值 `DataValidation`、`<dimension>` 严格置顶与 `Sheet2` 空名/正数汇总防护。
  - `使用说明.txt`：已同步 `210 个原生动态公式` 与 `30 条视频明细` 口径。

---

## 3. 关键技术决策及其原因

1. **62 角色固定清单**：永久移除「露希尔 / lucielle」，严禁重新引入。
2. **BP 顺序与模式**：仅保留两种模式：
   - 常规 BP（26 步）：R1 Ban `[1,2,1,2]` → R1 Pick `[1,2,2,1,1,2,2,1,1,2]` → R2 Ban `[2,1,1,2]` → R2 Pick `[2,1,1,2,2,1,1,2]`，分段边界 `[4,14,18]`。
   - 决胜局（`decider_p1first`，18 步）：`[1,1,1,2,2,2,1,1,1,2,2,2,1,1,1,2,2,2]`，0 禁、允许镜像、禁止己方重复。
3. **选手端动态按钮**：禁用阶段显示红色「禁用」，选角阶段显示冰蓝色「确认」。
4. **独立选手端 EXE（禁止口令方案）**：`02-A方选手-旧雨杯.exe` 与 `03-B方选手-旧雨杯.exe` 分别锁定 P1 / P2 身份与独立私钥，严禁改回单一 EXE + 口令/邀请码模式。
5. **`05` 原画网页内嵌方案**：直接用 Electron `WebContentsView` 嵌入抖音/快手/B站/虎牙/斗鱼真实网页，避免强抓易失效的直播流地址，让导播直接在画面内操作画质、音量、弹幕与扫码登录。
6. **`broadcast.html` 延迟剥离 `#auth=`**：`sync-config.js` 遇到 `/broadcast.html` 不立即删除 `#auth=`，而是由 `broadcast.js` 先把 `location.hash` 透传给 `obs.html` iframe 后再调用 `history.replaceState` 清理父页 URL（同时满足安全要求与 `tests/s2-meeting-updates.test.js:364`）。
7. **赞助展示红线**：螃蟹账号（`images/crab-icon.webp`）仅允许出现在 `broadcast`/`obs`/`player`/`draw`/`draw_obs`；`studio`/`control`/`stream`/`#scene-cover`/`transition` 严禁广告。
8. **重打包复用既有频道与运行环境**：从原五端包提取 `01–04` 内的 Win64 Python `runtime/`、`比赛频道.txt` 与角色私钥，复用 `05` 内的 Electron 33.4.11 Win64 运行时，叠加最新源码与 `sync-config.js` 安全模板重建，保证与已分发频道无缝兼容。

---

## 4. 尚未解决的 Bug / 待办事项

1. **Windows 真机验证（高优先级，未验证）**：`05-导播原画网页播出窗/ffmpeg.dll` 为 Electron 33.4.11 自带二进制，**必须在真实 Windows 10/11 机器实测抖音/快手/B站/虎牙/斗鱼画面播放、声音与扫码登录**，不得宣称已完成 Windows 真机测试。
2. **未追踪海报占位符**：`tournament-overview-poster.html:639` 仍有 `QQ 群：待填群号`（未追踪文件，待补齐群号后再决定是否纳入版本库）。
3. **需求口径确认项**：`broadcast-controls.js:196` 中 `quick-auto-open` 默认关闭，与 `tests/s2-meeting-updates.test.js:478` 断言一致；若后续需切直播自动弹外窗，需同步修改代码与测试。

---

## 5. 关键文件路径及模块职责

主仓库根目录：`/Users/macbook/.gemini/antigravity/scratch/WuWa-S2-Live-BP`

| 路径 | 职责 |
|---|---|
| `bp-rules.js` / `bp-authority.js` / `bp-arena.js` | BP 顺序、角色规则、权威仲裁状态机、赛场视图 |
| `control.html` / `player.html` / `obs.html` | 导播 BP 控台、A/B 选手端、OBS BP 播出页 |
| `broadcast.js` / `broadcast-controls.js` / `broadcast-runtime.js` / `build-broadcast.py` | 播出端主控、导播工作台控件及 10 模块打包脚本 |
| `live-media.js` / `stream-signaling.js` / `broadcast-receiver.js` | 直播覆盖层布局、WebRTC 投屏信令与接收 |
| `sync-config.js` / `sync-security.js` / `draw-sync.js` | 频道与凭证解析、AES-GCM+ECDSA 加密签名、抽签同步 |
| `draw.html` / `draw_obs.html` / `start.html` | 16 强抽签控制台、OBS 抽签播出页、网页入口中心 |
| `live_server.py` | `01–04` 端本机 HTTP 服务与安全代理 |
| `packaging/electron/{main.js,server.js,live-resolver.js,live-view-manager.js,preload.js,patch_exe_meta.js}` | `05` 原画网页播出窗主进程、静态服务、SSRF 代理、双路内嵌视图、图标元数据注入 |
| `packaging/jiuyu-launcher/main.go` | `01–04` Go Windows SFX 自解压启动器 |
| `packaging/jiuyu-draw-standalone/main.go` | 独立 16 强抽签 Go 服务 |
| `packaging/build_windows_sfx_exes.py` | 五端 Windows EXE 与外层 ZIP 打包脚本 |
| `delivery/build_handoff.py` | 分角色包与 `sync-config.js` 凭证生成脚本 |
| `tests/round1-audit-regressions.test.js` / `tests/round2-audit-regressions.test.js` | Round 1 & Round 2 安全/BP/同步回归测试 |

---

## 6. 当前 Git 仓库与交付状态

- **公开源码仓库**：`Rainly0926/WuWa-S2-Live-BP`（`main` 分支已推送至 `42730f1` 及本交接文档更新；`tournament-overview-poster.html` 因含待填群号占位保持未追踪）。
- **私有交付仓库**：`Rainly0926/WuWa-S2-Windows-Delivery`（Release `windows-s2-2026.12.08-wuwa63` 已覆盖上传最新五端正式版 `JiuyuCup-S2-Windows-Five-Clients.zip`）。
- **外置归档盘**：`/Volumes/Soft/旧雨杯S2全部资料/` 为用户手动备份区，**未经用户明确要求严禁改动或覆盖**。

---

## 7. 测试状态与下一步计划

### 已验证通过的测试（2026-12-30）
- `node --test tests/*.test.js`：**348/348 PASS**（含 `bp-fast-lock-and-conflict.test.js`、`characters-search-elements.test.js` 62 人属性/世代/星级真值表、`schedule-avatars.test.js`、`live-douyin-freeze.test.js`、`broadcast-fast-sync.test.js`）。
- `PYTHONDONTWRITEBYTECODE=1 python3 -B -m unittest discover -s tests -p "test_*.py" -q`：**91/91 PASS**（合计 **439/439 PASS**）。
- 真实浏览器交互与视觉验证（macOS Chrome Headless & Electron 33，一次性临时频道与密钥，未触碰正式频道）：选手端原地禁用/确认卡片按钮、`Enter` 键秒锁、搜索单结果双回车、连选预选、选角页全 62 人属性角标、别名全局搜索、EMQX WSS 握手与切场、矩阵积分归档、05 抖音 H.264 原画与 82–94ms 切场全部通过；**仍未在 Windows 真机验证**。
- 重打包产物验证：**PASS**（五端 ZIP `416` 文件 CRC32 全通过、`01/02/03/04` PE64 壳体边界与内部 `文件校验.json` SHA-256 100% 匹配、`05` 应用文件 0 差异、`7/7` Windows 修复 `.bat` 均为 CRLF）。

### 下一步开发计划
1. **在真实 Windows 10/11 多机联机实测**新版 `01` + `04`/`05`（重点验证极速切场小包同步延迟、无「发送中 ↔ 已连接」循环，以及抖音/快手/B站原画播放、声音与扫码登录）。
2. 待确定赛事官方 QQ 群号后，更新或清理 `tournament-overview-poster.html`。

---

## 8. 必须遵守的开发规范与约束

- **沟通规范**：一律使用中文，结论先行，简洁直接，不列 A/B/C/D 选择题；严禁编造未执行的测试（尤其是 Windows 真机测试）。
- **交付路径规范**：所有最终交付物默认输出到 `/Users/macbook/Desktop/`，及时清理 `/tmp/` 等构建缓存。
- **工具命令规范**：使用 `/usr/bin/git`、`PYTHONDONTWRITEBYTECODE=1 python3 -B`；修改 `broadcast-runtime.js` 的 10 个源模块后必须执行 `python3 -B build-broadcast.py`。
- **Git 安全**：未经用户明确授权，严禁执行 `git push`（当前 `main` 与 `origin/main` 已对齐）。
- **不可破坏的测试契约**：
  - `tests/test_integrated_delivery.py:172`：同源 `POST /api/shutdown` 无需自定义 token。
  - `tests/fix-delivery-config.test.js:27,41`：允许合法 `wss://` 的 `?broker=` 透传，拒绝 `ws://`。
  - `tests/test_player_avatars_api.py:95-104`：`/api/draw-state` 省略 `?channel=` 时默认落入 `default::16`。
  - `tests/desktop-electron.test.js:67-72,115`：保留仓库内 `packaging/electron/desktop-home.html`（不打入 `05/`）。
  - `tests/s2-meeting-updates.test.js:364`：保留 `broadcast.js` 中 `if(location.hash)url.hash=location.hash;` 透传给 `obs.html`。
  - `tests/s2-meeting-updates.test.js:478`：`quick-auto-open` 默认 `false`。
  - `tests/bp-arbitration-network-resilience.test.js:596`：直接写入旧键 `k+'__conflict_snapshot'` 测试 `player.html`。
