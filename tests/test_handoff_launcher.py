"""Role-source launchers reuse only their own healthy server and keep it visible."""
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import select
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import Mock, patch

from http_fixtures import loopback_urlopen, proxy_environment, rejecting_proxy, running_server

PROJECT = Path(__file__).resolve().parents[1]
SOURCE = PROJECT / 'delivery' / 'handoff_launcher.py'
if SOURCE.exists():
    spec = importlib.util.spec_from_file_location('handoff_launcher_test', SOURCE)
    launcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(launcher)
else:
    launcher = None


def free_port():
    with socket.socket() as connection:
        connection.bind(('127.0.0.1', 0))
        return connection.getsockname()[1]


def health_handler(data):
    class Health(BaseHTTPRequestHandler):
        def log_message(self, *args): pass
        def do_GET(self):
            body = json.dumps(data).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
    return Health


class HandoffLauncherTests(unittest.TestCase):
    def api(self, name):
        function = getattr(launcher, name, None)
        self.assertTrue(callable(function), '源码分角色启动器缺少：' + name)
        return function

    def setup_role(self, directory):
        base = Path(directory).resolve()
        (base / '比赛频道.txt').write_text('jiuyu_rehearsal_test\n', encoding='utf-8')
        app = base / '程序文件'
        app.mkdir()
        (app / 'live_server.py').write_bytes((PROJECT / 'live_server.py').read_bytes())
        (app / '本端入口.html').write_text('<!doctype html><h1>角色入口</h1>', encoding='utf-8')
        (app / 'sync-config.js').write_text((PROJECT / 'sync-config.js').read_text(), encoding='utf-8')
        return base, app

    def test_configure_channel_preserves_query_override_and_commented_examples(self):
        configure = self.api('configure_channel')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            path = app / 'sync-config.js'
            original = path.read_text()+"\n// 示例：window.SYNC_CHANNEL = 'wuwa_jyb2024_s1';\n"
            path.write_text(original)
            configure(app, 'new_room-2026')
            configured = path.read_text()
            self.assertEqual(configured, original.replace("window.SYNC_CHANNEL = '';", "window.SYNC_CHANNEL = 'new_room-2026';", 1))
            self.assertIn("q.get('channel')", configured)
            self.assertIn("// 示例：window.SYNC_CHANNEL = 'wuwa_jyb2024_s1';", configured)

    def test_invalid_channel_configuration_never_starts_server_or_browser(self):
        run = self.api('run')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            path = app / 'sync-config.js'
            for invalid in ["// no active assignment", "window.SYNC_CHANNEL='one';\nwindow.SYNC_CHANNEL='two';"]:
                path.write_text(invalid)
                with self.subTest(invalid=invalid), patch.object(launcher.subprocess, 'Popen') as start, patch.object(launcher, 'open_page') as browser:
                    with self.assertRaisesRegex(ValueError, '默认比赛频道'):
                        run(base)
                    self.assertEqual(path.read_text(), invalid)
                    start.assert_not_called()
                    browser.assert_not_called()

    def test_channel_accepts_bom_and_rejects_invalid_or_empty_before_start(self):
        load = self.api('load_channel')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            (base / '比赛频道.txt').write_text('  valid_room-2026\n', encoding='utf-8-sig')
            self.assertEqual(load(base), 'valid_room-2026')
            for value in ['', 'xx', '比赛频道', 'room&output=1', 'a' * 101]:
                (base / '比赛频道.txt').write_text(value)
                with self.subTest(value=value), self.assertRaisesRegex(ValueError, '比赛频道'):
                    load(base)

    def test_missing_channel_gives_a_readable_error(self):
        load = self.api('load_channel')
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, '比赛频道.txt'):
                load(Path(directory))

    def test_optional_broker_override_accepts_wss_with_bom_and_rejects_ws_or_credentials(self):
        load_broker = self.api('load_broker')
        run, identity = self.api('run'), self.api('service_identity')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            self.assertEqual(load_broker(base), '')
            (base / '同步服务器.txt').write_text('# 备用加密同步服务器\nwss://broker.hivemq.com:8884/mqtt\n', encoding='utf-8-sig')
            self.assertEqual(load_broker(base), 'wss://broker.hivemq.com:8884/mqtt')
            with running_server(health_handler({'service': 'jiuyu-live', **identity(app)})) as address:
                port = int(address.rsplit(':', 1)[1])
                with patch.object(launcher.subprocess, 'Popen') as start, patch.object(launcher, 'open_page') as browser:
                    url = run(base, port=port)
                    self.assertIn('channel=jiuyu_rehearsal_test', url)
                    self.assertIn('broker=wss%3A%2F%2Fbroker.hivemq.com%3A8884%2Fmqtt', url)
                    start.assert_not_called()
                    browser.assert_called_once_with(url)
            for bad in ['ws://broker.emqx.io:8083/mqtt', 'https://broker.emqx.io/mqtt', 'wss://user:pass@broker.emqx.io:8084/mqtt', 'wss://bad host/mqtt']:
                (base / '同步服务器.txt').write_text(bad + '\n', encoding='utf-8')
                with self.subTest(bad=bad), patch.object(launcher.subprocess, 'Popen') as start, patch.object(launcher, 'open_page') as browser:
                    with self.assertRaisesRegex(ValueError, '同步服务器.txt'):
                        run(base)
                    start.assert_not_called()
                    browser.assert_not_called()

    def test_service_identity_uses_resolved_app_directory_and_server_content(self):
        identity = self.api('service_identity')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            expected = {'project_id': hashlib.sha256(str(app.resolve()).encode()).hexdigest(),
                        'server_version': hashlib.sha256((app / 'live_server.py').read_bytes()).hexdigest(),
                        'runtime_id': hashlib.sha256(os.path.normcase(os.path.abspath(sys.executable)).encode()).hexdigest()}
            self.assertEqual(identity(app), expected)

    def test_same_service_requires_directory_and_version_and_bypasses_proxy(self):
        same = self.api('same_service')
        identity = {'project_id': 'a' * 64, 'server_version': 'b' * 64, 'runtime_id': 'e' * 64}
        with rejecting_proxy() as (proxy, requests):
            with patch.dict(os.environ, proxy_environment(proxy)):
                for health, expected in [({'service': 'jiuyu-live', **identity}, True),
                                         ({'service': 'jiuyu-live'}, False),
                                         ({'service': 'jiuyu-live', **identity, 'project_id': 'c' * 64}, False),
                                         ({'service': 'jiuyu-live', **identity, 'server_version': 'd' * 64}, False),
                                         ({'service': 'jiuyu-live', **identity, 'runtime_id': 'f' * 64}, False),
                                         ({'service': 'jiuyu-live', 'project_id': 'a' * 64, 'server_version': 'b' * 64}, False)]:
                    with running_server(health_handler(health)) as address:
                        self.assertEqual(same(int(address.rsplit(':', 1)[1]), identity), expected)
            self.assertEqual(requests, [])

    def test_choose_port_prefers_own_server_even_when_an_earlier_port_is_free(self):
        choose, identity = self.api('choose_port'), self.api('service_identity')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            with running_server(health_handler({'service': 'jiuyu-live', **identity(app)})) as address:
                occupied = int(address.rsplit(':', 1)[1])
                available = free_port()
                self.assertEqual(choose(app, [available, occupied]), (occupied, True))

    def test_choose_port_skips_foreign_or_legacy_server_and_uses_free_port(self):
        choose = self.api('choose_port')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            with running_server(health_handler({'service': 'jiuyu-live'})) as address:
                occupied = int(address.rsplit(':', 1)[1])
                available = free_port()
                self.assertEqual(choose(app, [occupied, available]), (available, False))
                with self.assertRaisesRegex(RuntimeError, '端口'):
                    choose(app, [occupied])

    def test_invalid_channel_never_starts_a_server_or_opens_browser(self):
        run = self.api('run')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            (base / '比赛频道.txt').write_text('invalid&channel')
            with patch.object(launcher.subprocess, 'Popen') as start, patch.object(launcher, 'open_page') as browser:
                with self.assertRaisesRegex(ValueError, '比赛频道'):
                    run(base)
                start.assert_not_called()
                browser.assert_not_called()

    def test_reusing_server_does_not_start_or_kill_another_process(self):
        run, identity = self.api('run'), self.api('service_identity')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            with running_server(health_handler({'service': 'jiuyu-live', **identity(app)})) as address:
                port = int(address.rsplit(':', 1)[1])
                with patch.object(launcher.subprocess, 'Popen') as start, patch.object(launcher, 'open_page') as browser:
                    url = run(base, port=port)
                    self.assertEqual(url, address + '/%E6%9C%AC%E7%AB%AF%E5%85%A5%E5%8F%A3.html?channel=jiuyu_rehearsal_test')
                    start.assert_not_called()
                    browser.assert_called_once_with(url)

    def test_start_failure_never_opens_a_page(self):
        run = self.api('run')
        process = Mock()
        process.poll.return_value = 1
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            with patch.object(launcher, 'choose_port', return_value=(8765, False)), \
                    patch.object(launcher.subprocess, 'Popen', return_value=process), \
                    patch.object(launcher, 'open_page') as browser:
                with self.assertRaisesRegex(RuntimeError, '启动失败'):
                    run(base)
                browser.assert_not_called()

    def test_timeout_stops_only_the_new_child_and_does_not_open_browser(self):
        run = self.api('run')
        process = Mock()
        process.poll.return_value = None
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            with patch.object(launcher, 'choose_port', return_value=(8765, False)), \
                    patch.object(launcher, 'same_service', return_value=False), \
                    patch.object(launcher.subprocess, 'Popen', return_value=process), \
                    patch.object(launcher, 'open_page') as browser:
                with self.assertRaisesRegex(RuntimeError, '超时'):
                    run(base, ready_timeout=0)
                browser.assert_not_called()
                process.terminate.assert_called_once()

    def test_no_open_and_ctrl_c_stop_the_created_child_without_browser(self):
        run = self.api('run')
        process = Mock()
        process.poll.return_value = None
        process.wait.side_effect = [KeyboardInterrupt, 0]
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            with patch.object(launcher, 'choose_port', return_value=(8765, False)), \
                    patch.object(launcher, 'same_service', return_value=True), \
                    patch.object(launcher.subprocess, 'Popen', return_value=process) as start, \
                    patch.object(launcher, 'open_page') as browser:
                result = run(base, no_open=True)
                self.assertIn('channel=jiuyu_rehearsal_test', result)
                self.assertEqual(start.call_args.args[0], [sys.executable, '-u', str(app / 'live_server.py'), '--port', '8765'])
                self.assertEqual(start.call_args.kwargs['cwd'], str(app))
                self.assertNotIn('stdout', start.call_args.kwargs)
                browser.assert_not_called()
                process.terminate.assert_called_once()

    def test_main_recognises_no_open_without_launching_a_browser(self):
        main = self.api('main')
        with patch.object(launcher, 'run', return_value='test') as run:
            self.assertEqual(main(['--no-open', '--port', '8774']), 0)
            self.assertTrue(run.call_args.kwargs['no_open'])
            self.assertEqual(run.call_args.kwargs['port'], 8774)

    @unittest.skipIf(os.name == 'nt', 'This SIGINT subprocess check is run on the current Mac host')
    def test_real_source_server_starts_without_open_and_exits_on_interrupt(self):
        self.api('run')
        with tempfile.TemporaryDirectory() as directory:
            base, app = self.setup_role(directory)
            copied = app / '启动本端.py'
            copied.write_bytes(SOURCE.read_bytes())
            port = free_port()
            process = subprocess.Popen([sys.executable, str(copied), '--no-open', '--port', str(port)],
                                       cwd=base, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            try:
                deadline = time.monotonic() + 10
                buffer = ""
                ready = False
                fd = process.stdout.fileno()
                while time.monotonic() < deadline and process.poll() is None:
                    rlist, _, _ = select.select([fd], [], [], 0.05)
                    if rlist:
                        chunk = os.read(fd, 1024)
                        if not chunk:
                            break
                        buffer += chunk.decode('utf-8', errors='replace')
                        if '停止服务请按 Ctrl+C' in buffer:
                            ready = True
                            break
                self.assertTrue(ready, '启动器未在超时时间内输出就绪提示并进入等待循环: ' + buffer)
                # 确认此时后台 HTTP 服务健康响应
                with loopback_urlopen(f'http://127.0.0.1:{port}/api/health', timeout=1.0) as response:
                    self.assertEqual(json.load(response)['service'], 'jiuyu-live')
                process.send_signal(signal.SIGINT)
                remaining, _ = process.communicate(timeout=5)
                output = buffer + remaining
                self.assertEqual(process.returncode, 0, output)
                self.assertIn('本端入口.html', output)
                self.assertIn('正在停止本次启动的服务', output)
                self.assertNotIn('/studio.html', output, '选手端不应输出不存在的导播页面地址')
                with self.assertRaises(Exception):
                    loopback_urlopen(f'http://127.0.0.1:{port}/api/health', timeout=.2)
            finally:
                if process.poll() is None:
                    process.terminate()
                    process.communicate(timeout=5)


if __name__ == '__main__':
    unittest.main()
