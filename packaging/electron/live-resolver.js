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

function parseIpv6ToBytes(addr) {
  let raw = String(addr || '').trim().toLowerCase();
  const zoneIdx = raw.indexOf('%');
  if (zoneIdx >= 0) raw = raw.slice(0, zoneIdx);
  if (!raw || raw.includes(':::')) return null;
  const halves = raw.split('::');
  if (halves.length > 2) return null;
  const parseSide = side => {
    if (!side) return [];
    const parts = side.split(':');
    const groups = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part.includes('.')) {
        if (i !== parts.length - 1 || !net.isIPv4(part)) return null;
        const o = part.split('.').map(Number);
        groups.push((o[0] << 8) | o[1], (o[2] << 8) | o[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(parseInt(part, 16));
      }
    }
    return groups;
  };
  const left = parseSide(halves[0]);
  if (!left) return null;
  let groups;
  if (halves.length === 2) {
    const right = parseSide(halves[1]);
    if (!right || left.length + right.length >= 8) return null;
    groups = [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }
  const bytes = Buffer.alloc(16);
  for (let i = 0; i < 8; i++) bytes.writeUInt16BE(groups[i], i * 2);
  return bytes;
}

function isPrivateIpv4Octets(p) {
  if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true;
  if (p[0] === 169 && p[1] === 254) return true;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
  if (p[0] === 192 && p[1] === 168) return true;
  if (p[0] === 192 && p[1] === 88 && p[2] === 99) return true; // 6to4 relay anycast
  if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
  if (p[0] === 192 && p[1] === 0 && (p[2] === 0 || p[2] === 2)) return true;
  if (p[0] === 198 && (p[1] === 18 || p[1] === 19 || (p[1] === 51 && p[2] === 100))) return true;
  if (p[0] === 203 && p[1] === 0 && p[2] === 113) return true;
  if (p[0] >= 224) return true;
  return false;
}

function extractEmbeddedIpv4(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (net.isIPv4(s)) return s.split('.').map(Number);
  if (net.isIPv6(s)) {
    const b = parseIpv6ToBytes(s);
    if (!b) return null;
    const isZeroPrefix = b.subarray(0, 10).every(v => v === 0);
    // ::ffff:0:0/96 (IPv4-mapped) and ::/96 (deprecated IPv4-compatible)
    if (isZeroPrefix && ((b[10] === 0xff && b[11] === 0xff) || (b[10] === 0 && b[11] === 0))) {
      return [b[12], b[13], b[14], b[15]];
    }
  }
  return null;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  const s = String(ip).trim();
  const v4 = extractEmbeddedIpv4(s);
  if (v4) return isPrivateIpv4Octets(v4);
  if (!net.isIPv6(s)) return true;
  const b = parseIpv6ToBytes(s);
  if (!b) return true;
  const allZero = b.every(v => v === 0);
  if (allZero) return true; // ::
  if (b.subarray(0, 15).every(v => v === 0) && b[15] === 1) return true; // ::1
  if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7 (ULA)
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // fe80::/10 (link-local)
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return true; // fec0::/10 (deprecated site-local)
  if (b[0] === 0xff) return true; // ff00::/8 (multicast)
  if (b[0] === 0x01 && b[1] === 0x00 && b.subarray(2, 8).every(v => v === 0)) return true; // 100::/64 discard
  if (b[0] === 0x20 && b[1] === 0x02) return true; // 2002::/16 (6to4)
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true; // 2001::/32 (Teredo)
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x02 && b[4] === 0x00 && b[5] === 0x00) return true; // 2001:2::/48 benchmarking
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && ((b[3] & 0xf0) === 0x10 || (b[3] & 0xf0) === 0x20)) return true; // 2001:10::/28 & 2001:20::/28
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // 2001:db8::/32
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return true; // 64:ff9b::/96 & 64:ff9b:1::/48 (NAT64)
  return false;
}

