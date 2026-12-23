# 旧雨杯 S2 赛事直播 BP 系统 · Agent 交接文档（HANDOFF）

> 更新时间：2026-12-23 12:56 (Asia/Shanghai)
> 本次交接范围：**未修改任何业务代码**；已完成桌面五端 Windows 客户端重打包，并将本交接文档同步放置于交付目录与主仓库根目录。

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
默认比赛频道：`jiuyu_20261208_01c7bad68a99`（五端共享同一 `readKey` 与全部 4 个公钥，各端仅持本角色私钥，角色隔离）。
- `01-导播与组织者-旧雨杯.exe`（`director`）：导播台、BP 控台、抽签、赛前候场、同机 OBS、转场。
- `02-A方选手-旧雨杯.exe`（`a`）：锁定 P1 选角与 P1 投屏，双击即用。
- `03-B方选手-旧雨杯.exe`（`b`）：锁定 P2 选角与 P2 投屏，双击即用。
- `04-OBS单独电脑-旧雨杯.exe`（`obs`）：独立 OBS 电脑浏览器源（纯净播出、抽签播出、转场）。
- `05-导播原画网页播出窗/旧雨杯S2-原画网页播出窗.exe`（`obs`）：Electron 原生 16:9 播出窗，直接内嵌真实直播网页供 OBS/直播伴侣窗口采集。

---

## 2. 当前开发进度与已完成功能

### 主仓库 Round 1 + Round 2 安全与稳定性修复（已完成并全部通过测试，待提交 Git）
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

### 已完成的桌面重打包产物（2026-12-23 最新）
- 交付目录：`/Users/macbook/Desktop/旧雨杯S2-Windows四端EXE-正式版/`
- 压缩包：`/Users/macbook/Desktop/旧雨杯S2-Windows四端EXE-正式版.zip`
  - 大小：`469,810,697` bytes（484 entries，CRC 全清）
  - SHA-256：`b8067e14e925beb4f88f35d4602e380eb32739f6784ed95429279fd8edf22ddf`
- 包内文件（全部统一频道 `jiuyu_20261208_01c7bad68a99` 与共享 `readKey`，且均已注入最新 `sync-config.js` 安全模板）：
  - `01-导播与组织者-旧雨杯.exe`：`102,851,040 B`（`build=20261208-1CA4EE`, manifest `1501` 文件）
  - `02-A方选手-旧雨杯.exe`：`37,061,973 B`（`build=20261208-F48595`, manifest `1332` 文件）
  - `03-B方选手-旧雨杯.exe`：`37,061,978 B`（`build=20261208-95488E`, manifest `1332` 文件）
  - `04-OBS单独电脑-旧雨杯.exe`：`102,688,866 B`（`build=20261208-7978C2`, manifest `1476` 文件）
  - `05-导播原画网页播出窗/旧雨杯S2-原画网页播出窗.exe`：`188,831,232 B`（目录共 `400` 文件）
  - `使用说明-Windows-EXE版.txt`、`选手头像/`、`HANDOFF.md`

### 桌面二创激励结算系统（独立目录，不在主仓库）
- 路径：`/Users/macbook/Desktop/旧雨杯赛前二创激励-自动结算系统/`
  - `旧雨杯赛前二创激励-自动结算器.html`：已完成 Round 2 修复（恢复总池封顶 `rawRoundedCentsSum >= poolCents`、重写严格播放量解析器、补齐正数/日期/去重校验）；2,000 组随机 Fuzz **0 越界、0 负数/NaN**。
  - `旧雨杯赛前二创激励-自动结算表.xlsx`：已补齐 `<dimension>`、负值防护与 `sheet2` 汇总区间。
  - `使用说明.txt`：已同步公式数量与说明。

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

1. **Windows 真机验证（高优先级，未验证）**：`05-导播原画网页播出窗/ffmpeg.dll` 为 Electron 33.4.11 自带二进制，静态检查未看到完整 H.264/AAC 软解字符串，**必须在真实 Windows 10/11 机器实测抖音/快手/B站/虎牙/斗鱼画面播放、声音与扫码登录**，不得宣称已完成 Windows 真机测试。
2. **Git 尚未提交 / 推送**：主仓库 `main` 有 35 个已修改文件与 3 个未追踪文件，**未经用户明确同意不得 `git push`**。
3. **旧文档未同步**：`delivery/handbook/*.md` 与 `docs/比赛使用指南/*.html` 仍存在旧描述（角色数 60、旧按钮文案、旧模式说明等）；根目录旧快照 `00-千狐先看.html` 仍硬编码旧频道 `jiuyu_20261106_18ebc287a675`；`👉点我直接看-3步极简说明.html` 待整理。
4. **未追踪海报占位符**：`tournament-overview-poster.html:639` 仍有 `QQ 群：待填群号`（未追踪文件，按需决定是否保留或补齐）。
5. **需求口径冲突待用户拍板**：`broadcast-controls.js:196` 中 `quick-auto-open` 默认关闭，与 `tests/s2-meeting-updates.test.js:478` 断言一致，但若用户希望切直播自动弹外窗需同步修改代码与测试。
6. **二创激励 Excel 可选优化**：`sheet1!G10` 动态标题公式及 `sheet2` 重复/差值提示可按需补齐；`parseViewsInput` 当前按严格词法对 `"10万+5000"` 返回 `0`（不误猜）。
7. **后台定时审核任务仍在运行**：对话内存在 cron 任务 `fd396015-9500-4e3c-9b56-c33e90a681ec/task-6471`（`*/20 * * * *`），若无需继续审核请由用户在原会话叫停或新会话知悉。
8. **独立抽签 ZIP 未重打**：`/Users/macbook/Desktop/旧雨杯S2-独立抽签应用.zip` 尚未用更新后的 `packaging/jiuyu-draw-standalone/main.go`（已增加分桶与 `events[]`）重新构建。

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

