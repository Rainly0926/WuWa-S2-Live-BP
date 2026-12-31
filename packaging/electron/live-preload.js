'use strict';

let webFrame = null;
try {
  webFrame = require('electron').webFrame || null;
} catch (_) {}

// 在嵌入的直播间网页任何业务脚本运行前注入（document-start）：
// 1. 全平台常驻 visibilityState='visible'，防止后台待命槽位被平台 JS 主动暂停或断流；
// 2. 抖音域名下隐藏 WebCodecs VideoDecoder 并声明不支持 HEVC/H.265，清除旧 HEVC 能力缓存，
//    让抖音自动选用全 Windows 显卡/系统 100% 通用的 H.264 原画流（_or4.flv），
//    彻底消除 webcodecs-flv-player Worker 报错、页面卡死、以及无 HEVC 扩展电脑上的灰底暂停 ▶。
function buildLiveSlotInitScript() {
  return `(${function () {
    if (window.__jiuyuLiveKeepAlive) return;
    window.__jiuyuLiveKeepAlive = true;

    var host = '';
    try { host = String(location.hostname || '').toLowerCase(); } catch (_) {}
    var isDouyin = /(^|\.)(douyin\.com|iesdouyin\.com|amemv\.com)$/.test(host);

    // 1. 保持 Page Visibility 常驻 visible，后台待命路不被平台暂停
    try {
      Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return false; } });
      Object.defineProperty(document, 'webkitHidden', { configurable: true, get: function () { return false; } });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
    } catch (_) {}
    var blockVis = function (e) { try { e.stopImmediatePropagation(); } catch (_) {} };
    try {
      document.addEventListener('visibilitychange', blockVis, true);
      document.addEventListener('webkitvisibilitychange', blockVis, true);
    } catch (_) {}

    // 2. 抖音专用：禁用会触发 Electron 33 渲染卡死/Worker 报错的 WebCodecs 路径，并引导选用通用 H.264 原画
    if (isDouyin) {
      try {
        Object.defineProperty(window, 'VideoDecoder', { configurable: true, writable: true, value: undefined });
      } catch (_) {}

      var isHevc = function (val) {
        return /hvc1|hev1|hevc|h\.?265/i.test(String(val || ''));
      };
      try {
        if (window.MediaSource && typeof window.MediaSource.isTypeSupported === 'function') {
          var origMse = window.MediaSource.isTypeSupported.bind(window.MediaSource);
          window.MediaSource.isTypeSupported = function (mime) {
            if (isHevc(mime)) return false;
            return origMse(mime);
          };
        }
      } catch (_) {}
      try {
        if (window.HTMLMediaElement && window.HTMLMediaElement.prototype && typeof window.HTMLMediaElement.prototype.canPlayType === 'function') {
          var origCanPlay = window.HTMLMediaElement.prototype.canPlayType;
          window.HTMLMediaElement.prototype.canPlayType = function (mime) {
            if (isHevc(mime)) return '';
            return origCanPlay.call(this, mime);
          };
        }
      } catch (_) {}
      try {
        if (navigator.mediaCapabilities && typeof navigator.mediaCapabilities.decodingInfo === 'function') {
          var origDecInfo = navigator.mediaCapabilities.decodingInfo.bind(navigator.mediaCapabilities);
          navigator.mediaCapabilities.decodingInfo = function (cfg) {
            if (cfg && cfg.video && isHevc(cfg.video.contentType)) {
              return Promise.resolve({ supported: false, smooth: false, powerEfficient: false });
            }
            return origDecInfo(cfg);
          };
        }
      } catch (_) {}
      // 清除旧版本留存在持久化 客户端数据/ 里的抖音 HEVC 探测缓存（不动任何登录态）
      try {
        if (window.localStorage) {
          var keys = [];
          for (var i = 0; i < window.localStorage.length; i++) {
            var k = window.localStorage.key(i);
            if (k && /IS_SUPPORT_HEVC|live_h265|hevc_support|h265_support/i.test(k)) keys.push(k);
          }
          for (var j = 0; j < keys.length; j++) {
            try { window.localStorage.removeItem(keys[j]); } catch (_) {}
          }
        }
      } catch (_) {}
    }

    // 3. 记录人工操作，8 秒内尊重导播手动暂停/调画质
    var lastInteractAt = 0;
    var mark = function () { lastInteractAt = Date.now(); };
    try {
      window.addEventListener('pointerdown', mark, true);
      window.addEventListener('mousedown', mark, true);
      window.addEventListener('keydown', mark, true);
    } catch (_) {}

    function isActiveVideo(v) {
      if (!v) return false;
      if (v.src || v.srcObject) return true;
      try {
        if (v.buffered && v.buffered.length > 0) return true;
      } catch (_) {}
      return v.readyState > 0;
    }

    window.__jiuyuWakeVideo = function (forcePlay) {
      var userRecent = (Date.now() - lastInteractAt) < 8000;
      var vids = document.querySelectorAll('video');
      for (var i = 0; i < vids.length; i++) {
        var v = vids[i];
        if (!isActiveVideo(v) || v.ended || (!forcePlay && userRecent)) continue;
        try {
          if (!v.seeking && v.buffered && v.buffered.length > 0) {
            var lastRange = v.buffered.length - 1;
            var end = v.buffered.end(lastRange);
            var start = v.buffered.start(lastRange);
            // 仅在真正积压/落后来不及实时播放时才追帧，避免正常 3-4.8s 直播缓冲在切流或定时轮询时硬 seek 触发解码卡顿与重缓冲
            var driftLimit = forcePlay ? 4.8 : (window.__jiuyuSlotVisible === false ? 9.0 : 5.5);
            var targetEdge = forcePlay ? 1.2 : 1.4;
            if (Number.isFinite(end) && Number.isFinite(start) && (end - start) >= 1.5 && (end - v.currentTime) > driftLimit) {
              v.currentTime = Math.max(start, end - targetEdge);
            }
          }
        } catch (_) {}
        if (v.paused) {
          try {
            var p = v.play();
            if (p && typeof p.catch === 'function') p.catch(function () {});
          } catch (_) {}
        }
      }
    };

    // 4. 兜底自愈：若极少数房间原画仍无画面（如纯 H.265 无 H.264 原画且台前卡死超过 8 秒），自动尝试降档至蓝光/超清一次
    var stallTicks = 0;
    var autoDowngraded = false;
    function tryDouyinFallbackQuality() {
      if (!isDouyin || autoDowngraded) return;
      try {
        var bodyTxt = (document.body && document.body.innerText) ? document.body.innerText.slice(0, 600) : '';
        if (/直播已结束|暂未开播|主播已下播/.test(bodyTxt)) return;
        var nodes = document.querySelectorAll('div,span,li,p');
        var hasOriginActive = false;
        var fallbackTarget = null;
        var secondaryTarget = null;
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          if (!el || el.children.length > 0) continue;
          var txt = (el.textContent || '').trim();
          if (txt === '原画' && el.getBoundingClientRect().width > 0) hasOriginActive = true;
          if (txt === '蓝光' && !fallbackTarget) fallbackTarget = el;
          if (txt === '超清' && !secondaryTarget) secondaryTarget = el;
        }
        var target = fallbackTarget || secondaryTarget;
        if (hasOriginActive && target && typeof target.click === 'function') {
          autoDowngraded = true;
          target.click();
        }
      } catch (_) {}
    }

    setInterval(function () {
      try {
        window.__jiuyuWakeVideo(false);
        if (!isDouyin || !window.__jiuyuSlotVisible || (Date.now() - lastInteractAt) < 8000) {
          stallTicks = 0;
          return;
        }
        var vids = document.querySelectorAll('video');
        var hasHealthy = false;
        var hasCandidate = false;
        for (var i = 0; i < vids.length; i++) {
          var v = vids[i];
          if (!isActiveVideo(v)) continue;
          hasCandidate = true;
          if (v.readyState >= 2 && v.videoWidth > 0 && !v.paused) {
            hasHealthy = true;
            break;
          }
        }
        if (hasHealthy) {
          stallTicks = 0;
        } else if (hasCandidate) {
          stallTicks += 1;
          if (stallTicks >= 4) {
            stallTicks = 0;
            tryDouyinFallbackQuality();
          }
        }
      } catch (_) {}
    }, 2000);
  }.toString()})();`;
}

try {
  if (webFrame && typeof webFrame.executeJavaScript === 'function') {
    Promise.resolve(webFrame.executeJavaScript(buildLiveSlotInitScript(), true)).catch(() => {});
  }
} catch (_) {}

module.exports = { buildLiveSlotInitScript };
