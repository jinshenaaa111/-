'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const asar = require('@electron/asar');
const rcedit = require('rcedit');

async function main() {
  const root = path.resolve(__dirname, '..');
  // 1. 先编译最新 TypeScript 源码
  childProcess.execFileSync(process.execPath, [path.join(__dirname, 'build-ts.js')], { stdio: 'inherit' });

  const channelRoot = path.join(root, 'jinnangdai');
  const pkgInfo = JSON.parse(fs.readFileSync(path.join(channelRoot, 'package.json'), 'utf8'));
  const appName = '锦囊妙计';
  const version = pkgInfo.version;
  const outRoot = path.join(root, 'dist-share');
  const folderName = `${appName}-纯净分享版-${version}-win-x64`;
  const targetDir = path.join(outRoot, folderName);
  const zipPath = path.join(outRoot, `${folderName}.zip`);

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.rmSync(zipPath, { force: true });
  fs.mkdirSync(outRoot, { recursive: true });

  // 2. 准备纯净暂存目录（仅包含源码编译产物和内置脚本，绝不含任何 AppData/Cookie/账号/登录态）
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'jnd-clean-stage-'));
  try {
    fs.cpSync(path.join(root, 'core'), path.join(stage, 'core'), { recursive: true });
    for (const item of ['main.js', 'preload.js', 'channel.js', 'build']) {
      fs.cpSync(path.join(channelRoot, item), path.join(stage, 'jinnangdai', item), { recursive: true });
    }
    const payloadDest = path.join(stage, 'jinnangdai', 'payload');
    fs.mkdirSync(payloadDest, { recursive: true });
    const requiredFiles = new Set([
      ...require(path.join(root, 'core', 'components.js')).COMPONENTS.map(comp => comp.file),
      'jinnangdai.runtime.js',
      'daxiaochao.user.js',
    ]);
    for (const fileName of requiredFiles) {
      const srcFile = path.join(channelRoot, 'payload', fileName);
      if (!fs.existsSync(srcFile) || fs.statSync(srcFile).size === 0) {
        throw new Error(`缺少必需的内置种子文件: ${srcFile}`);
      }
      fs.cpSync(srcFile, path.join(payloadDest, fileName));
    }

    const stagedPkg = {
      name: 'jinnangdai-portable',
      version,
      productName: appName,
      description: pkgInfo.description,
      author: 'Jinnangdai',
      main: 'jinnangdai/main.js',
    };
    fs.writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(stagedPkg, null, 2)}\n`, 'utf8');

    // 3. 组装 Electron 便携版并打包 app.asar
    const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
    fs.cpSync(electronDist, targetDir, { recursive: true });
    const exePath = path.join(targetDir, `${appName}.exe`);
    fs.renameSync(path.join(targetDir, 'electron.exe'), exePath);
    fs.rmSync(path.join(targetDir, 'resources', 'default_app.asar'), { force: true });
    await asar.createPackage(stage, path.join(targetDir, 'resources', 'app.asar'));

    // 4. 写入图标和 EXE 元数据
    const iconPath = path.join(channelRoot, 'build', 'icon.ico');
    await rcedit(exePath, {
      icon: iconPath,
      'file-version': `${version}.0`,
      'product-version': `${version}.0`,
      'version-string': {
        CompanyName: '锦囊袋',
        ProductName: appName,
        FileDescription: appName,
        InternalName: 'jinnangdai-portable',
        OriginalFilename: `${appName}.exe`,
      },
    });
    fs.cpSync(iconPath, path.join(targetDir, 'icon.ico'));

    // 5. 同时单独导出一份纯净插件脚本，方便已安装官方客户端的朋友直接导入
    const ltsSrcPath = path.join(channelRoot, 'payload', 'landlord-true-score.user.js');
    const ltsVerMatch = fs.readFileSync(ltsSrcPath, 'utf8').match(/^\/\/\s*@version\s+(\S+)\s*$/m);
    const ltsVer = ltsVerMatch ? ltsVerMatch[1] : 'latest';
    const standaloneScript = path.join(outRoot, `landlord-true-score-v${ltsVer}.user.js`);
    fs.cpSync(ltsSrcPath, standaloneScript);

    // 6. 压缩成 zip
    const quote = v => `'${v.replace(/'/g, "''")}'`;
    const psCmd = `Compress-Archive -LiteralPath ${quote(targetDir)} -DestinationPath ${quote(zipPath)} -CompressionLevel Optimal`;
    const r = childProcess.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`Compress-Archive failed with ${r.status}`);

    const stat = fs.statSync(zipPath);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
    console.log('PACK_DONE:', JSON.stringify({
      zipPath,
      targetDir,
      standaloneScript,
      zipMB: (stat.size / 1024 / 1024).toFixed(2),
      sha256: sha.slice(0, 16),
    }, null, 2));
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
