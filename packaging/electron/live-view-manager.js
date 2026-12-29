'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LIVE_PARTITION = 'persist:live-embed';
const LIVE_PRELOAD_PATH = path.join(__dirname, 'live-preload.js');
const DEFAULT_STANDBY_BOUNDS = { x: 0, y: 0, width: 1280, height: 720 };
const LOGIN_URLS = {
  douyin: 'https://live.douyin.com/',
  kuaishou: 'https://live.kuaishou.com/',
  bilibili: 'https://live.bilibili.com/',
  huya: 'https://www.huya.com/',
  douyu: 'https://www.douyu.com/',
};
const ALLOWED_LIVE_HOST_RE = /(^|\.)(douyin\.com|iesdouyin\.com|kuaishou\.com|gifshow\.com|chenzhongtech\.com|kwai\.com|bilibili\.com|b23\.tv|huya\.com|douyu\.com|webcast\.amemv\.com)$/i;
const ALLOWED_AUTH_POPUP_HOST_RE = /(^|\.)(douyin\.com|iesdouyin\.com|bytedance\.com|bytedance\.net|snssdk\.com|toutiao\.com|zijieapi\.com|amemv\.com|kuaishou\.com|gifshow\.com|chenzhongtech\.com|kwai\.com|bilibili\.com|b23\.tv|geetest\.com|huya\.com|yy\.com|douyu\.com|qq\.com|weixin\.qq\.com|weibo\.com)$/i;
const AUTH_COOKIE_PLATFORMS = {
  sessionid: 'douyin',
  sessionid_ss: 'douyin',
  passport_auth_status: 'douyin',
  SESSDATA: 'bilibili',
  bili_jct: 'bilibili',
  passToken: 'kuaishou',
  'kuaishou.live.bfb1s': 'kuaishou',
  yyuid: 'huya',
  udb_biztoken: 'huya',
  acf_auth: 'douyu',
  acf_uid: 'douyu',
};
const AUTH_COOKIE_DOMAIN_RE = {
  douyin: /douyin\.com|iesdouyin\.com/,
  bilibili: /bilibili\.com/,
  kuaishou: /kuaishou\.com|gifshow\.com/,
  huya: /huya\.com|yy\.com/,
  douyu: /douyu\.com/,
};
const AUTH_LOGIN_GRACE_MS = 5000;
const AUTH_PLATFORM_RELOAD_COOLDOWN_MS = 6000;
const SLOT_CRASH_WINDOW_MS = 60000;
const SLOT_CRASH_MAX_RETRIES = 3;
const LIVE_ACCEPT_LANGUAGE = 'zh-CN,zh;q=0.9';
const LIVE_ACCEPT_LANGUAGE_LIST = 'zh-CN,zh';

// 注入直播间页面：保持 Page Visibility 常驻 visible，防止后台待命的那一路被平台 JS 暂停或断流；
// 并在切回台前瞬间自动续播 + 追平积压缓冲区到最新实时帧，消除 A/B 切直播间卡顿与卡在暂停 ▶。
const LIVE_KEEPALIVE_SCRIPT = `(function(){
  if (window.__jiuyuLiveKeepAlive) return;
  window.__jiuyuLiveKeepAlive = true;
  var lastInteractAt = 0;
  var mark = function(){ lastInteractAt = Date.now(); };
  window.addEventListener('pointerdown', mark, true);
  window.addEventListener('mousedown', mark, true);
  window.addEventListener('keydown', mark, true);
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, get: function(){ return false; } });
    Object.defineProperty(document, 'webkitHidden', { configurable: true, get: function(){ return false; } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: function(){ return 'visible'; } });
  } catch (_) {}
  var blockVis = function(e){ try { e.stopImmediatePropagation(); } catch (_) {} };
  document.addEventListener('visibilitychange', blockVis, true);
  document.addEventListener('webkitvisibilitychange', blockVis, true);
  window.__jiuyuWakeVideo = function(forcePlay){
    var userRecent = (Date.now() - lastInteractAt) < 8000;
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      if (!v || (!v.src && !v.srcObject && (!v.buffered || !v.buffered.length))) continue;
      try {
        if (v.buffered && v.buffered.length > 0) {
          var end = v.buffered.end(v.buffered.length - 1);
          var start = v.buffered.start(0);
          if (Number.isFinite(end) && (end - v.currentTime) > 2.5) {
            v.currentTime = Math.max(start, end - 0.5);
          }
        }
      } catch (_) {}
      if (v.paused && !v.ended && (forcePlay || !userRecent)) {
        try { var p = v.play(); if (p && typeof p.catch === 'function') p.catch(function(){}); } catch (_) {}
      }
    }
  };
  setInterval(function(){ try { window.__jiuyuWakeVideo(false); } catch (_) {} }, 2000);
})();`;

const LIVE_WAKE_NOW_SCRIPT = `(function(){
  try {
    window.__jiuyuSlotVisible = true;
    if (typeof window.__jiuyuWakeVideo === 'function') { window.__jiuyuWakeVideo(true); return; }
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      if (!v) continue;
      try {
        if (v.buffered && v.buffered.length > 0) {
          var end = v.buffered.end(v.buffered.length - 1);
          var start = v.buffered.start(0);
          if (Number.isFinite(end) && Number.isFinite(start) && (end - start) > 0.5 && (end - v.currentTime) > 1.8) {
            v.currentTime = Math.max(start, end - 0.35);
          }
        }
      } catch (_) {}
      if (v.paused && !v.ended) {
        var p = v.play(); if (p && typeof p.catch === 'function') p.catch(function(){});
      }
    }
  } catch (_) {}
})();`;

