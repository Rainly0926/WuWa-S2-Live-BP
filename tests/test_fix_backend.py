"""Local-only regressions for audited backend resource, lifetime, Range and DNS bugs."""
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import BaseHTTPRequestHandler
import importlib.util
import json
import os
from pathlib import Path
import socket
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request
from http_fixtures import running_server, loopback_urlopen as urlopen, loopback_fixture_opener, proxy_environment

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', 80))]


def load():
    spec = importlib.util.spec_from_file_location('fix_backend', ROOT / 'live_server.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FixBackend(unittest.TestCase):
    def setUp(self): self.m = load()

    def test_live_root_lease_slides_beyond_two_hours_but_has_absolute_limit(self):
        m = self.m
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                data = b'#EXTM3U\n#EXTINF:1,\nseg.ts\n'
                self.send_response(200); self.send_header('Content-Length', str(len(data)))
                self.end_headers(); self.wfile.write(data)
        now = [100.0]
        with running_server(Origin) as origin, running_server(partial(m.Handler, directory=str(ROOT))) as server, \
                patch.object(m.time, 'monotonic', lambda: now[0]), patch.object(m, 'public_url', lambda u: u), \
                patch.object(m, 'build_opener', loopback_fixture_opener):
            path = m.register_media(origin + '/index.m3u8')
            for hour in range(1, 5):
                now[0] = 100 + hour * 3600
                with urlopen(server + path) as response:
                    self.assertEqual(response.status, 200)
            # Renewal is bounded even for an always-active bearer token.
            now[0] = 100 + m.MEDIA_MAX_LIFETIME + 1
            with self.assertRaises(HTTPError) as error: urlopen(server + path)
            self.assertEqual(error.exception.code, 410)

    def test_same_room_cold_requests_share_one_process(self):
        entered = threading.Event(); release = threading.Event(); calls = []
        def extract(*a, **kw):
            calls.append(1); entered.set(); release.wait(3)
            return type('Result', (), {'returncode': 0, 'stdout': json.dumps({'formats': [{'url': 'https://cdn.invalid/live.m3u8', 'protocol': 'm3u8_native', 'vcodec': 'avc1'}]})})()
        with patch.object(self.m.subprocess, 'run', extract), patch.object(self.m, 'public_url', lambda u: u), ThreadPoolExecutor(max_workers=16) as pool:
            futures = [pool.submit(self.m.resolve_room, 'https://live.bilibili.com/123') for _ in range(16)]
            self.assertTrue(entered.wait(1)); time.sleep(.08); release.set()
            results = [f.result() for f in futures]
        self.assertEqual(len(calls), 1)
        self.assertEqual(len({r['playback'] for r in results}), 1)

    def test_global_process_budget_and_failure_release(self):
        m = self.m; entered = threading.Event(); release = threading.Event(); active = []
        def extract(*a, **kw):
            active.append(1)
            if len(active) == m.MAX_RESOLVE_CONCURRENT: entered.set()
            release.wait(3)
            return type('Result', (), {'returncode': 1, 'stderr': 'fixture failure'})()
        def resolve(i):
            try: return m.resolve_room('https://live.bilibili.com/' + str(i))
            except ValueError as error: return str(error)
        with patch.object(m.subprocess, 'run', extract), ThreadPoolExecutor(max_workers=16) as pool:
            futures = [pool.submit(resolve, i) for i in range(16)]
            self.assertTrue(entered.wait(1)); time.sleep(.08)
            self.assertEqual(len(active), m.MAX_RESOLVE_CONCURRENT)
            release.set(); [f.result() for f in futures]
        self.assertEqual(m.INFLIGHT, {})

    def test_caches_purge_expired_and_remain_bounded(self):
        m = self.m
        with patch.object(m.time, 'monotonic', return_value=100):
            m.CACHE['expired'] = (99, {})
            m.RECORDS['expired'] = ('https://x.invalid/x', {}, 99)
            for i in range(m.MAX_MEDIA_RECORDS + 5): m.register_media('https://cdn.invalid/' + str(i) + '.ts')
        self.assertNotIn('expired', m.RECORDS)
        self.assertNotIn('expired', m.CACHE)
        self.assertLessEqual(len(m.RECORDS), m.MAX_MEDIA_RECORDS)

    def test_active_root_is_not_evicted_before_unused_tokens(self):
        m = self.m
        with patch.object(m, 'MAX_MEDIA_RECORDS', 3):
            root = m.register_media('https://cdn.invalid/root.m3u8')
            token = root.rsplit('/', 1)[1].split('.')[0]
            m.register_media('https://cdn.invalid/unused1.ts')
            m.register_media('https://cdn.invalid/unused2.ts')
            m.media_record(token)
            m.register_media('https://cdn.invalid/new.ts')
            self.assertIsNotNone(m.media_record(token))

    def test_cross_site_and_same_site_requests_cannot_read_role_identity(self):
        m = self.m
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / 'sync-config.js').write_text('window.IDENTITY="fixture-only";')
            with running_server(partial(m.Handler, directory=directory)) as address:
                for site in ('cross-site', 'same-site'):
                    for method in ('GET', 'HEAD', 'POST'):
                        request = Request(address + '/sync-config.js', headers={'Sec-Fetch-Site': site}, method=method)
                        with self.subTest(site=site, method=method), self.assertRaises(HTTPError) as error:
                            urlopen(request, timeout=2)
                        self.assertEqual(error.exception.code, 403)
                        self.assertEqual(error.exception.headers['Cross-Origin-Resource-Policy'], 'same-origin')
                for site in (None, 'same-origin', 'none'):
                    headers = {} if site is None else {'Sec-Fetch-Site': site}
                    with urlopen(Request(address + '/sync-config.js', headers=headers)) as response:
                        self.assertEqual(response.status, 200)
                        self.assertEqual(response.headers['Cross-Origin-Resource-Policy'], 'same-origin')
                        self.assertEqual(response.headers['X-Content-Type-Options'], 'nosniff')
                        self.assertEqual(response.headers['X-Frame-Options'], 'SAMEORIGIN')

    def test_static_ranges_and_hidden_paths(self):
        m = self.m
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); (root / 'video.mp4').write_bytes(b'0123456789abcdefghij'); (root / '.secret').write_text('secret')
            with running_server(partial(m.Handler, directory=directory)) as address:
                for header, expected, content_range in [('bytes=5-9', b'56789', 'bytes 5-9/20'), ('bytes=-3', b'hij', 'bytes 17-19/20'), ('bytes=17-', b'hij', 'bytes 17-19/20'), ('bytes=19-99', b'j', 'bytes 19-19/20')]:
                    with self.subTest(header=header), urlopen(Request(address + '/video.mp4', headers={'Range': header})) as response:
                        self.assertEqual(response.status, 206); self.assertEqual(response.read(), expected)
                        self.assertEqual(response.headers['Content-Range'], content_range)
                        self.assertEqual(response.headers['Accept-Ranges'], 'bytes')
                for value in ('bytes=20-', 'bytes=9-5', 'bytes=-0', 'bytes=0-1,3-4'):
                    with self.subTest(value=value), self.assertRaises(HTTPError) as error:
                        urlopen(Request(address + '/video.mp4', headers={'Range': value}))
                    self.assertEqual(error.exception.code, 416)
                    self.assertEqual(error.exception.headers['Content-Range'], 'bytes */20')
                with self.assertRaises(HTTPError) as error: urlopen(Request(address + '/%2esecret', method='HEAD'))
                self.assertEqual(error.exception.code, 403)

    def test_header_and_body_timeout_release_connections(self):
        m = self.m
        self.assertGreaterEqual(m.BoundedThreadingHTTPServer.request_queue_size, 128)
        with patch.object(m, 'REQUEST_HEADER_TIMEOUT', .15), patch.object(m, 'REQUEST_BODY_TIMEOUT', .15):
            server = m.BoundedThreadingHTTPServer(('127.0.0.1', 0), partial(m.Handler, directory=str(ROOT)))
            thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
            try:
                for payload in (b'POST /api/media HTTP/1.1\r\n', b'POST /api/media HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 9999\r\n\r\n{'):
                    with socket.create_connection(server.server_address, timeout=1) as client:
                        client.sendall(payload); time.sleep(.3)
                        self.assertEqual(server.active_connections, 0)
            finally: server.shutdown(); server.server_close(); thread.join(2)

    def test_active_connection_budget_rejects_without_spawning_unbounded_threads(self):
        m = self.m
        with patch.object(m, 'MAX_ACTIVE_CONNECTIONS', 2):
            server = m.BoundedThreadingHTTPServer(('127.0.0.1', 0), partial(m.Handler, directory=str(ROOT)))
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start(); clients = []
        try:
            for _ in range(3): clients.append(socket.create_connection(server.server_address, timeout=1))
            time.sleep(.08)
            self.assertEqual(server.active_connections, 2)
            self.assertIn(b'503', clients[-1].recv(256))
        finally:
            for client in clients: client.close()
            server.shutdown(); server.server_close(); thread.join(2)

    def test_slow_response_reader_releases_handler_with_write_timeout(self):
        m = self.m
        with tempfile.TemporaryDirectory() as directory, patch.object(m, 'RESPONSE_WRITE_TIMEOUT', .15):
            with (Path(directory) / 'large.webm').open('wb') as file:
                file.truncate(32 * 1024 * 1024)
            server = m.BoundedThreadingHTTPServer(('127.0.0.1', 0), partial(m.Handler, directory=directory))
            thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
            try:
                with socket.create_connection(server.server_address, timeout=1) as client:
                    client.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1024)
                    client.sendall(b'GET /large.webm HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
                    time.sleep(.6)
                    self.assertEqual(server.active_connections, 0)
            finally: server.shutdown(); server.server_close(); thread.join(2)

    def test_128_concurrent_health_requests_complete_without_backlog_resets(self):
        m = self.m
        class Quiet(m.Handler):
            def log_message(self, *args): pass
        server = m.BoundedThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(ROOT)))
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        address = 'http://127.0.0.1:' + str(server.server_port)
        barrier = threading.Barrier(128)
        def request(_):
            barrier.wait(3)
            with urlopen(address + '/api/health', timeout=5) as response:
                return response.status, json.load(response)['service']
        try:
            with ThreadPoolExecutor(max_workers=128) as pool:
                results = list(pool.map(request, range(128)))
            self.assertEqual(results, [(200, 'jiuyu-live')] * 128)
        finally: server.shutdown(); server.server_close(); thread.join(2)

    def test_cache_maximum_and_cached_dead_token_is_resolved_again(self):
        m = self.m
        def extract(url):
            return {'playback': m.register_media('https://cdn.invalid/' + url.rsplit('/', 1)[1] + '.m3u8')}
        with patch.object(m, '_extract_room', side_effect=extract) as extractor:
            for i in range(m.MAX_ROOM_CACHE + 5): m.resolve_room('https://live.bilibili.com/' + str(i))
            self.assertLessEqual(len(m.CACHE), m.MAX_ROOM_CACHE)
            url = 'https://live.bilibili.com/99999'
            result = m.resolve_room(url)
            token = result['playback'].rsplit('/', 1)[1].split('.')[0]
            with m.LOCK: m.RECORDS.pop(token)
            count = extractor.call_count
            m.resolve_room(url)
            self.assertEqual(extractor.call_count, count + 1)

    def test_playlist_reregistration_does_not_remove_absolute_lease_bound(self):
        m = self.m; now = [100]
        with patch.object(m.time, 'monotonic', lambda: now[0]):
            path = m.register_media('https://cdn.invalid/index.m3u8')
            token = path.rsplit('/', 1)[1].split('.')[0]
            for hour in range(1, 24):
                now[0] = 100 + hour * 3600
                self.assertIsNotNone(m.media_record(token))
                m.register_media('https://cdn.invalid/index.m3u8')
            now[0] = 100 + 24 * 3600
            self.assertIsNone(m.media_record(token))

    def test_dns_checked_addresses_are_used_without_re_resolving_hostname(self):
        m = self.m; connects = []
        class FakeSocket:
            def settimeout(self, value): pass
            def connect(self, address): connects.append(address)
            def close(self): pass
        with patch.object(m.socket, 'getaddrinfo', return_value=PUBLIC) as dns, patch.object(m.socket, 'socket', return_value=FakeSocket()):
            checked = m.public_url('http://media.invalid/source.mp4')
            m.connect_validated(checked, 3)
        self.assertEqual(dns.call_count, 1)
        self.assertEqual(connects, [('93.184.216.34', 80)])

    def test_http_proxy_receives_pinned_numeric_target_and_original_host(self):
        m = self.m; received = []
        class Proxy(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                received.append((self.path, self.headers['Host']))
                self.send_response(200); self.send_header('Content-Length', '2'); self.end_headers(); self.wfile.write(b'ok')
        with running_server(Proxy) as proxy, patch.dict(os.environ, proxy_environment(proxy), clear=True):
            real_dns = socket.getaddrinfo
            def dns(host, port, *a, **kw):
                if host == 'media.invalid': return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', port))]
                return real_dns(host, port, *a, **kw)
            with patch.object(m.socket, 'getaddrinfo', side_effect=dns):
                with m.media_opener().open('http://media.invalid/source.mp4', timeout=2) as response:
                    self.assertEqual(response.read(), b'ok')
        self.assertEqual(received, [('http://93.184.216.34/source.mp4', 'media.invalid')])

    def test_direct_http_rebinding_cannot_change_connected_ip_and_keeps_host(self):
        m = self.m; received = []; attempted = []; dns_calls = []
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                received.append(self.headers['Host']); self.send_response(200)
                self.send_header('Content-Length', '2'); self.end_headers(); self.wfile.write(b'ok')
        with running_server(Origin) as origin:
            port = int(origin.rsplit(':', 1)[1]); real_dns = socket.getaddrinfo; real_connect = socket.socket.connect
            def dns(host, target_port, *a, **kw):
                if host == 'media.invalid':
                    dns_calls.append(host)
                    address = '93.184.216.34' if len(dns_calls) == 1 else '127.0.0.1'
                    return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (address, target_port))]
                return real_dns(host, target_port, *a, **kw)
            def connect(sock, address):
                attempted.append(address)
                # The only real traffic is the test-local origin. Production's
                # requested address is captured before this fixture redirects it.
                return real_connect(sock, ('127.0.0.1', port))
            with patch.dict(os.environ, {'no_proxy': '*', 'NO_PROXY': '*'}, clear=True), \
                    patch.object(m.socket, 'getaddrinfo', side_effect=dns), patch.object(m.socket.socket, 'connect', connect):
                with m.media_opener().open('http://media.invalid/source.mp4', timeout=2) as response:
                    self.assertEqual(response.read(), b'ok')
        self.assertEqual(attempted, [('93.184.216.34', 80)])
        self.assertEqual(dns_calls, ['media.invalid'])
        self.assertEqual(received, ['media.invalid'])

    def test_proxy_redirect_hop_is_revalidated_before_request_is_sent(self):
        m = self.m; received = []
        class Proxy(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                received.append(self.path); self.send_response(302)
                self.send_header('Location', 'http://private.invalid/secret')
                self.send_header('Content-Length', '0'); self.end_headers()
        with running_server(Proxy) as proxy, patch.dict(os.environ, proxy_environment(proxy), clear=True):
            real_dns = socket.getaddrinfo
            def dns(host, port, *a, **kw):
                if host in ('media.invalid', 'private.invalid'):
                    address = '93.184.216.34' if host == 'media.invalid' else '127.0.0.1'
                    return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (address, port))]
                return real_dns(host, port, *a, **kw)
            with patch.object(m.socket, 'getaddrinfo', side_effect=dns):
                with self.assertRaises(ValueError): m.media_opener().open('http://media.invalid/source.mp4', timeout=2)
        self.assertEqual(received, ['http://93.184.216.34/source.mp4'])

    def test_https_tunnel_pins_target_but_preserves_sni_and_certificate_verification(self):
        m = self.m; verified = []; raw = object()
        context = type('Context', (), {'verify_mode': m.ssl.CERT_REQUIRED, 'check_hostname': True, 'post_handshake_auth': False, 'wrap_socket': lambda self, sock, server_hostname: verified.append((sock, server_hostname)) or sock})()
        with patch.object(m.socket, 'getaddrinfo', return_value=PUBLIC): checked = m.public_url('https://media.invalid/source.m3u8')
        connection = m.PinnedHTTPSConnection('127.0.0.1:8080', validated=checked, context=context, timeout=2, via_proxy=True)
        connection.set_tunnel('media.invalid', 443)
        self.assertEqual(connection._tunnel_host, '93.184.216.34')
        with patch.object(m.socket, 'create_connection', return_value=raw), patch.object(connection, '_tunnel'):
            connection.connect()
        self.assertEqual(verified, [(raw, 'media.invalid')])
        default = m.PinnedHTTPSConnection('media.invalid', validated=checked, timeout=2)
        self.assertTrue(default._context.check_hostname)
        self.assertEqual(default._context.verify_mode, m.ssl.CERT_REQUIRED)

    def test_https_tunnel_retains_explicit_origin_port(self):
        m = self.m
        with patch.object(m.socket, 'getaddrinfo', return_value=PUBLIC):
            checked = m.public_url('https://media.invalid:8443/source.m3u8')
        connection = m.PinnedHTTPSConnection('127.0.0.1:8080', validated=checked, timeout=2, via_proxy=True)
        connection.set_tunnel('media.invalid:8443')
        self.assertEqual(connection._tunnel_host, '93.184.216.34')
        self.assertEqual(connection._tunnel_port, 8443)

    def test_redirect_private_target_is_blocked_before_connecting(self):
        m = self.m
        request = Request('https://media.invalid/a.m3u8')
        with patch.object(m.socket, 'getaddrinfo', return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('127.0.0.1', 80))]):
            with self.assertRaises(ValueError): m.PublicRedirect().redirect_request(request, None, 302, '', {}, 'http://private.invalid/secret')

    def test_fake_ip_transport_fails_closed_without_bypassing_proxy(self):
        m = self.m
        with patch.object(m.socket, 'getaddrinfo', return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('198.18.0.61', 443))]):
            checked = m.public_url('https://test-streams.mux.dev/a.m3u8')
        with self.assertRaisesRegex(ValueError, 'fake|Fake|DNS|真实'):
            m.connect_validated(checked, 2)


if __name__ == '__main__': unittest.main()
