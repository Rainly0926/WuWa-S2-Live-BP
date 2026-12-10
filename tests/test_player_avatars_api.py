import json
import os
import tempfile
import threading
import unittest
from functools import partial
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import live_server


class PlayerAvatarsApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='jiuyu_avatars_api_')
        self.root = Path(self.tmp.name)
        self.players_dir = self.root / 'images' / 'players'
        self.players_dir.mkdir(parents=True, exist_ok=True)
        (self.players_dir / '千狐.png').write_bytes(b'\x89PNG\r\n\x1a\nfake')
        (self.players_dir / '旧雨.webp').write_bytes(b'RIFF0000WEBP')
        (self.players_dir / '.hidden.png').write_bytes(b'hidden')
        (self.players_dir / '说明.txt').write_text('ignore', encoding='utf-8')
        # Outside file symlink must never be returned
        outside = self.root / 'secret.png'
        outside.write_bytes(b'secret')
        try:
            os.symlink(outside, self.players_dir / 'escape.png')
        except OSError:
            pass
        self.server = live_server.BoundedThreadingHTTPServer(
            ('127.0.0.1', 0),
            partial(live_server.Handler, directory=str(self.root)),
        )
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def test_lists_only_safe_player_images_and_blocks_cross_site(self):
        with urlopen(f'http://127.0.0.1:{self.port}/api/player-avatars', timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            payload = json.loads(resp.read().decode('utf-8'))
        self.assertEqual(payload['folder'], 'images/players')
        names = [item['name'] for item in payload['items']]
        self.assertEqual(sorted(names), ['千狐', '旧雨'])
        for item in payload['items']:
            self.assertTrue(item['url'].startswith('./images/players/'))

        req = Request(
            f'http://127.0.0.1:{self.port}/api/player-avatars',
            headers={'Sec-Fetch-Site': 'cross-site'},
        )
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 403)

    def test_external_avatars_dir_and_draw_state_sync(self):
        ext_dir = self.root / 'ext_avatars'
        ext_dir.mkdir(parents=True, exist_ok=True)
        (ext_dir / '狐狸.png').write_bytes(b'\x89PNG\r\n\x1a\next_fox')
        (ext_dir / '千狐.png').write_bytes(b'\x89PNG\r\n\x1a\next_override')
        old_env = os.environ.get('JIUYU_EXTERNAL_AVATARS_DIR')
        os.environ['JIUYU_EXTERNAL_AVATARS_DIR'] = str(ext_dir)
        try:
            with urlopen(f'http://127.0.0.1:{self.port}/api/player-avatars', timeout=5) as resp:
                payload = json.loads(resp.read().decode('utf-8'))
            self.assertEqual(payload['folder'], '选手头像')
            by_name = {item['name']: item for item in payload['items']}
            self.assertIn('狐狸', by_name)
            self.assertTrue(by_name['狐狸']['url'].startswith('/api/external-avatar/'))
            # External overrides bundled duplicate filename
            self.assertTrue(by_name['千狐']['url'].startswith('/api/external-avatar/'))
            self.assertTrue(by_name['旧雨']['url'].startswith('./images/players/'))

            with urlopen(f'http://127.0.0.1:{self.port}' + by_name['狐狸']['url'], timeout=5) as img_resp:
                self.assertEqual(img_resp.status, 200)
                self.assertEqual(img_resp.read(), b'\x89PNG\r\n\x1a\next_fox')

            with self.assertRaises(HTTPError) as ctx:
                urlopen(f'http://127.0.0.1:{self.port}/api/external-avatar/..%2Fsecret.png', timeout=5)
            self.assertEqual(ctx.exception.code, 403)
        finally:
            if old_env is None:
                os.environ.pop('JIUYU_EXTERNAL_AVATARS_DIR', None)
            else:
                os.environ['JIUYU_EXTERNAL_AVATARS_DIR'] = old_env

        # Local /api/draw-state roundtrip
        post_req = Request(
            f'http://127.0.0.1:{self.port}/api/draw-state',
            data=json.dumps({'state': {'title': '测试抽签', 'slots': [None, None]}, 'event': {'type': 'reveal', 'slotIdx': 0}}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urlopen(post_req, timeout=5) as resp:
            post_res = json.loads(resp.read().decode('utf-8'))
        self.assertTrue(post_res['ok'])
        self.assertGreaterEqual(post_res['seq'], 1)
        with urlopen(f'http://127.0.0.1:{self.port}/api/draw-state', timeout=5) as resp:
            got = json.loads(resp.read().decode('utf-8'))
        self.assertEqual(got['state']['title'], '测试抽签')
        self.assertEqual(got['event']['type'], 'reveal')


if __name__ == '__main__':
    unittest.main()
