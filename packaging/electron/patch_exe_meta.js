'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadResedit() {
  const rawEnv = process.env.RESEDIT_PATH;
  const esmCandidates = [
    rawEnv ? path.join(rawEnv, 'dist', 'index.js') : null,
    path.resolve(__dirname, 'node_modules', 'resedit', 'dist', 'index.js'),
  ].filter(Boolean);
  for (const file of esmCandidates) {
    if (fs.existsSync(file)) {
      return await import(pathToFileURL(file).href);
    }
  }
  const cjsCandidates = [
    rawEnv ? path.join(rawEnv, 'cjs.cjs') : null,
    'resedit/cjs',
    'resedit',
  ].filter(Boolean);
  for (const mod of cjsCandidates) {
    try {
      const loaded = require(mod);
      if (loaded && typeof loaded.load === 'function') return await loaded.load();
      if (loaded && loaded.NtExecutable) return loaded;
    } catch (_) {}
  }
  throw new Error('找不到 resedit 模块，请通过 RESEDIT_PATH 指定或安装 resedit');
}

async function patchWindowsExe({ exePath, icoPath, productName, fileDescription, companyName, version, originalFilename }) {
  const ResEdit = await loadResedit();
  const data = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(data);
  const res = ResEdit.NtExecutableResource.from(exe);

  if (icoPath && fs.existsSync(icoPath)) {
    const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
    const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
    const targetId = groups.length ? groups[0].id : 1;
    const targetLang = groups.length ? groups[0].lang : 1033;
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      targetId,
      targetLang,
      iconFile.icons.map(item => item.data)
    );
  }

  const verList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = verList.length ? verList[0] : (typeof ResEdit.Resource.VersionInfo.createEmpty === 'function' ? ResEdit.Resource.VersionInfo.createEmpty() : null);
  if (vi) {
    const [maj, min, pat, bld] = String(version || '2.0.0.0').split('.').map(n => Number.parseInt(n, 10) || 0);
    vi.setFileVersion(maj, min, pat, bld, 1033);
    vi.setProductVersion(maj, min, pat, bld, 1033);
    const langs = vi.getAllLanguagesForStringValues();
    const targetLang = langs.length ? langs[0] : { lang: 1033, codepage: 1200 };
    vi.setStringValues(targetLang, {
      ProductName: productName || '旧雨杯 S2 赛事客户端',
      FileDescription: fileDescription || '旧雨杯 S2 · 鸣潮竞速赛独立桌面客户端',
      CompanyName: companyName || '旧雨杯 · 蓝桉互娱',
      OriginalFilename: originalFilename || path.basename(exePath),
      InternalName: 'jiuyu-cup-s2',
      LegalCopyright: '旧雨杯 S2 赛事组委会',
    });
    vi.outputToResourceEntries(res.entries);
  }

  res.outputResource(exe);
  const newBinary = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, newBinary);
  return { size: newBinary.length };
}

if (require.main === module) {
  const [, , exePath, icoPath, productNameArg, fileDescArg, originalFilenameArg, versionArg] = process.argv;
  if (!exePath) {
    console.error('Usage: node patch_exe_meta.js <exePath> [icoPath] [productName] [fileDescription] [originalFilename] [version]');
    process.exit(1);
  }
  patchWindowsExe({
    exePath,
    icoPath,
    productName: productNameArg || '旧雨杯 S2 赛事客户端',
    fileDescription: fileDescArg || '旧雨杯 S2 · 鸣潮竞速赛独立桌面客户端',
    companyName: '旧雨杯 · 蓝桉互娱',
    version: versionArg || '2.0.0.0',
    originalFilename: originalFilenameArg || undefined,
  }).then(result => {
    console.log('PATCH_EXE_OK', JSON.stringify(result));
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { patchWindowsExe };
