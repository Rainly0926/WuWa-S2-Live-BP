"""HTTP fixtures with explicitly direct connections to random loopback ports."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
import threading
from urllib.request import ProxyHandler, build_opener


def loopback_fixture_opener(*handlers):
    return build_opener(ProxyHandler({}), *handlers)


loopback_urlopen = loopback_fixture_opener().open


@contextmanager
def running_server(handler):
    server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{server.server_port}'
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)


def proxy_environment(proxy):
    environment = os.environ.copy()
    for key in ('http_proxy', 'https_proxy', 'all_proxy'):
        environment[key] = environment[key.upper()] = proxy
    environment['no_proxy'] = environment['NO_PROXY'] = ''
    return environment


@contextmanager
def rejecting_proxy():
    requests = []
    class Proxy(BaseHTTPRequestHandler):
        def log_message(self, *args): pass
        def do_GET(self):
            requests.append(self.path)
            self.send_error(502, 'Fixture proxy must not receive local probes')
    with running_server(Proxy) as address:
        yield address, requests
