import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('fix_delivery_builder',ROOT/'delivery/build_handoff.py')
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)

class FixedDeliveryBuildTests(unittest.TestCase):
 def test_role_configuration_contains_only_own_private_key_and_all_public_keys(self):
  roles=('director','a','b','obs')
  keys={'version':1,'readKey':'READKEY','roles':{r:{'privateKey':{'kty':'EC','d':'PRIVATE_'+r},'publicKey':{'kty':'EC','x':'PUBLIC_'+r}} for r in roles}}
  with tempfile.TemporaryDirectory() as tmp:
   app=Path(tmp);(app/'sync-config.js').write_text((ROOT/'sync-config.js').read_text())
   for role in roles:
    b.configure(app,'fixed_match',role,keys)
    text=(app/'sync-config.js').read_text()
    self.assertIn('window.SYNC_AUTH',text)
    self.assertIn('PRIVATE_'+role,text)
    for other in roles:
     self.assertIn('PUBLIC_'+other,text)
     if other!=role:self.assertNotIn('PRIVATE_'+other,text)
    self.assertEqual(text.count('window.SYNC_AUTH ='),1)
 def test_fixed_version_and_security_dependencies_are_shipped(self):
  self.assertEqual(b.VERSION,'2026.12.08-wuwa63')
  for files in (b.OBS,b.PLAYER):self.assertIn('sync-security.js',files)
  for f in ('draw_A.html','draw_B.html','draw_A_obs.html','draw_B_obs.html','draw-sync.js'):
   self.assertIn(f,b.DRAW)
 def test_guides_explain_role_startup_and_real_two_hour_hls_acceptance(self):
  text=(ROOT/'docs/比赛使用指南/主办方Windows使用指南.md').read_text()
  self.assertIn('启动-Windows.bat',text);self.assertIn('无需安装 Python',text)
  self.assertIn('两小时',text);self.assertIn('HLS',text);self.assertIn('未',text)

if __name__=='__main__':unittest.main()

class HandoffAuthVerificationTests(unittest.TestCase):
 def test_verifier_requires_matching_role_and_role_local_private_key(self):
  spec=importlib.util.spec_from_file_location('fixed_verifier',ROOT/'delivery/verify_handoff.py')
  verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
  keys={'version':1,'readKey':'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=','roles':{r:{'privateKey':{'kty':'EC','d':'PRIVATE_'+r,'x':'PUBLIC_'+r},'publicKey':{'kty':'EC','x':'PUBLIC_'+r}} for r in ('director','a','b','obs')}}
  with tempfile.TemporaryDirectory() as tmp:
   app=Path(tmp);(app/'sync-config.js').write_text((ROOT/'sync-config.js').read_text())
   b.configure(app,'fixed_match','a',keys)
   config=verifier.role_auth(app,'a');self.assertEqual(config['role'],'a')
   with self.assertRaises(ValueError):verifier.role_auth(app,'director')
   (app/'sync-config.js').write_text('window.SYNC_CHANNEL = "fixed_match";')
   with self.assertRaises(ValueError):verifier.role_auth(app,'a')

class ResourceReferenceTests(unittest.TestCase):
 def test_css_url_parser_ignores_javascript_method_calls(self):
  spec=importlib.util.spec_from_file_location('fixed_verifier_refs',ROOT/'delivery/verify_handoff.py')
  verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
  self.assertEqual(verifier.css_refs('SyncConfig.url(a.dataset.target); background:url("image.png")'),['image.png'])

class ManifestCoverageTests(unittest.TestCase):
 def test_missing_manifest_is_a_hard_failure(self):
  spec=importlib.util.spec_from_file_location('verify_required_manifest',ROOT/'delivery/verify_handoff.py')
  verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);folders=['01','02','03','04']
   with self.assertRaisesRegex(ValueError,'校验清单缺失'):
    verifier.required_manifests(root,folders)

class OBSGuideSafetyTests(unittest.TestCase):
 def test_obs_monitoring_is_optional_not_mandatory(self):
  handbook=(ROOT/'delivery/handbook/04-OBS人员须知.md').read_text()
  entry=b.entry('obs','OBS')
  self.assertNotIn('务必勾选', handbook)
  self.assertNotIn('务必勾选', entry)
  self.assertIn('回声',handbook)

class ManifestContentCoverageTests(unittest.TestCase):
 def test_existing_files_omitted_from_manifest_are_detected(self):
  spec=importlib.util.spec_from_file_location('verify_manifest_coverage',ROOT/'delivery/verify_handoff.py')
  verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)
   (root/'file.js').write_text('required')
   (root/'extra.js').write_text('unlisted')
   (root/'.DS_Store').write_text('ignore')
   (root/'__pycache__').mkdir();(root/'__pycache__'/'ignored').write_text('ignore')
   (root/'文件校验.json').write_text('{}')
   self.assertEqual(verifier.unlisted_files(root,{'file.js':'a'}),['extra.js'])
