"""Only reuse the exact server copy and code already running on a local port."""
from contextlib import redirect_stdout
from functools import partial
from http.server import BaseHTTPRequestHandler
import importlib.util
import io
import json
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from http_fixtures import loopback_urlopen, running_server

SOURCE = Path(__file__).resolve().parents[1] / 'live_server.py'


def load_server(path):
    spec = importlib.util.spec_from_file_location('server_identity_test', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ServerIdentityTests(unittest.TestCase):
    def invoke(self, module, address):
        output = io.StringIO()
        with patch('sys.argv', [str(module.__file__), '--port', address.rsplit(':', 1)[1], '--open']), \
                patch.object(module.webbrowser, 'open') as browser, redirect_stdout(output):
            try:
                module.main()
            except SystemExit as exc:
                return exc.code, output.getvalue(), browser.call_count
            return 0, output.getvalue(), browser.call_count

    def test_exact_copy_and_version_can_reuse_and_open(self):
        module = load_server(SOURCE)
        with running_server(partial(module.Handler, directory=str(SOURCE.parent))) as address:
            self.assertEqual(self.invoke(module, address)[::2], (0, 1))

    def test_different_project_copy_does_not_open_old_page(self):
        existing = load_server(SOURCE)
        with tempfile.TemporaryDirectory() as directory:
            copied = Path(directory) / 'live_server.py'
            copied.write_bytes(SOURCE.read_bytes())
            current = load_server(copied)
            with running_server(partial(existing.Handler, directory=str(SOURCE.parent))) as address:
                code, output, opens = self.invoke(current, address)
            self.assertNotEqual(code, 0)
            self.assertIn('其他副本', str(code))
            self.assertNotIn('已在运行', output)
            self.assertEqual(opens, 0)

    def test_changed_code_in_same_directory_does_not_reuse_old_process(self):
        with tempfile.TemporaryDirectory() as directory:
            copied = Path(directory) / 'live_server.py'
            copied.write_bytes(SOURCE.read_bytes())
            existing = load_server(copied)
            # The running module keeps the version it loaded, even when its
            # source file is replaced in place before the next launch.
            copied.write_bytes(copied.read_bytes() + b'\n# next server revision\n')
            current = load_server(copied)
            with running_server(partial(existing.Handler, directory=directory)) as address:
                code, output, opens = self.invoke(current, address)
            self.assertNotEqual(code, 0)
            self.assertIn('旧版本', str(code))
            self.assertNotIn('已在运行', output)
            self.assertEqual(opens, 0)

    def test_legacy_health_without_identity_is_not_reused(self):
        class Legacy(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                data = b'{"service":"jiuyu-live"}'
                self.send_response(200)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        with running_server(Legacy) as address:
            code, output, opens = self.invoke(load_server(SOURCE), address)
        self.assertNotEqual(code, 0)
        self.assertEqual(opens, 0)

    def test_health_exposes_only_opaque_stable_identity(self):
        module = load_server(SOURCE)
        with running_server(partial(module.Handler, directory=str(SOURCE.parent))) as address:
            with loopback_urlopen(address + '/api/health') as response:
                data = json.load(response)
        self.assertEqual(data['service'], 'jiuyu-live')
        self.assertRegex(data.get('project_id', ''), r'^[a-f0-9]{64}$')
        self.assertRegex(data.get('server_version', ''), r'^[a-f0-9]{64}$')
        self.assertEqual(data.get('runtime_id'), hashlib.sha256(os.path.normcase(os.path.abspath(sys.executable)).encode()).hexdigest())
        self.assertNotIn(str(SOURCE.parent), json.dumps(data))


if __name__ == '__main__':
    unittest.main()
