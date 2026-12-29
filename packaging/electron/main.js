'use strict';

const fs = require('node:fs');
const path = require('node:path');
const electron = require('electron');
const { app, BrowserWindow, Menu, clipboard, desktopCapturer, dialog, ipcMain, screen, session, shell } = electron;
const { createDesktopServer, readExternalChannelOverride, readExternalBrokerOverride } = require('./server');
const { createLiveViewManager, isAllowedLiveEmbedUrl, sanitizeDesktopChromeUA } = require('./live-view-manager');

const APP_TITLE = '旧雨杯 S2 · 赛事客户端';
const BG_COLOR = '#06101c';
const LOCAL_BYPASS_HOSTS = 'localhost,127.0.0.1,[::1],<local>';
const PROXY_ERROR_CODES = new Set([-130, -127, -136, -111, -336, -100, -101]);

try {
  const existingNoProxy = String(process.env.NO_PROXY || process.env.no_proxy || '');
  if (!/(^|,)\s*127\.0\.0\.1(\s*,|$)/.test(existingNoProxy)) {
    const merged = existingNoProxy ? `${existingNoProxy},127.0.0.1,localhost,::1` : '127.0.0.1,localhost,::1';
    process.env.NO_PROXY = merged;
    process.env.no_proxy = merged;
  }
} catch (_) {}

// 便携版将登录态与本地缓存保存在 EXE 同级「客户端数据」目录，删目录即清空，拷盘不丢原画登录态
try {
  if (app.isPackaged && !process.argv.some(a => a.startsWith('--smoke-test-out='))) {
    const portableBase = process.platform === 'win32'
      ? path.dirname(process.execPath)
      : (process.platform === 'darwin' ? path.resolve(path.dirname(process.execPath), '..', '..', '..') : path.dirname(process.execPath));
    const dataDir = path.join(portableBase, '客户端数据');
    fs.mkdirSync(dataDir, { recursive: true });
    const probe = path.join(dataDir, '.write-probe');
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    app.setPath('userData', dataDir);
  }
} catch (_) {}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
// 播出窗常在未聚焦或被 OBS/KOOK 遮挡时后台运行，禁止 Chromium 降频/冻结定时器与渲染帧，压低同步与画面延迟
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// 禁止后台隐藏槽位挂起音视频解码器与停解视频帧，并开启 Windows 硬件 HEVC 解码支持，消除 A/B 切直播间卡顿与暂停
app.commandLine.appendSwitch('disable-background-media-suspend');
app.commandLine.appendSwitch('resume-background-video');
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport');
try {
  app.userAgentFallback = sanitizeDesktopChromeUA(app.userAgentFallback);
} catch (_) {}
function appendCrashLog(tag, detail) {
  let msg = '';
  try {
    msg = String(detail && (typeof detail === 'object' ? (detail.stack || detail.message || detail) : detail));
  } catch (_) {
    msg = '[unserializable error]';
  }
  if (msg.length > 8192) msg = msg.slice(0, 8192) + '...(truncated)';
  const line = `[${new Date().toISOString()}] [${tag}] ${msg}\n`;
  try {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, 'jiuyu-05.log');
    try {
      const st = fs.statSync(logFile);
      if (st.size > 1024 * 1024) {
        const rotated = logFile + '.1';
        try { fs.unlinkSync(rotated); } catch (_) {}
        try {
          fs.renameSync(logFile, rotated);
        } catch (_) {
          // 若旧备份被占用导致 rename 失败，则直接截断当前日志防止无限膨胀
          fs.writeFileSync(logFile, line, 'utf8');
          return;
        }
      }
    } catch (_) {}
    fs.appendFileSync(logFile, line, 'utf8');
  } catch (err) {
    try { console.error('[crash-log-write-failed]', err && err.message || err, line); } catch (_) {}
  }
}
// 比赛进行中主进程出现未捕获异常/未处理 Promise 拒绝时只记录，不弹错误框、不中断本机服务
process.on('uncaughtException', err => { try { console.error('[uncaughtException]', err && err.stack || err); } catch (_) {} appendCrashLog('uncaughtException', err); });
process.on('unhandledRejection', err => { try { console.error('[unhandledRejection]', err && err.stack || err); } catch (_) {} appendCrashLog('unhandledRejection', err); });

