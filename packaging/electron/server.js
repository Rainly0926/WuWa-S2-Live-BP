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
  // Reject duplicate Host headers (rawHeaders check prevents HTTP request smuggling / ambiguity)
  let hostHeaderCount = 0;
  if (Array.isArray(req.rawHeaders)) {
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      if (String(req.rawHeaders[i] || '').toLowerCase() === 'host') hostHeaderCount += 1;
    }
  }
  if (hostHeaderCount > 1) return false;
  const hostHeader = String(req.headers.host || '').trim().toLowerCase();
  const hostMatch = /^(127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/.exec(hostHeader);
  if (!hostMatch) return false;
  if (hostMatch[2]) {
    const portNum = Number(hostMatch[2]);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }
  const origin = req.headers.origin;
  if (origin) {
    const originLow = String(origin).trim().toLowerCase();
    if (originLow !== `http://${hostHeader}`) return false;
  }
  return true;
}

function hasHiddenSegment(relPath) {
  const parts = relPath.replace(/\\/g, '/').split('/');
  return parts.some(part => part.startsWith('.') && part !== '.' && part !== '..');
}

function isWithinRealRoot(realRoot, realTarget) {
  const rootCmp = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  const targetCmp = process.platform === 'win32' ? realTarget.toLowerCase() : realTarget;
  const prefix = rootCmp.endsWith(path.sep) ? rootCmp : rootCmp + path.sep;
  return targetCmp === rootCmp || targetCmp.startsWith(prefix);
}

