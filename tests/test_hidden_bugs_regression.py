"""Regression tests for Windows MIME, port binding, SFX Job breakaway, and handoff integrity."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load_module(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class HiddenBugsServerAndPackagingTests(unittest.TestCase):
    def test_c1_js_mime_pinned_against_windows_registry_pollution(self):
        srv = load_module('live_server_mime', 'live_server.py')
        self.assertEqual(srv.Handler.extensions_map['.js'], 'text/javascript; charset=utf-8')
        self.assertEqual(srv.Handler.extensions_map['.webp'], 'image/webp')
        self.assertEqual(srv.Handler.extensions_map['.css'], 'text/css; charset=utf-8')

    def test_h10_windows_server_disables_so_reuseaddr(self):
        srv = load_module('live_server_reuse', 'live_server.py')
        self.assertEqual(srv.BoundedThreadingHTTPServer.allow_reuse_address, os.name != 'nt')

    def test_l4_static_allowed_handles_invalid_windows_path_oserror(self):
        srv = load_module('live_server_path', 'live_server.py')
        handler = object.__new__(srv.Handler)
        handler.path = '/bad:path'
        handler.directory = str(ROOT)
        handler.translate_path = lambda _p: '/bad:path'
        with patch.object(srv.Path, 'resolve', side_effect=OSError('invalid path')):
            self.assertFalse(handler._static_allowed())

    def test_c2_windows_open_page_uses_breakaway_and_explorer_fallback(self):
        hl = load_module('handoff_launcher_win', 'delivery/handoff_launcher.py')
        calls = []

        def fake_popen(cmd, **kwargs):
            calls.append((cmd, kwargs))
            if 'creationflags' in kwargs:
                raise PermissionError('Access denied inside strict Job Object')
            return object()

        with patch.object(hl, 'os') as fake_os, \
             patch.object(hl, 'sys') as fake_sys, \
             patch.object(hl.subprocess, 'Popen', side_effect=fake_popen), \
             patch.object(hl.Path, 'is_file', return_value=True):
            fake_os.name = 'nt'
            fake_os.environ = {'PROGRAMFILES': 'C:\\Program Files'}
            fake_sys.platform = 'win32'
            ok = hl.open_page('http://127.0.0.1:8765/entry.html')
        self.assertTrue(ok)
        self.assertTrue(any('creationflags' in kw for _, kw in calls))
        self.assertEqual(calls[-1][0], ['explorer.exe', 'http://127.0.0.1:8765/entry.html'])

    def test_h11_h12_handoff_builder_ships_transition_and_local_quick_start(self):
        bh = load_module('build_handoff_check', 'delivery/build_handoff.py')
        for required in ('transition.html', '转场.html', '旧雨杯转场使用说明.md'):
            self.assertIn(required, bh.OBS)
        qs = bh.quick_start('导播', 'director')
        self.assertIn('程序文件/本端入口.html?local=1', qs)
        en = bh.entry('director', '导播')
        self.assertIn('<script src="build-info.js"></script>', en)
        self.assertIn("location.protocol==='file:'", en)

    def test_h12_verify_handoff_allows_trailing_slash_directory_prefix(self):
        vh = load_module('verify_handoff_check', 'delivery/verify_handoff.py')
        src = (ROOT / 'delivery/verify_handoff.py').read_text(encoding='utf-8')
        self.assertIn("if u.path.endswith('/') and target.is_dir():", src)

    def test_live_server_yt_dlp_uses_explicit_utf8_decoding(self):
        src = (ROOT / 'live_server.py').read_text(encoding='utf-8')
        self.assertIn("'encoding': 'utf-8', 'errors': 'replace'", src)
        self.assertIn('CREATE_NO_WINDOW', src)

    def test_director_and_obs_portals_expose_transition_links(self):
        bh = load_module('build_handoff_transition_portal', 'delivery/build_handoff.py')
        for role, label in (('director', '导播'), ('obs', 'OBS')):
            en = bh.entry(role, label)
            self.assertIn('transition.html?dynamic=1', en)
            self.assertIn('转场.html', en)
        for role, label in (('a', 'A方'), ('b', 'B方')):
            en = bh.entry(role, label)
            self.assertNotIn('transition.html', en)

    def test_go_sfx_launcher_enables_job_breakaway_and_passes_unit_tests(self):
        launcher_dir = ROOT / 'packaging' / 'jiuyu-launcher'
        win_go = (launcher_dir / 'platform_windows.go').read_text(encoding='utf-8')
        self.assertIn('jobObjectLimitKillOnJobClose | jobObjectLimitBreakawayOK', win_go)
        go_bin = subprocess.run(['which', 'go'], capture_output=True, text=True).stdout.strip()
        if go_bin:
            res = subprocess.run([go_bin, 'test', './...'], cwd=str(launcher_dir), capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)


if __name__ == '__main__':
    unittest.main()
