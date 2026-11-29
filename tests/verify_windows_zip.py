from pathlib import Path
from zipfile import ZipFile, BadZipFile, ZIP_STORED, ZIP_DEFLATED
import sys

archive = Path(sys.argv[1])
if not archive.is_file():
    raise SystemExit(f'FAIL: ZIP 不存在: {archive}')

try:
    with ZipFile(archive) as zf:
        infos = zf.infolist()
        assert infos, 'ZIP 为空'
        assert all(i.compress_type in (ZIP_STORED, ZIP_DEFLATED) for i in infos), '包含 Windows 资源管理器不兼容的压缩算法'
        assert all(i.create_system == 0 for i in infos), 'ZIP 条目不是 Windows/DOS 来源标记'
        assert not any('__MACOSX/' in i.filename or i.filename.endswith('.DS_Store') for i in infos), '包含 macOS 元数据'
        assert not any('\\' in i.filename for i in infos), 'ZIP 内路径分隔符错误'
        bad = zf.testzip()
        assert bad is None, f'CRC 校验失败: {bad}'
except (BadZipFile, AssertionError) as exc:
    raise SystemExit(f'FAIL: {exc}')

print(f'PASS: Windows ZIP 结构有效，共 {len(infos)} 个条目')
