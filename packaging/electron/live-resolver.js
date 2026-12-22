'use strict';

const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DOUYIN_HOSTS = new Set(['live.douyin.com', 'www.douyin.com', 'douyin.com', 'v.douyin.com', 'webcast.amemv.com', 'm.douyin.com']);
const TRUSTED_CDNS = [
  '.bilivideo.com', '.bilivideo.cn',
  '.douyincdn.com', '.douyinliving.com', '.bytecdn.cn', '.bytedance.com',
  '.bytefcdn.com', '.bytefcdnrd.com', '.bytetos.com', '.volcvideo.com', '.volccdn.com',
  '.zjcdn.com', '.snssdk.com',
  '.livehwc1.com', '.livehwc2.com', '.livehwc3.com', '.livehwc4.com',
  '.cdnhwc1.com', '.cdnhwc2.com', '.cdnhwc3.com', '.cdnhwc4.com',
  '.alicdn.com', '.alikunlun.com', '.myqcloud.com', '.tlivecdn.com', '.wscdns.com', '.wswebpic.com',
  '.kwimgs.com', '.yximgs.com',
];
const MAX_MEDIA_RECORDS = 8000;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const IDLE_TTL_MS = 2 * 3600 * 1000;
const ROOM_CACHE_MS = 90 * 1000;

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
    if (p[0] >= 224) return true;
    return false;
  }
  const low = ip.toLowerCase();
  if (low === '::' || low === '::1' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:') || low.startsWith('ff')) {
    return true;
  }
  return false;
}

function isFakeIp(ip) {
  if (!net.isIPv4(ip)) return false;
  const p = ip.split('.').map(Number);
  return p[0] === 198 && (p[1] === 18 || p[1] === 19);
}

function isTrustedMediaHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (['live.douyin.com', 'v.douyin.com', 'api.live.bilibili.com', 'interactive-examples.mdn.mozilla.net', 'test-streams.mux.dev'].includes(h)) {
    return true;
  }
  return TRUSTED_CDNS.some(suffix => h.endsWith(suffix));
}

async function assertPublicUrl(rawUrl, allowTrustedFakeIp = false) {
  let u;
  try { u = new URL(rawUrl); } catch (_) { throw new Error('视频源 URL 无效'); }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname || u.username || u.password) {
    throw new Error('视频源必须是公开 HTTP/HTTPS 地址');
  }
  if (u.hostname === 'localhost' || u.hostname.endsWith('.local')) {
    throw new Error('禁止代理本机或内网地址');
  }
  let addrs;
  try {
    addrs = await dns.lookup(u.hostname, { all: true, verbatim: true });
  } catch (_) {
    throw new Error('无法解析视频来源域名');
  }
  if (!addrs || !addrs.length) throw new Error('无法解析视频来源域名');
  const trusted = allowTrustedFakeIp || isTrustedMediaHost(u.hostname);
  for (const a of addrs) {
    const ip = a.address;
    if (isFakeIp(ip)) {
      if (!trusted) throw new Error('禁止通过不可信域名的 Fake-IP 代理');
      continue;
    }
    if (isPrivateIp(ip)) throw new Error('禁止代理内网或本机地址');
  }
  return u;
}

function extractDouyinRid(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch (_) { return ''; }
  const host = u.hostname.toLowerCase();
  if (host === 'live.douyin.com') {
    const m = /^\/(\d{4,18})(?:\/|$)/.exec(u.pathname || '');
    if (m) return m[1];
  }
  if (DOUYIN_HOSTS.has(host)) {
    for (const k of ['live_web_rid', 'web_rid', 'room_id']) {
      const v = u.searchParams.get(k);
      if (v && /^\d{4,18}$/.test(v)) return v;
    }
    const pm = /\/(?:live|reflow)\/(\d{4,18})(?:\/|$)/.exec(u.pathname || '');
    if (pm) return pm[1];
  }
  return '';
}

function validateRoomUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 4000) throw new Error('直播间链接无效');
  let u;
  try { u = new URL(rawUrl.trim()); } catch (_) { throw new Error('直播间链接格式无效'); }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) {
    throw new Error('仅支持 http/https 直播间链接');
  }
  const host = u.hostname.toLowerCase();
  if (host === 'live.bilibili.com' && /^\/(?:blanc\/|h5\/)?\d+\/?$/i.test(u.pathname)) {
    const id = u.pathname.replace(/\/+$/, '').split('/').pop();
    return { platform: 'bilibili', url: `https://live.bilibili.com/${id}`, roomId: id };
  }
  if (DOUYIN_HOSTS.has(host)) {
    const rid = extractDouyinRid(u.href);
    if (rid) return { platform: 'douyin', url: `https://live.douyin.com/${rid}`, roomId: rid };
    if (host === 'v.douyin.com' && /^\/[A-Za-z0-9_-]{4,32}\/?$/.test(u.pathname)) {
      return { platform: 'douyin', url: `https://v.douyin.com/${u.pathname.replace(/^\/+|\/+$/g, '')}/`, roomId: '' };
    }
  }
  throw new Error('直连解析支持抖音与 B 站直播间；其他平台将自动使用桌面原生内嵌播放');
}

function httpGetBuffer(rawUrl, headers = {}, maxBytes = 4 * 1024 * 1024, maxRedirects = 5, allowTrustedFakeIp = false) {
  return new Promise((resolve, reject) => {
    (async () => {
      let currentUrl = rawUrl;
      for (let hop = 0; hop <= maxRedirects; hop++) {
        let u;
        try { u = await assertPublicUrl(currentUrl, allowTrustedFakeIp); } catch (err) { reject(err); return; }
        const mod = u.protocol === 'https:' ? https : http;
        const result = await new Promise((res2, rej2) => {
          let settled = false;
          const ok = v => { if (!settled) { settled = true; res2(v); } };
          const fail = e => { if (!settled) { settled = true; rej2(e); } };
          const req = mod.get(u.href, { headers, timeout: 12000 }, resp => {
            const status = resp.statusCode || 0;
            if (status >= 300 && status < 400 && resp.headers.location) {
              resp.resume();
              ok({ redirect: new URL(resp.headers.location, u.href).href });
              return;
            }
            const chunks = [];
            let total = 0;
            resp.on('data', chunk => {
              total += chunk.length;
              if (total <= maxBytes) {
                chunks.push(chunk);
              } else {
                const remain = maxBytes - (total - chunk.length);
                if (remain > 0) chunks.push(chunk.subarray(0, remain));
                ok({ status, headers: resp.headers, url: u.href, body: Buffer.concat(chunks) });
                resp.destroy();
              }
            });
            resp.on('end', () => ok({ status, headers: resp.headers, url: u.href, body: Buffer.concat(chunks) }));
            resp.on('close', () => ok({ status, headers: resp.headers, url: u.href, body: Buffer.concat(chunks) }));
            resp.on('error', err => { if (!settled) fail(err); });
          });
          req.on('timeout', () => { req.destroy(new Error('请求超时')); });
          req.on('error', fail);
        });
        if (result.redirect) {
          currentUrl = result.redirect;
          continue;
        }
        resolve(result);
        return;
      }
      reject(new Error('重定向次数过多'));
    })().catch(reject);
  });
}

function pickDouyinHls(streamUrl) {
  if (!streamUrl || typeof streamUrl !== 'object') return '';
  const sdRaw = streamUrl.live_core_sdk_data?.pull_data?.stream_data;
  if (typeof sdRaw === 'string' && sdRaw.trim()) {
    try {
      const sd = JSON.parse(sdRaw)?.data || {};
      for (const q of ['origin', 'uhd', 'hd', 'sd', 'ld']) {
        const main = sd[q]?.main;
        const hls = typeof main?.hls === 'string' ? main.hls.trim() : '';
        if (!hls) continue;
        let vcodec = '';
        try { vcodec = String(JSON.parse(main.sdk_params || '{}')?.VCodec || '').toLowerCase(); } catch (_) {}
        if (/hevc|h265|hvc|av01|av1/.test(vcodec)) continue;
        return hls;
      }
    } catch (_) {}
  }
  const hlsMap = streamUrl.hls_pull_url_map || {};
  for (const key of ['ORIGIN', 'FULL_HD1', 'HD1', 'SD1', 'SD2']) {
    const u = typeof hlsMap[key] === 'string' ? hlsMap[key].trim() : '';
    if (u) return u;
  }
  return typeof streamUrl.hls_pull_url === 'string' ? streamUrl.hls_pull_url.trim() : '';
}

