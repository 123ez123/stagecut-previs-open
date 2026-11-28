# StageCut 桌面端构建

在目标系统上安装 Node.js 24 与 uv，然后从仓库执行：

```sh
npm ci --prefix desktop
npm run --prefix desktop prepare:runtime
npm run --prefix desktop package -- --mac --arm64
```

Intel Mac 使用 `--mac --x64`，Windows x64 使用 `--win --x64`。Windows 安装程序、Mac DMG 位于 `desktop/dist`。构建前修改前端源文件的话，先运行 `npm ci --prefix 程序` 和 `npm run --prefix 程序 build`。

GitHub Actions 分别在原生三种运行环境打包。Windows 先执行静默安装，再启动安装后的程序跑完整回归。每种环境都测试中文项目路径、保存重开、预览播放和 MP4/XML 导出。测试用独立本机目录，人工逐行建镜和静音工程可以在没有 AI 密钥的情况下复测。

桌面运行时默认把服务绑定在 `127.0.0.1:18748`，项目工作区位于 Electron 的用户数据目录。需要指定数据位置时外部设置 `STAGECUT_DATA_DIR`，并先关闭使用该目录的另一工作台。开发时双击原来的 `启动工作台.command` 仍可使用网页版。打包依赖来自 Python Standalone Builds 和 FFmpeg 静态发行，后者的许可证和来源随安装包提供。桌面包使用试用签名，公开发布前需要配置正式签名与 macOS 公证。
