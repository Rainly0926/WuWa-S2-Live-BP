import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

MODULE = Path(__file__).resolve().parents[1] / 'live_server.py'

class LiveServerTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(MODULE.exists(), '缺少直播链接解析后台')
        spec=importlib.util.spec_from_file_location('live_server',MODULE)
        self.server=importlib.util.module_from_spec(spec);spec.loader.exec_module(self.server)

    def test_room_input_is_exact_bilibili_live_url(self):
        self.assertEqual(self.server.validate_room('https://live.bilibili.com/123?x=1'),'https://live.bilibili.com/123')
        self.assertEqual(self.server.validate_room('https://live.douyin.com/694562812381?enter_from=web'),'https://live.douyin.com/694562812381')
        self.assertEqual(self.server.validate_room('https://www.douyin.com/jingxuan/search/abc?live_web_rid=615189692639'),'https://live.douyin.com/615189692639')
        for value in ['file:///etc/passwd','https://evil.com/room','https://live.bilibili.com.evil.com/123','https://live.douyin.com.evil.com/123','http://127.0.0.1/123']:
            with self.assertRaises(ValueError):self.server.validate_room(value)

    def test_pick_douyin_hls_prefers_h264_origin_and_skips_hevc(self):
        sdk = {
            'data': {
                'origin': {'main': {'hls': 'http://pull-q5.douyincdn.com/a_or4/index.m3u8', 'sdk_params': '{"VCodec":"h265"}'}},
                'uhd': {'main': {'hls': 'http://pull-q5.douyincdn.com/a_uhd/index.m3u8', 'sdk_params': '{"VCodec":"h264"}'}},
            }
        }
        stream_url = {
            'live_core_sdk_data': {'pull_data': {'stream_data': __import__('json').dumps(sdk)}},
            'hls_pull_url_map': {'FULL_HD1': 'http://pull-q5.douyincdn.com/fallback.m3u8'},
        }
        self.assertEqual(self.server._pick_douyin_hls(stream_url), 'http://pull-q5.douyincdn.com/a_uhd/index.m3u8')

    def test_select_browser_h264_hls_not_flv_or_hevc(self):
        formats=[{'url':'https://cdn.example/x.flv','protocol':'http','vcodec':'h264','height':1080}, {'url':'https://cdn.example/hevc.m3u8','protocol':'m3u8_native','vcodec':'hevc','height':2160}, {'url':'https://cdn.example/avc.m3u8','protocol':'m3u8_native','vcodec':'avc1','height':720}]
        self.assertEqual(self.server.select_hls({'formats':formats})['url'],'https://cdn.example/avc.m3u8')
        with self.assertRaises(ValueError):self.server.select_hls({'formats':formats[:1]})

    def test_rewrite_manifest_including_keys_and_relative_segments(self):
        source='#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n../v/seg.ts?x=1\n'
        urls=[]
        result=self.server.rewrite_manifest(source,'https://cdn.example/live/index.m3u8',lambda u:urls.append(u) or '/proxy/'+str(len(urls)))
        self.assertIn('URI="/proxy/1"',result);self.assertIn('/proxy/2',result)
        self.assertEqual(urls,['https://cdn.example/live/key.bin','https://cdn.example/v/seg.ts?x=1'])

    def test_private_network_media_proxy_is_rejected(self):
        for value in ['http://127.0.0.1/x','http://192.168.1.1/x','file:///etc/passwd','http://[::1]/x']:
            with self.assertRaises(ValueError):self.server.public_url(value)

    def test_known_public_cdns_with_local_proxy_fake_dns(self):
        answers=[(2,1,6,'',('198.18.0.61',443))]
        with patch('socket.getaddrinfo',return_value=answers):
            self.assertEqual(self.server.public_url('https://interactive-examples.mdn.mozilla.net/x.mp4'),'https://interactive-examples.mdn.mozilla.net/x.mp4')
            with self.assertRaises(ValueError):self.server.public_url('https://untrusted.invalid/x.mp4')

if __name__=='__main__':unittest.main()
