import importlib.util
from http.server import BaseHTTPRequestHandler
import json
from pathlib import Path
import socket
import subprocess
import sys
import unittest
from unittest.mock import patch
from http_fixtures import proxy_environment, rejecting_proxy, running_server

spec=importlib.util.spec_from_file_location('portable_launcher',Path(__file__).resolve().parents[1]/'packaging/portable_launcher.py')
launcher=importlib.util.module_from_spec(spec);spec.loader.exec_module(launcher)

class PortableLauncherTests(unittest.TestCase):
    def test_service_and_build_probes_bypass_configured_proxy(self):
        requested = []
        class Service(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                requested.append(self.path)
                data = {'service': 'jiuyu-live'} if self.path == '/api/health' else {'build_id': 'ours'}
                body = json.dumps(data).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        script = '''import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('launcher', sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
port = int(sys.argv[2])
print(json.dumps([module.same_service(port, 'ours'), module.same_service(port, 'another-build')]))
'''
        with running_server(Service) as address, rejecting_proxy() as (proxy, proxy_requests):
            result = subprocess.run([sys.executable, '-c', script, str(Path(launcher.__file__)), address.rsplit(':', 1)[1]],
                env=proxy_environment(proxy), capture_output=True, text=True, timeout=5)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertEqual(json.loads(result.stdout), [True, False])
            self.assertEqual(proxy_requests, [])
        self.assertEqual(requested, ['/api/health', '/build-info.json'] * 2)

    def test_reuses_only_matching_build(self):
        with patch.object(launcher,'same_service',side_effect=lambda p,b:p==8766 and b=='ours'):
            self.assertEqual(launcher.choose_port('ours',[8765,8766]),(8766,True))
    def test_other_service_is_not_reused(self):
        with socket.socket() as busy:
            busy.bind(('127.0.0.1',0));port=busy.getsockname()[1];busy.listen()
            with patch.object(launcher,'same_service',return_value=False):
                with self.assertRaises(RuntimeError):launcher.choose_port('ours',[port])
    def test_free_port_can_start(self):
        with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        with patch.object(launcher,'same_service',return_value=False):self.assertEqual(launcher.choose_port('ours',[port]),(port,False))

if __name__=='__main__':unittest.main()
