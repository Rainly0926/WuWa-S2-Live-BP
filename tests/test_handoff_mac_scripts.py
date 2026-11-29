"""Exercise the generated Mac entry in isolated role directories."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('handoff_builder_for_mac_test', ROOT / 'delivery' / 'build_handoff.py')
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


@unittest.skipUnless(Path('/bin/zsh').exists(), 'The Mac entry requires zsh')
class MacHandoffStartupTests(unittest.TestCase):
    def setup_role(self, tmp, needs_media=False):
        root = Path(tmp)
        bindir = root / 'test-bin'
        brew = root / 'brew-bin'
        local = root / 'local-bin'
        for path in (bindir, brew, local):path.mkdir()
        # A python3 found on PATH represents a Python release too old for the app.
        old = bindir / 'python3'
        old.write_text('#!/bin/sh\nexit 1\n', encoding='utf-8')
        old.chmod(0o755)
        script, _ = builder.scripts(needs_media)
        script = script.replace('/opt/homebrew/bin/', str(brew) + '/').replace('/usr/local/bin/', str(local) + '/')
        entry = root / '启动-Mac.command'
        entry.write_text(script, encoding='utf-8')
        entry.chmod(0o755)
        (root / '程序文件').mkdir()
        (root / '程序文件/启动本端.py').write_text(
            'import json,sys\nfrom pathlib import Path\nPath("interpreter.json").write_text(json.dumps({"executable":sys.executable,"prefix":sys.prefix,"base_prefix":sys.base_prefix}))\n',
            encoding='utf-8')
        env = dict(os.environ, PATH=str(bindir))
        return root, bindir, brew, local, entry, env

    def test_old_path_python_uses_installed_homebrew_python(self):
        candidate = Path('/opt/homebrew/bin/python3.13')
        if not candidate.is_file():self.skipTest('No compatible Homebrew interpreter on this host')
        with tempfile.TemporaryDirectory() as tmp:
            root, _, brew, _, entry, env = self.setup_role(tmp)
            (brew / 'python3.13').symlink_to(candidate)
            result = subprocess.run(['/bin/zsh', str(entry)], cwd=root, env=env,
                                    input='\n', text=True, capture_output=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertTrue((root/'interpreter.json').is_file(), 'The selected interpreter never started the role launcher')

    def test_no_compatible_python_exits_with_install_instruction(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, _, _, _, entry, env = self.setup_role(tmp)
            result = subprocess.run(['/bin/zsh', str(entry)], cwd=root, env=env,
                                    input='\n', text=True, capture_output=True, timeout=15)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('安装 Python 3.10', result.stdout)
            self.assertFalse((root/'interpreter.json').exists())

    def test_media_role_creates_venv_with_selected_interpreter(self):
        candidate = Path('/opt/homebrew/bin/python3.13')
        if not candidate.is_file():self.skipTest('No compatible Homebrew interpreter on this host')
        with tempfile.TemporaryDirectory() as tmp:
            root, _, brew, _, entry, env = self.setup_role(tmp, needs_media=True)
            # A logging shim verifies which interpreter receives the venv command.
            shim = brew / 'python3.13'
            shim.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "'+str(root/'python-calls.log')+'"\nexec "'+str(candidate)+'" "$@"\n', encoding='utf-8')
            shim.chmod(0o755)
            app = root/'程序文件';(app/'requirements-live.txt').write_text('yt-dlp==2026.10.21\n')
            # The dependency check uses importlib.metadata; provide fixture metadata so
            # the test never installs packages or needs an external network.
            metadata = root/'fixture-packages/yt_dlp-2026.10.21.dist-info';metadata.mkdir(parents=True)
            (metadata/'METADATA').write_text('Metadata-Version: 2.1\nName: yt-dlp\nVersion: 2026.10.21\n')
            env['PYTHONPATH'] = str(metadata.parent)
            result = subprocess.run(['/bin/zsh', str(entry)], cwd=root, env=env,
                                    input='\n', text=True, capture_output=True, timeout=60)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn('-m venv .runtime-live', (root/'python-calls.log').read_text())
            info = json.loads((root/'interpreter.json').read_text())
            self.assertEqual(Path(info['prefix']).resolve(), (root/'.runtime-live').resolve())
            self.assertNotEqual(info['prefix'], info['base_prefix'])


if __name__ == '__main__':unittest.main()