let mainWindow = null;
let serverHandle = null;
let serverBaseUrl = '';
let serverPort = 0;
let externalAvatarDir = '';
let isQuitting = false;
const childWindows = new Map();
const liveViewManager = createLiveViewManager(electron, { resolveIconPath, onLog: appendCrashLog });

function getCliArgValue(prefix) {
  const found = process.argv.find(arg => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : '';
}

function readAppMode() {
  const cliMode = getCliArgValue('--mode=').trim().toLowerCase();
  if (cliMode === 'broadcast' || cliMode === 'launcher') return cliMode;
  try {
    const modeFile = path.join(__dirname, 'app-mode.json');
    if (fs.existsSync(modeFile)) {
      const parsed = JSON.parse(fs.readFileSync(modeFile, 'utf8'));
      if (parsed && parsed.mode === 'broadcast') return 'broadcast';
    }
  } catch (_) {}
  return 'launcher';
}

function resolveBroadcastAvatarDir(baseDir) {
  const parentAv = path.join(path.dirname(baseDir), '选手头像');
  try {
    if (fs.existsSync(parentAv) && fs.statSync(parentAv).isDirectory()) return parentAv;
  } catch (_) {}
  const localAv = path.join(baseDir, '选手头像');
  try {
    if (fs.existsSync(localAv) && fs.statSync(localAv).isDirectory()) return localAv;
  } catch (_) {}
  return '';
}

function resolveWebRoot() {
  const bundled = path.join(__dirname, 'web');
  if (fs.existsSync(path.join(bundled, 'broadcast.html')) || fs.existsSync(path.join(bundled, 'studio.html'))) return bundled;
  return path.resolve(__dirname, '..', '..');
}

function resolveExternalBaseDir() {
  if (process.env.JIUYU_EXTERNAL_DIR) return path.resolve(process.env.JIUYU_EXTERNAL_DIR);
  if (app.isPackaged) {
    // Windows portable folder: right next to 旧雨杯S2.exe
    if (process.platform === 'win32') return path.dirname(process.execPath);
    if (process.platform === 'darwin') return path.resolve(path.dirname(process.execPath), '..', '..', '..');
    return path.dirname(process.execPath);
  }
  return path.resolve(__dirname, '..', '..');
}

function ensureAvatarDir(baseDir) {
  const dir = path.join(baseDir, '选手头像');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const existing = fs.readdirSync(dir).filter(n => !n.startsWith('.'));
    if (existing.length === 0) {
      fs.writeFileSync(
        path.join(dir, '把选手头像图片放这里即可.txt'),
        '直接把选手头像图片（PNG / JPG / WebP）放进这个文件夹，文件名即选手昵称（如：千狐.png、旧雨.jpg）。\r\n放入后在导播工作台点「刷新文件夹」或重新打开导播台即可一键设为 A / B 方头像。\r\n',
        'utf8'
      );
    }
    return dir;
  } catch (_) {
    return '';
  }
}

