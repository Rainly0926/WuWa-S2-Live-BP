/* 后台标签页防卡顿：浏览器会把被切到后台/被遮挡的标签页里 setTimeout(fn,0) 拉长到 1 秒甚至 1 分钟，
   而 MQTT 库每处理一条消息都要连续用到好几次 setTimeout(fn,0)，导播页一旦切到后台，
   选手“锁定角色”就要等好几秒到几十秒才被确认。这里把 0 延迟的 setTimeout 改走 MessageChannel
   （后台页面不会被限速），必须在 mqtt.min.js 之前加载。 */
(function (root) {
  'use strict';
  if (!root || root.__jiuyuFastTick || typeof root.MessageChannel !== 'function' || typeof root.setTimeout !== 'function') return;
  root.__jiuyuFastTick = true;
  try {
    const channel = new root.MessageChannel();
    const queue = new Map();
    let seq = 0x40000000;
    const nativeSet = root.setTimeout.bind(root);
    const nativeClear = root.clearTimeout.bind(root);
    channel.port1.onmessage = () => {
      const ids = Array.from(queue.keys());
      for (const id of ids) {
        const job = queue.get(id);
        if (!job) continue;
        queue.delete(id);
        try { job.fn.apply(root, job.args); }
        catch (error) { nativeSet(() => { throw error; }, 0); }
      }
    };
    root.setTimeout = function (fn, delay) {
      if (typeof fn === 'function' && !(Number(delay) > 0)) {
        const id = ++seq;
        queue.set(id, { fn, args: Array.prototype.slice.call(arguments, 2) });
        channel.port2.postMessage(0);
        return id;
      }
      return nativeSet.apply(root, arguments);
    };
    root.clearTimeout = function (id) {
      if (queue.delete(id)) return undefined;
      return nativeClear(id);
    };
  } catch (_) { /* 任何异常都退回浏览器默认行为 */ }
})(typeof window !== 'undefined' ? window : undefined);
