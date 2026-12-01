# 通用 Markdown 导出

## 导出当前已保存的笔记

在可信工作区中打开并保存一篇 Markdown 笔记，从 VS Code 编辑器标题栏或命令面板选择「将当前笔记导出为通用 Markdown」。实时预览、阅读模式和原生源码编辑器使用同一命令。默认将副本保存到原笔记旁的 `<笔记名>.export.md`；已存在的文件不会被覆盖。

- **库上下文**：在笔记所属工作区内，从笔记所在目录向上找最近的 `.obsidian`，用它的父目录作为库根；找不到时用所属工作区根。在库内解析双链、标题或块引用与嵌入，只导出当前已保存的笔记，不另行复制链接目标或附件。相对链接仍以原笔记目录为基准，换目录保存前给出提示。
- **内容与取消**：锁定发起时的文档，未保存时提示先保存，不自动保存。不写回源文或更改撤销记录。引擎先写临时副本，成功后独占创建最终文件；取消、跳过与失败不发布副本。取消为协作式，正在进行的库扫描可能要先结束。转换警告与失败诊断可从通知打开输出日志。
- **Remote SSH**：由远端 Vsidian 扩展宿主直接读取工作区和运行引擎，保存位置也必须在同一宿主；不把远端文件拉回本机转换，不另装附加组件、Node 或平台边车。PDF 的本机执行端不参与这条链路。

## 引擎和版本

`vendor/obsidian-export` 是指向 [Obsidian Export Desktop](https://github.com/ONEGAYI/obsidian-export-desktop) 的 Git 子模块。引擎版本以 Gitlink 为准；首版锁定 `v26.12.0`（`903847b`）。转换使用 `cli-ts` 的公开 `exportVault` API，不走 CLI 参数、标准输出协议、自更新或外部图表渲染。新增转换规则在上游引擎维护，不在 Vsidian 另写一份。

新检出在安装主项目依赖后执行：

```sh
git submodule update --init -- vendor/obsidian-export
npm run setup:markdown-export
npm run compile
```

`setup:markdown-export` 只安装子模块自己的锁定依赖，工作树已有根依赖 junction 时仍按原约定使用 `scripts/linkDeps.mjs`。主包只随附独立的 Node 18 宿主产物 `out/markdownExportEngine.cjs` 和对应许可证；第一次执行导出时加载。子模块源码、桌面项目和命令行脚本不进 VSIX。

升级时锁定一个可从上游取得的提交，重新装配子模块依赖，确认最小宿主运行、主 VSIX 文件与体积门禁，以及 Linux Remote SSH 中从命令到实际文件的转换。远端验收使用同一份主 VSIX，在隔离库打开一个含跨文件双链、标题和嵌入的已保存笔记；确认输出路径在远端、语法和内容符合预期、原文不变。