function resolveIconPath() {
  const candidates = [
    path.join(__dirname, 'assets', 'icon.png'),
    path.join(resolveWebRoot(), 'guide.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function computeInitialWindowSize(desiredW, desiredH, minW, minH, keepAspect16x9) {
  let width = desiredW;
  let height = desiredH;
  let effMinW = minW;
  let effMinH = minH;
  try {
    const wa = screen && typeof screen.getPrimaryDisplay === 'function'
      ? screen.getPrimaryDisplay()?.workAreaSize
      : null;
    if (wa && wa.width > 0 && wa.height > 0) {
      const maxW = Math.max(640, wa.width - 32);
      const maxH = Math.max(400, wa.height - 56);
      if (keepAspect16x9) {
        const scale = Math.min(1, maxW / desiredW, maxH / desiredH);
        width = Math.max(640, Math.round(desiredW * scale));
        height = Math.max(360, Math.round(desiredH * scale));
      } else {
        width = Math.min(desiredW, maxW);
        height = Math.min(desiredH, maxH);
      }
      effMinW = Math.min(minW, width);
      effMinH = Math.min(minH, height);
    }
  } catch (_) {}
  return { width, height, minWidth: effMinW, minHeight: effMinH };
}

function lockWindowZoomToOne(win) {
  const apply = () => {
    try {
      if (!win || win.isDestroyed()) return;
      if (typeof win.webContents.setZoomFactor === 'function') win.webContents.setZoomFactor(1);
      if (typeof win.webContents.setVisualZoomLevelLimits === 'function') {
        win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
      }
    } catch (_) {}
  };
  apply();
  win.webContents.on('did-finish-load', apply);
  win.webContents.on('zoom-changed', () => apply());
}

async function ensureLoopbackProxyBypass(targetUrl, brokerWssUrl = '') {
  if (process.argv.includes('--no-proxy-server')) return;
  try {
    const sess = session && session.defaultSession;
    if (!sess || typeof sess.resolveProxy !== 'function' || typeof sess.setProxy !== 'function') return;
    const localRule = String(await sess.resolveProxy(targetUrl) || '').trim();
    if (!localRule || /^DIRECT\b/i.test(localRule)) return;
    let probeUrl = 'https://broker.emqx.io';
    if (brokerWssUrl) {
      try {
        const bu = new URL(brokerWssUrl);
        if (bu.hostname) probeUrl = `https://${bu.host}`;
      } catch (_) {}
    }
    const extRule = String(await sess.resolveProxy(probeUrl) || '').trim();
    const m = extRule.match(/^(PROXY|HTTP|HTTPS|SOCKS|SOCKS4|SOCKS5)\s+([^\s;]+)/i);
    if (m) {
      const scheme = m[1].toUpperCase();
      const addr = m[2];
      const proxyRules = (scheme === 'PROXY' || scheme === 'HTTP')
        ? `http=${addr};https=${addr}`
        : `${scheme.toLowerCase()}://${addr}`;
      await sess.setProxy({ mode: 'fixed_servers', proxyRules, proxyBypassRules: LOCAL_BYPASS_HOSTS });
    } else {
      appendCrashLog('proxy', `loopback resolved to ${localRule} while broker is ${extRule || 'DIRECT'}; leaving proxy intact until load failure fallback`);
    }
  } catch (_) {}
}

function clampSizeToWorkArea(targetW, targetH, win = null) {
  const w = Math.max(640, Math.min(3840, Number(targetW) || 1600));
  const h = Math.max(360, Math.min(2160, Number(targetH) || 900));
  try {
    const display = (win && !win.isDestroyed?.() && typeof screen.getDisplayMatching === 'function')
      ? screen.getDisplayMatching(win.getBounds())
      : screen.getPrimaryDisplay();
    const area = display && display.workAreaSize;
    if (area && area.width > 0 && area.height > 0) {
      let frameW = 16;
      let frameH = 40;
      if (win && !win.isDestroyed?.() && typeof win.getBounds === 'function' && typeof win.getContentBounds === 'function') {
        const wb = win.getBounds();
        const cb = win.getContentBounds();
        frameW = Math.max(0, wb.width - cb.width);
        frameH = Math.max(0, wb.height - cb.height);
      }
      const maxW = Math.max(320, area.width - frameW);
      const maxH = Math.max(180, area.height - frameH);
      if (w > maxW || h > maxH) {
        const scale = Math.min(maxW / w, maxH / h);
        return { width: Math.max(320, Math.round(w * scale)), height: Math.max(180, Math.round(h * scale)) };
      }
    }
  } catch (_) {}
  return { width: w, height: h };
}

function applyWindowContentSize(win, targetW, targetH) {
  if (!win || win.isDestroyed?.()) return { ok: false };
  const doResize = () => {
    if (win.isDestroyed?.()) return;
    try { if (win.isMaximized?.()) win.unmaximize(); } catch (_) {}
    const s = clampSizeToWorkArea(targetW, targetH, win);
    try { win.setContentSize(s.width, s.height); } catch (_) {}
  };
  if (win.isFullScreen?.()) {
    win.once('leave-full-screen', doResize);
    try { win.setFullScreen(false); } catch (_) { win.removeListener('leave-full-screen', doResize); doResize(); }
  } else {
    doResize();
  }
  const s = clampSizeToWorkArea(targetW, targetH, win);
  return { ok: true, width: s.width, height: s.height };
}

function confirmAndClearLoginData(win) {
  return liveViewManager.confirmAndClearLoginData(win).catch(() => ({ ok: false, cancelled: true }));
}

function isAllowedLocalUrl(rawUrl) {
  if (!serverBaseUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    const base = new URL(serverBaseUrl);
    return u.origin === base.origin;
  } catch (_) {
    return false;
  }
}

function attachWindowQoL(win, opts = {}) {
  const isBroadcastChrome = Boolean(opts.isBroadcastChrome);
  win.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { type: 'separator' },
        { label: '全选', role: 'selectAll' }
      );
    } else if (params.selectionText) {
      template.push({ label: '复制', role: 'copy' });
    }
    if (isBroadcastChrome) {
      if (template.length) template.push({ type: 'separator' });
      template.push(
        { label: '窗口尺寸：1920×1080（自动适配屏幕）', click: () => applyWindowContentSize(win, 1920, 1080) },
        { label: '窗口尺寸：1600×900（自动适配屏幕）', click: () => applyWindowContentSize(win, 1600, 900) },
        { label: '窗口尺寸：1280×720（自动适配屏幕）', click: () => applyWindowContentSize(win, 1280, 720) },
        { label: '全屏 / 退出全屏 (F11)', click: () => { try { win.setFullScreen(!win.isFullScreen()); } catch (_) {} } },
        { type: 'separator' },
        { label: '刷新 A 路直播网页', click: () => liveViewManager.reload(win, 1) },
        { label: '刷新 B 路直播网页', click: () => liveViewManager.reload(win, 2) },
        { type: 'separator' },
        { label: '登录抖音原画（扫码一次持久保存）', click: () => liveViewManager.openLoginWindow('douyin', win) },
        { label: '登录 B站原画', click: () => liveViewManager.openLoginWindow('bilibili', win) },
        { label: '登录快手原画', click: () => liveViewManager.openLoginWindow('kuaishou', win) },
        { label: '登录虎牙原画', click: () => liveViewManager.openLoginWindow('huya', win) },
        { label: '登录斗鱼原画', click: () => liveViewManager.openLoginWindow('douyu', win) },
        { label: '清除直播登录缓存', click: () => { confirmAndClearLoginData(win); } },
      );
    }
    template.push(
      { type: 'separator' },
      { label: '刷新播出画面 (F5)', click: () => win.webContents.reload() }
    );
    Menu.buildFromTemplate(template).popup({ window: win });
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      try { win.setFullScreen(!win.isFullScreen()); } catch (_) {}
      event.preventDefault();
    } else if (input.key === 'F12') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    } else if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) {
      win.webContents.reload();
      event.preventDefault();
    } else if (isBroadcastChrome && (input.control || input.meta) && ['+', '=', '-', '_', '0'].includes(input.key)) {
      event.preventDefault();
    }
  });
  if (isBroadcastChrome) lockWindowZoomToOne(win);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedLocalUrl(url)) {
      const partition = win._jiuyuPartition || '';
      openChildWindow({
        key: 'popup_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        url,
        title: APP_TITLE,
        width: 1360,
        height: 860,
        partition,
      });
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });
}

