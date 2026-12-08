const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const MAIN_APP = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'main-app.ts'), 'utf8');
const LANDING_PACK = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'landing-pack.ts'), 'utf8');

test('游戏内静态资源默认直连 Chromium 网络栈，仅显式 JND_SHARED_CACHE=1 时启用跨容器代理', () => {
  assert.match(MAIN_APP, /const SHARED_CACHE = process\.env\.JND_SHARED_CACHE === '1' && process\.env\.JND_NO_SHARED_CACHE !== '1';/);
  assert.match(MAIN_APP, /const ASSET_SCHEME_ENABLED = SHARED_CACHE \|\| process\.env\.JND_NO_LANDING_PACK !== '1';/);
  assert.match(MAIN_APP, /const localLandingAsset = !localDocumentScript && ASSET_TYPES\.has\(String\(details\.resourceType\)\) && hasLandingAsset\(details\.url\);/);
  assert.match(MAIN_APP, /const sharedAsset = SHARED_CACHE && Boolean\(url && ASSET_TYPES\.has\(String\(details\.resourceType\)\) && isSharedAsset\(url\)\);/);
});

test('landing-pack 暴露 hasAsset 以便仅对登录页本地清单文件走 jnd-asset://', () => {
  assert.match(LANDING_PACK, /function hasAsset\(url: string\)/);
  assert.match(LANDING_PACK, /return \{ isDoc, isDocumentScript, hasAsset, serveDoc, serveAsset, noteBackground, refresh, has: \(\) => Boolean\(pack\) \};/);
});

test('serveSharedAsset 具备超时重试，并在上游带 content-encoding 时剔除压缩态 content-length', () => {
  assert.match(MAIN_APP, /const SHARED_ASSET_TIMEOUT_MS = 15000;/);
  assert.match(MAIN_APP, /async function fetchSharedUpstream\(original: string, headers: Headers\)/);
  assert.match(MAIN_APP, /new AbortController\(\)/);
  assert.match(MAIN_APP, /const decoded = Boolean\(upstream\.headers\.get\('content-encoding'\)\);/);
  assert.match(MAIN_APP, /if \(decoded && key === 'content-length'\) continue;/);
});

test('app://delcache 同步清理默认 session 缓存', () => {
  assert.match(MAIN_APP, /electron_\.session\.defaultSession\.clearCache\(\)/);
});

test('GPU 启动参数默认保持 Chromium 原生配置（仅显式 JND_GPU_TUNE=1 时开启），并在窗口启动后记录 gpu-status', () => {
  assert.match(MAIN_APP, /if \(process\.env\.JND_GPU_TUNE === '1'\)/);
  assert.doesNotMatch(MAIN_APP, /enable-zero-copy/);
  assert.match(MAIN_APP, /log\('gpu-status'/);
});

test('Windows 游戏视图默认关闭圆角裁剪并禁用 backgroundThrottling 以防 DWM 合成掉帧', () => {
  assert.match(MAIN_APP, /backgroundThrottling:\s*false/);
  assert.match(MAIN_APP, /process\.platform !== 'win32' \|\| process\.env\.JND_VIEW_RADIUS === '1'/);
});
