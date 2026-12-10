'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const REPO = path.resolve(__dirname, '..');
const { createDesktopServer, safeResolveUnder } = require('../packaging/electron/server');

function httpRequest(port, reqPath, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: reqPath,
      method: options.method || 'GET',
      headers: {
        Host: options.hostHeader || `127.0.0.1:${port}`,
        ...(options.headers || {}),
      },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test('Desktop server: health, desktop-home, Chinese paths, Range audio, external 选手头像 & security guards', async () => {
  const tmpAvatarDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiuyu-avatars-'));
  try {
    // 1x1 valid PNG in external avatar dir with Chinese filename
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    fs.writeFileSync(path.join(tmpAvatarDir, '千狐测试.png'), tinyPng);
    fs.writeFileSync(path.join(tmpAvatarDir, '.hidden.png'), tinyPng);
    fs.writeFileSync(path.join(tmpAvatarDir, 'readme.txt'), 'not an image');

    const srv = createDesktopServer({
      webRoot: REPO,
      appDir: path.join(REPO, 'packaging', 'electron'),
      externalAvatarDir: tmpAvatarDir,
      preferredPorts: [0],
    });
    const handle = await srv.start();
    try {
      // 1. /api/health
      const health = await httpRequest(handle.port, '/api/health');
      assert.equal(health.status, 200);
      const hJson = JSON.parse(health.body.toString('utf8'));
      assert.equal(hJson.ok, true);
      assert.equal(hJson.service, 'jiuyu-desktop');
      assert.equal(hJson.webRootReady, true);

      // 2. Root serves desktop-home.html
      const home = await httpRequest(handle.port, '/');
      assert.equal(home.status, 200);
      assert.match(home.body.toString('utf8'), /旧雨杯 S2 · 赛事客户端/);
      assert.match(home.body.toString('utf8'), /JIUYU-/);

      // 3. Chinese filename page (转场.html)
      const stinger = await httpRequest(handle.port, '/' + encodeURIComponent('转场.html'));
      assert.equal(stinger.status, 200);
      assert.match(stinger.headers['content-type'], /text\/html/);

      // 4. HTTP Range 206 support for character voice MP3
      const voiceRes = await httpRequest(handle.port, '/media/characters/jy/voice.mp3', {
        headers: { Range: 'bytes=0-1023' },
      });
      assert.equal(voiceRes.status, 206);
      assert.equal(voiceRes.body.length, 1024);
      assert.match(voiceRes.headers['content-range'], /^bytes 0-1023\//);

      // 5. External 选手头像 scanning & serving
      const avRes = await httpRequest(handle.port, '/api/player-avatars');
      assert.equal(avRes.status, 200);
      const avJson = JSON.parse(avRes.body.toString('utf8'));
      const found = avJson.items.find(it => it.name === '千狐测试');
      assert.ok(found, 'external Chinese avatar should be listed');
      assert.equal(found.source, 'external');
      assert.equal(avJson.items.some(it => it.file === '.hidden.png'), false, 'hidden dotfiles must be ignored');
      assert.equal(avJson.items.some(it => it.file === 'readme.txt'), false, 'non-images must be ignored');

      const imgRes = await httpRequest(handle.port, found.url);
      assert.equal(imgRes.status, 200);
      assert.equal(imgRes.headers['content-type'], 'image/png');
      assert.deepEqual(imgRes.body, tinyPng);

      // 6. Security: block dotfiles, path traversal, non-local Host, cross-site Sec-Fetch-Site
      assert.equal((await httpRequest(handle.port, '/.git/HEAD')).status, 403);
      assert.equal((await httpRequest(handle.port, '/api/external-avatar/..%2Fpackage.json')).status, 403);
      assert.equal((await httpRequest(handle.port, '/api/health', { hostHeader: 'evil.com' })).status, 403);
      assert.equal((await httpRequest(handle.port, '/api/health', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
      assert.equal(safeResolveUnder(REPO, '../etc/passwd'), null);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(tmpAvatarDir, { recursive: true, force: true });
  }
});

test('Desktop home UI: contains zero .bat/GitHub dependency and supports JIUYU invite codes for all roles', () => {
  const html = fs.readFileSync(path.join(REPO, 'packaging', 'electron', 'desktop-home.html'), 'utf8');
  assert.match(html, /JIUYU-DIR-/);
  assert.match(html, /JIUYU-\$\{kind\}-/);
  assert.match(html, /persist:player-a/);
  assert.match(html, /persist:player-b/);
  assert.doesNotMatch(html, /rainly0926\.github\.io/, 'desktop bundle must never depend on GitHub Pages');
});