function openChildWindow(opts = {}) {
  const key = String(opts.key || 'child');
  const url = String(opts.url || '');
  if (!isAllowedLocalUrl(url)) {
    return { ok: false, error: '仅允许打开本机赛事页面' };
  }
  const existing = childWindows.get(key);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    if (opts.forceReload || existing.webContents.getURL() !== url) {
      existing.loadURL(url).catch(() => {});
    }
    return { ok: true, reused: true };
  }

  const isBroadcastPage = /\/broadcast\.html(?:\?|#|$)/i.test(url);
  const partition = typeof opts.partition === 'string' ? opts.partition : '';
  const sized = computeInitialWindowSize(
    Number(opts.width) || (isBroadcastPage ? 1600 : 1380),
    Number(opts.height) || (isBroadcastPage ? 900 : 860),
    960,
    540,
    isBroadcastPage
  );
  const win = new BrowserWindow({
    width: sized.width,
    height: sized.height,
    minWidth: sized.minWidth,
    minHeight: sized.minHeight,
    useContentSize: isBroadcastPage,
    title: String(opts.title || APP_TITLE),
    icon: resolveIconPath(),
    backgroundColor: BG_COLOR,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      ...(partition ? { partition } : {}),
    },
  });
  win._jiuyuPartition = partition;
  win.setMenuBarVisibility(false);
  attachWindowQoL(win, { isBroadcastChrome: isBroadcastPage });

  childWindows.set(key, win);
  win.on('closed', () => {
    liveViewManager.destroyForWindow(win);
    childWindows.delete(key);
  });

  win.loadURL(url).catch(() => {});
  return { ok: true, reused: false };
}

