#!/usr/bin/env python3
"""Package delivery folder into a Windows Explorer compatible ZIP archive."""
from pathlib import Path
import argparse
import os
import tempfile
import time
import unicodedata
import zipfile

EXCLUDE_NAMES = {'.DS_Store', '__MACOSX', '.git', '.pytest_cache', '__pycache__', '.runtime-live'}

def _dos_time(path: Path):
    try:
        t = time.localtime(path.stat().st_mtime)
        return (max(1980, t.tm_year), t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)
    except OSError:
        return (2026, 11, 10, 20, 0, 0)

def _nfc(text: str) -> str:
    return unicodedata.normalize('NFC', text)

def _write_zip(source_dir: Path, output_zip: Path):
    source_dir = source_dir.resolve()
    output_zip = output_zip.resolve()
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    root_name = _nfc(source_dir.name)

    print(f"Creating Windows-compatible ZIP from {source_dir} -> {output_zip}...")
    with zipfile.ZipFile(output_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        # Add root folder entry
        root_info = zipfile.ZipInfo(root_name + '/', date_time=_dos_time(source_dir))
        root_info.create_system = 0
        root_info.compress_type = zipfile.ZIP_STORED
        root_info.external_attr = 0x10  # Directory attribute
        root_info.flag_bits |= 0x800  # UTF-8 filename flag
        zf.writestr(root_info, b'')

        for root, dirs, files in os.walk(source_dir):
            # Prune excluded directories in-place
            dirs[:] = [d for d in sorted(dirs) if d not in EXCLUDE_NAMES]

            rel_root = Path(root).relative_to(source_dir)

            for d in sorted(dirs):
                dir_path = Path(root) / d
                dir_rel = _nfc((rel_root / d).as_posix())
                archive_name = f"{root_name}/{dir_rel}/"
                info = zipfile.ZipInfo(archive_name, date_time=_dos_time(dir_path))
                info.create_system = 0
                info.compress_type = zipfile.ZIP_STORED
                info.external_attr = 0x10  # Directory attribute
                info.flag_bits |= 0x800
                zf.writestr(info, b'')

            for f in sorted(files):
                if f in EXCLUDE_NAMES or f.startswith('._'):
                    continue
                file_path = Path(root) / f
                file_rel = _nfc((rel_root / f).as_posix())
                archive_name = f"{root_name}/{file_rel}"
                info = zipfile.ZipInfo(archive_name, date_time=_dos_time(file_path))
                info.create_system = 0
                info.external_attr = 0x20  # Standard file archive attribute
                info.compress_type = zipfile.ZIP_DEFLATED
                info.flag_bits |= 0x800
                with open(file_path, 'rb') as fp:
                    zf.writestr(info, fp.read())

    print(f"Archive created: {output_zip.stat().st_size} bytes")


def package_zip(source_dir: Path, output_zip: Path):
    source_dir = source_dir.resolve()
    output_zip = output_zip.resolve()
    if not source_dir.is_dir():
        raise NotADirectoryError(f'交付目录不存在或不是文件夹：{source_dir}')
    if output_zip.is_relative_to(source_dir):
        raise ValueError('压缩包不能保存在要压缩的文件夹内')
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=f'.{output_zip.name}.', suffix='.tmp', dir=output_zip.parent)
    os.close(fd)
    temporary_path = Path(temporary)
    try:
        _write_zip(source_dir, temporary_path)
        os.chmod(temporary_path, 0o644)
        os.replace(temporary_path, output_zip)
    finally:
        temporary_path.unlink(missing_ok=True)
    print(f'Done: {output_zip}')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='将交付文件夹安全打包为 Windows 兼容 ZIP。')
    parser.add_argument('source', nargs='?', type=Path, default=Path('/Users/macbook/Desktop/旧雨杯第二季S2-千狐交付-20261028验证版'))
    parser.add_argument('output', nargs='?', type=Path, default=Path('/Users/macbook/Desktop/旧雨杯第二季S2-千狐交付-20261028验证版.zip'))
    args = parser.parse_args()
    package_zip(args.source, args.output)