## 6. 当前 Git 分支及未提交的修改

- **当前分支**：`main`（追踪 `origin/main` = `https://github.com/Rainly0926/WuWa-S2-Live-BP`）
- **当前 HEAD**：`f1bd29b fix(checkout): eliminate 05 cookie reload loop, harden Win DPI/proxy/crash recovery & fix player remote edge cases`
- **其他本地分支**：`feat/crab-sponsor-full-flow` @ `b04c2ec`
- **未提交改动统计**：`35 files changed, 1358 insertions(+), 406 deletions(-)` + `3` 个未追踪文件（另新增本文件 `HANDOFF.md`）。

已修改（`M`）：
`bp-arena.js`、`bp-authority.js`、`bp-rules.js`、`broadcast-controls.js`、`broadcast-receiver.js`、`broadcast-runtime.js`、`broadcast.css`、`broadcast.js`、`control.html`、`delivery/build_handoff.py`、`draw-sync.js`、`draw.html`、`draw_A_obs.html`、`draw_B_obs.html`、`draw_obs.html`、`live-media.js`、`live_server.py`、`obs.html`、`packaging/build_windows_sfx_exes.py`、`packaging/electron/live-resolver.js`、`packaging/electron/live-view-manager.js`、`packaging/electron/main.js`、`packaging/electron/patch_exe_meta.js`、`packaging/electron/server.js`、`packaging/jiuyu-draw-standalone/main.go`、`packaging/jiuyu-launcher/main.go`、`player.html`、`replay.html`、`result.html`、`start.html`、`stats.html`、`stream-signaling.js`、`sync-config.js`、`sync-security.js`、`theme-wuwa-deep.css`

未追踪（`??`）：
- `tests/round1-audit-regressions.test.js`
- `tests/round2-audit-regressions.test.js`
- `tournament-overview-poster.html`（历史预留文件）
- `HANDOFF.md`（本次新增）

---

## 7. 测试状态与下一步计划

### 已验证通过的测试（2026-12-23）
- `node --test tests/*.test.js`：**309/309 PASS**（含 `round1-audit-regressions.test.js` 6/6、`round2-audit-regressions.test.js` 7/7）。
- `PYTHONDONTWRITEBYTECODE=1 python3 -B -m unittest discover -s tests -p "test_*.py" -q`：**90/90 PASS**。
- `go test ./...`（`packaging/jiuyu-launcher` 与 `packaging/jiuyu-draw-standalone`）：**PASS**。
- `live_server.py` 黑盒验证：**PASS**（`a%00.png` 403、非 JSON 先于 413 返回 400、慢速超大请求体 `0.50s` 内断开释放、NAT64/IPv4-compat 拦截、分桶 draw-state）。
- 重打包产物验证：**PASS**（外层 ZIP 484 entries CRC 清零、`01–04` MZ/CRC/manifest SHA-256 全清且统一频道 `jiuyu_20261208_01c7bad68a99`、`05` 已包含 Round 2 修复）。
- 桌面二创激励 HTML（2,000 组随机 Fuzz）：**0 越界、0 负数/NaN**。

### 下一步开发计划
1. **在 Windows 10/11 真机实测**新版 `05-导播原画网页播出窗`（抖音/快手/B站/虎牙/斗鱼加载、声音、画质、扫码登录、DPI 缩放、OBS 窗口采集）。
2. 用户确认后提交并推送主仓库 `main`（清理或确认 `tournament-overview-poster.html` 是否纳入提交）。
3. 同步更新 `delivery/handbook/*.md` 并通过 `docs/build_role_guides.py` 重新生成 `docs/比赛使用指南/*.html`，处理旧频道快照 `00-千狐先看.html`。
4. 按需重打 `旧雨杯S2-独立抽签应用.zip`。

---

## 8. 必须遵守的开发规范与约束

- **沟通规范**：一律使用中文，结论先行，简洁直接，不列 A/B/C/D 选择题；严禁编造未执行的测试（尤其是 Windows 真机测试）。
- **交付路径规范**：所有最终交付物默认输出到 `/Users/macbook/Desktop/`，及时清理 `/tmp/` 等构建缓存。
- **工具命令规范**：使用 `/usr/bin/git`、`PYTHONDONTWRITEBYTECODE=1 python3 -B`；修改 `broadcast-runtime.js` 的 10 个源模块后必须执行 `python3 -B build-broadcast.py`。
- **Git 安全**：未经用户明确授权，严禁执行 `git push`。
- **不可破坏的测试契约**：
  - `tests/test_integrated_delivery.py:172`：同源 `POST /api/shutdown` 无需自定义 token。
  - `tests/fix-delivery-config.test.js:27,41`：允许合法 `wss://` 的 `?broker=` 透传，拒绝 `ws://`。
  - `tests/test_player_avatars_api.py:95-104`：`/api/draw-state` 省略 `?channel=` 时默认落入 `default::16`。
  - `tests/desktop-electron.test.js:67-72,115`：保留仓库内 `packaging/electron/desktop-home.html`（不打入 `05/`）。
  - `tests/s2-meeting-updates.test.js:364`：保留 `broadcast.js` 中 `if(location.hash)url.hash=location.hash;` 透传给 `obs.html`。
  - `tests/s2-meeting-updates.test.js:478`：`quick-auto-open` 默认 `false`。
  - `tests/bp-arbitration-network-resilience.test.js:596`：直接写入旧键 `k+'__conflict_snapshot'` 测试 `player.html`。