function createMainWindow(mode, baseDir) {
  const isDirectBroadcast = mode === 'broadcast';
  const sized = computeInitialWindowSize(
    isDirectBroadcast ? 1600 : 1260,
    isDirectBroadcast ? 900 : 860,
    isDirectBroadcast ? 960 : 980,
    isDirectBroadcast ? 540 : 680,
    isDirectBroadcast
  );
  mainWindow = new BrowserWindow({
    width: sized.width,
    height: sized.height,
    minWidth: sized.minWidth,
    minHeight: sized.minHeight,
    useContentSize: isDirectBroadcast,
    title: isDirectBroadcast ? '旧雨杯 S2 · 原画网页播出窗' : APP_TITLE,
    icon: resolveIconPath(),
    backgroundColor: BG_COLOR,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  attachWindowQoL(mainWindow, { isBroadcastChrome: isDirectBroadcast });

  mainWindow.once('ready-to-show', () => {
    if (!getCliArgValue('--smoke-test-out=')) {
      mainWindow.show();
    }
  });

  mainWindow.on('close', event => {
    if (isQuitting || isDirectBroadcast || getCliArgValue('--smoke-test-out=')) {
      isQuitting = true;
      liveViewManager.closeAll();
      for (const w of childWindows.values()) {
        if (!w.isDestroyed()) w.destroy();
      }
      childWindows.clear();
      return;
    }
    const openCount = Array.from(childWindows.values()).filter(w => !w.isDestroyed()).length;
    if (openCount > 0) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        title: '确认退出旧雨杯 S2 客户端',
        message: `当前还有 ${openCount} 个赛事窗口在运行`,
        detail: '关闭主客户端会停止本机服务，OBS 浏览器源画面也会随之断开。比赛进行中请保持本窗口开启（可最小化）。',
        buttons: ['继续保持运行', '确认全部退出'],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice === 0) {
        event.preventDefault();
        return;
      }
    }
    isQuitting = true;
    liveViewManager.closeAll();
    for (const w of childWindows.values()) {
      if (!w.isDestroyed()) w.destroy();
    }
    childWindows.clear();
  });

  mainWindow.on('closed', () => {
    liveViewManager.destroyForWindow(mainWindow);
    mainWindow = null;
  });

  const cliStart = getCliArgValue('--start-url=').trim();
  const extCh = readExternalChannelOverride(baseDir);
  const extBroker = readExternalBrokerOverride(baseDir);
  let startUrl = `${serverBaseUrl}/desktop-home.html`;
  if (cliStart && cliStart.startsWith('/')) {
    startUrl = `${serverBaseUrl}${cliStart}`;
  } else if (isDirectBroadcast) {
    const qp = new URLSearchParams({ output: '1' });
    if (extCh) qp.set('channel', extCh);
    if (extBroker) qp.set('broker', extBroker);
    startUrl = `${serverBaseUrl}/broadcast.html?${qp.toString()}`;
  } else if (extBroker) {
    startUrl = `${serverBaseUrl}/desktop-home.html?broker=${encodeURIComponent(extBroker)}`;
  }

  let proxyFallbackTried = false;
  mainWindow.webContents.on('did-fail-load', (_ev, code, desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    if (!proxyFallbackTried && PROXY_ERROR_CODES.has(code) && isAllowedLocalUrl(validatedURL || startUrl)) {
      proxyFallbackTried = true;
      try {
        session.defaultSession.setProxy({ mode: 'direct' })
          .then(() => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(startUrl).catch(() => {});
          })
          .catch(() => {});
      } catch (_) {}
      return;
    }
    try { console.error('[mainWindow did-fail-load]', code, desc, validatedURL); } catch (_) {}
  });

  let mainCrashTimes = [];
  mainWindow.webContents.on('render-process-gone', (_ev, details) => {
    const reason = details && details.reason ? details.reason : 'crashed';
    if (reason === 'clean-exit' || isQuitting) return;
    try { console.error('[mainWindow render-process-gone]', reason); } catch (_) {}
    if (mainWindow && !mainWindow.isDestroyed()) liveViewManager.destroyForWindow(mainWindow);
    const now = Date.now();
    mainCrashTimes = mainCrashTimes.filter(ts => now - ts < 60000);
    if (mainCrashTimes.length >= 3) return;
    mainCrashTimes.push(now);
    setTimeout(() => {
      if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(startUrl).catch(() => {});
      }
    }, 800);
  });

  mainWindow.loadURL(startUrl).catch(err => {
    if (!proxyFallbackTried) {
      proxyFallbackTried = true;
      session.defaultSession.setProxy({ mode: 'direct' })
        .then(() => mainWindow && !mainWindow.isDestroyed() && mainWindow.loadURL(startUrl))
        .catch(() => dialog.showErrorBox('旧雨杯 S2 启动失败', `无法加载播出界面：${err.message}`));
      return;
    }
    dialog.showErrorBox('旧雨杯 S2 启动失败', `无法加载播出界面：${err.message}`);
  });
}