const LIVE_MARK_HIDDEN_SCRIPT = `(function(){ try { window.__jiuyuSlotVisible = false; } catch (_) {} })();`;

function runSlotScript(wc, script) {
  if (!wc || wc.isDestroyed?.() || typeof wc.executeJavaScript !== 'function') return;
  try {
    Promise.resolve(wc.executeJavaScript(script, true)).catch(() => {});
  } catch (_) {}
}
const ALLOWED_LIVE_PERMISSIONS = new Set([
  'fullscreen',
  'mediaKeySystem',
  'pointerLock',
  'storage-access',
  'top-level-storage-access',
  'clipboard-sanitized-write',
]);

function isAllowedLiveEmbedUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const s = rawUrl.trim();
  if (!s || s.length > 4000) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return ALLOWED_LIVE_HOST_RE.test((u.hostname || '').toLowerCase());
  } catch (_) {
    return false;
  }
}

function isAllowedAuthPopupUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const s = rawUrl.trim();
  if (!s || s.length > 4000) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return ALLOWED_AUTH_POPUP_HOST_RE.test((u.hostname || '').toLowerCase());
  } catch (_) {
    return false;
  }
}

function detectPlatformFromUrl(rawUrl) {
  const s = String(rawUrl || '').toLowerCase();
  if (/bilibili\.com|b23\.tv/.test(s)) return 'bilibili';
  if (/kuaishou\.com|gifshow\.com|chenzhongtech\.com|kwai\.com/.test(s)) return 'kuaishou';
  if (/huya\.com/.test(s)) return 'huya';
  if (/douyu\.com/.test(s)) return 'douyu';
  if (/douyin\.com|iesdouyin\.com|amemv\.com/.test(s)) return 'douyin';
  return '';
}

function extractChromeMajor(ua) {
  const m = String(ua || '').match(/Chrome\/(\d{2,3})\b/i);
  return m ? m[1] : '130';
}

