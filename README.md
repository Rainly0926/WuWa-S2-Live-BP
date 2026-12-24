# 🏆 旧雨杯 · 鸣潮个人竞速争霸赛直播 BP 系统 (`2026.12.08-wuwa63`)

> **Wuthering Waves Individual Speedrun Tournament Live Ban/Pick & Broadcast System (Season 2)**  
> 专为《鸣潮》主播个人竞速争霸赛打造的全链路直播赛事 BP（Ban/Pick）、抽签、阵容展示与 OBS 导播视觉包装系统。

---

## Windows 五端公开版

[下载 Windows x64 五端公开版 ZIP（约 470 MB）](https://github.com/Rainly0926/WuWa-S2-Live-BP/releases/download/windows-s2-2026.12.08-wuwa63-public.1/JiuyuCup-S2-Windows-Five-Clients-Public.zip)

1. **启动**。完整解压后双击对应的 EXE。01 是导播端，02 和 03 分别是 A 方和 B 方选手端，04 是独立 OBS 端，05 是原画播出窗。请保留 05 的整个文件夹。直接启动默认进入本机彩排。
2. **联机**。由组织者用 Chrome 或 Edge 打开包内的 `生成联机配置.html`，生成一组配置并按角色分发。各端保留 JSON 文件名，放到对应 EXE 同一目录，然后重启客户端。

---

## ✨ 核心特性（2026.12.08 正式版）

1. **🎮 全角色 62 人池 + 双赛制实时同步 BP 对决**
   - **62 名角色全收录**：完整覆盖至《鸣潮》3.8 莉莉（衍射）及 4.0 已公布实机/PV 角色安娜（热熔），选手端新增「4代C」筛选；全流程统一 `768×768` 高清标准化头像（BP / VS 候场 / 热身 / 实况 / 赛果 / 转场 / 选角网格）。
   - **双赛制完整支持**：16 强常规两轮 BP（每方 4 Ban / 9 Pick）与决胜局 3-3-3 纯 Pick 模式一键切换。
   - **导播总控台（[control.html](control.html) / [studio.html](studio.html)）**：掌控比赛阶段、比分、倒计时、禁选矫正、嘉宾比分预测、阵容锁定与切场指令。
   - **A / B 选手端（[player.html](player.html) / [玩家一启动.html](玩家一启动.html) / [玩家二启动.html](玩家二启动.html)）**：异地浏览器直连低延迟禁选，支持本地中继与云端加密签名同步。
2. **📺 1920×1080 职业级 OBS 直播视觉包装**
   - **OBS 统一播出舞台（[broadcast.html](broadcast.html) / [obs.html](obs.html)）**：深海冰蓝广播级实况 HUD、VS 九组高清对阵候场、赛前嘉宾比分预测、双路选手实况画面、赛果公布与高清放大提亮底部合作展示条（螃蟹账号 / 蓝桉互娱 / 旧雨杯 / Rainly 雨棋）。
   - **角色共鸣解放动态演出（`media/characters/`）**：62 名角色全配官方立绘与字幕，61 名含中文语音（4.0 未实装语音角色平滑静默演出不报错）。
   - **2.5 秒赛事专属切场转场（[transition.html](transition.html)）**：OBS 场景切换无缝门闸遮罩与角色头像联动。
3. **🎲 赛前分组抽签与安全分角色交付**
   - **A / B 组抽签系统（[draw_A.html](draw_A.html) / [draw_B.html](draw_B.html)）**：支持直播间公开抽签动画。
   - **零私钥泄露源码规范**：源码仓库默认离线无密钥（`sync-config.js`），通过 `delivery/build_handoff.py` 按场次生成独立 ECDSA P-256 角色签名密钥与 AES-GCM 加密频道。

---

## 🚀 快速启动指南

### 方式一：本地一键启动（推荐导播 / 主播使用）

在项目根目录启动本机网页与直播来源服务：

```bash
python3 live_server.py
```

打开 `http://127.0.0.1:8765/studio.html` 进入导播工作台。端口被占用时可用 `--port` 指定端口，并在地址中使用相同端口。

Windows 参赛人员使用各自角色包里的 `启动-Windows.bat`。维护者可按 [分角色打包说明](delivery/README.md) 从源码生成完整交付包。

### 方式二：OBS 浏览器源接入参数

在 OBS Studio 中新建 **「浏览器源 (Browser Source)」**：
- **宽度 (Width)**：`1920`
- **高度 (Height)**：`1080`
- **主 BP 直播画面 URL**：`http://127.0.0.1:8765/obs.html`
- **专属转场画面 URL**：`http://127.0.0.1:8765/transition.html`

---

## 📂 项目目录结构

```text
├── control.html               # 导播/裁判总控台
├── obs.html                   # OBS 1920x1080 直播 BP 主舞台画面
├── player.html                # 选手端 BP 操作界面（支持 ?side=A / ?side=B）
├── transition.html            # 旧雨杯第二季S2 · OBS 专属切场转场动画
├── draw_A.html / draw_B.html  # A组 / B组赛前抽签界面
├── lineup.html                # 双方锁定阵容展示页
├── countdown.html             # 直播开赛倒计时页
├── result.html / stats.html   # 赛果公布与角色 BP 数据统计页
├── stream.html / vote.html    # 多直播流同屏工作台与观众互动投票
├── live_server.py             # 本机网页服务和直播来源解析
├── sync-config.js             # 多端实时同步通信核心模块
├── theme-wuwa-deep.css        # 鸣潮深海暗金赛事视觉主题样式
├── images/                    # 鸣潮全角色立绘头像、属性图标与赛事 UI 素材
├── media/characters/          # 角色锁定全屏动态视频与音效资源
├── packaging/                 # Windows 免安装便携版打包脚本
└── docs/比赛使用指南/          # 主办方、导播与选手分角色操作手册
```

---

## 📖 分角色详细文档

- [👉 点我直接看 · 3步极简说明](👉点我直接看-3步极简说明.html)
- [主办方与导播 Windows 使用指南](docs/比赛使用指南/主办方Windows使用指南.md)
- [参赛选手使用指南](docs/比赛使用指南/选手使用指南.md)
- [赛事视觉与产品规范 (PRODUCT.md)](PRODUCT.md)