function registerIpc() {
  ipcMain.handle('jiuyu:get-info', event => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    return {
      baseUrl: serverBaseUrl,
      port: serverPort,
      externalAvatarDir,
      version: app.getVersion(),
      platform: process.platform,
    };
  });

  ipcMain.handle('jiuyu:open-window', (event, opts) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    return openChildWindow(opts);
  });

  ipcMain.handle('jiuyu:copy-text', (event, text) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    clipboard.writeText(String(text ?? ''));
    return { ok: true };
  });

  ipcMain.handle('jiuyu:open-avatar-folder', async event => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    if (!externalAvatarDir) return { ok: false, error: '未配置外部头像目录' };
    try {
      fs.mkdirSync(externalAvatarDir, { recursive: true });
      const errMsg = await shell.openPath(externalAvatarDir);
      return errMsg ? { ok: false, error: errMsg } : { ok: true, path: externalAvatarDir };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('jiuyu:open-external', async (event, url) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    if (!isAllowedLocalUrl(url)) return { ok: false, error: '仅允许在浏览器打开本机地址' };
    try {
      await shell.openExternal(url);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('jiuyu:open-live-external', async (event, url) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    if (!isAllowedLiveEmbedUrl(url)) return { ok: false, error: '仅允许打开受信任直播间链接' };
    try {
      await shell.openExternal(url);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('jiuyu:live-view-sync', (event, payload) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    const win = BrowserWindow.fromWebContents(event.sender);
    return liveViewManager.sync(win, payload);
  });

  ipcMain.handle('jiuyu:live-view-reload', (event, slot) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    const win = BrowserWindow.fromWebContents(event.sender);
    return liveViewManager.reload(win, slot);
  });

  ipcMain.handle('jiuyu:live-view-zoom', (event, payload) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    const win = BrowserWindow.fromWebContents(event.sender);
    return liveViewManager.zoom(win, payload?.slot, payload?.delta);
  });

  ipcMain.handle('jiuyu:live-open-login', (event, platform) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    const win = BrowserWindow.fromWebContents(event.sender);
    return liveViewManager.openLoginWindow(platform, win);
  });

  ipcMain.handle('jiuyu:live-clear-login', async event => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    const win = BrowserWindow.fromWebContents(event.sender);
    return confirmAndClearLoginData(win);
  });

  ipcMain.handle('jiuyu:set-window-size', (event, size) => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return { ok: false };
    return applyWindowContentSize(win, size?.width, size?.height);
  });

  ipcMain.handle('jiuyu:quit-app', event => {
    if (!isAllowedLocalUrl(event.senderFrame?.url || '')) return { ok: false, error: '非法来源' };
    isQuitting = true;
    app.quit();
    return { ok: true };
  });
}

