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


if __name__ == '__main__':
    unittest.main()
