'use strict';

const LIVE_PARTITION = 'persist:live-embed';
const LOGIN_URLS = {
  douyin: 'https://live.douyin.com/',
  kuaishou: 'https://live.kuaishou.com/',
  bilibili: 'https://live.bilibili.com/',
};
const ALLOWED_LIVE_HOST_RE = /(^|\.)(douyin\.com|iesdouyin\.com|kuaishou\.com|gifshow\.com|chenzhongtech\.com|kwai\.com|bilibili\.com|b23\.tv|huya\.com|douyu\.com|webcast\.amemv\.com)$/i;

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

function sanitizeDesktopChromeUA(ua) {
  const raw = String(ua || '');
  const cleaned = raw
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*jiuyu[^\s]*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
}

function createLiveViewManager(electronMod, opts = {}) {
  const { BrowserWindow, WebContentsView, BrowserView, session, Menu } = electronMod;
  const resolveIconPath = typeof opts.resolveIconPath === 'function' ? opts.resolveIconPath : () => undefined;
  const hostMap = new WeakMap();
  let loginWindow = null;
  let sessionConfigured = false;
  let cleanUA = '';

  function getLiveSession() {
    const sess = session.fromPartition(LIVE_PARTITION);
    if (!sessionConfigured) {
      sessionConfigured = true;
      cleanUA = sanitizeDesktopChromeUA(sess.getUserAgent());
      try { sess.setUserAgent(cleanUA); } catch (_) {}
      try {
        sess.setPermissionRequestHandler((_wc, permission, callback) => {
          callback(permission === 'fullscreen' || permission === 'mediaKeySystem' || permission === 'pointerLock');
        });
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
    if (typeof WebContentsView === 'function') {
      const view = new WebContentsView({ webPreferences });
      return { view, kind: 'WebContentsView', webContents: view.webContents };
    }
    const view = new BrowserView({ webPreferences });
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
      hostWin.once('closed', () => destroyForWindow(hostWin));
    }
    return slots;
  }

  function ensureSlot(hostWin, slotNum) {
    const slots = getHostSlots(hostWin);
    let entry = slots.get(slotNum);
    if (entry && entry.webContents && !entry.webContents.isDestroyed()) return entry;

    const created = createNativeView();
    const wc = created.webContents;
    if (cleanUA) {
      try { wc.setUserAgent(cleanUA); } catch (_) {}
    }
    wc.setAudioMuted(true);

    // 拦截外部客户端协议弹窗（douyin:// / kwai:// / bilibili://），允许同平台扫码登录弹窗共享 persist:live-embed
    wc.setWindowOpenHandler(({ url }) => {
      if (!/^https?:\/\//i.test(url)) return { action: 'deny' };
      if (isAllowedLiveEmbedUrl(url)) {
        if (/login|passport|auth|qrcode|oauth/i.test(url)) {
          return {
            action: 'allow',
            overrideBrowserWindowOptions: {
              width: 520,
              height: 680,
              autoHideMenuBar: true,
              webPreferences: {
                partition: LIVE_PARTITION,
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
              },
            },
          };
        }
        wc.loadURL(url).catch(() => {});
      }
      return { action: 'deny' };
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
        { label: '登录抖音账号（解锁原画）', click: () => openLoginWindow('douyin') },
        { label: '登录 B站账号（解锁原画）', click: () => openLoginWindow('bilibili') },
        { label: '登录快手账号（解锁原画）', click: () => openLoginWindow('kuaishou') },
        { label: '清除直播平台登录缓存', click: () => { clearLoginData().catch(() => {}); } },
      ]).popup({ window: hostWin });
    });
    wc.on('did-start-navigation', (_ev, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) emitStatus(hostWin, slotNum, 'loading', '');
    });
    wc.on('dom-ready', () => {
      if (entry.zoomFactor && entry.zoomFactor !== 1 && typeof wc.setZoomFactor === 'function') {
        try { wc.setZoomFactor(entry.zoomFactor); } catch (_) {}
      }
      if (entry.url) emitStatus(hostWin, slotNum, 'ready', '');
    });
    wc.on('did-finish-load', () => {
      if (entry.zoomFactor && entry.zoomFactor !== 1 && typeof wc.setZoomFactor === 'function') {
        try { wc.setZoomFactor(entry.zoomFactor); } catch (_) {}
      }
      if (entry.url) emitStatus(hostWin, slotNum, 'ready', '');
    });
    wc.on('did-fail-load', (_ev, code, desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = ERR_ABORTED on rapid switch
      emitStatus(hostWin, slotNum, 'error', `${desc || '加载失败'} (${code})`);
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
    };
    attachView(hostWin, entry);
    setViewVisible(hostWin, entry, false);
    slots.set(slotNum, entry);
    return entry;
  }

  function destroyEntry(hostWin, entry) {
    if (!entry) return;
    detachView(hostWin, entry);
    try {
      if (entry.webContents && !entry.webContents.isDestroyed()) {
        entry.webContents.setAudioMuted(true);
        entry.webContents.destroy();
      }
    } catch (_) {}
  }

  function destroyForWindow(hostWin) {
    const slots = hostMap.get(hostWin);
    if (!slots) return;
    for (const entry of slots.values()) destroyEntry(hostWin, entry);
    slots.clear();
    hostMap.delete(hostWin);
  }

  function sync(hostWin, payload) {
    if (!hostWin || hostWin.isDestroyed()) return { ok: false, error: '宿主窗口已关闭' };
    const reqSlots = payload && typeof payload.slots === 'object' ? payload.slots : {};
    const slots = getHostSlots(hostWin);

    for (const slotNum of [1, 2]) {
      const cfg = reqSlots[slotNum] || reqSlots[String(slotNum)] || null;
      const existing = slots.get(slotNum);
      const url = cfg && typeof cfg.url === 'string' ? cfg.url.trim() : '';
      const enabled = Boolean(cfg && cfg.enabled && url && isAllowedLiveEmbedUrl(url));

      if (!enabled) {
        if (existing) {
          existing.url = '';
          existing.visible = false;
          existing.muted = true;
          setViewVisible(hostWin, existing, false);
          try {
            if (!existing.webContents.isDestroyed()) {
              existing.webContents.setAudioMuted(true);
              if (existing.webContents.getURL() !== 'about:blank') {
                existing.webContents.loadURL('about:blank').catch(() => {});
              }
            }
          } catch (_) {}
        }
        continue;
      }

      const entry = ensureSlot(hostWin, slotNum);
      if (entry.url !== url || cfg.forceReload === true) {
        entry.url = url;
        emitStatus(hostWin, slotNum, 'loading', '');
        entry.webContents.loadURL(url, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      }

      const b = cfg.bounds && typeof cfg.bounds === 'object' ? cfg.bounds : null;
      const bounds = {
        x: Math.max(0, Math.round(Number(b?.x) || 0)),
        y: Math.max(0, Math.round(Number(b?.y) || 0)),
        width: Math.max(1, Math.round(Number(b?.width) || 1)),
        height: Math.max(1, Math.round(Number(b?.height) || 1)),
      };
      const visible = Boolean(cfg.visible && bounds.width >= 40 && bounds.height >= 40);
      const muted = cfg.muted !== false || !visible;

      const bKey = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
      if (visible && entry.boundsKey !== bKey) {
        entry.boundsKey = bKey;
        try { entry.view.setBounds(bounds); } catch (_) {}
      }
      if (entry.visible !== visible) {
        entry.visible = visible;
        setViewVisible(hostWin, entry, visible);
        if (visible) {
          try { entry.view.setBounds(bounds); } catch (_) {}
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

  function openLoginWindow(platform) {
    getLiveSession();
    const targetUrl = LOGIN_URLS[String(platform || 'douyin').toLowerCase()] || LOGIN_URLS.douyin;
    if (loginWindow && !loginWindow.isDestroyed()) {
      if (loginWindow.isMinimized()) loginWindow.restore();
      loginWindow.focus();
      loginWindow.loadURL(targetUrl, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      return { ok: true, reused: true };
    }
    loginWindow = new BrowserWindow({
      width: 1180,
      height: 820,
      title: '旧雨杯 S2 · 直播平台登录（仅保存本机，扫码后可关闭窗口）',
      icon: resolveIconPath(),
      backgroundColor: '#06101c',
      autoHideMenuBar: true,
      webPreferences: {
        partition: LIVE_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    loginWindow.setMenuBarVisibility(false);
    if (cleanUA) {
      try { loginWindow.webContents.setUserAgent(cleanUA); } catch (_) {}
    }
    loginWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url) && isAllowedLiveEmbedUrl(url)) {
        loginWindow.loadURL(url, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
      }
      return { action: 'deny' };
    });
    loginWindow.on('closed', () => { loginWindow = null; });
    loginWindow.loadURL(targetUrl, cleanUA ? { userAgent: cleanUA } : undefined).catch(() => {});
    return { ok: true, reused: false };
  }

  async function clearLoginData() {
    const sess = getLiveSession();
    await sess.clearStorageData();
    await sess.clearCache().catch(() => {});
    return { ok: true };
  }

  return {
    LIVE_PARTITION,
    isAllowedLiveEmbedUrl,
    sanitizeDesktopChromeUA,
    sync,
    reload,
    zoom,
    openLoginWindow,
    clearLoginData,
    destroyForWindow,
  };
}

module.exports = {
  LIVE_PARTITION,
  isAllowedLiveEmbedUrl,
  sanitizeDesktopChromeUA,
  createLiveViewManager,
};