async function runSmokeTestIfRequested() {
  const outPng = getCliArgValue('--smoke-test-out=');
  if (!outPng || !mainWindow) return;
  try {
    await new Promise(resolve => {
      if (mainWindow.webContents.isLoading()) {
        mainWindow.webContents.once('did-finish-load', resolve);
      } else {
        resolve();
      }
    });
    await new Promise(r => setTimeout(r, 900));
    const report = await mainWindow.webContents.executeJavaScript(`(async () => {
      const ch = document.getElementById('room-channel')?.textContent || '';
      const obs = document.getElementById('obs-preview-url')?.textContent || '';
      const health = await fetch('/api/health').then(r => r.json());
      const avatars = await fetch('/api/player-avatars').then(r => r.json());
      return { ch, obs, health, avatarCount: (avatars.items || []).length, hasDesktopBridge: Boolean(window.JiuyuDesktop?.isDesktop) };
    })()`);
    const img = await mainWindow.webContents.capturePage();
    fs.mkdirSync(path.dirname(outPng), { recursive: true });
    fs.writeFileSync(outPng, img.toPNG());
    fs.writeFileSync(outPng + '.json', JSON.stringify(report, null, 2), 'utf8');
    console.log('SMOKE_TEST_OK', JSON.stringify(report));
    isQuitting = true;
    if (serverHandle) await serverHandle.close();
    app.exit(0);
  } catch (err) {
    console.error('SMOKE_TEST_FAILED', err);
    isQuitting = true;
    if (serverHandle) await serverHandle.close();
    app.exit(1);
  }
}

const gotLock = getCliArgValue('--smoke-test-out=') ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const appMode = readAppMode();
    const webRoot = resolveWebRoot();
    const baseDir = resolveExternalBaseDir();
    externalAvatarDir = appMode === 'broadcast' ? resolveBroadcastAvatarDir(baseDir) : ensureAvatarDir(baseDir);

    const preferredPortArg = Number.parseInt(getCliArgValue('--port='), 10);
    const preferredPorts = Number.isInteger(preferredPortArg) && preferredPortArg >= 0
      ? [preferredPortArg]
      : (appMode === 'broadcast'
        ? [18975, 18976, 18977, 18978, 18979, 0]
        : [18965, 18966, 18967, 18968, 18969, 18970, 0]);

    const srv = createDesktopServer({
      webRoot,
      appDir: __dirname,
      externalAvatarDir,
      preferredPorts,
      onShutdownRequest: () => {
        isQuitting = true;
        app.quit();
      },
    });
    serverHandle = await srv.start();
    serverPort = serverHandle.port;
    serverBaseUrl = serverHandle.baseUrl;
    await ensureLoopbackProxyBypass(serverBaseUrl, readExternalBrokerOverride(baseDir));

    registerIpc();
    app.on('child-process-gone', (_ev, details) => {
      try { console.error('[child-process-gone]', details && details.type, details && details.reason); } catch (_) {}
    });
    try {
      session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
        try {
          const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
          callback({ video: sources[0], audio: process.platform === 'win32' ? 'loopback' : undefined });
        } catch (_) {
          callback({});
        }
      });
    } catch (_) {}
    createMainWindow(appMode, baseDir);
    runSmokeTestIfRequested();
  }).catch(err => {
    dialog.showErrorBox('旧雨杯 S2 启动失败', `无法启动内置本机服务：${err.message}`);
    app.exit(1);
  });

  app.on('window-all-closed', async () => {
    isQuitting = true;
    liveViewManager.closeAll();
    if (serverHandle) {
      try { await serverHandle.close(); } catch (_) {}
      serverHandle = null;
    }
    app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    liveViewManager.closeAll();
    if (serverHandle) {
      serverHandle.close().catch(() => {});
      serverHandle = null;
    }
  });
}