function safeResolveUnder(baseDir, rawPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch (_) {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const stripped = decoded.replace(/^\/+/, '');
  if (hasHiddenSegment(stripped)) return null;
  const rootAbs = path.resolve(baseDir);
  const rootCmp = process.platform === 'win32' ? rootAbs.toLowerCase() : rootAbs;
  const rootPrefix = rootCmp.endsWith(path.sep) ? rootCmp : rootCmp + path.sep;
  const targetAbs = path.resolve(rootAbs, stripped);
  const targetCmp = process.platform === 'win32' ? targetAbs.toLowerCase() : targetAbs;
  if (targetCmp !== rootCmp && !targetCmp.startsWith(rootPrefix)) return null;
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
      if (!isWithinRealRoot(rootAbs, resolved)) continue;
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

function serveFileWithRange(req, res, filePath, opts = {}) {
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

  const cacheable = Boolean(opts.cacheable);
  const etag = cacheable ? `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"` : '';
  const baseHeaders = {
    'Content-Type': guessMime(filePath),
    'Cache-Control': cacheable ? 'private, max-age=3600' : 'no-store',
    'Accept-Ranges': 'bytes',
    'Last-Modified': stat.mtime.toUTCString(),
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    ...(etag ? { ETag: etag } : {}),
  };

  const rangeHeader = String(req.headers.range || '').trim();
  if (cacheable && !rangeHeader && (req.method === 'GET' || req.method === 'HEAD')) {
    const inm = String(req.headers['if-none-match'] || '').trim();
    if (inm && inm.split(',').some(tag => tag.trim() === etag || tag.trim() === '*')) {
      res.writeHead(304, baseHeaders);
      res.end();
      return;
    }
  }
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
    res.on('close', () => { if (!stream.destroyed) stream.destroy(); });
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
  res.on('close', () => { if (!stream.destroyed) stream.destroy(); });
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
  const drawBuckets = new Map();
  const MAX_DRAW_BUCKETS = 32;
  const MAX_DRAW_EVENTS = 32;
  const fatalUtf8 = new TextDecoder('utf-8', { fatal: true });

  function drawBucketKey(urlObj, payload) {
    const rawCh = String((payload && typeof payload.channel === 'string' && payload.channel) || urlObj.searchParams.get('channel') || 'default').trim();
    const rawGrp = String((payload && typeof payload.group === 'string' && payload.group) || urlObj.searchParams.get('group') || '16').trim();
    const ch = /^[a-zA-Z0-9_-]{1,100}$/.test(rawCh) ? rawCh : 'default';
    const grp = ['16', 'A', 'B'].includes(rawGrp) ? rawGrp : '16';
    return `${ch}::${grp}`;
  }

  function getDrawBucket(bucketKey) {
    let bucket = drawBuckets.get(bucketKey);
    if (!bucket) {
      if (drawBuckets.size >= MAX_DRAW_BUCKETS) drawBuckets.delete(drawBuckets.keys().next().value);
      bucket = { seq: 0, state: null, event: null, eventSeq: 0, events: [] };
      drawBuckets.set(bucketKey, bucket);
    }
    return bucket;
  }

  function readJsonBody(req, maxBytes = 128 * 1024) {
    return new Promise((resolve, reject) => {
      const contentLen = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(contentLen) && contentLen > maxBytes) {
        req.resume();
        const err = new Error('请求体过大');
        err.statusCode = 413;
        reject(err);
        return;
      }
      const chunks = [];
      let total = 0;
      let rejected = false;
      req.on('data', chunk => {
        if (rejected) return;
        total += chunk.length;
        if (total > maxBytes) {
          rejected = true;
          const err = new Error('请求体过大');
          err.statusCode = 413;
          reject(err);
          req.resume();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (rejected) return;
        try {
          const text = fatalUtf8.decode(Buffer.concat(chunks));
          const parsed = JSON.parse(text || '{}');
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            const err = new Error('JSON 请求体必须是对象');
            err.statusCode = 400;
            reject(err);
            return;
          }
          resolve(parsed);
        } catch (_) {
          const err = new Error('JSON 格式或 UTF-8 编码无效');
          err.statusCode = 400;
          reject(err);
        }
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
          const bucket = getDrawBucket(drawBucketKey(urlObj, payload));
          if (payload && typeof payload.state === 'object' && payload.state && !Array.isArray(payload.state)) {
            bucket.state = payload.state;
            bucket.seq += 1;
          }
          if (payload && typeof payload.event === 'object' && payload.event && !Array.isArray(payload.event)) {
            bucket.event = payload.event;
            bucket.eventSeq += 1;
            bucket.events.push({ seq: bucket.eventSeq, event: payload.event });
            if (bucket.events.length > MAX_DRAW_EVENTS) bucket.events.splice(0, bucket.events.length - MAX_DRAW_EVENTS);
          }
          sendJson(res, 200, { ok: true, seq: bucket.seq, eventSeq: bucket.eventSeq });
        }).catch(err => sendJson(res, err.statusCode || 400, { error: err.message || '抽签状态无效' }));
        return;
      }
      if (reqPath === '/api/resolve') {
        readJsonBody(req, 16 * 1024).then(async payload => {
          const out = await liveResolver.resolveRoom(payload?.url || '', Boolean(payload?.refresh));
          sendJson(res, 200, out);
        }).catch(err => sendJson(res, err.statusCode || 400, { error: err.message || '直播间解析失败' }));
        return;
      }
      if (reqPath === '/api/media') {
        readJsonBody(req, 16 * 1024).then(async payload => {
          const out = await liveResolver.registerDirectMedia(payload?.url || '');
          sendJson(res, 200, out);
        }).catch(err => sendJson(res, err.statusCode || 400, { error: err.message || '媒体地址无效' }));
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
      const key = drawBucketKey(urlObj, null);
      const bucket = drawBuckets.get(key) || { seq: 0, state: null, event: null, eventSeq: 0, events: [] };
      const afterEventSeq = Number(urlObj.searchParams.get('afterEventSeq') || 0);
      const events = Number.isFinite(afterEventSeq) && afterEventSeq > 0
        ? bucket.events.filter(it => it.seq > afterEventSeq)
        : bucket.events;
      sendJson(res, 200, {
        seq: bucket.seq,
        state: bucket.state,
        event: bucket.event,
        eventSeq: bucket.eventSeq,
        events,
      });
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
        hasExternalAvatarDir: Boolean(externalAvatarDir),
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
        if (!isWithinRealRoot(realRoot, realFile)) {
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
    let realStatic;
    let realWebRoot;
    try {
      realWebRoot = fs.realpathSync(webRoot);
      realStatic = fs.realpathSync(staticTarget);
      if (!isWithinRealRoot(realWebRoot, realStatic)) {
        sendText(res, 403, 'Forbidden');
        return;
      }
    } catch (_) {
      sendText(res, 404, 'Not Found');
      return;
    }
    const relReal = path.relative(realWebRoot, realStatic).replace(/\\/g, '/');
    const relLow = relReal.toLowerCase();
    if (hasHiddenSegment(relReal) || relLow === 'live_server.py' || relLow.startsWith('packaging/') || relLow.startsWith('delivery/') || relLow.startsWith('tests/')) {
      sendText(res, 403, 'Forbidden');
      return;
    }
    const isStaticAsset = /^(?:images|media|vendor)\//i.test(relReal);
    serveFileWithRange(req, res, realStatic, { cacheable: isStaticAsset });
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

function parseValidBrokerUrl(rawText) {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.length > 300 || /\s/.test(line)) return '';
    try {
      const u = new URL(line);
      if (u.protocol === 'wss:' && u.hostname && !u.username && !u.password) {
        return u.href;
      }
    } catch (_) {}
    return '';
  }
  return '';
}

function readExternalChannelOverride(baseDir) {
  if (!baseDir) return '';
  const candidates = [
    path.join(baseDir, '比赛频道.txt'),
    path.join(path.dirname(baseDir), '比赛频道.txt'),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const cleaned = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
      for (const rawLine of cleaned.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        if (/^[A-Za-z0-9_-]{3,100}$/.test(line)) return line;
        break;
      }
    } catch (_) {}
  }
  return '';
}

function readExternalBrokerOverride(baseDir) {
  if (!baseDir) return '';
  const candidates = [
    path.join(baseDir, '同步服务器.txt'),
    path.join(path.dirname(baseDir), '同步服务器.txt'),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const parsed = parseValidBrokerUrl(fs.readFileSync(p, 'utf8'));
      if (parsed) return parsed;
    } catch (_) {}
  }
  return '';
}

module.exports = {
  createDesktopServer,
  safeResolveUnder,
  scanAvatarDir,
  guessMime,
  parseValidBrokerUrl,
  readExternalChannelOverride,
  readExternalBrokerOverride,
};