function rewriteManifest(text, baseUrl, registerFn) {
  if (/^#EXT-X-DEFINE:/m.test(text) || text.includes('{$')) {
    throw new Error('暂不支持含变量的 HLS 播放列表');
  }
  const rewriteUri = uri => {
    if (/^data:/i.test(uri)) return uri;
    const abs = new URL(uri, baseUrl).href;
    return registerFn(abs);
  };
  return text.split(/\r?\n/).map(line => {
    if (line.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${rewriteUri(uri)}"`);
    }
    if (line.trim()) return rewriteUri(line.trim());
    return line;
  }).join('\n') + '\n';
}

function createLiveResolver() {
  const secret = crypto.randomBytes(24).toString('hex');
  const records = new Map();
  const roomCache = new Map();
  let ttwidCache = { value: '', expires: 0 };

  function pruneRecords() {
    const now = Date.now();
    for (const [k, rec] of records.entries()) {
      if (rec.expires <= now) records.delete(k);
    }
    while (records.size > MAX_MEDIA_RECORDS) {
      const oldest = records.keys().next().value;
      records.delete(oldest);
    }
  }

  function registerMedia(rawUrl, headers = {}, trustedStream = false) {
    const u = new URL(rawUrl);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) {
      throw new Error('无效的媒体流地址');
    }
    const cleanHeaders = {};
    for (const [k, v] of Object.entries(headers || {})) {
      if (['referer', 'user-agent', 'origin', 'accept'].includes(k.toLowerCase()) && typeof v === 'string') {
        cleanHeaders[k] = v;
      }
    }
    const token = crypto.createHash('sha256').update(secret + rawUrl + JSON.stringify(cleanHeaders)).digest('hex').slice(0, 40);
    records.set(token, { url: rawUrl, headers: cleanHeaders, trustedStream: Boolean(trustedStream), expires: Date.now() + IDLE_TTL_MS });
    pruneRecords();
    const ext = /\.m3u8$/i.test(u.pathname) ? '.m3u8' : '.bin';
    return `/api/video/${token}${ext}`;
  }

  function getRecord(token) {
    const rec = records.get(token);
    if (!rec) return null;
    if (rec.expires <= Date.now()) { records.delete(token); return null; }
    rec.expires = Date.now() + IDLE_TTL_MS;
    // LRU：被访问的记录移到队尾，避免长时间比赛后正在使用的主播放列表被先淘汰
    records.delete(token);
    records.set(token, rec);
    return rec;
  }

  async function getDouyinTtwid() {
    if (ttwidCache.value && ttwidCache.expires > Date.now()) return ttwidCache.value;
    const res = await httpGetBuffer('https://live.douyin.com/', {
      'User-Agent': DESKTOP_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9',
    }, 32 * 1024);
    const setCookies = Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : [];
    for (const c of setCookies) {
      const m = /(?:^|;\s*)ttwid=([^;]+)/.exec(c);
      if (m) {
        ttwidCache = { value: m[1], expires: Date.now() + 30 * 60 * 1000 };
        return m[1];
      }
    }
    return '';
  }

  async function resolveDouyin(info) {
    let rid = info.roomId;
    if (!rid) {
      const r = await httpGetBuffer(info.url, { 'User-Agent': DESKTOP_UA, 'Accept-Language': 'zh-CN,zh;q=0.9' }, 256 * 1024);
      rid = extractDouyinRid(r.url);
      if (!rid) {
        const m = /"web_rid\\?":\\?"(\d{4,18})\\?"/.exec(r.body.toString('utf8'));
        if (m) rid = m[1];
      }
    }
    if (!rid) throw new Error('未能识别该抖音直播间号，请直接粘贴 live.douyin.com/房间号');
    const ttwid = await getDouyinTtwid();
    const cookie = ttwid ? `__ac_nonce=067000000000000000000; ttwid=${ttwid}` : '__ac_nonce=067000000000000000000';
    const apiUrl = `https://live.douyin.com/webcast/room/web/enter/?aid=6383&app_name=douyin_web&live_id=1&device_platform=web&language=zh-CN&enter_from=web_live&cookie_enabled=true&screen_width=1920&screen_height=1080&browser_language=zh-CN&browser_platform=Win32&browser_name=Chrome&browser_version=131.0.0.0&web_rid=${rid}`;
    const res = await httpGetBuffer(apiUrl, {
      'User-Agent': DESKTOP_UA,
      'Referer': 'https://live.douyin.com/',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'Cookie': cookie,
    }, 4 * 1024 * 1024);
    const raw = res.body.toString('utf8').trim();
    if (!raw) throw new Error('抖音接口返回空响应，将自动切换原生窗口内嵌播放');
    const json = JSON.parse(raw);
    const room = json?.data?.data?.[0];
    if (!room || typeof room !== 'object') throw new Error('未找到该抖音直播间，请核对链接或房间号');
    if (room.status !== 2) throw new Error('该抖音直播间当前未开播，开播后重新保存或刷新即可接入');
    const hlsUrl = pickDouyinHls(room.stream_url);
    if (!hlsUrl) throw new Error('该抖音直播间暂未返回 H.264 HLS 流');
    await assertPublicUrl(hlsUrl, true);
    const title = String(room.title || room.owner?.nickname || `抖音直播间 ${rid}`);
    return {
      title,
      playback: registerMedia(hlsUrl, { 'User-Agent': DESKTOP_UA, 'Referer': 'https://live.douyin.com/' }, true),
      source: 'douyin',
    };
  }

  async function resolveBilibili(info) {
    const apiUrl = `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=${info.roomId}&no_playurl=0&mask=1&qn=10000&platform=web&protocol=0,1&format=0,1,2&codec=0,1`;
    const res = await httpGetBuffer(apiUrl, { 'User-Agent': DESKTOP_UA, 'Referer': 'https://live.bilibili.com/' }, 2 * 1024 * 1024);
    const data = JSON.parse(res.body.toString('utf8'))?.data || {};
    if (data.live_status !== 1) throw new Error('该 B 站直播间当前未开播');
    const streams = data.playurl_info?.playurl?.stream || [];
    let hlsUrl = '';
    for (const st of streams) {
      if (st.protocol_name !== 'http_hls') continue;
      for (const fmt of (st.format || [])) {
        for (const cod of (fmt.codec || [])) {
          if (cod.codec_name !== 'avc') continue;
          const base = cod.base_url || '';
          for (const ui of (cod.url_info || [])) {
            const cand = `${ui.host || ''}${base}${ui.extra || ''}`;
            if (/^https?:\/\//i.test(cand)) { hlsUrl = cand; break; }
          }
          if (hlsUrl) break;
        }
        if (hlsUrl) break;
      }
      if (hlsUrl) break;
    }
    if (!hlsUrl) throw new Error('该 B 站直播间未提供 H.264 HLS 视频流');
    await assertPublicUrl(hlsUrl, true);
    return {
      title: `B站直播间 ${info.roomId}`,
      playback: registerMedia(hlsUrl, { 'User-Agent': DESKTOP_UA, 'Referer': 'https://live.bilibili.com/' }, true),
      source: 'bilibili',
    };
  }

  async function resolveRoom(rawUrl) {
    const info = validateRoomUrl(rawUrl);
    const cached = roomCache.get(info.url);
    if (cached && cached.expires > Date.now()) {
      const m = /^\/api\/video\/([a-f0-9]+)\./.exec(cached.result.playback);
      if (m && getRecord(m[1])) return cached.result;
    }
    const result = info.platform === 'douyin' ? await resolveDouyin(info) : await resolveBilibili(info);
    roomCache.set(info.url, { result, expires: Date.now() + ROOM_CACHE_MS });
    return result;
  }

  async function registerDirectMedia(rawUrl) {
    const u = await assertPublicUrl(String(rawUrl || '').trim());
    return { playback: registerMedia(u.href, { 'User-Agent': DESKTOP_UA }) };
  }

  async function serveProxy(req, res, token, depth = 0) {
    const rec = getRecord(token);
    if (!rec) {
      res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Source expired; reapply source');
      return;
    }
    let u;
    try { u = await assertPublicUrl(rec.url, rec.trustedStream); } catch (err) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.message);
      return;
    }
    const headers = { ...rec.headers };
    if (req.headers.range) headers.Range = req.headers.range;
    const isManifest = /\.m3u8$/i.test(u.pathname);
    if (isManifest) {
      try {
        const fetched = await httpGetBuffer(u.href, headers, MAX_MANIFEST_BYTES, 5, rec.trustedStream);
        if (fetched.status >= 400) {
          res.writeHead(fetched.status === 404 || fetched.status === 410 ? 410 : 502, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Upstream manifest error');
          return;
        }
        const rewritten = Buffer.from(
          rewriteManifest(fetched.body.toString('utf8'), fetched.url, childUrl => registerMedia(childUrl, rec.headers, rec.trustedStream)),
          'utf8'
        );
        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Content-Length': String(rewritten.length),
          'Cache-Control': 'no-store',
          'Cross-Origin-Resource-Policy': 'same-origin',
        });
        res.end(rewritten);
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(err.message || 'Proxy error');
        }
      }
      return;
    }

    // Stream binary video segment (.ts / .mp4 / .m4s) directly without buffering in RAM
    const mod = u.protocol === 'https:' ? https : http;
    const upstreamReq = mod.get(u.href, { headers, timeout: 15000 }, upRes => {
      if (upRes.statusCode >= 300 && upRes.statusCode < 400 && upRes.headers.location) {
        upRes.resume();
        if (depth >= 5) {
          if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Too many redirects'); }
          return;
        }
        const nextUrl = new URL(upRes.headers.location, u.href).href;
        const nextToken = registerMedia(nextUrl, rec.headers, rec.trustedStream).replace('/api/video/', '').split('.')[0];
        serveProxy(req, res, nextToken, depth + 1).catch(() => {
          if (!res.headersSent) { try { res.writeHead(502); res.end(); } catch (_) {} } else res.destroy();
        });
        return;
      }
      const outHeaders = {
        'Content-Type': upRes.headers['content-type'] || 'video/mp2t',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      };
      if (upRes.headers['content-length']) outHeaders['Content-Length'] = upRes.headers['content-length'];
      if (upRes.headers['content-range']) outHeaders['Content-Range'] = upRes.headers['content-range'];
      if (upRes.headers['accept-ranges']) outHeaders['Accept-Ranges'] = upRes.headers['accept-ranges'];
      res.writeHead(upRes.statusCode || 200, outHeaders);
      upRes.pipe(res);
    });
    upstreamReq.on('timeout', () => upstreamReq.destroy(new Error('Segment timeout')));
    upstreamReq.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Upstream segment failed');
      } else {
        res.destroy();
      }
    });
    req.on('close', () => upstreamReq.destroy());
  }

  return {
    validateRoomUrl,
    resolveRoom,
    registerDirectMedia,
    serveProxy,
    pickDouyinHls,
    rewriteManifest,
  };
}

module.exports = {
  createLiveResolver,
  validateRoomUrl,
  extractDouyinRid,
  pickDouyinHls,
  rewriteManifest,
  isPrivateIp,
};
