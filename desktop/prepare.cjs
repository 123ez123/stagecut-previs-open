'use strict';
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');

const repo = path.resolve(__dirname, '..');
const payload = path.join(__dirname, '.payload');
const pythonVersion = '3.12.13';
const windows = process.platform === 'win32';
const build = process.platform + '-' + process.arch;
const pins = {
  'darwin-arm64': {
    ffmpeg: '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa',
    ffprobe: 'd986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be',
  },
  'darwin-x64': {
    ffmpeg: '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106',
    ffprobe: 'd4da574d6e2e197bd259b47d69cf262df9e312af24ad960444f6d806d3d4c186',
  },
  'win32-x64': {
    ffmpeg: '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
    ffprobe: 'f309e6223ad89d2fe54bccd420a7709b66fd27540674e92309578ed491a43c8d',
  },
};
const source = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/';

async function download(name) {
  const result = await fetch(source + name, {signal: AbortSignal.timeout(120000)});
  if (!result.ok) throw new Error('下载 ' + name + ' 失败，HTTP ' + result.status);
  return Buffer.from(await result.arrayBuffer());
}

async function copyProgram() {
  const tracked = execFileSync('git', ['ls-files', '-z', '--', '程序'], {cwd: repo, encoding: 'utf8'});
  const files = tracked.split('\0').filter(file => file && !file.startsWith('程序/tests/'));
  for (const file of files) {
    const target = path.join(payload, file);
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.copyFile(path.join(repo, file), target);
  }
}

async function copyPython() {
  const uv = process.env.STAGECUT_UV || 'uv';
  execFileSync(uv, ['python', 'install', pythonVersion, '--no-bin'], {stdio: 'inherit'});
  const binary = execFileSync(uv, ['python', 'find', '--managed-python', pythonVersion], {encoding: 'utf8'}).trim();
  const root = windows ? path.dirname(binary) : path.dirname(path.dirname(binary));
  await fs.cp(root, path.join(payload, 'python'), {recursive: true, verbatimSymlinks: true});
}

async function copyMedia() {
  const directory = path.join(payload, 'media');
  await fs.mkdir(directory, {recursive: true});
  await Promise.all(Object.entries(pins[build]).map(async ([name, digest]) => {
    const archive = await download(name + '-' + build + '.gz');
    if (createHash('sha256').update(archive).digest('hex') !== digest) throw new Error(name + ' 校验失败。');
    const target = path.join(directory, name + (windows ? '.exe' : ''));
    await fs.writeFile(target, gunzipSync(archive), {mode: 0o755});
    execFileSync(target, ['-version'], {stdio: 'ignore'});
  }));
  for (const extension of ['LICENSE', 'README']) {
    await fs.writeFile(path.join(directory, 'FFmpeg.' + extension), await download(build + '.' + extension));
  }
  // 保留发布来源与许可证。运行时通过子进程调用 FFmpeg。
  await fs.writeFile(path.join(directory, 'FFmpeg.SOURCE.txt'),
    'https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1\nhttps://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz\n');
}

async function main() {
  if (!pins[build]) throw new Error('客户端打包需在对应的 Apple Silicon、Intel Mac 或 Windows x64 上运行。');
  await fs.mkdir(payload, {recursive: true});
  await Promise.all([copyProgram(), copyPython(), copyMedia()]);
  console.log('安装包运行依赖已准备 · ' + build);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
