"""Backend regression tests; all HTTP fixtures use random loopback ports."""
from functools import partial
from http.server import BaseHTTPRequestHandler
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request
from http_fixtures import (loopback_fixture_opener, loopback_urlopen as urlopen,
    proxy_environment, rejecting_proxy, running_server)

ROOT = Path(__file__).resolve().parents[1]


class BackendRegressions(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location('live_server_regression', ROOT / 'live_server.py')
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)

    def test_existing_service_probe_bypasses_configured_proxy(self):
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(handler) as address, rejecting_proxy() as (proxy, proxy_requests):
            result = subprocess.run([sys.executable, str(ROOT / 'live_server.py'), '--port', address.rsplit(':', 1)[1]],
                env=proxy_environment(proxy), capture_output=True, text=True, timeout=5)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn('旧雨杯第二季S2播出服务已在运行', result.stdout)
            self.assertEqual(proxy_requests, [])

    def test_public_media_keeps_configured_proxy(self):
        content = b'video-through-proxy'
        requested = []
        class Proxy(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                requested.append(self.path)
                self.send_response(200)
                self.send_header('Content-Type', 'video/webm')
                self.send_header('Content-Length', str(len(content)))
                self.end_headers()
                self.wfile.write(content)
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(Proxy) as upstream_proxy, running_server(handler) as address, \
                patch.dict(os.environ, proxy_environment(upstream_proxy), clear=True), \
                patch.object(self.module, 'public_url', lambda url: url):
            path = self.module.register_media('http://media.example.invalid/source.webm')
            with urlopen(address + path, timeout=5) as response:
                self.assertEqual(response.read(), content)
        self.assertEqual(requested, ['http://media.example.invalid/source.webm'])

    def test_aes128_inline_data_key_is_preserved(self):
        key = 'data:application/octet-stream;base64,AAAAAAAAAAAAAAAAAAAAAA=='
        source = f'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="{key}"\n#EXTINF:6,\nseg.ts\n'
        targets = []
        result = self.module.rewrite_manifest(source, 'https://cdn.example/live/index.m3u8',
            lambda target: targets.append(target) or '/proxy/segment')
        self.assertIn(f'URI="{key}"', result)
        self.assertEqual(targets, ['https://cdn.example/live/seg.ts'])

    def test_invalid_or_non_key_data_uris_are_rejected(self):
        sources = [
            '#EXT-X-KEY:METHOD=AES-128,URI="data:text/html;base64,AAAAAAAAAAAAAAAAAAAAAA=="',
            '#EXT-X-KEY:METHOD=AES-128,URI="data:application/octet-stream;base64,AA=="',
            '#EXT-X-KEY:METHOD=AES-128,URI="data:application/octet-stream;base64,!!!!"',
            '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="data:application/octet-stream;base64,AAAAAAAAAAAAAAAAAAAAAA=="',
            '#EXT-X-MAP:URI="data:application/octet-stream;base64,AAAAAAAAAAAAAAAAAAAAAA=="',
            'data:application/octet-stream;base64,AAAAAAAAAAAAAAAAAAAAAA==',
        ]
        for source in sources:
            with self.subTest(source=source), self.assertRaises(ValueError):
                self.module.rewrite_manifest('#EXTM3U\n' + source, 'https://cdn.example/a.m3u8', lambda u: '/proxy')

    def test_hls_variable_playlist_is_explicitly_rejected_before_registering(self):
        source = '#EXTM3U\n#EXT-X-DEFINE:NAME="host",VALUE="https://cdn.example"\n#EXT-X-STREAM-INF:BANDWIDTH=123\n{$host}/stream.m3u8\n'
        targets = []
        with self.assertRaisesRegex(ValueError, 'EXT-X-DEFINE|变量'):
            self.module.rewrite_manifest(source, 'https://origin.example/a.m3u8', lambda target: targets.append(target) or '/proxy')
        self.assertEqual(targets, [])

    def test_media_over_64mib_streams_and_preserves_range_response(self):
        size = 64 * 1024 * 1024 + 123
        observed = []
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                observed.append(self.headers.get('Range'))
                self.send_response(206)
                self.send_header('Content-Type', 'video/mp4')
                self.send_header('Content-Length', str(size))
                self.send_header('Content-Range', f'bytes 0-{size - 1}/{size}')
                self.send_header('Accept-Ranges', 'bytes')
                self.end_headers()
                for offset in range(0, size, 64 * 1024):
                    self.wfile.write(b'x' * min(64 * 1024, size - offset))
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(Origin) as origin, running_server(handler) as proxy, patch.object(self.module, 'public_url', lambda u: u), patch.object(self.module, 'build_opener', loopback_fixture_opener):
            path = self.module.register_media(origin + '/large.mp4')
            with urlopen(Request(proxy + path, headers={'Range': 'bytes=0-'}), timeout=5) as response:
                self.assertEqual(response.status, 206)
                self.assertEqual(response.headers['Content-Length'], str(size))
                self.assertEqual(response.headers['Content-Range'], f'bytes 0-{size - 1}/{size}')
                self.assertEqual(response.headers['Accept-Ranges'], 'bytes')
                count = 0
                while chunk := response.read(128 * 1024):
                    self.assertEqual(chunk, b'x' * len(chunk))
                    count += len(chunk)
                self.assertEqual(count, size)
        self.assertEqual(observed, ['bytes=0-'])

    def test_media_headers_and_first_bytes_arrive_before_upstream_finishes(self):
        release = threading.Event()
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type', 'video/webm')
                self.send_header('Content-Length', '16384')
                self.end_headers()
                self.wfile.write(b'a' * 8192)
                self.wfile.flush()
                release.wait(3)
                self.wfile.write(b'b' * 8192)
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(Origin) as origin, running_server(handler) as proxy, patch.object(self.module, 'public_url', lambda u: u), patch.object(self.module, 'build_opener', loopback_fixture_opener):
            path = self.module.register_media(origin + '/slow.webm')
            try:
                with urlopen(proxy + path, timeout=1) as response:
                    self.assertEqual(response.read(8192), b'a' * 8192)
                    release.set()
                    self.assertEqual(response.read(), b'b' * 8192)
            finally:
                release.set()

    def test_unsatisfiable_media_range_preserves_416_and_content_range(self):
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                self.send_response(416)
                self.send_header('Content-Range', 'bytes */100')
                self.send_header('Content-Length', '0')
                self.end_headers()
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(Origin) as origin, running_server(handler) as proxy, patch.object(self.module, 'public_url', lambda u: u), patch.object(self.module, 'build_opener', loopback_fixture_opener):
            for extension in ('mp4', 'm3u8'):
                with self.subTest(extension=extension):
                    path = self.module.register_media(origin + '/small.' + extension)
                    with self.assertRaises(HTTPError) as error:
                        urlopen(Request(proxy + path, headers={'Range': 'bytes=101-'}), timeout=5)
                    self.assertEqual(error.exception.code, 416)
                    self.assertEqual(error.exception.headers['Content-Range'], 'bytes */100')
                    self.assertEqual(error.exception.read(), b'')

    def test_media_without_content_length_ends_cleanly(self):
        content = b'webm-payload' * 1000
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type', 'video/webm')
                self.end_headers()
                self.wfile.write(content)
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(Origin) as origin, running_server(handler) as proxy, patch.object(self.module, 'public_url', lambda u: u), patch.object(self.module, 'build_opener', loopback_fixture_opener):
            path = self.module.register_media(origin + '/unknown-size.webm')
            with urlopen(proxy + path, timeout=5) as response:
                self.assertEqual(response.read(), content)

    def test_manifest_still_has_size_limit(self):
        source = b'#EXTM3U\n' + b'#padding\n' * (3 * 1024 * 1024 // 9)
        class Origin(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type', 'application/vnd.apple.mpegurl')
                self.send_header('Content-Length', str(len(source)))
                self.end_headers()
                try: self.wfile.write(source)
                except (BrokenPipeError, ConnectionResetError): pass
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(Origin) as origin, running_server(handler) as proxy, patch.object(self.module, 'public_url', lambda u: u), patch.object(self.module, 'build_opener', loopback_fixture_opener):
            path = self.module.register_media(origin + '/large.m3u8')
            with self.assertRaises(HTTPError) as error:
                urlopen(proxy + path, timeout=5)
            self.assertEqual(error.exception.code, 502)

    @unittest.skipUnless(shutil.which('zsh'), 'Mac launcher regression requires zsh')
    def test_mac_launcher_retries_install_after_first_failure(self):
        with tempfile.TemporaryDirectory(prefix='jiuyu-launch-test-') as directory:
            root = Path(directory)
            shutil.copyfile(ROOT / '启动播出.command', root / '启动播出.command')
            (root / 'requirements-live.txt').write_text('fixture', encoding='utf-8')
            runtime = root / '.runtime-live/bin/python3'
            runtime.parent.mkdir(parents=True)
            runtime.write_text('''#!/bin/zsh
print -r -- "$*" >> calls.log
if [[ "$1 $2" == "-m pip" ]]; then
  if [[ ! -f first-install-failed ]]; then touch first-install-failed; exit 1; fi
  touch installed
  exit 0
fi
[[ -f installed ]] || exit 9
print started
''', encoding='utf-8')
            runtime.chmod(0o755)
            first = subprocess.run(['zsh', str(root / '启动播出.command')], capture_output=True, text=True)
            second = subprocess.run(['zsh', str(root / '启动播出.command')], capture_output=True, text=True)
            self.assertNotEqual(first.returncode, 0)
            self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
            self.assertIn('started', second.stdout)
            calls = (root / 'calls.log').read_text(encoding='utf-8').splitlines()
            self.assertEqual(sum('-m pip install' in call for call in calls), 2)

    def test_windows_dependency_install_runs_outside_venv_creation_guard(self):
        script = (ROOT / '启动播出-Windows.bat').read_text(encoding='utf-8')
        guard_end = script.index('\n)')
        install = script.index('-m pip install')
        launch = script.index('live_server.py')
        self.assertLess(guard_end, install)
        self.assertLess(install, launch)

    def test_percent_encoded_and_hidden_dotfiles_are_forbidden(self):
        handler = partial(self.module.Handler, directory=str(ROOT))
        with running_server(handler) as address:
            for forbidden in ('/.env', '/%2eenv', '/%2eruntime-live/bin/python3', '/.runtime-live/test', '/%2e%2eds_store'):
                with self.subTest(forbidden=forbidden), self.assertRaises(HTTPError) as error:
                    urlopen(address + forbidden, timeout=5)
                self.assertEqual(error.exception.code, 403)



if __name__ == '__main__':
    unittest.main()
