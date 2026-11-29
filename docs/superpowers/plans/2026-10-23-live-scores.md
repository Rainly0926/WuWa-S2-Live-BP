# 实时比分实施计划

**目标：** 六队比分输入即同步，无需保存按钮。

**实现：** 在 broadcast-controls.js 的 input 事件中校验正在编辑的字段，使用最新 Session 队伍数组构造单队更新；无效输入保留草稿。broadcast-session.js 返回本地保存结果，以便展示失败提示。保留当前模型与同步协议。

- [x] 修改 tests/broadcast-controls.test.js，验证 input 后立即读到比分、字段清空/无效值、单队更新隔离、失焦远端状态及失败提示；修改 tests/broadcast-session.test.js 验证保存结果和真实持久化失败。
- [x] 执行上述两组测试，确认新行为在旧实现下失败。
- [x] 修改 broadcast-controls.js：移除保存按钮，绑定每字段即时提交/失焦恢复，显示输入错误和实时状态；broadcast.css 添加错误字段样式。修改 Session.set 返回保存结果。
- [x] 重新生成 broadcast-runtime.js，运行 Node 全部回归与语法检查。
- [x] 在 Chrome 隔离测试标签页修改比分，验证已打开播出页自动更新、清空与刷新恢复；留存截图。
- [x] 更新两份使用说明与便携包文本，生成新 ZIP，执行已有完整性/资源引用/源码一致性/包内后台检查。

当前工程无 Git 仓库；保留 work/before-live-scores 文件备份，在当前会话直接执行。
