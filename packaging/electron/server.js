'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createLiveResolver } = require('./live-resolver');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const AVATAR_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_AVATAR_BYTES = 12 * 1024 * 1024;

function guessMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function isLocalRequest(req) {
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  const hostHeader = String(req.headers.host || '').trim();
  const hostname = hostHeader.replace(/:\d+$/, '').toLowerCase();
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') return false;
  const origin = req.headers.origin;
  if (origin) {
    const allowedA = `http://${hostHeader}`;
    const allowedB = `https://${hostHeader}`;
    if (origin !== allowedA && origin !== allowedB) return false;
  }
  return true;
}

function hasHiddenSegment(relPath) {
  const parts = relPath.replace(/\\/g, '/').split('/');
  return parts.some(part => part.startsWith('.') && part !== '.' && part !== '..');
}

function safeResolveUnder(baseDir, rawPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch (_) {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const stripped = decoded.replace(/^\/+/, '');
  if (hasHiddenSegment(stripped)) return null;
  const rootAbs = path.resolve(baseDir);
  const rootPrefix = rootAbs.endsWith(path.sep) ? rootAbs : rootAbs + path.sep;
  const targetAbs = path.resolve(rootAbs, stripped);
  if (targetAbs !== rootAbs && !targetAbs.startsWith(rootPrefix)) return null;
  return targetAbs;
}

function scanAvatarDir(dirPath, urlPrefix, sourceTag) {
  const items = [];
  if (!dirPath) return items;
  let rootAbs;
  try {
    rootAbs = fs.realpathSync(dirPath);
  } catch (_) {
    return items;
  }
  let entries;
  try {
    entries = fs.readdirSync(rootAbs, { withFileTypes: true });
  } catch (_) {
    return items;
  }
  entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'zh-Hans-CN'));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!AVATAR_EXTS.has(ext)) continue;
    const full = path.join(rootAbs, entry.name);
    try {
      const resolved = fs.realpathSync(full);
      if (!resolved.startsWith(rootAbs + path.sep)) continue;
      const stat = fs.statSync(resolved);
      if (!stat.isFile() || stat.size > MAX_AVATAR_BYTES) continue;
      items.push({
        name: path.basename(entry.name, ext),
        file: entry.name,
        url: urlPrefix + encodeURIComponent(entry.name),
        source: sourceTag,
      });
    } catch (_) {
      // ignore unreadable or broken links
    }
  }
  return items;
}

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
  });
  res.end(body);
}

