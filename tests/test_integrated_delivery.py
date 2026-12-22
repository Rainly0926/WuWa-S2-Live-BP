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

            # Top-level must stay super clean: 3 launch/stop scripts, 1 guide, 1 channel file, 1 app folder
            top_names = sorted(p.name for p in out.iterdir())
            self.assertEqual(
                top_names,
                ['使用说明.html', '停止后台服务-Windows.bat', '双击启动-Mac.command', '双击启动-Windows.bat', '比赛频道.txt', '程序文件'],
            )
            self.assertEqual((out / '比赛频道.txt').read_text(encoding='utf-8').strip(), ch)

            # Windows .bat must be CRLF without BOM and launch official pythonw.exe silently
            bat_bytes = (out / '双击启动-Windows.bat').read_bytes()
            self.assertFalse(bat_bytes.startswith(b'\xef\xbb\xbf'))
            self.assertIn(b'\r\n', bat_bytes)
            self.assertIn(b'pythonw.exe', bat_bytes)
            stop_bytes = (out / '停止后台服务-Windows.bat').read_bytes()
            self.assertFalse(stop_bytes.startswith(b'\xef\xbb\xbf'))
            self.assertIn(b'/api/shutdown', stop_bytes)
            mac_check = subprocess.run(['zsh', '-n', str(out / '双击启动-Mac.command')], capture_output=True, text=True)
            self.assertEqual(mac_check.returncode, 0, mac_check.stderr)

            # Verify every SHA-256 hash in manifest matches disk
            manifest = json.loads((out / '程序文件/交付资料/文件校验.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['edition'], 'integrated')
            self.assertEqual(manifest['channel'], ch)
            for rel, expected_sha in manifest['files'].items():
                actual_sha = hashlib.sha256((out / rel).read_bytes()).hexdigest()
                self.assertEqual(actual_sha, expected_sha, f'hash mismatch: {rel}')

            # Verify unified portal links cover all 4 roles + 1-click online invite buttons + shutdown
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
                'copy-online-a',
                'copy-online-b',
                'shutdown-btn',
            ):
                self.assertIn(needle, portal, f'portal missing link: {needle}')

            # Verify director SYNC_AUTH + online #auth fragment tokens (A-only & B-only) cross-verify & enforce role isolation
            node_script = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const sec = require(process.argv[1]);
const cfgPath = process.argv[2];
const pubCfgPath = process.argv[3];
const ch = process.argv[4];
const win = { location: { search: '', hash: '', href: 'http://127.0.0.1:8765/本端入口.html' } };
const ctx = { window: win, location: win.location, URL, URLSearchParams, atob, localStorage: { getItem: () => null, setItem(){} }, sessionStorage: { getItem: () => null, setItem(){} } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(cfgPath, 'utf8'), ctx);
const auth = win.SYNC_AUTH;
const invites = win.SYNC_INVITES;
assert.equal(auth.role, 'director');
assert.equal(win.SYNC_CHANNEL, ch);
assert.ok(invites && invites.a && invites.b && invites.obs, 'director bundle must embed compact invite tokens');

// Simulate remote Player A opening public GitHub Pages sync-config.js with ?channel=...#auth=<invites.a>
const pAStore = new Map();
const pAWin = { location: { search: '?player=1&channel=' + ch, hash: '#auth=' + invites.a, href: 'https://rainly0926.github.io/WuWa-S2-Live-BP/player.html?player=1&channel=' + ch + '#auth=' + invites.a } };
const pACtx = { window: pAWin, location: pAWin.location, URL, URLSearchParams, atob, localStorage: { getItem: () => null, setItem(){} }, sessionStorage: { getItem: k => pAStore.get(k) || null, setItem: (k, v) => pAStore.set(k, String(v)) } };
vm.createContext(pACtx);
vm.runInContext(fs.readFileSync(pubCfgPath, 'utf8'), pACtx);
assert.equal(pAWin.SYNC_AUTH.role, 'a');
assert.equal(pAWin.SYNC_CHANNEL, ch);

(async () => {
  // Player A (from public HTTPS link) seals a P1 command -> Director opens & verifies it!
  const p1Cmd = { _bpCommand: true, id: 'op_online_1', player: 1, char: '安娜' };
  const wireA = await sec.seal(ch + '_bp_cmd_p1', JSON.stringify(p1Cmd), { retain: false }, pAWin.SYNC_AUTH, ch);
  const openedByDir = await sec.open(ch + '_bp_cmd_p1', wireA, auth, ch, { retain: false });
  assert.deepEqual(JSON.parse(openedByDir), p1Cmd);

  // Role isolation: Player A MUST NOT be allowed to publish director state or P2 commands!
  await assert.rejects(() => sec.seal(ch, JSON.stringify({ step: 1 }), { retain: true }, pAWin.SYNC_AUTH, ch));
  await assert.rejects(() => sec.seal(ch + '_bp_cmd_p2', JSON.stringify({ _bpCommand: true, id: 'bad', player: 2, char: '今汐' }), { retain: false }, pAWin.SYNC_AUTH, ch));

  // Director seals state -> Player A opens & verifies it!
  const dirState = { step: 1, done: false };
  const wireDir = await sec.seal(ch, JSON.stringify(dirState), { retain: true }, auth, ch);
  const openedByA = await sec.open(ch, wireDir, pAWin.SYNC_AUTH, ch, { retain: true });
  assert.deepEqual(JSON.parse(openedByA), dirState);

  console.log('ALL_UNIFIED_ROLES_AND_ONLINE_INVITES_CRYPTO_OK');
})().catch(e => { console.error(e); process.exit(1); });
"""
            res = subprocess.run(
                ['node', '-e', node_script, str(ROOT / 'sync-security.js'), str(out / '程序文件/sync-config.js'), str(ROOT / 'sync-config.js'), ch],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
            self.assertIn('ALL_UNIFIED_ROLES_AND_ONLINE_INVITES_CRYPTO_OK', res.stdout)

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
                    self.assertIn('旧雨杯 S2 · 赛事系统（导播集成版）', body)
                # Give launcher's 80ms health-check loop time to enter process.wait() before testing /api/shutdown
                time.sleep(0.25)
                # Cross-site POST /api/shutdown must be blocked with 403
                from urllib.request import Request
                from urllib.error import HTTPError
                with self.assertRaises(HTTPError) as ctx_err:
                    opener.open(Request(f'http://127.0.0.1:{free_port}/api/shutdown', method='POST', headers={'Sec-Fetch-Site': 'cross-site'}), timeout=2)
                self.assertEqual(ctx_err.exception.code, 403)
                # Same-origin POST /api/shutdown cleanly stops the server and launcher
                with opener.open(Request(f'http://127.0.0.1:{free_port}/api/shutdown', method='POST', headers={'Origin': f'http://127.0.0.1:{free_port}'}), timeout=2) as r:
                    self.assertEqual(r.status, 200)
                self.assertEqual(proc.wait(timeout=5), 0)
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
            self.assertTrue((draw_dir / 'images/crab-icon.webp').is_file())
            self.assertTrue((draw_dir / 'guide.png').is_file())
            self.assertIn('抽签OBS播出页.html', (draw_dir / '双击打开-抽签控制台.html').read_text(encoding='utf-8'))
            zsize = zip_folder(draw_dir, tmp / 'draw.zip', '旧雨杯S2-独立抽签应用')
            self.assertGreater(zsize, 5000)


if __name__ == '__main__':
    unittest.main()
