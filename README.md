# 🏆 旧雨杯第二季S2 · 鸣潮个人竞速争霸赛直播 BP 系统

> **Wuthering Waves Individual Speedrun Tournament Live Ban/Pick & Broadcast System (Season 2)**  
> 专为《鸣潮》主播个人竞速争霸赛打造的全链路直播赛事 BP（Ban/Pick）、抽签、阵容展示与 OBS 导播视觉包装系统。

---

## ✨ 核心特性（主播直播赛事专属定制）

1. **🎮 全流程实时同步 BP 对决**
   - **导播总控台（[control.html](control.html)）**：裁判/主播一键掌控比赛阶段、比分、倒计时、禁选矫正、阵容锁定与切场指令。
   - **A / B 选手端（[player.html](player.html) / [玩家一启动.html](玩家一启动.html) / [玩家二启动.html](玩家二启动.html)）**：选手异地浏览器直连，低延迟完成角色禁用（Ban）与出战选择（Pick），支持本地 WebSocket 中继与云端双通道实时同步。
2. **📺 1920×1080 职业级 OBS 直播视觉包装**
   - **OBS 直播主画面（[obs.html](obs.html)）**：深海冰蓝与暗金赛事舞台风格，底部 5+4 双排角色卡、两侧 4 禁用位与实时倒计时。
   - **角色共鸣解放动态大片演出（`media/characters/`）**：选手锁定角色的瞬间，OBS 直播源自动触发全屏高清动态角色动画与音效演出。
   - **2.5 秒赛事专属切场转场（[transition.html](transition.html)）**：OBS 场景切换无缝遮罩，「旧雨杯第二季S2」中央视觉徽标演出。
3. **🎲 赛前分组抽签与赛后数据面板**
   - **A / B 组抽签系统（[draw_A.html](draw_A.html) / [draw_B.html](draw_B.html)）**：支持直播间公开抽签动画。
   - **阵容总览与赛果统计（[lineup.html](lineup.html) / [result.html](result.html) / [stats.html](stats.html) / [countdown.html](countdown.html)）**：开赛倒计时、最终阵容卡、胜负结算与角色出场率统计一应俱全。
   - **多平台同屏观赛（[stream.html](stream.html) / [vote.html](vote.html)）**：支持 B 站 / 抖音 / 虎牙 / 斗鱼同屏直播流聚合与观众胜率投票。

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