function isFakeIp(ip) {
  const p = extractEmbeddedIpv4(ip);
  return !!p && p[0] === 198 && (p[1] === 18 || p[1] === 19);
}

function isTrustedMediaHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (['live.douyin.com', 'v.douyin.com', 'api.live.bilibili.com', 'interactive-examples.mdn.mozilla.net', 'test-streams.mux.dev'].includes(h)) {
    return true;
  }
  return TRUSTED_CDNS.some(suffix => h.endsWith(suffix));
}

async function assertPublicUrl(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch (_) { throw new Error('视频源 URL 无效'); }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname || u.username || u.password) {
    throw new Error('视频源必须是公开 HTTP/HTTPS 地址');
  }
  const hostLow = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (hostLow === 'localhost' || hostLow.endsWith('.local')) {
    throw new Error('禁止代理本机或内网地址');
  }
  let addrs;
  if (net.isIP(hostLow)) {
    addrs = [{ address: hostLow, family: net.isIPv6(hostLow) ? 6 : 4 }];
  } else {
    try {
      addrs = await dns.lookup(u.hostname, { all: true, verbatim: true });
    } catch (_) {
      throw new Error('无法解析视频来源域名');
    }
  }
  if (!addrs || !addrs.length) throw new Error('无法解析视频来源域名');
  // Fake-IP (198.18.0.0/15) is only ever allowed when the current hop's own hostname is a trusted CDN/API.
  const trusted = isTrustedMediaHost(u.hostname);
  for (const a of addrs) {
    const ip = a.address;
    if (isFakeIp(ip)) {
      if (!trusted) throw new Error('禁止通过不可信域名的 Fake-IP 代理');
      continue;
    }
    if (isPrivateIp(ip)) throw new Error('禁止代理内网或本机地址');
  }
  return { url: u, addrs };
}

function makePinnedLookup(addrs) {
  let idx = 0;
  return (_hostname, opts, cb) => {
    const chosen = addrs[idx % addrs.length];
    idx += 1;
    if (opts && opts.all) cb(null, addrs);
    else cb(null, chosen.address, chosen.family || (net.isIPv6(chosen.address) ? 6 : 4));
  };
}

function stripCrossOriginHeaders(headers, prevOrigin, nextOrigin) {
  if (prevOrigin === nextOrigin) return headers;
  const clean = {};
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === 'cookie' || k.toLowerCase() === 'authorization') continue;
    clean[k] = v;
  }
  return clean;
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

