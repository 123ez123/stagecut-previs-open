'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {_electron: electron} = require('playwright');

async function directorName(page, name) {
  await page.locator('#dlgBody form input').fill(name);
  await page.locator('#dlgBody form button').click();
  await page.locator('#dialog').waitFor({state: 'hidden'});
}

async function test() {
  const application = process.env.STAGECUT_TEST_APP;
  assert(application, '请给 STAGECUT_TEST_APP 指定安装版可执行文件。');
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'stagecut-desktop-'));
  const workspace = path.join(base, '中文 工作区');
  const errors = [];
  let desktop;
  let address;
  const launch = async () => {
    desktop = await electron.launch({executablePath: application,
      args: ['--user-data-dir='+path.join(base, 'profile')],
      env: {...process.env, STAGECUT_DATA_DIR: workspace, STAGECUT_SETTINGS_DIR: path.join(base, 'settings'),
        STAGECUT_PORT: address ? new URL(address).port : '0', STAGECUT_SOFTWARE_GPU: process.env.STAGECUT_SOFTWARE_GPU || (process.platform === 'win32' ? '1' : '0'),
        MINIMAX_API_KEY: ''}, timeout: 60000});
    const page = await desktop.firstWindow({timeout: 50000});
    page.on('pageerror', error => errors.push(error.message));
    return page;
  };
  try {
    let page = await launch();
    await page.locator('.createTile').click();
    address = new URL(page.url()).origin;
    assert.match(address, /^http:\/\/127\.0\.0\.1:/);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined', '渲染页不应有 Node 权限');
    await directorName(page, '桌面验收');
    await page.getByRole('button', {name:'＋ 新建作品',exact:true}).click();
    await directorName(page, '雨后试镜');
    await page.locator('#scriptInput').fill('林越走到窗边，回头看门。\n小禾停到桌前，抬头望向林越。');
    await page.locator('.scriptAdvanced summary').click();
    await page.locator('#manual').click();
    await page.waitForFunction(() => window.stagecut.project.shots.length === 2);
    await page.locator('#openPreparedShots').click();
    await page.locator('#stagePage').waitFor();
    const webgl = !await page.locator('#webglNotice').isVisible();
    const skipGraphics = !webgl && process.env.STAGECUT_TEST_WEBGL_OPTIONAL === '1';
    assert(webgl || skipGraphics, '安装版应能启用 WebGL');
    console.log('客户端已建两镜并保存，进入排镜');
    let metadata;
    if (skipGraphics) {
      console.log('Intel 云测试环境未提供 WebGL，本次验证项目编辑及读回。');
    } else {
      await page.locator('#play').click();
      await page.waitForFunction(() => Number(document.querySelector('#seek').value) >= 12);
      await page.locator('#play').click();
      await page.locator('#export').click();
      console.log('客户端已播放，正在导出');
      const previous = page.locator('#confirmPreviousExport');
      if (await previous.isVisible()) await previous.click();
      const exportError = page.getByRole('heading', {name:'导出结束', exact:true});
      await page.locator('#finalPlayback').or(exportError).first().waitFor({state:'visible', timeout:180000});
      assert(!await exportError.isVisible(), await page.locator('#dlgBody').innerText());
      const movie = page.locator('#finalPlayback');
      await page.waitForFunction(() => document.querySelector('#finalPlayback')?.readyState >= 1);
      const source = await movie.evaluate(video => video.currentSrc);
      assert(source.startsWith(address + '/movie/'));
      const destination = path.join(workspace, '交付');
      const folders = (await fs.readdir(destination, {withFileTypes:true})).filter(entry => entry.isDirectory() && !entry.name.startsWith('.'));
      assert.equal(folders.length, 1);
      const moviePath = path.join(destination, folders[0].name, '全片预览.mp4');
      const xml = await fs.readFile(path.join(destination, folders[0].name, '时间线.xml'), 'utf8');
      const resources = process.platform === 'darwin' ? path.resolve(application, '../../Resources') : path.join(path.dirname(application), 'resources');
      const ffprobe = path.join(resources, 'media', process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
      metadata = JSON.parse(execFileSync(ffprobe, ['-v','error','-select_streams','v:0','-show_entries',
        'stream=nb_frames,r_frame_rate','-of','json',moviePath],{encoding:'utf8'})).streams[0];
      assert.equal(metadata.r_frame_rate, '24/1');
      assert.match(xml, new RegExp('<duration>'+Number(metadata.nb_frames)+'</duration>'));
    }
    await desktop.close();
    desktop = undefined;

    // 二次打开仍读取本机作品，首页和新工程测试都用临时目录。
    page = await launch();
    await page.getByRole('link', {name:'桌面验收',exact:true}).click();
    await page.getByRole('link', {name:/雨后试镜/}).click();
    await page.waitForFunction(() => window.stagecut?.project?.shots?.length === 2);
    await page.locator('[data-page="script"]').click();
    assert.match(await page.locator('#scriptInput').inputValue(), /窗边/);
    assert.deepEqual(errors, []);
    const mediaCheck = metadata ? '、排镜播放、后台导出 ' + metadata.nb_frames + ' 帧 MP4 和 XML' : '';
    console.log('通过 · 安装版启动、创建中文工程、关闭重开及读回剧本' + mediaCheck);

  } finally {
    if (desktop) await desktop.close();
    await fs.rm(base, {recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}

test().catch(error => { console.error(error); process.exitCode=1; });