function sendText(res, statusCode, message) {
  const body = Buffer.from(String(message || ''), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function serveFileWithRange(req, res, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      sendText(res, 404, 'Not Found');
      return;
    }
  } catch (_) {
    sendText(res, 404, 'Not Found');
    return;
  }

  const baseHeaders = {
    'Content-Type': guessMime(filePath),
    'Cache-Control': 'no-store',
    'Accept-Ranges': 'bytes',
    'Last-Modified': stat.mtime.toUTCString(),
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
  };

  const rangeHeader = String(req.headers.range || '').trim();
  if (req.method === 'GET' && rangeHeader.startsWith('bytes=')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    const total = stat.size;
    let start = 0;
    let end = total - 1;
    let valid = Boolean(match && (match[1] || match[2]) && total > 0);
    if (valid) {
      if (match[1]) {
        start = Number.parseInt(match[1], 10);
        end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
      } else {
        const suffix = Number.parseInt(match[2], 10);
        if (suffix <= 0) valid = false;
        start = Math.max(0, total - suffix);
        end = total - 1;
      }
      if (!(start >= 0 && start <= end && end < total)) valid = false;
    }
    if (!valid) {
      res.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${total}`,
        'Content-Length': '0',
      });
      res.end();
      return;
    }
    const chunkLen = end - start + 1;
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(chunkLen),
    });
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) sendText(res, 500, 'Read Error');
      else res.destroy();
    });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': String(stat.size),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) sendText(res, 500, 'Read Error');
    else res.destroy();
  });
  stream.pipe(res);
}

function createDesktopServer(options = {}) {
  const webRoot = path.resolve(options.webRoot || path.resolve(__dirname, '..', '..'));
  const appDir = path.resolve(options.appDir || __dirname);
  const externalAvatarDir = options.externalAvatarDir ? path.resolve(options.externalAvatarDir) : '';
  const preferredPorts = Array.isArray(options.preferredPorts) && options.preferredPorts.length
    ? options.preferredPorts
    : [18965, 18966, 18967, 18968, 18969, 18970, 0];
  const onShutdownRequest = typeof options.onShutdownRequest === 'function' ? options.onShutdownRequest : null;

  let boundPort = 0;
  const liveResolver = createLiveResolver();
  const drawState = { seq: 0, state: null, event: null, eventSeq: 0 };

  function readJsonBody(req, maxBytes = 128 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', chunk => {
        total += chunk.length;
        if (total > maxBytes) { reject(new Error('请求体过大')); req.destroy(); return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
        catch (_) { reject(new Error('JSON 格式无效')); }
      });
      req.on('error', reject);
    });
  }

  const server = http.createServer((req, res) => {
    if (!isLocalRequest(req)) {
      sendJson(res, 403, { error: '本机服务仅接受 127.0.0.1 / localhost 访问' });
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch (_) {
      sendText(res, 400, 'Bad Request');
      return;
    }

    const reqPath = urlObj.pathname;

    if (req.method === 'POST') {
      if (reqPath === '/api/shutdown') {
        sendJson(res, 200, { ok: true, stopping: true });
        setTimeout(() => {
          server.close(() => {
            if (onShutdownRequest) onShutdownRequest();
          });
        }, 30);
        return;
      }
      if (reqPath === '/api/draw-state') {
        readJsonBody(req, 128 * 1024).then(payload => {
          if (payload && typeof payload.state === 'object' && payload.state) {
            drawState.state = payload.state;
            drawState.seq += 1;
          }
          if (payload && typeof payload.event === 'object' && payload.event) {
            drawState.event = payload.event;
            drawState.eventSeq += 1;
          }
          sendJson(res, 200, { ok: true, seq: drawState.seq, eventSeq: drawState.eventSeq });
        }).catch(err => sendJson(res, 400, { error: err.message || '抽签状态无效' }));
        return;
      }
      if (reqPath === '/api/resolve') {
        readJsonBody(req, 16 * 1024).then(async payload => {
          const out = await liveResolver.resolveRoom(payload?.url || '');
          sendJson(res, 200, out);
        }).catch(err => sendJson(res, 400, { error: err.message || '直播间解析失败' }));
        return;
      }
      if (reqPath === '/api/media') {
        readJsonBody(req, 16 * 1024).then(async payload => {
          const out = await liveResolver.registerDirectMedia(payload?.url || '');
          sendJson(res, 200, out);
        }).catch(err => sendJson(res, 400, { error: err.message || '媒体地址无效' }));
        return;
      }
      sendJson(res, 404, { error: '接口不存在' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed');
      return;
    }

    if (reqPath === '/api/draw-state') {
      sendJson(res, 200, drawState);
      return;
    }

    if (reqPath.startsWith('/api/video/')) {
      const m = /^\/api\/video\/([a-f0-9]{16,64})\.(?:m3u8|bin)$/i.exec(reqPath);
      if (!m) { sendText(res, 404, 'Not Found'); return; }
      liveResolver.serveProxy(req, res, m[1]).catch(() => {
        if (!res.headersSent) sendText(res, 502, 'Proxy Error');
      });
      return;
    }

    if (reqPath === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'jiuyu-desktop',
        port: boundPort,
        externalAvatarDir,
        webRootReady: fs.existsSync(path.join(webRoot, 'broadcast.html')) || fs.existsSync(path.join(webRoot, 'studio.html')),
      });
      return;
    }

    if (reqPath === '/api/player-avatars') {
      const extItems = scanAvatarDir(externalAvatarDir, '/api/external-avatar/', 'external');
      const seen = new Set(extItems.map(it => it.file.toLowerCase()));
      const builtInItems = scanAvatarDir(path.join(webRoot, 'images', 'players'), './images/players/', 'bundled')
        .filter(it => !seen.has(it.file.toLowerCase()));
      sendJson(res, 200, {
        folder: externalAvatarDir ? '选手头像' : 'images/players',
        externalDir: externalAvatarDir,
        items: [...extItems, ...builtInItems],
      });
      return;
    }

    if (reqPath.startsWith('/api/external-avatar/')) {
      if (!externalAvatarDir) {
        sendText(res, 404, 'Not Found');
        return;
      }
      let rawName;
      try {
        rawName = decodeURIComponent(reqPath.slice('/api/external-avatar/'.length));
      } catch (_) {
        sendText(res, 400, 'Bad Filename');
        return;
      }
      if (!rawName || rawName.includes('/') || rawName.includes('\\') || rawName.startsWith('.')) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      const ext = path.extname(rawName).toLowerCase();
      if (!AVATAR_EXTS.has(ext)) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      const target = safeResolveUnder(externalAvatarDir, rawName);
      if (!target) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      try {
        const realRoot = fs.realpathSync(externalAvatarDir);
        const realFile = fs.realpathSync(target);
        if (!realFile.startsWith(realRoot + path.sep)) {
          sendText(res, 403, 'Forbidden');
          return;
        }
        const st = fs.statSync(realFile);
        if (!st.isFile() || st.size > MAX_AVATAR_BYTES) {
          sendText(res, 404, 'Not Found');
          return;
        }
        serveFileWithRange(req, res, realFile);
      } catch (_) {
        sendText(res, 404, 'Not Found');
      }
      return;
    }

    if (reqPath.startsWith('/api/')) {
      sendJson(res, 404, { error: '接口不存在' });
      return;
    }

    if (reqPath === '/' || reqPath === '/desktop-home.html') {
      const desktopHome = path.join(appDir, 'desktop-home.html');
      if (fs.existsSync(desktopHome)) {
        serveFileWithRange(req, res, desktopHome);
        return;
      }
    }

    const fallbackEntry = fs.existsSync(path.join(webRoot, 'start.html')) ? 'start.html' : 'broadcast.html';
    const staticTarget = safeResolveUnder(webRoot, reqPath === '/' ? fallbackEntry : reqPath);
    if (!staticTarget) {
      sendText(res, 403, 'Forbidden');
      return;
    }
    serveFileWithRange(req, res, staticTarget);
  });

  function listenOnPort(port) {
    return new Promise((resolve, reject) => {
      const onError = err => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve(boundPort);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
  }

  async function start() {
    let lastError = null;
    for (const port of preferredPorts) {
      try {
        const actualPort = await listenOnPort(port);
        return {
          port: actualPort,
          baseUrl: `http://127.0.0.1:${actualPort}`,
          close: () => new Promise(resolve => server.close(() => resolve())),
        };
      } catch (err) {
        lastError = err;
        if (err && err.code !== 'EADDRINUSE' && err.code !== 'EACCES') break;
      }
    }
    throw lastError || new Error('无法启动本机服务端口');
  }

  return { server, start };
}

module.exports = { createDesktopServer, safeResolveUnder, scanAvatarDir, guessMime };