function sanitizeDesktopChromeUA(ua) {
  const raw = String(ua || '');
  const major = extractChromeMajor(raw);
  let osToken = 'Windows NT 10.0; Win64; x64';
  if (/Macintosh/i.test(raw)) {
    osToken = 'Macintosh; Intel Mac OS X 10_15_7';
  } else if (/Linux/i.test(raw) && !/Android/i.test(raw)) {
    osToken = 'X11; Linux x86_64';
  }
  return `Mozilla/5.0 (${osToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function createLiveViewManager(electronMod, opts = {}) {
  const { BrowserWindow, WebContentsView, BrowserView, session, Menu } = electronMod;
  const resolveIconPath = typeof opts.resolveIconPath === 'function' ? opts.resolveIconPath : () => undefined;
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const hostMap = new WeakMap();
  const hostBoundsMap = new WeakMap();
  const hostWindows = new Set();
  let loginWindow = null;
  let loginOpenedAt = 0;
  let loginClosedAt = 0;
  let loginPlatform = 'douyin';
  let authSyncedDuringLogin = false;
  let authReloadTimer = null;
  let pendingReloadPlatforms = new Set();
  const lastAuthCookieValues = new Map();
  const lastPlatformReloadAt = new Map();
  let sessionConfigured = false;
  let cleanUA = '';
  let chromeMajor = '130';

  function flushLiveCookies(sess) {
    try {
      if (sess && sess.cookies && typeof sess.cookies.flushStore === 'function') {
        sess.cookies.flushStore().catch(() => {});
      }
    } catch (_) {}
  }

  function isLoginWindowActiveOrRecent() {
    if (loginWindow && !loginWindow.isDestroyed()) return true;
    return loginClosedAt > 0 && (Date.now() - loginClosedAt) <= AUTH_LOGIN_GRACE_MS;
  }

  function isMeaningfulAuthCookieValue(name, value) {
    const v = String(value || '').trim();
    if (!v) return false;
    if (name === 'passport_auth_status' && /^(0|false|null|undefined)$/i.test(v)) return false;
    return true;
  }

  function reloadActiveSlots(platformFilter) {
    if (platformFilter) lastPlatformReloadAt.set(platformFilter, Date.now());
    for (const hostWin of Array.from(hostWindows)) {
      if (!hostWin || hostWin.isDestroyed()) {
        hostWindows.delete(hostWin);
        continue;
      }
      const slots = hostMap.get(hostWin);
      if (!slots) continue;
      for (const [slotNum, entry] of slots.entries()) {
        if (!entry || !entry.url || !entry.webContents || entry.webContents.isDestroyed()) continue;
        if (platformFilter) {
          const p = detectPlatformFromUrl(entry.url);
          if (p !== platformFilter) continue;
        }
        emitStatus(hostWin, slotNum, 'loading', '');
        entry.webContents.loadURL(entry.url, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      }
    }
  }

  function scheduleAuthSyncReload(platform) {
    if (platform) pendingReloadPlatforms.add(platform);
    if (authReloadTimer) clearTimeout(authReloadTimer);
    authReloadTimer = setTimeout(() => {
      authReloadTimer = null;
      const sess = getLiveSession();
      flushLiveCookies(sess);
      const platforms = Array.from(pendingReloadPlatforms);
      pendingReloadPlatforms.clear();
      if (loginWindow && !loginWindow.isDestroyed()) authSyncedDuringLogin = true;
      const now = Date.now();
      if (platforms.length === 0) {
        reloadActiveSlots('');
      } else {
        for (const p of platforms) {
          const prev = lastPlatformReloadAt.get(p) || 0;
          if (now - prev < AUTH_PLATFORM_RELOAD_COOLDOWN_MS) continue;
          reloadActiveSlots(p);
        }
      }
    }, 800);
  }

  function getLiveSession() {
    const sess = session.fromPartition(LIVE_PARTITION);
    if (!sessionConfigured) {
      sessionConfigured = true;
      const rawUA = typeof sess.getUserAgent === 'function' ? sess.getUserAgent() : '';
      chromeMajor = extractChromeMajor(rawUA);
      cleanUA = sanitizeDesktopChromeUA(rawUA);
      try { sess.setUserAgent(cleanUA, LIVE_ACCEPT_LANGUAGE_LIST); } catch (_) {}
      try {
        if (sess.webRequest && typeof sess.webRequest.onBeforeRequest === 'function') {
          // 抖音 webcodecs-flv-player 脚本会导致 Electron 33.4.11 渲染线程完全卡死（白屏无响应）；
          // 拦截后页面自动回退至标准 MSE FLV/HLS <video> 播放，画质菜单、音量与弹幕均正常。
          sess.webRequest.onBeforeRequest(
            {
              urls: [
                '*://*.bytetos.com/*webcodecs-flv-player*',
                '*://*.douyinstatic.com/*webcodecs-flv-player*',
                '*://*.bytegoofy.com/*webcodecs-flv-player*',
                '*://*.bytescm.com/*webcodecs-flv-player*',
                '*://*.byted-static.com/*webcodecs-flv-player*',
                '*://*.bytedance.com/*webcodecs-flv-player*',
                '*://*.douyin.com/*webcodecs-flv-player*',
                '*://*.amemv.com/*webcodecs-flv-player*',
              ],
            },
            (details, callback) => {
              try { onLog('live-block-webcodecs', String(details.url || '').slice(0, 180)); } catch (_) {}
              callback({ cancel: true });
            }
          );
        }
      } catch (_) {}
      try {
        if (sess.webRequest && typeof sess.webRequest.onBeforeSendHeaders === 'function') {
          const secChUaVal = `"Chromium";v="${chromeMajor}", "Google Chrome";v="${chromeMajor}", "Not?A_Brand";v="99"`;
          const secChFullVal = `"Chromium";v="${chromeMajor}.0.0.0", "Google Chrome";v="${chromeMajor}.0.0.0", "Not?A_Brand";v="99.0.0.0"`;
          sess.webRequest.onBeforeSendHeaders((details, callback) => {
            const headers = { ...(details.requestHeaders || {}) };
            let sawAcceptLang = false;
            for (const k of Object.keys(headers)) {
              const low = k.toLowerCase();
              if (low === 'user-agent') {
                delete headers[k];
              } else if (low === 'sec-ch-ua') {
                headers[k] = secChUaVal;
              } else if (low === 'sec-ch-ua-full-version-list') {
                headers[k] = secChFullVal;
              } else if (low === 'sec-ch-ua-full-version') {
                headers[k] = `"${chromeMajor}.0.0.0"`;
              } else if (low === 'accept-language') {
                sawAcceptLang = true;
                if (!/zh-cn/i.test(String(headers[k] || ''))) headers[k] = LIVE_ACCEPT_LANGUAGE;
              }
            }
            headers['User-Agent'] = cleanUA;
            if (!sawAcceptLang) headers['Accept-Language'] = LIVE_ACCEPT_LANGUAGE;
            callback({ requestHeaders: headers });
          });
        }
      } catch (_) {}
      try {
        if (typeof sess.setPermissionRequestHandler === 'function') {
          sess.setPermissionRequestHandler((_wc, permission, callback) => {
            callback(ALLOWED_LIVE_PERMISSIONS.has(permission));
          });
        }
      } catch (_) {}
      try {
        if (sess.cookies && typeof sess.cookies.on === 'function') {
          sess.cookies.on('changed', (_event, cookie, _cause, removed) => {
            if (!cookie || !cookie.name) return;
            const plat = AUTH_COOKIE_PLATFORMS[cookie.name];
            if (!plat) return;
            const dom = String(cookie.domain || '').toLowerCase();
            const domRe = AUTH_COOKIE_DOMAIN_RE[plat];
            if (domRe && !domRe.test(dom)) return;
            const cacheKey = `${dom}|${cookie.name}`;
            if (removed || !isMeaningfulAuthCookieValue(cookie.name, cookie.value)) {
              lastAuthCookieValues.delete(cacheKey);
              return;
            }
            const nextVal = String(cookie.value);
            const prevVal = lastAuthCookieValues.get(cacheKey);
            if (prevVal === nextVal) return;
            lastAuthCookieValues.set(cacheKey, nextVal);
            // 非登录窗交互期间收到的后台 Cookie 续期只静默刷盘，绝不强刷正在直播的槽位，避免死循环或比赛黑屏
            if (!isLoginWindowActiveOrRecent()) {
              flushLiveCookies(sess);
              return;
            }
            scheduleAuthSyncReload(plat);
          });
        }
      } catch (_) {}
    }
    return sess;
  }

  function createNativeView() {
    getLiveSession();
    const webPreferences = {
      partition: LIVE_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    };
    if (fs.existsSync(LIVE_PRELOAD_PATH)) {
      webPreferences.preload = LIVE_PRELOAD_PATH;
    }
    if (typeof WebContentsView === 'function') {
      const view = new WebContentsView({ webPreferences });
      // Electron 33 WebContentsView 默认背景为纯白，加载或切流前强制改为深色避免刺眼白屏
      if (typeof view.setBackgroundColor === 'function') {
        try { view.setBackgroundColor('#06101c'); } catch (_) {}
      }
      return { view, kind: 'WebContentsView', webContents: view.webContents };
    }
    const view = new BrowserView({ webPreferences });
    if (typeof view.setBackgroundColor === 'function') {
      try { view.setBackgroundColor('#06101c'); } catch (_) {}
    }
    return { view, kind: 'BrowserView', webContents: view.webContents };
  }

  function attachView(hostWin, entry) {
    if (entry.attached) return;
    if (entry.kind === 'WebContentsView' && hostWin.contentView) {
      hostWin.contentView.addChildView(entry.view);
    } else if (typeof hostWin.addBrowserView === 'function') {
      hostWin.addBrowserView(entry.view);
    }
    entry.attached = true;
  }

  function detachView(hostWin, entry) {
    if (!entry.attached) return;
    try {
      if (entry.kind === 'WebContentsView' && hostWin.contentView) {
        hostWin.contentView.removeChildView(entry.view);
      } else if (typeof hostWin.removeBrowserView === 'function') {
        hostWin.removeBrowserView(entry.view);
      }
    } catch (_) {}
    entry.attached = false;
  }

  function setViewVisible(hostWin, entry, visible) {
    if (entry.kind === 'WebContentsView' && typeof entry.view.setVisible === 'function') {
      if (!entry.attached) attachView(hostWin, entry);
      entry.view.setVisible(Boolean(visible));
    } else {
      if (visible) attachView(hostWin, entry);
      else detachView(hostWin, entry);
    }
  }

  function emitStatus(hostWin, slot, state, message) {
    if (!hostWin || hostWin.isDestroyed()) return;
    try {
      hostWin.webContents.send('jiuyu:live-view-status', { slot, state, message: message || '' });
    } catch (_) {}
  }

  function getHostSlots(hostWin) {
    let slots = hostMap.get(hostWin);
    if (!slots) {
      slots = new Map();
      hostMap.set(hostWin, slots);
      hostWindows.add(hostWin);
      hostWin.once('closed', () => destroyForWindow(hostWin));
    }
    return slots;
  }

  const activeAuthPopups = new Set();

  function trackAuthPopup(childWin) {
    if (!childWin) return;
    activeAuthPopups.add(childWin);
    try {
      childWin.on?.('closed', () => activeAuthPopups.delete(childWin));
    } catch (_) {}
  }

  function makeAuthPopupOptions(parentWin = null) {
    const opts = {
      width: 560,
      height: 700,
      icon: resolveIconPath(),
      autoHideMenuBar: true,
      webPreferences: {
        partition: LIVE_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    };
    if (parentWin && !parentWin.isDestroyed?.()) opts.parent = parentWin;
    return {
      action: 'allow',
      overrideBrowserWindowOptions: opts,
    };
  }

  function attachAuthPopupHandlers(childWin, allowNestedPopup = false) {
    trackAuthPopup(childWin);
    try {
      childWin.setMenuBarVisibility(false);
      if (cleanUA && childWin.webContents && typeof childWin.webContents.setUserAgent === 'function') {
        childWin.webContents.setUserAgent(cleanUA);
      }
      if (childWin.webContents && typeof childWin.webContents.on === 'function') {
        const guardNav = (event, navUrl) => {
          if (!navUrl || navUrl === 'about:blank') return;
          if (!/^https?:\/\//i.test(navUrl) || !isAllowedAuthPopupUrl(navUrl)) {
            try { event.preventDefault(); } catch (_) {}
          }
        };
        childWin.webContents.on('will-navigate', guardNav);
        childWin.webContents.on('will-redirect', guardNav);
      }
      if (childWin.webContents && typeof childWin.webContents.setWindowOpenHandler === 'function') {
        childWin.webContents.setWindowOpenHandler(({ url }) => {
          if (!allowNestedPopup || activeAuthPopups.size >= 2) return { action: 'deny' };
          if (!url || url === 'about:blank') return makeAuthPopupOptions(childWin);
          if (/^https?:\/\//i.test(url) && isAllowedAuthPopupUrl(url)) return makeAuthPopupOptions(childWin);
          return { action: 'deny' };
        });
      }
      if (childWin.webContents && typeof childWin.webContents.on === 'function') {
        childWin.webContents.on('did-create-window', grandChild => attachAuthPopupHandlers(grandChild, false));
      }
    } catch (_) {}
  }

  function ensureSlot(hostWin, slotNum, initialBounds = null) {
    const slots = getHostSlots(hostWin);
    let entry = slots.get(slotNum);
    if (entry && entry.webContents && !entry.webContents.isDestroyed()) return entry;

    const created = createNativeView();
    const wc = created.webContents;
    if (cleanUA) {
      try { wc.setUserAgent(cleanUA); } catch (_) {}
    }
    wc.setAudioMuted(true);

    // 拦截外部客户端协议弹窗（douyin:// / kwai:// / bilibili://）；
    // 仅在主动登录窗口活跃/刚关闭或显式白名单登录 URL 时允许弹窗（上限 2 个），且子弹窗强制 will-navigate/will-redirect 白名单；
    // 禁止嵌入直播页内误点推荐主播 target="_blank" 直接切走当前选手直播间。
    wc.setWindowOpenHandler(({ url }) => {
      if (activeAuthPopups.size >= 2) return { action: 'deny' };
      if (!url || url === 'about:blank') {
        if (!loginWindow || loginWindow.isDestroyed?.()) return { action: 'deny' };
        return makeAuthPopupOptions(hostWin);
      }
      if (!/^https?:\/\//i.test(url)) return { action: 'deny' };
      if (isAllowedAuthPopupUrl(url) && /login|passport|sso|auth|qrcode|oauth|verify|captcha|connect/i.test(url)) {
        return makeAuthPopupOptions(hostWin);
      }
      return { action: 'deny' };
    });
    wc.on('did-create-window', childWin => {
      attachAuthPopupHandlers(childWin, false);
    });
    const guardSlotNav = (event, navUrl) => {
      if (!navUrl || navUrl === 'about:blank') return;
      if (!/^https?:\/\//i.test(navUrl) || (!isAllowedLiveEmbedUrl(navUrl) && !isAllowedAuthPopupUrl(navUrl))) {
        try { onLog('live-nav-blocked', `slot=${slotNum} url=${String(navUrl).slice(0, 200)}`); } catch (_) {}
        try { event.preventDefault(); } catch (_) {}
      }
    };
    wc.on('will-navigate', guardSlotNav);
    wc.on('will-redirect', guardSlotNav);
    wc.on('before-input-event', (event, input) => {
      if (!hostWin || hostWin.isDestroyed() || input.type !== 'keyDown') return;
      const keyStr = String(input.key || '');
      const keyLow = keyStr.toLowerCase();
      if (keyStr === 'F11') {
        try { hostWin.setFullScreen(!hostWin.isFullScreen()); } catch (_) {}
        event.preventDefault();
      } else if (keyStr === 'F12') {
        try { hostWin.webContents.toggleDevTools(); } catch (_) {}
        event.preventDefault();
      } else if (keyStr === 'F5' || ((input.control || input.meta) && !input.alt && keyLow === 'r')) {
        // 仅刷新当前这一路直播网页，绝不重载 hostWin（否则会中断 A/B 双路直播画面）
        try { wc.reload(); } catch (_) {}
        event.preventDefault();
      }
    });

    wc.on('will-prevent-unload', event => event.preventDefault());
    wc.on('context-menu', () => {
      if (!Menu || typeof Menu.buildFromTemplate !== 'function') return;
      const canBack = Boolean(wc.navigationHistory?.canGoBack?.() ?? (typeof wc.canGoBack === 'function' && wc.canGoBack()));
      const setZoomVal = factor => {
        const clamped = Math.max(0.5, Math.min(1.5, Math.round(factor * 100) / 100));
        entry.zoomFactor = clamped;
        if (typeof wc.setZoomFactor === 'function') {
          try { wc.setZoomFactor(clamped); } catch (_) {}
        }
      };
      Menu.buildFromTemplate([
        { label: `刷新第 ${slotNum} 路直播网页`, click: () => { try { wc.reload(); } catch (_) {} } },
        { label: '返回上一页', enabled: canBack, click: () => { try { wc.navigationHistory?.goBack ? wc.navigationHistory.goBack() : wc.goBack?.(); } catch (_) {} } },
        { type: 'separator' },
        { label: '网页缩放：80%', click: () => setZoomVal(0.8) },
        { label: '网页缩放：90%', click: () => setZoomVal(0.9) },
        { label: '网页缩放：100%（默认）', click: () => setZoomVal(1.0) },
        { label: '网页缩放：110%', click: () => setZoomVal(1.1) },
        { type: 'separator' },
        { label: '全屏 / 退出全屏 (F11)', click: () => { try { hostWin.setFullScreen(!hostWin.isFullScreen()); } catch (_) {} } },
        { type: 'separator' },
        { label: '登录抖音账号（解锁原画）', click: () => openLoginWindow('douyin', hostWin) },
        { label: '登录 B站账号（解锁原画）', click: () => openLoginWindow('bilibili', hostWin) },
        { label: '登录快手账号（解锁原画）', click: () => openLoginWindow('kuaishou', hostWin) },
        { label: '登录虎牙账号（解锁原画）', click: () => openLoginWindow('huya', hostWin) },
        { label: '登录斗鱼账号（解锁原画）', click: () => openLoginWindow('douyu', hostWin) },
        { label: '清除直播平台登录缓存', click: () => { confirmAndClearLoginData(hostWin); } },
        { type: 'separator' },
        { label: `调试第 ${slotNum} 路网页（DevTools）`, click: () => { try { wc.openDevTools({ mode: 'detach' }); } catch (_) {} } },
      ]).popup({ window: hostWin });
    });
    wc.on('did-start-navigation', (_ev, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) emitStatus(hostWin, slotNum, 'loading', '');
    });
    const emitReadyIfLoaded = () => {
      if (entry.zoomFactor && entry.zoomFactor !== 1 && typeof wc.setZoomFactor === 'function') {
        try { wc.setZoomFactor(entry.zoomFactor); } catch (_) {}
      }
      let cur = '';
      try { cur = typeof wc.getURL === 'function' ? String(wc.getURL() || '') : ''; } catch (_) {}
      if (entry.url && (!cur || cur !== 'about:blank')) {
        runSlotScript(wc, LIVE_KEEPALIVE_SCRIPT);
        runSlotScript(wc, entry.visible ? LIVE_WAKE_NOW_SCRIPT : LIVE_MARK_HIDDEN_SCRIPT);
        emitStatus(hostWin, slotNum, 'ready', '');
      }
    };
    wc.on('dom-ready', emitReadyIfLoaded);
    wc.on('did-finish-load', emitReadyIfLoaded);
    wc.on('did-fail-load', (_ev, code, desc, failedUrl, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = ERR_ABORTED on rapid switch
      try { onLog('live-fail-load', `slot=${slotNum} code=${code} desc=${desc} url=${String(failedUrl || '').slice(0, 180)}`); } catch (_) {}
      emitStatus(hostWin, slotNum, 'error', `${desc || '加载失败'} (${code})`);
    });
    wc.on('render-process-gone', (_ev, details) => {
      const reason = details && details.reason ? details.reason : 'crashed';
      if (reason === 'clean-exit') return;
      emitStatus(hostWin, slotNum, 'error', `页面渲染异常 (${reason})，正在自动恢复…`);
      if (!entry.url) return;
      const now = Date.now();
      entry.crashTimestamps = (entry.crashTimestamps || []).filter(ts => now - ts < SLOT_CRASH_WINDOW_MS);
      if (entry.crashTimestamps.length >= SLOT_CRASH_MAX_RETRIES) {
        emitStatus(hostWin, slotNum, 'error', '直播网页多次崩溃，请点右上角「刷新」重试');
        return;
      }
      entry.crashTimestamps.push(now);
      if (entry.crashTimer) clearTimeout(entry.crashTimer);
      entry.crashTimer = setTimeout(() => {
        entry.crashTimer = null;
        if (!entry.url || !entry.webContents || entry.webContents.isDestroyed()) return;
        emitStatus(hostWin, slotNum, 'loading', '');
        entry.webContents.loadURL(entry.url, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      }, 1500);
    });

    entry = {
      slot: slotNum,
      view: created.view,
      kind: created.kind,
      webContents: wc,
      attached: false,
      url: '',
      visible: false,
      muted: true,
      boundsKey: '',
      zoomFactor: 1.0,
      crashTimestamps: [],
      crashTimer: null,
    };
    attachView(hostWin, entry);
    // 先在隐藏前赋予真实的非零尺寸，再 setVisible(false)，确保 WebContentsView 在后台就有完整视口尺寸并立即起播预热
    const initB = (initialBounds && initialBounds.width >= 40 && initialBounds.height >= 40)
      ? initialBounds
      : resolveStandbyBounds(hostWin);
    entry.boundsKey = `${initB.x},${initB.y},${initB.width},${initB.height}`;
    try { entry.view.setBounds(initB); } catch (_) {}
    setViewVisible(hostWin, entry, false);
    slots.set(slotNum, entry);
    return entry;
  }

  function destroyEntry(hostWin, entry) {
    if (!entry) return;
    if (entry.crashTimer) {
      clearTimeout(entry.crashTimer);
      entry.crashTimer = null;
    }
    detachView(hostWin, entry);
    try {
      if (entry.webContents && !entry.webContents.isDestroyed()) {
        entry.webContents.setAudioMuted(true);
        entry.webContents.destroy();
      }
    } catch (_) {}
  }

  function destroyForWindow(hostWin) {
    hostWindows.delete(hostWin);
    const slots = hostMap.get(hostWin);
    if (slots) {
      for (const entry of slots.values()) destroyEntry(hostWin, entry);
      slots.clear();
      hostMap.delete(hostWin);
    }
    if (hostWindows.size === 0) {
      if (authReloadTimer) {
        clearTimeout(authReloadTimer);
        authReloadTimer = null;
        pendingReloadPlatforms.clear();
      }
      destroyAuthPopups();
      if (loginWindow && !loginWindow.isDestroyed()) {
        try { loginWindow.destroy(); } catch (_) {}
        loginWindow = null;
      }
      if (sessionConfigured) flushLiveCookies(session.fromPartition(LIVE_PARTITION));
    }
  }

  function closeAll() {
    if (authReloadTimer) {
      clearTimeout(authReloadTimer);
      authReloadTimer = null;
      pendingReloadPlatforms.clear();
    }
    for (const hostWin of Array.from(hostWindows)) {
      const slots = hostMap.get(hostWin);
      if (slots) {
        for (const entry of slots.values()) destroyEntry(hostWin, entry);
        slots.clear();
        hostMap.delete(hostWin);
      }
    }
    hostWindows.clear();
    destroyAuthPopups();
    if (loginWindow && !loginWindow.isDestroyed()) {
      try { loginWindow.destroy(); } catch (_) {}
      loginWindow = null;
    }
    if (sessionConfigured) flushLiveCookies(session.fromPartition(LIVE_PARTITION));
  }

  function resolveStandbyBounds(hostWin) {
    const cached = hostBoundsMap.get(hostWin);
    if (cached && cached.width >= 40 && cached.height >= 40) return cached;
    try {
      if (typeof hostWin.getContentBounds === 'function') {
        const cb = hostWin.getContentBounds();
        if (cb && cb.width >= 40 && cb.height >= 40) {
          return { x: 0, y: 0, width: Math.round(cb.width), height: Math.round(cb.height) };
        }
      }
    } catch (_) {}
    return DEFAULT_STANDBY_BOUNDS;
  }

  function sync(hostWin, payload) {
    if (!hostWin || hostWin.isDestroyed()) return { ok: false, error: '宿主窗口已关闭' };
    const reqSlots = payload && typeof payload.slots === 'object' ? payload.slots : {};
    const slots = getHostSlots(hostWin);

    const parsedSlots = {};
    for (const slotNum of [1, 2]) {
      const cfg = reqSlots[slotNum] || reqSlots[String(slotNum)] || null;
      const url = cfg && typeof cfg.url === 'string' ? cfg.url.trim() : '';
      const enabled = Boolean(cfg && cfg.enabled && url && isAllowedLiveEmbedUrl(url));
      const b = cfg && cfg.bounds && typeof cfg.bounds === 'object' ? cfg.bounds : null;
      const bounds = {
        x: Math.max(0, Math.round(Number(b?.x) || 0)),
        y: Math.max(0, Math.round(Number(b?.y) || 0)),
        width: Math.max(1, Math.round(Number(b?.width) || 1)),
        height: Math.max(1, Math.round(Number(b?.height) || 1)),
      };
      const hasValidBounds = bounds.width >= 40 && bounds.height >= 40;
      if (enabled && hasValidBounds) hostBoundsMap.set(hostWin, bounds);
      const visible = Boolean(enabled && cfg.visible && hasValidBounds);
      const muted = !enabled || cfg.muted !== false || !visible;
      parsedSlots[slotNum] = { cfg, url, enabled, bounds, hasValidBounds, visible, muted };
    }

    // 先把即将切到台前的槽位显示出来，再隐藏切走的槽位，避免 A/B 切换瞬间闪黑底
    const order = [1, 2].sort((a, b) => {
      const aShowing = parsedSlots[a].visible && !slots.get(a)?.visible ? 1 : 0;
      const bShowing = parsedSlots[b].visible && !slots.get(b)?.visible ? 1 : 0;
      return bShowing - aShowing;
    });

    for (const slotNum of order) {
      const { cfg, url, enabled, bounds, hasValidBounds, visible, muted } = parsedSlots[slotNum];
      const existing = slots.get(slotNum);

      if (!enabled) {
        if (existing) {
          existing.url = '';
          existing.visible = false;
          existing.muted = true;
          existing.zoomFactor = 1.0;
          setViewVisible(hostWin, existing, false);
          runSlotScript(existing.webContents, LIVE_MARK_HIDDEN_SCRIPT);
          try {
            if (!existing.webContents.isDestroyed()) {
              existing.webContents.setAudioMuted(true);
              if (typeof existing.webContents.setZoomFactor === 'function') {
                existing.webContents.setZoomFactor(1.0);
              }
              if (existing.webContents.getURL() !== 'about:blank') {
                existing.webContents.loadURL('about:blank').catch(() => {});
              }
            }
          } catch (_) {}
        }
        continue;
      }

      const effectiveBounds = hasValidBounds ? bounds : resolveStandbyBounds(hostWin);
      const entry = ensureSlot(hostWin, slotNum, effectiveBounds);
      // 无论当前是否可见，都保持真实的非零舞台尺寸，让后台待命槽位在 loadURL 之初就正常创建并预缓冲 <video>
      const bKey = `${effectiveBounds.x},${effectiveBounds.y},${effectiveBounds.width},${effectiveBounds.height}`;
      if (entry.boundsKey !== bKey) {
        entry.boundsKey = bKey;
        try { entry.view.setBounds(effectiveBounds); } catch (_) {}
      }

      if (entry.url !== url || cfg.forceReload === true) {
        entry.url = url;
        emitStatus(hostWin, slotNum, 'loading', '');
        entry.webContents.loadURL(url, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      }

      if (entry.visible !== visible) {
        const becameVisible = !entry.visible && visible;
        entry.visible = visible;
        setViewVisible(hostWin, entry, visible);
        if (visible) {
          try { entry.view.setBounds(effectiveBounds); } catch (_) {}
          if (becameVisible) runSlotScript(entry.webContents, LIVE_WAKE_NOW_SCRIPT);
        } else {
          runSlotScript(entry.webContents, LIVE_MARK_HIDDEN_SCRIPT);
        }
      }
      if (entry.muted !== muted) {
        entry.muted = muted;
        try { entry.webContents.setAudioMuted(muted); } catch (_) {}
      }
    }
    return { ok: true };
  }

  function reload(hostWin, slotNum) {
    const slots = hostMap.get(hostWin);
    const entry = slots?.get(Number(slotNum));
    if (!entry || !entry.url || entry.webContents.isDestroyed()) return { ok: false };
    emitStatus(hostWin, Number(slotNum), 'loading', '');
    entry.webContents.loadURL(entry.url, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
    return { ok: true };
  }

  function zoom(hostWin, slotNum, delta) {
    const slots = hostMap.get(hostWin);
    const entry = slots?.get(Number(slotNum));
    if (!entry || !entry.webContents || entry.webContents.isDestroyed()) return { ok: false };
    const d = Number(delta);
    const next = d === 0 ? 1.0 : Math.max(0.5, Math.min(1.5, Math.round(((entry.zoomFactor || 1.0) + (Number.isFinite(d) ? d : 0)) * 100) / 100));
    entry.zoomFactor = next;
    if (typeof entry.webContents.setZoomFactor === 'function') {
      try { entry.webContents.setZoomFactor(next); } catch (_) {}
    }
    return { ok: true, zoomFactor: next };
  }

  function openLoginWindow(platform, parentWin = null) {
    const sess = getLiveSession();
    const normalizedPlat = String(platform || 'douyin').toLowerCase();
    const targetUrl = LOGIN_URLS[normalizedPlat] || LOGIN_URLS.douyin;
    loginPlatform = LOGIN_URLS[normalizedPlat] ? normalizedPlat : 'douyin';
    loginOpenedAt = Date.now();
    authSyncedDuringLogin = false;

    if (loginWindow && !loginWindow.isDestroyed()) {
      if (loginWindow.isMinimized()) loginWindow.restore();
      loginWindow.focus();
      loginWindow.loadURL(targetUrl, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      return { ok: true, reused: true };
    }
    const winOpts = {
      width: 1180,
      height: 820,
      title: '旧雨杯 S2 · 直播平台登录（点右上角「登录」扫码/验证码登录，完成后关闭本窗自动同步）',
      icon: resolveIconPath(),
      backgroundColor: '#06101c',
      autoHideMenuBar: true,
      webPreferences: {
        partition: LIVE_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    };
    if (parentWin && !parentWin.isDestroyed?.()) winOpts.parent = parentWin;
    loginWindow = new BrowserWindow(winOpts);
    loginWindow.setMenuBarVisibility(false);
    if (cleanUA) {
      try { loginWindow.webContents.setUserAgent(cleanUA); } catch (_) {}
    }
    loginWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (activeAuthPopups.size >= 2) return { action: 'deny' };
      if (!url || url === 'about:blank') return makeAuthPopupOptions(loginWindow);
      if (!/^https?:\/\//i.test(url)) return { action: 'deny' };
      if (isAllowedAuthPopupUrl(url)) {
        return makeAuthPopupOptions(loginWindow);
      }
      return { action: 'deny' };
    });
    loginWindow.webContents.on('did-create-window', childWin => {
      attachAuthPopupHandlers(childWin, true);
    });
    loginWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) {
        loginWindow.webContents.reload();
        event.preventDefault();
      } else if (input.key === 'F12') {
        loginWindow.webContents.toggleDevTools();
        event.preventDefault();
      }
    });
    loginWindow.on('closed', () => {
      const plat = loginPlatform;
      const elapsed = Date.now() - loginOpenedAt;
      const alreadySynced = authSyncedDuringLogin;
      const hadPendingTimer = Boolean(authReloadTimer);
      if (authReloadTimer) {
        clearTimeout(authReloadTimer);
        authReloadTimer = null;
      }
      const pendingPlats = Array.from(pendingReloadPlatforms);
      pendingReloadPlatforms.clear();
      loginWindow = null;
      loginClosedAt = Date.now();
      destroyAuthPopups();
      flushLiveCookies(sess);
      if (hadPendingTimer) {
        const targets = pendingPlats.length ? pendingPlats : [plat];
        for (const p of targets) reloadActiveSlots(p);
      } else if (!alreadySynced && elapsed >= 2500) {
        reloadActiveSlots(plat);
      }
    });
    loginWindow.loadURL(targetUrl, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
    return { ok: true, reused: false };
  }

  async function confirmAndClearLoginData(parentWin) {
    const dlg = electronMod && electronMod.dialog;
    if (!dlg) return { ok: false, cancelled: true };
    const opts = {
      type: 'warning',
      buttons: ['取消', '确认清除'],
      defaultId: 0,
      cancelId: 0,
      title: '确认清除直播登录缓存',
      message: '将清空抖音、快手、B站、虎牙、斗鱼全部登录状态并刷新 A/B 双路原画画面。确定继续？',
    };
    try {
      let choice = 0;
      if (typeof dlg.showMessageBox === 'function') {
        const res = (parentWin && !parentWin.isDestroyed?.())
          ? await dlg.showMessageBox(parentWin, opts)
          : await dlg.showMessageBox(opts);
        choice = res && typeof res.response === 'number' ? res.response : 0;
      } else if (typeof dlg.showMessageBoxSync === 'function') {
        choice = (parentWin && !parentWin.isDestroyed?.())
          ? dlg.showMessageBoxSync(parentWin, opts)
          : dlg.showMessageBoxSync(opts);
      } else {
        return { ok: false, cancelled: true };
      }
      if (choice !== 1) return { ok: false, cancelled: true };
    } catch (_) {
      // Fail-closed：确认框异常时绝不静默清空登录缓存
      return { ok: false, cancelled: true };
    }
    await clearLoginData();
    return { ok: true };
  }

  async function clearLoginData() {
    const sess = getLiveSession();
    lastAuthCookieValues.clear();
    lastPlatformReloadAt.clear();
    destroyAuthPopups();
    if (loginWindow && !loginWindow.isDestroyed?.()) {
      try { loginWindow.destroy(); } catch (_) {}
      loginWindow = null;
    }
    await sess.clearStorageData();
    await sess.clearCache().catch(() => {});
    flushLiveCookies(sess);
    reloadActiveSlots('');
    return { ok: true };
  }

  function destroyAuthPopups() {
    for (const pop of Array.from(activeAuthPopups)) {
      try { if (!pop.isDestroyed?.()) pop.destroy(); } catch (_) {}
    }
    activeAuthPopups.clear();
  }

  return {
    LIVE_PARTITION,
    isAllowedLiveEmbedUrl,
    isAllowedAuthPopupUrl,
    confirmAndClearLoginData,
    destroyAuthPopups,
    detectPlatformFromUrl,
    sanitizeDesktopChromeUA,
    sync,
    reload,
    zoom,
    openLoginWindow,
    clearLoginData,
    destroyForWindow,
    closeAll,
  };
}

module.exports = {
  LIVE_PARTITION,
  isAllowedLiveEmbedUrl,
  isAllowedAuthPopupUrl,
  detectPlatformFromUrl,
  sanitizeDesktopChromeUA,
  createLiveViewManager,
};