function httpGetBuffer(rawUrl, headers = {}, maxBytes = 4 * 1024 * 1024, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    (async () => {
      let currentUrl = rawUrl;
      let currentHeaders = { ...headers };
      for (let hop = 0; hop <= maxRedirects; hop++) {
        let resolved;
        try { resolved = await assertPublicUrl(currentUrl); } catch (err) { reject(err); return; }
        const { url: u, addrs } = resolved;
        const mod = u.protocol === 'https:' ? https : http;
        const result = await new Promise((res2, rej2) => {
          let settled = false;
          const ok = v => { if (!settled) { settled = true; res2(v); } };
          const fail = e => { if (!settled) { settled = true; rej2(e); } };
          const req = mod.get(u.href, { headers: currentHeaders, timeout: 12000, lookup: makePinnedLookup(addrs) }, resp => {
            const status = resp.statusCode || 0;
            if (status >= 300 && status < 400 && resp.headers.location) {
              resp.resume();
              try {
                const next = new URL(resp.headers.location, u.href);
                ok({ redirect: next.href, prevOrigin: u.origin, nextOrigin: next.origin });
              } catch (_) {
                fail(new Error('重定向地址无效'));
              }
              return;
            }
            const chunks = [];
            let total = 0;
            let endedCleanly = false;
            resp.on('data', chunk => {
              total += chunk.length;
              if (total > maxBytes) {
                fail(new Error('上游响应过大'));
                resp.destroy();
                return;
              }
              chunks.push(chunk);
            });
            resp.on('end', () => {
              endedCleanly = true;
              ok({ status, headers: resp.headers, url: u.href, body: Buffer.concat(chunks) });
            });
            resp.on('close', () => {
              if (!endedCleanly) fail(new Error('上游连接提前中断'));
            });
            resp.on('error', err => fail(err));
          });
          req.on('timeout', () => { req.destroy(new Error('请求超时')); });
          req.on('error', fail);
        });
        if (result.redirect) {
          currentHeaders = stripCrossOriginHeaders(currentHeaders, result.prevOrigin, result.nextOrigin);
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
  const rewriteUri = (uri, allowAesKeyData = false) => {
    const trimmed = String(uri || '').trim();
    if (/^data:/i.test(trimmed)) {
      if (!allowAesKeyData) throw new Error('不支持的 HLS 内联数据 URI');
      const m = /^data:application\/octet-stream;base64,([A-Za-z0-9+/]{22}==)$/.exec(trimmed);
      if (!m) throw new Error('不支持的 HLS 内联数据 URI');
      const rawKey = Buffer.from(m[1], 'base64');
      if (rawKey.length !== 16 || rawKey.toString('base64') !== m[1]) {
        throw new Error('不支持的 HLS 内联数据 URI');
      }
      return trimmed;
    }
    const abs = new URL(trimmed, baseUrl).href;
    return registerFn(abs);
  };
  return text.split(/\r?\n/).map(line => {
    if (line.startsWith('#')) {
      const isAesKeyLine = /^#EXT-X-(?:SESSION-)?KEY:/i.test(line) && /\bMETHOD=AES-128\b/i.test(line);
      return line.replace(/URI=(?:"([^"]+)"|'([^']+)')/g, (_m, dq, sq) => {
        const quote = dq !== undefined ? '"' : "'";
        return `URI=${quote}${rewriteUri(dq !== undefined ? dq : sq, isAesKeyLine)}${quote}`;
      });
    }
    if (line.trim()) return rewriteUri(line.trim(), false);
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

  function pruneRoomCache() {
    const now = Date.now();
    for (const [k, entry] of roomCache.entries()) {
      if (entry.expires <= now) roomCache.delete(k);
    }
    while (roomCache.size > 256) {
      roomCache.delete(roomCache.keys().next().value);
    }
  }

  function registerMedia(rawUrl, headers = {}) {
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
    records.set(token, { url: rawUrl, headers: cleanHeaders, expires: Date.now() + IDLE_TTL_MS });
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
    await assertPublicUrl(hlsUrl);
    const title = String(room.title || room.owner?.nickname || `抖音直播间 ${rid}`);
    return {
      title,
      playback: registerMedia(hlsUrl, { 'User-Agent': DESKTOP_UA, 'Referer': 'https://live.douyin.com/' }),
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
    await assertPublicUrl(hlsUrl);
    return {
      title: `B站直播间 ${info.roomId}`,
      playback: registerMedia(hlsUrl, { 'User-Agent': DESKTOP_UA, 'Referer': 'https://live.bilibili.com/' }),
      source: 'bilibili',
    };
  }

  async function resolveRoom(rawUrl, forceRefresh = false) {
    pruneRoomCache();
    const info = validateRoomUrl(rawUrl);
    if (forceRefresh) {
      roomCache.delete(info.url);
    } else {
      const cached = roomCache.get(info.url);
      if (cached && cached.expires > Date.now()) {
        const m = /^\/api\/video\/([a-f0-9]+)\./.exec(cached.result.playback);
        if (m && getRecord(m[1])) return cached.result;
      }
    }
    const result = info.platform === 'douyin' ? await resolveDouyin(info) : await resolveBilibili(info);
    roomCache.set(info.url, { result, expires: Date.now() + ROOM_CACHE_MS });
    pruneRoomCache();
    return result;
  }

  async function registerDirectMedia(rawUrl) {
    const { url: u } = await assertPublicUrl(String(rawUrl || '').trim());
    return { playback: registerMedia(u.href, { 'User-Agent': DESKTOP_UA }) };
  }

  async function serveProxy(req, res, token, depth = 0) {
    const rec = getRecord(token);
    if (!rec) {
      res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Source expired; reapply source');
      return;
    }
    let resolved;
    try { resolved = await assertPublicUrl(rec.url); } catch (err) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.message);
      return;
    }
    const { url: u, addrs } = resolved;
    const headers = { ...rec.headers };
    if (req.headers.range) headers.Range = req.headers.range;
    const isManifest = /\.m3u8$/i.test(u.pathname) || /(?:^|[?&])format=m3u8(?:&|$)/i.test(u.search);
    if (isManifest) {
      try {
        const fetched = await httpGetBuffer(u.href, headers, MAX_MANIFEST_BYTES, 5);
        if (fetched.status >= 400) {
          res.writeHead(fetched.status === 404 || fetched.status === 410 ? 410 : 502, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Upstream manifest error');
          return;
        }
        const rewritten = Buffer.from(
          rewriteManifest(fetched.body.toString('utf8'), fetched.url, childUrl => registerMedia(childUrl, rec.headers)),
          'utf8'
        );
        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Content-Length': String(rewritten.length),
          'Cache-Control': 'no-store',
          'Cross-Origin-Resource-Policy': 'same-origin',
        });
        res.end(req.method === 'HEAD' ? undefined : rewritten);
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
    const reqOpts = { headers, timeout: 15000, lookup: makePinnedLookup(addrs), method: req.method === 'HEAD' ? 'HEAD' : 'GET' };
    const upstreamReq = mod.request(u.href, reqOpts, upRes => {
      const upCt = String(upRes.headers['content-type'] || '').toLowerCase();
      if (upRes.statusCode >= 200 && upRes.statusCode < 300 && upCt.includes('mpegurl')) {
        const chunks = [];
        let total = 0;
        let overflow = false;
        upRes.on('data', chunk => {
          total += chunk.length;
          if (total > MAX_MANIFEST_BYTES) {
            overflow = true;
            upRes.destroy();
            if (!res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
              res.end('Manifest too large');
            }
            return;
          }
          chunks.push(chunk);
        });
        upRes.on('end', () => {
          if (overflow || res.headersSent) return;
          const raw = Buffer.concat(chunks).toString('utf8');
          const rewritten = Buffer.from(
            rewriteManifest(raw, u.href, childUrl => registerMedia(childUrl, rec.headers)),
            'utf8'
          );
          res.writeHead(200, {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Content-Length': String(rewritten.length),
            'Cache-Control': 'no-store',
            'Cross-Origin-Resource-Policy': 'same-origin',
          });
          res.end(req.method === 'HEAD' ? undefined : rewritten);
        });
        return;
      }
      if (upRes.statusCode >= 300 && upRes.statusCode < 400 && upRes.headers.location) {
        upRes.resume();
        if (depth >= 5) {
          if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Too many redirects'); }
          return;
        }
        let nextUrlObj;
        try { nextUrlObj = new URL(upRes.headers.location, u.href); } catch (_) {
          if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Bad redirect'); }
          return;
        }
        assertPublicUrl(nextUrlObj.href).then(() => {
          const nextHeaders = stripCrossOriginHeaders(rec.headers, u.origin, nextUrlObj.origin);
          const nextToken = registerMedia(nextUrlObj.href, nextHeaders).replace('/api/video/', '').split('.')[0];
          return serveProxy(req, res, nextToken, depth + 1);
        }).catch(err => {
          if (!res.headersSent) {
            try {
              const code = /内网|本机|禁止|协议|地址/.test(String(err?.message || '')) ? 403 : 502;
              res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
              res.end(err?.message || 'Forbidden');
            } catch (_) {}
          } else {
            res.destroy();
          }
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
      if (req.method === 'HEAD') { upRes.resume(); res.end(); return; }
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
    upstreamReq.end();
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
  isFakeIp,
  isTrustedMediaHost,
};
