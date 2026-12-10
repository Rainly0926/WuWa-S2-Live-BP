import hashlib
import json
from pathlib import Path
import signal
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from delivery.build_integrated import build_integrated, build_standalone_draw_folder, zip_folder


class IntegratedDeliveryTests(unittest.TestCase):
    def _make_fake_runtime(self, rt: Path):
        (rt / 'Lib/site-packages/yt_dlp').mkdir(parents=True, exist_ok=True)
        (rt / 'python.exe').write_bytes(b'MZfake')
        (rt / 'python313.zip').write_bytes(b'PKfake')
        (rt / 'Lib/site-packages/yt_dlp/__main__.py').write_text('print("ok")\n', encoding='utf-8')

    def test_integrated_package_layout_hashes_and_four_role_crypto_compatibility(self):
        with TemporaryDirectory(prefix='test-integrated-') as tmp_str:
            tmp = Path(tmp_str)
            rt = tmp / 'fake-rt'
            self._make_fake_runtime(rt)

            out = tmp / '旧雨杯S2-赛事系统'
            ch = 'jiuyu_integrated_test_01'
            summary = build_integrated(out, ch, overwrite=True, windows_runtime=rt)
            self.assertEqual(summary['channel'], ch)
            self.assertGreater(summary['files'], 200)

            # Top-level must stay super clean: 2 launch scripts, 1 guide, 1 channel file, 1 app folder
            top_names = sorted(p.name for p in out.iterdir())
            self.assertEqual(
                top_names,
                ['使用说明.html', '双击启动-Mac.command', '双击启动-Windows.bat', '比赛频道.txt', '程序文件'],
            )
            self.assertEqual((out / '比赛频道.txt').read_text(encoding='utf-8').strip(), ch)

            # Windows .bat must be CRLF without BOM; Mac .command must pass zsh -n
            bat_bytes = (out / '双击启动-Windows.bat').read_bytes()
            self.assertFalse(bat_bytes.startswith(b'\xef\xbb\xbf'))
            self.assertIn(b'\r\n', bat_bytes)
            mac_check = subprocess.run(['zsh', '-n', str(out / '双击启动-Mac.command')], capture_output=True, text=True)
            self.assertEqual(mac_check.returncode, 0, mac_check.stderr)

            # Verify every SHA-256 hash in manifest matches disk
            manifest = json.loads((out / '程序文件/交付资料/文件校验.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['edition'], 'integrated')
            self.assertEqual(manifest['channel'], ch)
            for rel, expected_sha in manifest['files'].items():
                actual_sha = hashlib.sha256((out / rel).read_bytes()).hexdigest()
                self.assertEqual(actual_sha, expected_sha, f'hash mismatch: {rel}')

            # Verify unified portal links cover all 4 roles
            portal = (out / '程序文件/本端入口.html').read_text(encoding='utf-8')
            for needle in (
                'studio.html',
                'control.html',
                'player.html?player=1',
                'player.html?player=2',
                'stream.html?side=1',
                'stream.html?side=2',
                'broadcast.html?output=1',
                'transition.html?dynamic=1',
                'draw.html',
                'draw_obs.html',
            ):
                self.assertIn(needle, portal, f'portal missing link: {needle}')

            # Verify the unified sync-config.js SYNC_AUTH legally seals & opens Director, P1, P2, and OBS messages
            node_script = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const sec = require(process.argv[1]);
const cfgPath = process.argv[2];
const ch = process.argv[3];
const win = { location: { search: '', href: 'http://127.0.0.1:8765/本端入口.html' } };
const ctx = { window: win, location: win.location, URL, URLSearchParams, localStorage: { getItem: () => null, setItem(){} } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(cfgPath, 'utf8'), ctx);
const auth = win.SYNC_AUTH;
assert.equal(auth.role, 'director');
assert.equal(win.SYNC_CHANNEL, ch);
(async () => {
  const cases = [
    [ch, { step: 0, done: false }, { retain: true }],
    [ch + '_broadcast_v2', { scene: 'bp', revision: 1 }, { retain: true }],
    [ch + '_bp_cmd_p1', { _bpCommand: true, id: 'op1', player: 1, char: '安娜' }, { retain: false }],
    [ch + '_bp_cmd_p2', { _bpCommand: true, id: 'op2', player: 2, char: '今汐' }, { retain: false }],
    [ch + '_stream_p1', { type: 'offer', sessionId: 's1' }, { retain: false }],
    [ch + '_stream_p2', { type: 'offer', sessionId: 's2' }, { retain: false }],
    [ch + '_stream_obs_p1', { type: 'receiver-ready', sessionId: 's1' }, { retain: false }],
    [ch + '/draw_16', { slots: [] }, { retain: true }],
  ];
  for (const [topic, body, opts] of cases) {
    const wire = await sec.seal(topic, JSON.stringify(body), opts, auth, ch);
    const plain = await sec.open(topic, wire, auth, ch, opts);
    assert.deepEqual(JSON.parse(plain), body);
  }
  console.log('ALL_UNIFIED_ROLES_CRYPTO_OK');
})().catch(e => { console.error(e); process.exit(1); });
"""
            res = subprocess.run(
                ['node', '-e', node_script, str(ROOT / 'sync-security.js'), str(out / '程序文件/sync-config.js'), ch],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
            self.assertIn('ALL_UNIFIED_ROLES_CRYPTO_OK', res.stdout)

            # Verify launcher boots live_server from the integrated folder and serves 本端入口.html + health
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0))
                free_port = sock.getsockname()[1]
            proc = subprocess.Popen(
                [sys.executable, str(out / '程序文件/启动本端.py'), '--no-open', '--port', str(free_port)],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            )
            try:
                opener = build_opener(ProxyHandler({}))
                ready = False
                for _ in range(40):
                    try:
                        with opener.open(f'http://127.0.0.1:{free_port}/api/health', timeout=0.5) as r:
                            if r.status == 200:
                                ready = True
                                break
                    except OSError:
                        time.sleep(0.15)
                self.assertTrue(ready, 'integrated live_server failed to start')
                with opener.open(f'http://127.0.0.1:{free_port}/%E6%9C%AC%E7%AB%AF%E5%85%A5%E5%8F%A3.html', timeout=2) as r:
                    body = r.read().decode('utf-8')
                    self.assertIn('旧雨杯 S2 · 赛事系统（一键集成版）', body)
            finally:
                proc.send_signal(signal.SIGINT)
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    proc.terminate()
                    try:
                        proc.wait(timeout=2)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=2)
                if proc.stdout:
                    proc.stdout.close()
                if proc.stderr:
                    proc.stderr.close()

            # Verify standalone draw folder + zip helper
            draw_dir = tmp / '旧雨杯S2-独立抽签应用'
            build_standalone_draw_folder(draw_dir)
            self.assertTrue((draw_dir / '双击打开-抽签控制台.html').is_file())
            self.assertTrue((draw_dir / '抽签OBS播出页.html').is_file())
            self.assertIn('抽签OBS播出页.html', (draw_dir / '双击打开-抽签控制台.html').read_text(encoding='utf-8'))
            zsize = zip_folder(draw_dir, tmp / 'draw.zip', '旧雨杯S2-独立抽签应用')
            self.assertGreater(zsize, 5000)


if __name__ == '__main__':
    unittest.main()
