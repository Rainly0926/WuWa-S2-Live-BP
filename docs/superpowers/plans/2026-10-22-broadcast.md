# 旧雨杯第二季S2统一播出实现计划

**Goal:** 按截图完成简洁 BP、选手头像 VS、比赛准备三屏流程并实际运行。
**Architecture:** broadcast-model.js 校验独立播出状态；broadcast-session.js 负责本地及 MQTT 同步；broadcast.html 与 broadcast.js 渲染三屏；broadcast-controls.js 在播出预览和 control.html 提供同一套操作。broadcast-receiver.js 接收原 stream.html 信令，obs-clean.css 与独立音效文件降低旧页面装饰和音量。
**Tech Stack:** 原生 HTML/CSS/JS、现有 MQTT、WebRTC、Node 内置测试。

- [x] 备份现有源文件并核对哈希。
- [x] 先写 Node 行为测试，确认缺失实现而失败。测试默认 BP、切屏、无效状态、头像校验和旧状态兼容。
- [x] 实现播出模型、同步、三屏和控制台头像配置。
- [x] 简化 BP 装饰、机械音效及文案，接入两路投屏接收。
- [x] 执行 node --test tests/broadcast.test.js、node tests/characters-data.test.js 及所有内联/外部脚本语法检查。
- [x] 浏览器点击测试切屏、选角、名字与头像同步、刷新、缺图、窄屏；保留截图和明确现场联调边界。

工作在用户指定的现有隔离副本执行；该目录没有 Git 仓库，使用源码备份及哈希记录，不初始化仓库或提交。
