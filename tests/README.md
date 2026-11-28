# 工作台回归检查

在仓库根目录运行。浏览器检查使用仓库内的「过闸」样片、临时服务端口、空项目目录和新浏览器配置。退出后会清理测试进程与临时文件，适合在修改界面、存档或打包前运行。

## 浏览器操作

开发环境需要 macOS 或 Linux、Python 3.10 及以上、Node.js 22 及以上、Chrome 或 Chromium。浏览器检查使用仓库里的已打包前端，修改前端源码后请先按主 README 重新构建。

```sh
node tests/browser_smoke.cjs
```

如果浏览器或 Python 安装在自定义位置，可设置 `CHROME_BIN` 或 `PYTHON_BIN`，其值为本机相应可执行文件的位置。

脚本验证建项目、手动建集、切换主题、毫米焦距、删除和撤销，以及整集对白换轨后保存重开。任一断言失败会报告错误并返回非零退出码。运行过程使用本地样片，可离线完成。

## 存储与声音数据

```sh
python3 tests/test_project_store.py
python3 -m unittest discover -s tests -p test_rider_binding.py
python3 -m unittest discover -s 程序/tests -p 'test_*.py'
```

## 分镜卡与对白回归

浏览器检查还会在非零播放帧切换两种序列视图，在指定接缝插镜并撤销，核对其余镜头顺序和对白轨折叠状态。点击波形后会检查对白属性独占右栏，再修改轨道并保存重开。

## 音画联动与机位关键帧

`node tests/audio_ripple.mjs` 用十镜时间线检查跨镜对白的偏移。代入插入、删除、裁剪和固定音轨后，比较实际入点和原始帧差。`node tests/camera_key_restore.mjs` 检查相机跟随与锁定注视叠加时，只复位尾帧能否恢复原取景。浏览器回归还会在双画面模式下实际点首尾帧和原机位对照，验证循环与编辑互相独立。

信号灯回归用同一场景的两镜验证亮灯时刻，随后切去另一场再回来，核对前镜改变后哪些画面缓存需要重算。运行上面的 Python 用例即可覆盖。

## 拆剧本全流程

运行 `node tests/browser_smoke.cjs --outline-flow`。真实浏览器从项目库建作品、粘贴剧本、查看节拍与导演卡，验证断线、重试，以及关掉全部窗口后结果仍写入作品，服务重启后可用全新浏览器重开。模型回复由本地测试接口提供。设置 `STAGECUT_QA_ARTIFACTS` 可指定截图和验收记录目录。

交付前用 `python3 tests/verify_running_workbench.py 18836` 核对用户打开的实际端口。程序会比较页面、已构建脚本、样式和后台拆镜能力，若运行的是旧服务会返回错误。

遇到「已通过几镜，排镜页却是空的」时，加上 `--project 项目ID --episode 作品ID --expected-count 已通过镜数`。ID 可从当前作品的网址复制。检查会读取这份作品能播放的实际镜头、帧数和待排镜号。最后打开同一作品的「排镜头」，点首镜和另一镜，按播放，再刷新检查一次。

## 排演任务与进度条

运行 `node tests/browser_smoke.cjs --rehearsal-flow`。真实 Chrome 从空项目输入两场戏，使用本地模拟模型让第二场提前完成。在三个屏宽下检查状态文字与进度条的位置，断线后重新连接，刷新并关闭所有窗口，再打开作品检查镜序和播放。测试还覆盖模型请求失败，以及通过工作台导出 144 帧的 MP4 和剪辑 XML。导出需要 FFmpeg。设置 `STAGECUT_QA_ARTIFACTS` 可保留界面截图与验收记录。

运行 `node tests/browser_smoke.cjs --partial-preview-flow` 检查一组排演中断时，用户仍能进入排镜页查看和播放另一组已完成的镜头。

## 界面状态与动效

运行 `node tests/browser_smoke.cjs --interface-state-flow`。用 Chrome 点项目库重试、切换制作阶段和时间线视图，在 144 镜工程中实际滚动滑杆，检查原有标尺与音轨节点、播放位置和数值。记录浏览器帧间隔、主线程长任务，并验证减少动态效果。用 `STAGECUT_QA_ARTIFACTS` 可保留三个尺寸下的截图。帧间隔受设备、浏览器图形后端和其他进程影响。
