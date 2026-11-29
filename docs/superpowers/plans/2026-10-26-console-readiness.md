# 赛前操作台与分角色说明 Implementation Plan

**Goal:** 把最新设计副本整理为选手和导播能独立使用、能按说明彩排的清晰界面。

**Architecture:** 保留原HTML/JS状态和同步模块，独立控制台样式与导航增强。控制页的主任务优先显示，低频播出配置折叠；说明分别提供离线HTML与Markdown。

**Tech Stack:** 原生HTML/CSS/JavaScript、Python本机服务、Node/Python回归、Chrome与浏览器实测。

- [x] 核对实际角色入口和网络限制，研究公开鸣潮赛事参考；文档由独立工作者负责。
- [x] 先复现选手确认不写时间线的错误，最小修复player.html，跑选手/BP/控制回归。
- [x] 新建console.css；control.html、studio.html增加统一导航/页头，姓名提前、标签可访问、配置折叠。保留既有ID及handler。
- [x] broadcast-controls.js按直播操作与候场分组；console-ui.js只负责保留频道的导航和本机/远程上下文。
- [x] 为四份角色说明生成可打开HTML，设置帮助入口；核对步骤与实际按钮。
- [x] 重建broadcast-runtime.js，跑全套89项以上Node与26项Python；浏览器覆盖导播、P1、P2、播出同链路及手机窄屏。
- [x] 保存实际截图、说明和已验证/未验证边界；若便携构建依赖齐备，输出最新赛前预览包并完整性校验，标明Windows实机未验证。
