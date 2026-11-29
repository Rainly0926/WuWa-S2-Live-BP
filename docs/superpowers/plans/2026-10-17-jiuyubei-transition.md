# 旧雨杯第二季S2转场 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建可在 OBS 中使用并能在浏览器中逐帧检查的旧雨杯第二季S2 2.5 秒赛事转场。

**Architecture:** `transition.html` 持有视觉层和单一时间轴；查询参数控制自动播放、循环和冻结时间。`transition-preview.html` 通过 iframe 驱动转场并提供背景、重播和关键帧检查。

**Tech Stack:** HTML、CSS、原生 JavaScript、Web Animations API、Google Chrome headless 验证。

---

### Task 1: 实现转场时间轴

**Files:**
- Create: `transition.html`

- [x] 构建透明 1920×1080 画布和左右遮挡面板。
- [x] 添加标题、能量环、HUD 刻度与速度线。
- [x] 使用 2500ms 单一时间轴同步所有图层。
- [x] 提供 `loop=1`、`autoplay=0` 与 `t=<毫秒>` 查询参数。

### Task 2: 实现人工预览

**Files:**
- Create: `transition-preview.html`

- [x] 添加模拟比赛画面背景。
- [x] 添加重播、暂停、关键帧和背景切换控制。
- [x] 显示 1250ms 推荐切场点和当前时间。

### Task 3: 验证与交付

**Files:**
- Create: `旧雨杯第二季S2转场使用说明.md`

- [x] 用无头 Chrome 截取 0ms、700ms、1250ms、1700ms、2500ms。
- [x] 检查完全遮挡区间和首尾透明状态。
- [x] 导出 1920×1080、60fps、2.5 秒 ProRes 4444 透明视频。
- [x] 在桌面浏览器打开预览页供用户直接检查。
