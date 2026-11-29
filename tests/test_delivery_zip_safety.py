import importlib.util
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / 'delivery' / 'package_windows_zip.py'
spec = importlib.util.spec_from_file_location('delivery_zip_safety', SCRIPT)
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)


class DeliveryZipSafetyTests(unittest.TestCase):
    def test_missing_source_does_not_replace_existing_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'existing.zip'
            output.write_bytes(b'previous archive')
            with self.assertRaises((FileNotFoundError, NotADirectoryError, ValueError)):
                package.package_zip(Path(directory) / 'missing', output)
            self.assertEqual(output.read_bytes(), b'previous archive')

    def test_help_exits_without_packaging(self):
        result = subprocess.run([sys.executable, str(SCRIPT), '--help'], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0)
        self.assertIn('usage:', result.stdout.lower())
        self.assertNotIn('Creating Windows-compatible ZIP', result.stdout)

    def test_write_failure_preserves_existing_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'source'
            source.mkdir()
            (source / 'file.txt').write_text('example')
            output = Path(directory) / 'existing.zip'
            output.write_bytes(b'previous archive')
            with patch.object(package.zipfile.ZipFile, 'writestr', side_effect=OSError('disk error')):
                with self.assertRaises(OSError):
                    package.package_zip(source, output)
            self.assertEqual(output.read_bytes(), b'previous archive')
