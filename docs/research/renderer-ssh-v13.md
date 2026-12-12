# 复验 Remote SSH 中的受控执行

[#803](https://github.com/ONEGAYI/vsidian/issues/803) · 2026-12-12 · [实现规格](../specs/addon-rendering-services.md#43-执行服务与验证边界)

同一份笔记的图形在断开 SSH 后还能否使用？测试在程序已写入临时产物、但尚未退出时切断 TCP 连接。修复前，断开 9.5 秒后远端仍有这次运行目录。修复后，同一时刻目录已回收；恢复连接后旧请求返回 `expired`，新挂载从改过的输入重绘。

## 测试条件与观测

Windows 上的 VS Code 1.82.3 在独立桌面运行。Remote - SSH 0.106.1 经一次性 OpenSSH 9.6p1 回环连接 WSL 2 Ubuntu 24.04 x64。扩展测试入口在 Windows 侧核对 `vscode-remote` 工作区；Vsidian 和[公开 API 消费夹具](../../test/integration/remoteExecution/editor.mjs)的宿主部分在 Linux VS Code Server 运行。权限记录由[仅打进测试副本的装配层](../../test/integration/remoteExecution/prepareHost.mjs)准备，读写实际测试配置和授权存储，不点击系统确认框。

| 动作 | 实测结果 |
| --- | --- |
| 只有 Windows 侧身份的单篇许可 | 注入记录的来源、程序指纹和使用方与远端完全相同，仅执行机身份不同。远端有效记录为 0，查询和调用都返回 `permission-required`，Live 显示橙色。 |
| 写入远端单篇许可 | 从临时 PATH 识别 `$HOME/tools/bin/probe`。Linux [ELF](../../test/integration/remoteExecution/probe.c) 读取 `A.md` 旁的 `remote.csv` 副本。输出 `/work:/work:fresh` 的两段路径分别来自程序的工作目录与 TMPDIR。Live 和阅读均画出蓝色标记。 |
| 在阅读模式执行中撤权 | 远端 `$HOME/tmp/vsidian-run-*/work/output.txt` 已含 `hold-revoke`。撤权后该目录消失，阅读恢复橙色；未交付旧产物。 |
| 切到另一个标签 9 秒，再停用组件 | 运行目录仍是原来的目录。停用后目录消失，Live 绘制 `v13` 源码标签，重新启用后重绘蓝色。 |
| 在阅读模式执行中切断链路 | 已观察到 `hold-disconnect` 后把输入改回 `fresh`，切断唯一一条 SSH 连接。由独立的 WSL 测试进程在恢复转发前清点运行目录，结果从修复前的 1 变为 0。重连后新来源编号的产物为 `fresh`，无 `hold-*` 产物交付。 |
| 外置夹具 | 独立 suite 加载扩展目录、笔记库和 Linux 工具包。通过 `bin/x86_64-linux/probe` 软链接识别程序，授权目标是 `probe-elf`，Live 绘制成功。 |

颜色取自 `view.state.paint.renderers.containers` 的真实绘制样本：橙色 `rgb(223, 70, 9)`，蓝色 `rgb(22, 76, 185)`。运行程序在写入 `hold-*` 后原本会等待 24 秒，长于失联观测窗口。实际测试的是本机两端的 Remote SSH，不含异机部署、系统确认框、TeX 生产组件或远程目录导出。

## 重建一次性环境

在已链接依赖、已初始化锁定子模块的 Windows 独立工作树运行。需自带 Windows OpenSSH 客户端、`tar.exe` 和 WSL 发行版 `Ubuntu`；WSL 普通用户可用 GCC、Python 3.12、`ssh-keygen`、`dpkg-deb`、`tar`、支持无特权嵌套名字空间的 `bwrap`，并满足 V12 Linux 隔离要求。**不需要系统 sshd，也不要启用它**。

1. 在 `out/test/v13/` 放入与客户端对应的 [Linux x64 Server 归档](https://update.code.visualstudio.com/commit:fdb98833154679dbaa7af67a5a29fe19e55c2b73/server-linux-x64/stable)，文件名 `server.tar.gz`。客户端提交固定为 `fdb98833154679dbaa7af67a5a29fe19e55c2b73`。
2. 准备同发行版、已核验的 `openssh-server` amd64 包，存为 `out/test/v13/server.deb`。可在 WSL 的独立空目录执行 `apt download openssh-server`，使用当前可信包索引下载而不安装。若镜像已淘汰本地索引对应的版本，改从同一 Ubuntu 镜像取得 `dists/noble-updates/InRelease` 和 `main/binary-amd64/Packages.xz`，用 `gpgv --keyring /usr/share/keyrings/ubuntu-archive-keyring.gpg InRelease` 验签，再按已签名清单校验索引、按索引中的 Filename 和 SHA256 取得并校验该包。本轮版本为 `1:9.6p1-3ubuntu13.20`。
3. 首次运行从 Marketplace 取得 [Remote - SSH 0.106.1](https://marketplace.visualstudio.com/_apis/public/gallery/publishers/ms-vscode-remote/vsextensions/remote-ssh/0.106.1/vspackage)，也可预置解压外层 gzip 后的 `remote-ssh-0.106.1.vsix`。下列命令从仓库根执行，先把环境变量设为本机已有的 1.82.3 测试宿主路径：

```powershell
$env:VSIDIAN_TEST_VSCODE_PATH = (Resolve-Path .vscode-test/vscode-win32-x64-archive-1.82.3/Code.exe).Path
node esbuild.mjs
node test/integration/remoteExecution/run.mjs > out/test/v13/ssh.log 2>&1
"EXIT=$LASTEXITCODE" | Add-Content out/test/v13/ssh.log
```

[启动器](../../test/integration/remoteExecution/run.mjs)只走 `testHost.mjs` 的 `desktop` 模式。加 `--ssh-only` 只检查链路与隔离目录，不启动 VS Code，也不算完成扩展验证。完整运行查看 `run-*/result.json`、`offline.json` 和退出码；每轮使用独立目录。VS Code 检测断开、自动重连可能比测试网络中断本身多用约一分钟。

## 用别的组件、程序与输入复验

将下面的清单保存为 `out/test/v13/case.json`。路径相对于清单，输入只用受信的测试夹具，不给用户库或安装目录。扩展为 VSIX 解包后的 `extension/`，工具为 Linux 侧打包的 `tar.gz`，其中 `bin` 指定的子目录会加入临时 PATH。归档内相对软链接可保留不同的入口名；不能链接到归档外。

```json
{
  "suite": "suite.cjs",
  "extension": "unpacked/extension",
  "vault": "vault",
  "tools": "tools.tar.gz",
  "bin": "bin/x86_64-linux"
}
```

```powershell
node test/integration/remoteExecution/run.mjs --case out/test/v13/case.json > out/test/v13/case.log 2>&1
"EXIT=$LASTEXITCODE" | Add-Content out/test/v13/case.log
```

如果组件在激活时即检查工具，在清单中加 `"configureTools": ["probe"]`（改为实际工具名）。测试宿主会在激活前保存本次工具包内的路径，不授予执行权。以 `img` 隔离 SVG 的组件用 `view.state.paint.renderers.containers` 中的 `imageWidth`（解码后的固有宽度）和 `width`（布局宽度）共同断言，避免把错误文字当成图。

以[内置 suite](../../test/integration/remoteExecution/suite.cjs)为例，本地 `exports.run` 等待远端 `v13.probe` 命令就绪。每个工具给出与组件 `setup.tools.register` 一致的名称和固定配置：

```js
const spec = { addonId: 'vsidian-test-fixture.source-probe', note: 'A.md', tool: 'probe', profile: { args: [] } }
const call = (action, arg) => vscode.commands.executeCommand('v13.probe', action, arg)
const host = await call('setup', spec)  // 保存并复核入口，不产生远端执行授权
await call('grant', spec)             // 仅当前远端、组件、程序和这篇测试笔记
// 用 vscode.openWith 打开远端工作区内的测试笔记，核对实际产物与绘制。
await call('revoke', spec)
```

- `host.root`、`host.temp`、`host.tool`、`host.detected` 分别给出 Linux 工作区、临时根、指定入口和 PATH 识别结果。用 `call('inspect')` 查运行目录；`calls` 只属于自带的来源探针。可经 `onegayi.vsidian._test.permissions`、`addonSetEnabled`、`requestViewState` 复用本体已有测试命令，后两者沿用同一命令前缀。打开笔记用工作区的远端 URI；远端绘制探针用 `vscode.Uri.file(host.root + '/A.md').toString()`。
- 在 `process.env.V13_DIR` 创建空的 `cut` 文件可触发一次 9.5 秒的断连，等待同目录 `offline.json` 并核对 `count` 和 `runs`。断言成功后写入 `result.json`，不要记录密钥或连接令牌。自定义套件也需在 130 秒内完成。

## 回收与异常中断

[WSL 启动器](../../test/integration/remoteExecution/loopback.py)只监听随机的 `127.0.0.1` 端口，只接受本轮公钥，只允许向回环地址做本地转发。隔离挂载把临时根中的 `home` 映射到会话里的用户家目录；日志中的 `/home/<用户>` 是测试命名空间内路径，**不要据此处理用户真实家目录**。只在测试根解包 sshd 和 Server。Windows 侧独立配置固定本次主机公钥，独立 profile 收纳私钥、临时启动脚本和原始日志。

- 正常或失败退出都要核对 `WSL EXIT=0`、`remaining: []`、`removed: true` 和 `profile removed`。测试端停止回环转发、结束私有 PID 命名空间、检查 sshd 端口关闭并移除临时根。父进程异常退出触发 stdin 关闭，另有 240 秒兜底。
- 非正常强退后，以本轮日志里的精确 `/tmp/vsidian-v13-…` 与 `run-…` 为准。先核对所有者、创建时间、进程归属及监听端口，确认测试进程已退出，再清理本次临时根和该轮的 `portable-s1-…`。不得按通用进程名结束服务，也不能按目录前缀批量删除。真实笔记中的运行残留按[受控执行规格](../specs/addon-rendering-services.md#43-执行服务与验证边界)处置。
