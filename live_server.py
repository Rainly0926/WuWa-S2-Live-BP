"""旧雨杯本机播出服务。仅绑定回环地址，不读取浏览器登录数据。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, urljoin, quote, unquote, parse_qs
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler, HTTPHandler, HTTPSHandler
from urllib.error import HTTPError
import argparse
import base64
import binascii
import http.client
import ssl
import hashlib
import ipaddress
import json
import mimetypes
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import webbrowser

ROOT = Path(__file__).resolve().parent
# Capture identity once: an already-running process must not advertise a new
# code version merely because its file was replaced on disk after startup.
PROJECT_ID = hashlib.sha256(str(ROOT).encode('utf-8')).hexdigest()
SERVER_VERSION = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
# Keep virtual environments distinct even when their executables are symlinks
# to the same system binary: their installed packages may differ.
RUNTIME_ID = hashlib.sha256(os.path.normcase(os.path.abspath(sys.executable)).encode('utf-8')).hexdigest()
LOCK = threading.Lock()
RECORDS = {}
CACHE = {}
DRAW_BUCKETS = {}
MAX_DRAW_BUCKETS = 32
MAX_DRAW_EVENTS = 32


def _draw_bucket_key(req_path, payload=None):
    qs = parse_qs(urlsplit(req_path).query)
    p = payload if isinstance(payload, dict) else {}
    ch_val = p.get('channel') if isinstance(p.get('channel'), str) else (qs.get('channel') or ['default'])[0]
    grp_val = p.get('group') if isinstance(p.get('group'), str) else (qs.get('group') or ['16'])[0]
    raw_ch = str(ch_val or 'default').strip()
    raw_grp = str(grp_val or '16').strip()
    ch = raw_ch if re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', raw_ch) else 'default'
    grp = raw_grp if raw_grp in ('16', 'A', 'B') else '16'
    return f'{ch}::{grp}'


def _get_draw_bucket(key):
    bucket = DRAW_BUCKETS.get(key)
    if bucket is None:
        if len(DRAW_BUCKETS) >= MAX_DRAW_BUCKETS:
            DRAW_BUCKETS.pop(next(iter(DRAW_BUCKETS)))
        bucket = {'seq': 0, 'state': None, 'event': None, 'eventSeq': 0, 'events': []}
        DRAW_BUCKETS[key] = bucket
    return bucket
SECRET = secrets.token_hex(24)
MAX_DRAW_BODY_BYTES = 128 * 1024
MAX_MANIFEST_BYTES = 2 * 1024 * 1024
MEDIA_CHUNK_BYTES = 64 * 1024
MEDIA_IDLE_LIFETIME = 7200
MEDIA_MAX_LIFETIME = 24 * 3600
MAX_MEDIA_RECORDS = 20000
MAX_ROOM_CACHE = 256
MAX_RESOLVE_CONCURRENT = 4
RESOLVE_BUDGET = threading.BoundedSemaphore(MAX_RESOLVE_CONCURRENT)
INFLIGHT = {}
_NEXT_CACHE_CLEAN = 0
REQUEST_HEADER_TIMEOUT = 10
REQUEST_BODY_TIMEOUT = 10
RESPONSE_WRITE_TIMEOUT = 15
MAX_ACTIVE_CONNECTIONS = 128


class ServiceBusy(ValueError):
    pass


class ValidatedURL(str):
    """Carry the exact DNS answers approved for this connection, never re-resolve."""
    def __new__(cls, url, addresses):
        value = str.__new__(cls, url)
        value.addresses = tuple(addresses)
        return value


def _clean_caches(now):
    # Caller holds LOCK; expired entries do not accumulate across room/source IDs.
    global _NEXT_CACHE_CLEAN
    if now >= _NEXT_CACHE_CLEAN:
        for mapping in (CACHE, RECORDS):
            for key, value in list(mapping.items()):
                deadline = value[0] if mapping is CACHE else value[2]
                if deadline <= now:
                    mapping.pop(key, None)
        _NEXT_CACHE_CLEAN = now + 30
    for mapping, limit in ((CACHE, MAX_ROOM_CACHE), (RECORDS, MAX_MEDIA_RECORDS)):
        while len(mapping) > limit:
            mapping.pop(next(iter(mapping)))


def media_record(token):
    now = time.monotonic()
    with LOCK:
        record = RECORDS.get(token)
        if not record or record[2] <= now:
            RECORDS.pop(token, None)
            return None
        url, headers, expiry, maximum = record
        if maximum <= now:
            RECORDS.pop(token, None)
            return None
        record = (url, headers, min(now + MEDIA_IDLE_LIFETIME, maximum), maximum)
        RECORDS.pop(token)
        RECORDS[token] = record
        return record



DOUYIN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
DOUYIN_TTWID_CACHE = {'value': '', 'expires': 0.0}
DOUYIN_LIVE_HOSTS = ('live.douyin.com', 'www.douyin.com', 'douyin.com', 'v.douyin.com', 'webcast.amemv.com', 'm.douyin.com')
DOUYIN_TRUSTED_CDNS = (
    '.bilivideo.com', '.bilivideo.cn',
    '.douyincdn.com', '.douyinliving.com', '.bytecdn.cn', '.bytedance.com',
    '.bytefcdn.com', '.bytefcdnrd.com', '.bytetos.com', '.volcvideo.com', '.volccdn.com',
    '.zjcdn.com', '.snssdk.com',
    '.livehwc1.com', '.livehwc2.com', '.livehwc3.com', '.livehwc4.com',
    '.cdnhwc1.com', '.cdnhwc2.com', '.cdnhwc3.com', '.cdnhwc4.com',
    '.alicdn.com', '.alikunlun.com', '.myqcloud.com', '.tlivecdn.com', '.wscdns.com', '.wswebpic.com',
    '.kwimgs.com', '.yximgs.com',
)


def _extract_douyin_rid_from_url(url):
    u = urlsplit(url)
    host = (u.hostname or '').lower()
    if host == 'live.douyin.com':
        m = re.match(r'^/(\d{4,18})(?:/|$)', u.path or '')
        if m:
            return m.group(1)
    if host in ('www.douyin.com', 'douyin.com', 'm.douyin.com', 'webcast.amemv.com', 'live.douyin.com'):
        for key in ('live_web_rid', 'web_rid', 'room_id'):
            qm = re.search(r'(?:^|&)' + key + r'=(\d{4,18})(?:&|$)', u.query or '')
            if qm:
                return qm.group(1)
        pm = re.search(r'/(?:live|reflow)/(\d{4,18})(?:/|$)', u.path or '')
        if pm:
            return pm.group(1)
    return ''


def validate_room(url):
    if not isinstance(url, str) or len(url)>4000:
        raise ValueError('直播间链接无效')
    u=urlsplit(url.strip())
    host=(u.hostname or '').lower()
    if u.scheme.lower() not in ('http','https') or u.username or u.password:
        raise ValueError('目前支持 B 站与抖音直播间链接；其他平台请使用桌面客户端或投屏')
    if host=='live.bilibili.com' and re.fullmatch(r'/(?:blanc/|h5/)?\d+/?',u.path,re.I):
        return 'https://live.bilibili.com/'+u.path.rstrip('/').split('/')[-1]
    if host in DOUYIN_LIVE_HOSTS:
        rid = _extract_douyin_rid_from_url(url.strip())
        if rid:
            return 'https://live.douyin.com/' + rid
        if host == 'v.douyin.com' and re.fullmatch(r'/[A-Za-z0-9_-]{4,32}/?', u.path or ''):
            return 'https://v.douyin.com/' + u.path.strip('/') + '/'
    raise ValueError('目前支持 B 站（live.bilibili.com）与抖音（live.douyin.com）直播间链接；其他平台请使用桌面客户端或投屏')


_BLOCKED_IP_NETWORKS = (
    ipaddress.ip_network('192.88.99.0/24'),
    ipaddress.ip_network('64:ff9b::/96'),
    ipaddress.ip_network('64:ff9b:1::/48'),
    ipaddress.ip_network('2001:10::/28'),
    ipaddress.ip_network('2001:20::/28'),
    ipaddress.ip_network('fec0::/10'),
    ipaddress.ip_network('ff00::/8'),
)
_FAKE_IP_NET = ipaddress.ip_network('198.18.0.0/15')


def _is_trusted_live_cdn_host(hostname):
    host = (hostname or '').lower()
    return host in ('live.douyin.com', 'v.douyin.com', 'api.live.bilibili.com') or host.endswith(DOUYIN_TRUSTED_CDNS)


def _is_trusted_media_host(hostname):
    host = (hostname or '').lower()
    return host in ('interactive-examples.mdn.mozilla.net', 'test-streams.mux.dev') or _is_trusted_live_cdn_host(host)


def _is_allowed_public_ip(address, allow_fake_ip=False):
    ip = ipaddress.ip_address(address)
    if ip.version == 6:
        if any(ip in net for net in _BLOCKED_IP_NETWORKS if net.version == 6):
            return False
        if ip in ipaddress.ip_network('::ffff:0:0:0/96') or ip in ipaddress.ip_network('::/96'):
            ip = ipaddress.IPv4Address(int(ip) & 0xffffffff)
    if any(ip in net for net in _BLOCKED_IP_NETWORKS if net.version == ip.version):
        return False
    # Clash fake-IP DNS: exception restricted to named public media CDNs.
    return ip.is_global or (allow_fake_ip and ip.version == 4 and ip in _FAKE_IP_NET)


def public_url(url):
    u=urlsplit(url)
    if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:
        raise ValueError('视频源必须是公开 HTTP/HTTPS 地址')
    try:
        addresses=socket.getaddrinfo(u.hostname,u.port or (443 if u.scheme=='https' else 80),type=socket.SOCK_STREAM)
    except OSError as exc:
        raise ValueError('无法解析视频来源域名') from exc
    trusted = _is_trusted_media_host(u.hostname)
    if not addresses or any(not _is_allowed_public_ip(a[4][0], allow_fake_ip=trusted) for a in addresses):
        raise ValueError('后台不代理内网或本机地址；本项目的本地视频请直接播放')
    return ValidatedURL(url, addresses)


class PublicRedirect(HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        public_url(newurl)
        new_req = super().redirect_request(req,fp,code,msg,headers,newurl)
        if new_req is not None:
            prev_u, next_u = urlsplit(req.full_url), urlsplit(newurl)
            if (prev_u.scheme.lower(), prev_u.netloc.lower()) != (next_u.scheme.lower(), next_u.netloc.lower()):
                for hdr in list(new_req.headers.keys()):
                    if hdr.lower() in ('cookie', 'authorization'):
                        del new_req.headers[hdr]
                for hdr in list(new_req.unredirected_hdrs.keys()):
                    if hdr.lower() in ('cookie', 'authorization'):
                        del new_req.unredirected_hdrs[hdr]
        return new_req


def _transport_addresses(validated):
    # Fake DNS is useful for URL input recognition but cannot prove which remote
    # address a proxy will use. Allow Clash TUN fake-IP (198.18.0.0/15) ONLY for
    # explicitly allowlisted public media domains; fail closed for everything
    # else and never permit loopback/RFC1918/link-local/reserved addresses.
    if not isinstance(validated, ValidatedURL):
        raise ValueError('视频连接缺少已验证的 DNS 地址')
    host = (urlsplit(validated).hostname or '').lower()
    allow_fake_ip = _is_trusted_live_cdn_host(host)
    for answer in validated.addresses:
        if not _is_allowed_public_ip(answer[4][0], allow_fake_ip=allow_fake_ip):
            raise ValueError('媒体 DNS 返回非公网或 fake-IP 地址；无法安全绑定真实公网地址，请使用投屏或本地视频')
    return validated.addresses


def connect_validated(validated, timeout, source_address=None):
    last_error = None
    for family, kind, proto, _, address in _transport_addresses(validated):
        connection = socket.socket(family, kind, proto)
        try:
            connection.settimeout(timeout)
            if source_address:
                connection.bind(source_address)
            connection.connect(address)
            return connection
        except OSError as exc:
            last_error = exc
            connection.close()
    if last_error:
        raise last_error
    raise ValueError('媒体来源没有可连接的公网地址')


class PinnedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, host, *, validated, via_proxy=False, **kwargs):
        self.validated = validated
        self.via_proxy = via_proxy
        super().__init__(host, **kwargs)

    def connect(self):
        if self.via_proxy:
            # Only the user-selected proxy endpoint may be local/private.
            self.sock = socket.create_connection((self.host, self.port), self.timeout, self.source_address)
        else:
            self.sock = connect_validated(self.validated, self.timeout, self.source_address)
        if self._tunnel_host:
            self._tunnel()


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, *, validated, via_proxy=False, **kwargs):
        self.validated = validated
        self.via_proxy = via_proxy
        super().__init__(host, **kwargs)

    def set_tunnel(self, host, port=None, headers=None):
        address = _transport_addresses(self.validated)[0][4][0]
        # CONNECT uses a numeric destination; HTTPS Host and SNI remain original.
        super().set_tunnel(address, urlsplit(self.validated).port or 443, headers)

    def connect(self):
        if self.via_proxy:
            self.sock = socket.create_connection((self.host, self.port), self.timeout, self.source_address)
            if self._tunnel_host:
                self._tunnel()
        else:
            self.sock = connect_validated(self.validated, self.timeout, self.source_address)
        self.sock = self._context.wrap_socket(self.sock, server_hostname=urlsplit(self.validated).hostname)


class PinnedProxyHandler(ProxyHandler):
    def proxy_open(self, request, proxy, protocol):
        if urlsplit(proxy if '://' in proxy else 'http://' + proxy).scheme != 'http':
            raise ValueError('安全媒体代理目前仅支持 HTTP CONNECT/HTTP 系统代理；请使用投屏或本地视频')
        return super().proxy_open(request, proxy, protocol)


class PinnedHTTPHandler(HTTPHandler):
    def http_open(self, request):
        validated = public_url(request.full_url)
        # Existing localhost tests inject an explicit validator/opener. Runtime
        # public_url always supplies ValidatedURL; unverified URLs never reach
        # this fallback in the application.
        if not isinstance(validated, ValidatedURL):
            return self.do_open(http.client.HTTPConnection, request)
        address = _transport_addresses(validated)[0][4][0]
        original = urlsplit(validated)
        req_u = urlsplit(request.full_url if '://' in request.full_url else f"{original.scheme}://{request.host}")
        req_host = (req_u.hostname or '').lower()
        orig_host = (original.hostname or '').lower()
        orig_port = original.port or (443 if original.scheme == 'https' else 80)
        via_proxy = bool(request.has_proxy()) or (request.host.lower() != original.netloc.lower() and (req_host, req_u.port or orig_port) != (orig_host, orig_port))
        if via_proxy:
            authority = '[' + address + ']' if ':' in address else address
            if original.port:
                authority += ':' + str(original.port)
            request.selector = urlunsplit((original.scheme, authority, original.path, original.query, ''))
            request.add_unredirected_header('Host', original.netloc)
        return self.do_open(partial(PinnedHTTPConnection, validated=validated, via_proxy=via_proxy), request)


class PinnedHTTPSHandler(HTTPSHandler):
    def https_open(self, request):
        validated = public_url(request.full_url)
        if not isinstance(validated, ValidatedURL):
            return self.do_open(http.client.HTTPSConnection, request, context=self._context)
        _transport_addresses(validated)
        return self.do_open(partial(PinnedHTTPSConnection, validated=validated, via_proxy=bool(request._tunnel_host)),
                            request, context=self._context)


def media_opener():
    # Explicit handlers retain environment/macOS proxy selection. Each redirect
    # is revalidated and the transport connects only to that hop's DNS snapshot.
    return build_opener(PinnedProxyHandler(), PublicRedirect(), PinnedHTTPHandler(), PinnedHTTPSHandler())


def select_hls(info):
    choices=[]
    for fmt in info.get('formats') or []:
        url=fmt.get('url','');codec=(fmt.get('vcodec') or '').lower()
        if ('m3u8' not in fmt.get('protocol','') and '.m3u8' not in urlsplit(url).path.lower()):
            continue
        if any(c in codec for c in ('hevc','h265','hvc','av01','av1')):
            continue
        if codec not in ('','none') and not any(c in codec for c in ('avc','h264')):
            continue
        choices.append(fmt)
    if not choices:
        raise ValueError('此直播间未提供可供浏览器播放的 H.264 HLS 视频；请改用投屏或直播软件采集')
    return max(choices,key=lambda f:(min(f.get('height') or 1080,1080),min(f.get('quality') or 0,4),f.get('tbr') or 0))


def rewrite_manifest(text,base,register):
    # Variable values may be inherited from parent playlists. Never tokenize an
    # unresolved URI and silently send {$name} to an upstream server.
    if re.search(r'^#EXT-X-DEFINE:', text, re.M) or '{$' in text:
        raise ValueError('暂不支持 EXT-X-DEFINE 变量播放列表，请换用不含变量的 HLS 来源')
    lines=[]
    def rewrite_uri(uri,line):
        if urlsplit(uri).scheme.lower() == 'data':
            is_key = line.startswith(('#EXT-X-KEY:', '#EXT-X-SESSION-KEY:'))
            aes128 = re.search(r'(?:[:,])METHOD=AES-128(?:,|$)', line)
            identity = re.search(r'(?:[:,])KEYFORMAT="([^"]+)"', line)
            prefix = 'data:application/octet-stream;base64,'
            if not (is_key and aes128 and (not identity or identity.group(1) == 'identity') and uri.startswith(prefix)):
                raise ValueError('仅支持 AES-128 的内联二进制密钥')
            try:
                key = base64.b64decode(uri[len(prefix):], validate=True)
            except (ValueError, binascii.Error) as exc:
                raise ValueError('内联 AES-128 密钥编码无效') from exc
            if len(key) != 16:
                raise ValueError('内联 AES-128 密钥必须为 16 字节')
            return uri
        return register(urljoin(base,uri))
    for line in text.splitlines():
        if line.startswith('#'):
            line=re.sub(r'URI="([^\"]+)"',lambda m:'URI="'+rewrite_uri(m.group(1),line)+'"',line)
        elif line.strip():
            line=rewrite_uri(line.strip(),line)
        lines.append(line)
    return '\n'.join(lines)+'\n'


def register_media(url,headers=None):
    u=urlsplit(url)
    if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:
        raise ValueError('来源包含无效的视频地址')
    headers={k:v for k,v in (headers or {}).items() if k.lower() in ('referer','user-agent','origin','accept')}
    token=hashlib.sha256((SECRET+url+json.dumps(headers,sort_keys=True)).encode()).hexdigest()[:40]
    now = time.monotonic()
    with LOCK:
        _clean_caches(now)
        previous = RECORDS.pop(token, None)
        maximum = previous[3] if previous and previous[2] > now and previous[3] > now else now+MEDIA_MAX_LIFETIME
        RECORDS[token]=(url,headers,min(now+MEDIA_IDLE_LIFETIME,maximum),maximum)
        _clean_caches(now)
    ext='.m3u8' if '.m3u8' in u.path.lower() else '.bin'
    return '/api/video/'+token+ext


def _get_douyin_ttwid(opener):
    now = time.monotonic()
    with LOCK:
        if DOUYIN_TTWID_CACHE['value'] and DOUYIN_TTWID_CACHE['expires'] > now:
            return DOUYIN_TTWID_CACHE['value']
    req = Request('https://live.douyin.com/', headers={'User-Agent': DOUYIN_UA, 'Accept-Language': 'zh-CN,zh;q=0.9'})
    with opener.open(req, timeout=10) as resp:
        ttwid = ''
        for cookie in resp.headers.get_all('Set-Cookie') or []:
            m = re.search(r'(?:^|;\s*)ttwid=([^;]+)', cookie)
            if m:
                ttwid = m.group(1)
                break
        resp.read(1024)
    if ttwid:
        with LOCK:
            DOUYIN_TTWID_CACHE['value'] = ttwid
            DOUYIN_TTWID_CACHE['expires'] = time.monotonic() + 1800
    return ttwid


DOUYIN_QUALITY_TIERS = (
    ('origin', '原画'),
    ('uhd', '蓝光'),
    ('hd', '超清'),
    ('sd', '高清'),
    ('ld', '标清'),
    ('md', '流畅'),
)
DOUYIN_MAP_TIERS = (
    ('ORIGIN', 'origin', '原画'),
    ('FULL_HD1', 'uhd', '蓝光'),
    ('HD1', 'hd', '超清'),
    ('SD1', 'sd', '高清'),
    ('SD2', 'ld', '标清'),
)


def _extract_douyin_qualities(stream_url):
    if not isinstance(stream_url, dict):
        return []
    out = []
    seen_urls = set()
    sd_raw = ((stream_url.get('live_core_sdk_data') or {}).get('pull_data') or {}).get('stream_data') or ''
    if isinstance(sd_raw, str) and sd_raw.strip():
        try:
            sd = (json.loads(sd_raw) or {}).get('data') or {}
            for key, label in DOUYIN_QUALITY_TIERS:
                main = (sd.get(key) or {}).get('main') or {}
                hls = str(main.get('hls') or '').strip()
                if not hls or hls in seen_urls:
                    continue
                vcodec = ''
                res = ''
                try:
                    sp = json.loads(main.get('sdk_params') or '{}') or {}
                    vcodec = str(sp.get('VCodec') or '').lower()
                    res = str(sp.get('resolution') or '').strip()
                except Exception:
                    vcodec = ''
                if any(bad in vcodec for bad in ('hevc', 'h265', 'hvc', 'av01', 'av1')):
                    continue
                seen_urls.add(hls)
                out.append({'key': key, 'label': label, 'url': hls, 'resolution': res})
        except Exception:
            pass
    if not out:
        hls_map = stream_url.get('hls_pull_url_map') or {}
        if isinstance(hls_map, dict):
            for map_key, key, label in DOUYIN_MAP_TIERS:
                u = str(hls_map.get(map_key) or '').strip()
                if u and u not in seen_urls:
                    seen_urls.add(u)
                    out.append({'key': key, 'label': label, 'url': u, 'resolution': ''})
    if not out:
        fallback = str(stream_url.get('hls_pull_url') or '').strip()
        if fallback:
            out.append({'key': 'origin', 'label': '默认', 'url': fallback, 'resolution': ''})
    return out


def _pick_douyin_hls(stream_url):
    tiers = _extract_douyin_qualities(stream_url)
    return tiers[0]['url'] if tiers else ''


def _api_opener():
    return build_opener(PinnedProxyHandler(), PublicRedirect(), PinnedHTTPHandler(), PinnedHTTPSHandler())


def _extract_douyin_room(url):
    opener = _api_opener()
    rid = _extract_douyin_rid_from_url(url)
    if not rid and urlsplit(url).hostname == 'v.douyin.com':
        req = Request(url, headers={'User-Agent': DOUYIN_UA, 'Accept-Language': 'zh-CN,zh;q=0.9'})
        with opener.open(req, timeout=10) as resp:
            final_url = resp.geturl()
            rid = _extract_douyin_rid_from_url(final_url)
            if not rid:
                snippet = resp.read(200000).decode('utf-8', errors='replace')
                m = re.search(r'"web_rid\\?":\\?"(\d{4,18})\\?"', snippet)
                if m:
                    rid = m.group(1)
    if not rid:
        raise ValueError('未能从该抖音链接提取直播间号，请复制 https://live.douyin.com/房间号 格式链接')
    ttwid = _get_douyin_ttwid(opener)
    cookie_parts = ['__ac_nonce=067000000000000000000']
    if ttwid:
        cookie_parts.append('ttwid=' + ttwid)
    api_url = (
        'https://live.douyin.com/webcast/room/web/enter/?aid=6383&app_name=douyin_web&live_id=1'
        '&device_platform=web&language=zh-CN&enter_from=web_live&cookie_enabled=true'
        '&screen_width=1920&screen_height=1080&browser_language=zh-CN&browser_platform=Win32'
        '&browser_name=Chrome&browser_version=131.0.0.0&web_rid=' + rid
    )
    req = Request(api_url, headers={
        'User-Agent': DOUYIN_UA,
        'Referer': 'https://live.douyin.com/',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Cookie': '; '.join(cookie_parts),
    })
    with opener.open(req, timeout=12) as resp:
        raw = resp.read(4 * 1024 * 1024).decode('utf-8', errors='replace')
    if not raw.strip():
        raise ValueError('抖音直播间接口返回空数据，请使用桌面原画客户端或点②采集上台')
    payload = json.loads(raw)
    rooms = ((payload.get('data') or {}).get('data')) or []
    if not rooms or not isinstance(rooms[0], dict):
        raise ValueError('未找到该抖音直播间，请核对链接或房间号是否正确')
    room = rooms[0]
    if room.get('status') != 2:
        raise ValueError('该抖音直播间当前未开播，开播后点「保存」即可自动接入')
    tiers = _extract_douyin_qualities(room.get('stream_url'))
    if not tiers:
        raise ValueError('该抖音直播间暂未返回可供浏览器播放的 H.264 HLS 流，请稍后重试或改用投屏')
    dy_headers = {'User-Agent': DOUYIN_UA, 'Referer': 'https://live.douyin.com/'}
    qualities = []
    for item in tiers:
        try:
            public_url(item['url'])
        except ValueError:
            continue
        qualities.append({
            'key': item['key'],
            'label': item['label'],
            'playback': register_media(item['url'], dy_headers),
        })
    if not qualities:
        raise ValueError('该抖音直播间流地址校验未通过，请稍后重试或改用投屏')
    title = str(room.get('title') or (room.get('owner') or {}).get('nickname') or ('抖音直播间 ' + rid))
    return {
        'title': title,
        'playback': qualities[0]['playback'],
        'quality': qualities[0]['key'],
        'qualities': qualities,
        'source': 'douyin',
    }


BILI_QN_LABELS = {
    10000: ('origin', '原画'),
    400: ('uhd', '蓝光'),
    250: ('hd', '超清'),
    150: ('sd', '高清'),
    80: ('ld', '流畅'),
}


def _bili_pick_avc_hls(playurl):
    streams = (playurl or {}).get('stream') or []
    for prefer_fmt in ('ts', 'fmp4', ''):
        for st in streams:
            if st.get('protocol_name') != 'http_hls':
                continue
            for fmt in st.get('format') or []:
                if prefer_fmt and fmt.get('format_name') != prefer_fmt:
                    continue
                for cod in fmt.get('codec') or []:
                    if cod.get('codec_name') == 'avc':
                        base = cod.get('base_url') or ''
                        for ui in cod.get('url_info') or []:
                            cand = str(ui.get('host') or '') + base + str(ui.get('extra') or '')
                            if cand.startswith(('http://', 'https://')):
                                return cand, cod.get('current_qn'), list(cod.get('accept_qn') or [])
    return '', None, []


def _extract_bilibili_api(url):
    rid = urlsplit(url).path.rstrip('/').split('/')[-1]
    opener = _api_opener()
    bili_headers = {'User-Agent': DOUYIN_UA, 'Referer': 'https://live.bilibili.com/'}

    def fetch_playinfo(qn):
        api_url = (
            'https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo'
            f'?room_id={rid}&no_playurl=0&mask=1&qn={qn}&platform=web&protocol=0,1&format=0,1,2&codec=0,1'
        )
        req = Request(api_url, headers=bili_headers)
        with opener.open(req, timeout=10) as resp:
            return (json.loads(resp.read(2 * 1024 * 1024).decode('utf-8', errors='replace')) or {}).get('data') or {}

    data = fetch_playinfo(10000)
    if data.get('live_status') != 1:
        raise ValueError('该B站直播间尚未开播（未检测到视频流），请开播后重新应用来源')
    playurl = (data.get('playurl_info') or {}).get('playurl') or {}
    qn_desc_map = {int(item['qn']): str(item.get('desc') or '') for item in (playurl.get('g_qn_desc') or []) if isinstance(item, dict) and item.get('qn')}
    hls_url, cur_qn, accept_qn = _bili_pick_avc_hls(playurl)
    if not hls_url:
        raise ValueError('此B站直播间未提供可供浏览器播放的 H.264 HLS 视频')

    seen_urls = set()
    seen_keys = set()
    qualities = []

    def add_tier(qn_val, stream_url):
        if not stream_url or stream_url in seen_urls:
            return
        key, default_lbl = BILI_QN_LABELS.get(qn_val, (str(qn_val or 'origin'), qn_desc_map.get(qn_val) or '默认'))
        if key in seen_keys:
            return
        try:
            public_url(stream_url)
        except ValueError:
            return
        seen_urls.add(stream_url)
        seen_keys.add(key)
        label = qn_desc_map.get(qn_val) or default_lbl
        qualities.append({'key': key, 'label': label, 'qn': qn_val, 'playback': register_media(stream_url, bili_headers)})

    add_tier(cur_qn, hls_url)
    # 尝试补充其余可用 H.264 清晰度档位（跳过已获取档位，最多额外查 3 档保证秒开）
    extra_qns = [q for q in sorted(set(accept_qn), reverse=True) if q != cur_qn and q in BILI_QN_LABELS][:3]
    for q in extra_qns:
        try:
            sub = fetch_playinfo(q)
            sub_url, actual_qn, _ = _bili_pick_avc_hls((sub.get('playurl_info') or {}).get('playurl') or {})
            add_tier(actual_qn or q, sub_url)
        except Exception:
            continue
    qualities.sort(key=lambda item: int(item.get('qn') or 0), reverse=True)
    for item in qualities:
        item.pop('qn', None)
    if not qualities:
        raise ValueError('此B站直播间流地址校验未通过，请稍后重试或改用投屏')
    return {
        'title': 'B站直播间 ' + rid,
        'playback': qualities[0]['playback'],
        'quality': qualities[0]['key'],
        'qualities': qualities,
        'source': 'bilibili',
    }


def _extract_yt_dlp_qualities(info):
    by_label = {}
    choices = []
    for fmt in info.get('formats') or []:
        url = fmt.get('url', '')
        codec = (fmt.get('vcodec') or '').lower()
        if ('m3u8' not in fmt.get('protocol', '') and '.m3u8' not in urlsplit(url).path.lower()):
            continue
        if any(c in codec for c in ('hevc', 'h265', 'hvc', 'av01', 'av1')):
            continue
        if codec not in ('', 'none') and not any(c in codec for c in ('avc', 'h264')):
            continue
        choices.append(fmt)
    if not choices:
        raise ValueError('此直播间未提供可供浏览器播放的 H.264 HLS 视频；请改用投屏或直播软件采集')
    choices.sort(key=lambda f: (min(f.get('height') or 1080, 2160), min(f.get('quality') or 0, 10), f.get('tbr') or 0), reverse=True)
    tiers = []
    seen_urls = set()
    for idx, fmt in enumerate(choices):
        u = fmt.get('url', '')
        if not u or u in seen_urls:
            continue
        h = fmt.get('height') or 0
        if idx == 0 and h >= 1080:
            key, label = 'origin', '原画'
        elif h >= 1080:
            key, label = 'uhd', '蓝光'
        elif h >= 720:
            key, label = 'hd', '超清'
        elif h >= 480:
            key, label = 'sd', '高清'
        elif h > 0:
            key, label = 'ld', '流畅'
        else:
            key, label = ('origin', '原画') if idx == 0 else (f'q{idx}', f'清晰度{idx+1}')
        if key in by_label:
            continue
        by_label[key] = True
        seen_urls.add(u)
        tiers.append((key, label, fmt))
    return tiers


def _extract_room(url):
    host = (urlsplit(url).hostname or '').lower()
    if host in DOUYIN_LIVE_HOSTS:
        return _extract_douyin_room(url)
    try:
        run_kwargs = {'capture_output': True, 'text': True, 'encoding': 'utf-8', 'errors': 'replace', 'timeout': 55}
        if os.name == 'nt' and hasattr(subprocess, 'CREATE_NO_WINDOW'):
            run_kwargs['creationflags'] = subprocess.CREATE_NO_WINDOW
        process=subprocess.run([sys.executable,'-m','yt_dlp','--dump-single-json','--skip-download','--no-playlist','--no-warnings','--socket-timeout','8','--retries','0',url],**run_kwargs)
    except subprocess.TimeoutExpired as exc:
        try:
            return _extract_bilibili_api(url)
        except Exception:
            raise ValueError('直播间解析超时，请稍后重试或切换到选手投屏') from exc
    if process.returncode:
        error=process.stderr
        try:
            return _extract_bilibili_api(url)
        except ValueError as api_err:
            if '尚未开播' in str(api_err):
                raise api_err
        except Exception:
            pass
        lowered=error.lower()
        if 'not live' in lowered or 'no video formats' in lowered or 'offline' in lowered:raise ValueError('该直播间尚未开播（未检测到视频流），请开播后重新应用来源')
        raise ValueError('B站直播间解析失败：平台限制、网络异常或房间不存在。请稍后重试或改用投屏')
    info=json.loads(process.stdout)
    tiers = _extract_yt_dlp_qualities(info)
    qualities = []
    for key, label, fmt in tiers:
        public_url(fmt['url'])
        pb = register_media(fmt['url'], {**info.get('http_headers', {}), **fmt.get('http_headers', {})})
        qualities.append({'key': key, 'label': label, 'playback': pb})
    return {'title':str(info.get('title') or 'B站直播间'),'playback':qualities[0]['playback'],'quality':qualities[0]['key'],'qualities':qualities,'source':'bilibili'}


def resolve_room(url, force_refresh=False):
    url=validate_room(url)
    with LOCK:
        now = time.monotonic()
        _clean_caches(now)
        if force_refresh:
            CACHE.pop(url, None)
        cached=CACHE.get(url)
        if cached and cached[0] > now:
            token = urlsplit(cached[1]['playback']).path.rsplit('/', 1)[-1].split('.')[0]
            record = RECORDS.get(token)
            if record and record[2] > now and record[3] > now:
                return cached[1]
        CACHE.pop(url, None)
        flight=INFLIGHT.get(url)
        owner=flight is None
        if owner:
            if not RESOLVE_BUDGET.acquire(blocking=False):
                raise ServiceBusy('直播间解析繁忙，请稍后重试')
            flight={'event': threading.Event()}
            INFLIGHT[url]=flight
    if not owner:
        if not flight['event'].wait(60):
            raise ServiceBusy('等待直播间解析超时，请稍后重试')
        if 'error' in flight:
            raise flight['error']
        return flight['result']
    try:
        result=_extract_room(url)
        with LOCK:
            flight['result']=result
            CACHE[url]=(time.monotonic()+180,result)
            _clean_caches(time.monotonic())
        return result
    except Exception as exc:
        flight['error']=exc
        raise
    finally:
        with LOCK:
            INFLIGHT.pop(url,None)
            RESOLVE_BUDGET.release()
            flight['event'].set()


class BoundedThreadingHTTPServer(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
    # Windows Winsock SO_REUSEADDR allows silent port hijacking across processes;
    # keep reuse disabled on Windows so single-instance / health checks stay accurate.
    allow_reuse_address = os.name != 'nt'

    def __init__(self, *args, **kwargs):
        self._connection_budget = threading.BoundedSemaphore(MAX_ACTIVE_CONNECTIONS)
        self._active_lock = threading.Lock()
        self.active_connections = 0
        super().__init__(*args, **kwargs)

    def server_bind(self):
        if os.name == 'nt' and hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            try:
                self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        super().server_bind()

    def get_request(self):
        request, address = super().get_request()
        request.settimeout(REQUEST_HEADER_TIMEOUT)
        return request, address

    def process_request(self, request, address):
        if not self._connection_budget.acquire(blocking=False):
            try:
                request.settimeout(.2)
                request.sendall(b'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\nRetry-After: 1\r\n\r\n')
            except OSError:
                pass
            finally:
                self.shutdown_request(request)
            return
        with self._active_lock:
            self.active_connections += 1
        try:
            super().process_request(request, address)
        except Exception:
            self._release_connection()
            raise

    def _release_connection(self):
        with self._active_lock:
            self.active_connections -= 1
        self._connection_budget.release()

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self._release_connection()


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    # Explicit MIME table shields Windows clients from polluted HKCR\.js registry
    # entries (e.g. text/plain) that would be blocked by X-Content-Type-Options: nosniff.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '': 'application/octet-stream',
        '.html': 'text/html; charset=utf-8',
        '.htm': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.cjs': 'text/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
        '.md': 'text/markdown; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.ico': 'image/x-icon',
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.ogg': 'audio/ogg',
        '.m4a': 'audio/mp4',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.m3u8': 'application/vnd.apple.mpegurl',
        '.ts': 'video/mp2t',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2',
        '.wasm': 'application/wasm',
    }

    def _interrupt_request(self):
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def handle_one_request(self):
        self.connection.settimeout(REQUEST_HEADER_TIMEOUT)
        self._header_timer = threading.Timer(REQUEST_HEADER_TIMEOUT, self._interrupt_request)
        self._header_timer.daemon = True
        self._header_timer.start()
        try:
            super().handle_one_request()
        except (TimeoutError, socket.timeout, BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        finally:
            self._header_timer.cancel()

    def parse_request(self):
        result = super().parse_request()
        self._header_timer.cancel()
        self.connection.settimeout(REQUEST_BODY_TIMEOUT)
        return result

    def _static_allowed(self):
        clean_path = unquote(urlsplit(self.path).path)
        parts = clean_path.replace('\\', '/').split('/')
        if any(part.startswith('.') and part not in ('.', '..') for part in parts):
            return False
        try:
            Path(self.translate_path(self.path)).resolve().relative_to(Path(self.directory).resolve())
        except (ValueError, OSError):
            return False
        return True

    def send_head(self):
        self._static_range = None
        self._cache_control_override = None
        self._static_etag = None
        if not self._static_allowed():
            self.send_error(403)
            return None
        path = Path(self.translate_path(self.path))
        range_value = self.headers.get('Range', '')
        try:
            is_file = path.is_file()
        except OSError:
            self.send_error(403)
            return None
        rel_posix = ''
        try:
            rel_posix = path.resolve().relative_to(Path(self.directory).resolve()).as_posix()
        except (ValueError, OSError):
            rel_posix = ''
        cacheable = bool(is_file and re.match(r'^(?:images|media|vendor)/', rel_posix, re.I))
        if cacheable:
            self._cache_control_override = 'private, max-age=3600'
            try:
                st_cache = path.stat()
                etag = f'"{st_cache.st_size:x}-{int(st_cache.st_mtime_ns // 1000000):x}"'
                self._static_etag = etag
                inm = self.headers.get('If-None-Match', '')
                if not range_value and inm and any(tag.strip() in (etag, '*') for tag in inm.split(',')):
                    self.send_response(304)
                    self.end_headers()
                    return None
            except OSError:
                pass
        if self.command != 'GET' or not range_value.startswith('bytes=') or not is_file:
            resp = super().send_head()
            if resp is not None and not is_file:
                self.close_connection = True
            return resp
        try:
            file = path.open('rb')
        except OSError:
            self.send_error(404)
            return None
        stat = os.fstat(file.fileno())
        modified = self.date_time_string(stat.st_mtime)
        # A stale/unknown If-Range validator requires the complete representation.
        if self.headers.get('If-Range') not in (None, modified):
            file.close()
            return super().send_head()
        match = re.fullmatch(r'bytes=(\d*)-(\d*)', range_value.strip())
        size = stat.st_size
        try:
            if not match or not any(match.groups()) or not size:
                raise ValueError()
            left, right = match.groups()
            if left:
                start = int(left); end = min(int(right), size - 1) if right else size - 1
            else:
                suffix = int(right)
                if suffix <= 0:
                    raise ValueError()
                start = max(0, size - suffix); end = size - 1
            if not (0 <= start <= end < size):
                raise ValueError()
        except ValueError:
            file.close()
            self.send_response(416)
            self.send_header('Content-Range', 'bytes */' + str(size))
            self.send_header('Content-Length', '0')
            self.send_header('Accept-Ranges', 'bytes')
            self.end_headers()
            return None
        self.send_response(206)
        self.send_header('Content-Type', self.guess_type(str(path)))
        self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.send_header('Content-Length', str(end - start + 1))
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Last-Modified', modified)
        self.end_headers()
        file.seek(start)
        self._static_range = end - start + 1
        return file

    def copyfile(self, source, output):
        remaining = getattr(self, '_static_range', None)
        while remaining is None or remaining > 0:
            chunk = source.read(MEDIA_CHUNK_BYTES if remaining is None else min(MEDIA_CHUNK_BYTES, remaining))
            if not chunk:
                break
            output.write(chunk)
            if remaining is not None:
                remaining -= len(chunk)

    def end_headers(self):
        self.connection.settimeout(RESPONSE_WRITE_TIMEOUT)
        cc = getattr(self, '_cache_control_override', None) or 'no-store'
        etag = getattr(self, '_static_etag', None)
        self._cache_control_override = None
        self._static_etag = None
        self.send_header('Cache-Control', cc)
        if etag:
            self.send_header('ETag', etag)
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','SAMEORIGIN')
        super().end_headers()

    def json_response(self,code,data):
        body=json.dumps(data,ensure_ascii=False).encode();self.send_response(code)
        self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)

    def log_message(self, format, *args):
        # Quiet high-frequency loopback polling logs on 200 OK to prevent multi-hour log bloat.
        try:
            req_line = str(args[0]) if args else ''
            status = str(args[1]) if len(args) > 1 else ''
            if status in ('200', '204', '304') and ('/api/draw-state' in req_line or '/api/health' in req_line):
                return
        except Exception:
            pass
        super().log_message(format, *args)

    def local_request(self):
        if self.headers.get('Sec-Fetch-Site') not in (None, 'same-origin', 'none'):
            return False
        hosts = self.headers.get_all('Host') or []
        if len(hosts) != 1:
            return False
        host = hosts[0].strip().lower()
        m = re.fullmatch(r'(127\.0\.0\.1|localhost)(?::(\d{1,5}))?', host)
        if not m:
            return False
        if m.group(2) and not (1 <= int(m.group(2)) <= 65535):
            return False
        origin = self.headers.get('Origin')
        return not origin or origin.strip().lower() == 'http://' + host

    def _is_json_content_type(self):
        ct = self.headers.get('Content-Type', '')
        media_type = ct.split(';', 1)[0].strip().lower()
        return media_type == 'application/json'

    def _reject_413(self, message, length):
        # Drain a bounded unread request body with a short deadline so clients get HTTP 413 without pinning threads.
        if 0 < length <= 512 * 1024:
            deadline = time.monotonic() + 0.5
            timer = threading.Timer(0.5, self._interrupt_request)
            timer.daemon = True
            timer.start()
            remaining = length
            try:
                while remaining > 0 and time.monotonic() < deadline:
                    chunk = self.rfile.read1(min(65536, remaining)) if hasattr(self.rfile, 'read1') else self.rfile.read(min(65536, remaining))
                    if not chunk:
                        break
                    remaining -= len(chunk)
            except (TimeoutError, socket.timeout, OSError):
                self.close_connection = True
                return
            finally:
                timer.cancel()
            if remaining > 0:
                self.close_connection = True
                return
        self.close_connection = True
        self.json_response(413, {'error': message})

    def do_POST(self):
        if not self.local_request():self.json_response(403,{'error':'本机服务只接受同来源操作'});return
        req_path = urlsplit(self.path).path
        if req_path == '/api/shutdown':
            self.json_response(200,{'ok':True,'stopping':True})
            threading.Thread(target=self.server.shutdown,daemon=True).start()
            return
        if req_path == '/api/draw-state':
            try:
                if not self._is_json_content_type():
                    raise ValueError('请使用 JSON 请求')
                length = int(self.headers.get('Content-Length', '0'))
                if length <= 0:
                    raise ValueError('抽签同步数据大小无效')
                if length > MAX_DRAW_BODY_BYTES:
                    self._reject_413('抽签同步数据过大', length)
                    return
                timer = threading.Timer(REQUEST_BODY_TIMEOUT, self._interrupt_request)
                timer.daemon = True; timer.start()
                try:
                    body = self.rfile.read(length)
                finally:
                    timer.cancel()
                if len(body) != length:
                    self.close_connection = True
                    return
                payload = json.loads(body.decode('utf-8'))
                if not isinstance(payload, dict):
                    raise ValueError('抽签数据格式无效')
                with LOCK:
                    bkey = _draw_bucket_key(self.path, payload)
                    bucket = _get_draw_bucket(bkey)
                    if isinstance(payload.get('state'), dict):
                        bucket['state'] = payload['state']
                        bucket['seq'] += 1
                    if isinstance(payload.get('event'), dict):
                        bucket['event'] = payload['event']
                        bucket['eventSeq'] += 1
                        bucket['events'].append({'seq': bucket['eventSeq'], 'event': payload['event']})
                        if len(bucket['events']) > MAX_DRAW_EVENTS:
                            del bucket['events'][:-MAX_DRAW_EVENTS]
                    res = {'ok': True, 'seq': bucket['seq'], 'eventSeq': bucket['eventSeq']}
                self.json_response(200, res)
            except (TimeoutError, socket.timeout, BrokenPipeError, ConnectionResetError):
                self.close_connection = True
            except (ValueError, TypeError, json.JSONDecodeError) as exc:
                self.json_response(400, {'error': str(exc)})
            return
        if req_path not in ('/api/resolve','/api/media'):self.json_response(404,{'error':'接口不存在'});return
        try:
            if not self._is_json_content_type():raise ValueError('请使用 JSON 请求')
            length=int(self.headers.get('Content-Length','0'))
            if length<=0:raise ValueError('请求大小无效')
            if length>=10000:self._reject_413('请求体过大', length);return
            timer=threading.Timer(REQUEST_BODY_TIMEOUT,self._interrupt_request)
            timer.daemon=True;timer.start()
            try:
                body=self.rfile.read(length)
            finally:
                timer.cancel()
            if len(body)!=length:
                self.close_connection=True
                return
            data=json.loads(body.decode('utf-8'))
            if not isinstance(data,dict):raise ValueError('请求体必须为 JSON 对象')
            url=data.get('url','')
            if req_path=='/api/resolve':result=resolve_room(url, force_refresh=bool(data.get('refresh')))
            else:
                if not isinstance(url,str) or len(url)>4000 or not re.search(r'\.(?:m3u8|mp4|webm)$',urlsplit(url).path,re.I):raise ValueError('请输入 HLS、MP4 或 WebM 视频直链')
                public_url(url);result={'playback':register_media(url),'title':'视频直链'}
            self.json_response(200,result)
        except ServiceBusy as exc:self.json_response(503,{'error':str(exc)})
        except (TimeoutError,socket.timeout,BrokenPipeError,ConnectionResetError):self.close_connection=True
        except (ValueError,TypeError,KeyError,json.JSONDecodeError) as exc:self.json_response(400,{'error':str(exc)})
        except Exception:self.json_response(502,{'error':'直播来源暂不可用，请检查网络后重新应用'})

    def do_HEAD(self):
        if not self.local_request():
            self.send_error(403)
            return
        super().do_HEAD()

    def do_GET(self):
        if not self.local_request():self.send_error(403);return
        req_path = urlsplit(self.path).path
        if req_path=='/api/health':self.json_response(200,{'service':'jiuyu-live','project_id':PROJECT_ID,'server_version':SERVER_VERSION,'runtime_id':RUNTIME_ID,'supports':['douyin','bilibili','hls','mp4','webm']});return
        if req_path=='/api/draw-state':
            qs = parse_qs(urlsplit(self.path).query)
            try:
                after_seq = int((qs.get('afterEventSeq') or ['0'])[0])
            except ValueError:
                after_seq = 0
            with LOCK:
                bkey = _draw_bucket_key(self.path)
                bucket = DRAW_BUCKETS.get(bkey) or {'seq': 0, 'state': None, 'event': None, 'eventSeq': 0, 'events': []}
                evs = [it for it in bucket['events'] if it['seq'] > after_seq] if after_seq > 0 else list(bucket['events'])
                snap = {'seq': bucket['seq'], 'state': bucket['state'], 'event': bucket['event'], 'eventSeq': bucket['eventSeq'], 'events': evs}
            self.json_response(200, snap)
            return
        if req_path=='/api/player-avatars':
            root_dir = Path(self.directory).resolve()
            ext_raw = os.environ.get('JIUYU_EXTERNAL_AVATARS_DIR', '').strip()
            ext_dir = Path(ext_raw).resolve() if ext_raw else None
            players_dir = (root_dir / 'images' / 'players').resolve()
            items = []
            seen = set()
            has_ext = False
            def _scan_dir(target_dir, url_prefix, boundary=None):
                try:
                    if not target_dir or not target_dir.is_dir():
                        return
                    if boundary is not None and not target_dir.is_relative_to(boundary):
                        return
                    for entry in sorted(target_dir.iterdir(), key=lambda p: p.name.lower()):
                        if entry.name.startswith('.'):
                            continue
                        if entry.suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp'):
                            continue
                        key = entry.name.lower()
                        if key in seen:
                            continue
                        resolved = entry.resolve()
                        if not resolved.is_file() or not resolved.is_relative_to(target_dir):
                            continue
                        if resolved.stat().st_size > 12 * 1024 * 1024:
                            continue
                        seen.add(key)
                        items.append({
                            'name': entry.stem,
                            'file': entry.name,
                            'url': url_prefix + quote(entry.name),
                        })
                except OSError:
                    pass
            if ext_dir is not None and ext_dir.is_dir():
                has_ext = True
                _scan_dir(ext_dir, '/api/external-avatar/')
            _scan_dir(players_dir, './images/players/', boundary=root_dir)
            self.json_response(200, {'folder': '选手头像' if has_ext else 'images/players', 'items': items})
            return
        if req_path.startswith('/api/external-avatar/'):
            ext_raw = os.environ.get('JIUYU_EXTERNAL_AVATARS_DIR', '').strip()
            if not ext_raw:
                self.send_error(404)
                return
            ext_dir = Path(ext_raw).resolve()
            raw_name = unquote(req_path[len('/api/external-avatar/'):])
            if not raw_name or '\x00' in raw_name or '/' in raw_name or '\\' in raw_name or raw_name.startswith('.') or '..' in raw_name:
                self.send_error(403)
                return
            try:
                candidate = (ext_dir / raw_name).resolve()
                if candidate.suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp') or not candidate.is_relative_to(ext_dir) or not candidate.is_file():
                    self.send_error(404)
                    return
                size = candidate.stat().st_size
                if size > 12 * 1024 * 1024:
                    self.send_error(413)
                    return
                ctype = mimetypes.guess_type(candidate.name)[0] or 'application/octet-stream'
                self.send_response(200)
                self.send_header('Content-Type', ctype)
                self.send_header('Content-Length', str(size))
                self.end_headers()
                with candidate.open('rb') as fh:
                    while True:
                        chunk = fh.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            except (ValueError, OSError):
                self.send_error(404)
            return
        match=re.fullmatch(r'/api/video/([a-f0-9]{40})\.(?:m3u8|bin)',req_path)
        if not match:
            if self.path.startswith('/api/'):self.json_response(404,{'error':'接口不存在'});return
            # Keep dependency runtimes, caches, and dotfiles out of static serving.
            clean_path = unquote(urlsplit(self.path).path)
            parts = clean_path.replace('\\', '/').split('/')
            if any(part.startswith('.') and part not in ('.', '..') for part in parts):self.send_error(403);return
            return super().do_GET()
        record=media_record(match.group(1))
        if not record:self.send_error(410,'Source expired; reapply source');return
        url,headers,*_=record
        response_started=False
        try:
            headers={'User-Agent':'Mozilla/5.0',**headers}
            if self.headers.get('Range'):headers['Range']=self.headers['Range']
            opener=media_opener()
            try:
                upstream=opener.open(Request(url,headers=headers),timeout=15)
            except HTTPError as exc:
                if exc.code in (403, 404, 410):
                    with LOCK:
                        RECORDS.pop(match.group(1), None)
                        for ck, cv in list(CACHE.items()):
                            pb_list = [cv[1].get('playback', '')] + [q.get('playback', '') for q in (cv[1].get('qualities') or [])]
                            if any(match.group(1) in pb for pb in pb_list):
                                CACHE.pop(ck, None)
                    self.send_error(410, 'Stream token expired; re-resolving')
                    return
                if exc.code!=416:raise
                upstream=exc
            with upstream as response:
                content_type=response.headers.get('Content-Type') or mimetypes.guess_type(urlsplit(url).path)[0] or 'application/octet-stream'
                first=response.read(8192)
                is_manifest=response.status!=416 and (first.lstrip().startswith(b'#EXTM3U') or
                    '.m3u8' in urlsplit(response.url).path.lower() or
                    content_type.split(';')[0].lower() in ('application/vnd.apple.mpegurl','application/x-mpegurl','audio/mpegurl','audio/x-mpegurl'))
                if is_manifest:
                    body=first+response.read(MAX_MANIFEST_BYTES+1-len(first))
                    if len(body)>MAX_MANIFEST_BYTES:raise ValueError('HLS 播放列表超过 2 MiB 上限')
                    body=rewrite_manifest(body.decode('utf-8-sig'),response.url,lambda target:register_media(target,headers)).encode();content_type='application/vnd.apple.mpegurl'
                self.send_response(response.status);self.send_header('Content-Type',content_type)
                if is_manifest:
                    self.send_header('Content-Length',str(len(body)))
                else:
                    if not response.headers.get('Content-Length'):
                        self.close_connection = True
                    for key in ('Content-Length','Content-Range','Accept-Ranges'):
                        if response.headers.get(key):self.send_header(key,response.headers[key])
                self.end_headers();response_started=True
                if is_manifest:self.wfile.write(body)
                else:
                    self.wfile.write(first)
                    while True:
                        chunk=response.read(MEDIA_CHUNK_BYTES)
                        if not chunk:break
                        self.wfile.write(chunk)
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception as exc:
            # Once streaming has begun, another HTTP response would corrupt the
            # media payload. Closing lets the player detect an incomplete read.
            if response_started:self.close_connection=True
            elif isinstance(exc,ValueError):self.json_response(502,{'error':str(exc)})
            else:self.send_error(502,'Media source unavailable; reapply source')


def main():
    if sys.stdout is None:sys.stdout=open(os.devnull,'w',encoding='utf-8')
    if sys.stderr is None:sys.stderr=open(os.devnull,'w',encoding='utf-8')
    parser=argparse.ArgumentParser();parser.add_argument('--port',type=int,default=8765);parser.add_argument('--open',action='store_true');args=parser.parse_args()
    entry='本端入口.html' if (ROOT/'本端入口.html').is_file() else 'studio.html'
    address=f'http://127.0.0.1:{args.port}/{quote(entry)}'
    try:server=BoundedThreadingHTTPServer(('127.0.0.1',args.port),partial(Handler,directory=str(ROOT)))
    except OSError:
        try:
            # Only the known loopback health probe bypasses system/environment proxies.
            with build_opener(ProxyHandler({})).open(f'http://127.0.0.1:{args.port}/api/health',timeout=2) as response:
                running=json.load(response)
                if running.get('service')!='jiuyu-live':raise ValueError('非本项目服务')
        except Exception:raise SystemExit('端口已被其他程序占用，请先关闭旧的静态测试服务器，或使用 --port 指定另一端口')
        if running.get('project_id')!=PROJECT_ID or running.get('server_version')!=SERVER_VERSION or running.get('runtime_id')!=RUNTIME_ID:
            raise SystemExit('端口上运行的是其他副本或旧版本，未打开旧页面。请关闭原服务后重新启动，或使用 --port 指定另一端口。')
        print('旧雨杯播出服务已在运行：'+address,flush=True)
        if args.open:webbrowser.open(address)
        return
    print('旧雨杯播出服务：'+address,flush=True)
    if args.open:threading.Timer(.5,lambda:webbrowser.open(address)).start()
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()


if __name__=='__main__':main()
