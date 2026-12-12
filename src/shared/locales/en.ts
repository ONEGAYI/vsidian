// 英文语言包（#93 i18n 基础设施）——字典单一事实源的【类型基准】：
// `MessageKey = keyof typeof en`，zh-cn.ts 以 `Record<MessageKey, string>`
// 约束（缺键/多键即 tsc 编译失败，编译期 parity）。
//
// 翻译约定（规格「翻译流程与术语」）：术语以 docs/specs/i18n.md 附录术语表
// 为唯一术语源；按钮与动作用祈使动词，标题与标签名词短语，描述为完整句、
// 句尾句号，sentence case。#93 入基础设施词条；#94 补编辑器 webview 呈现面
// （common/format/sidebar/find/conflict/outline/outlineMenu/table/codeblock/
// decor）；#95 补设置页框架、快捷键分页、设置项定义（setting.*）与宿主消息
// （host.*）词条（键前缀分组见规格「字典架构」表）。
export const en = {
  'appearance.themes': 'Themes',
  'setting.theme.title': 'Theme selection',
  // #535 T08：内核 Codex 退役后值域不再含内置 Codex（组件版经附加组件提供）
  'setting.theme.description': 'Choose a theme for the editor and diagrams, including the built-in Default and add-on themes (installing a new theme does not switch automatically).',
  'setting.theme.defaultOption': 'Default',
  'appearance.theme.sourceBuiltin': 'Built-in',
  'appearance.theme.unavailable': 'Unavailable',
  'appearance.theme.fallbackNotice': 'The selected add-on theme is temporarily unavailable, so the Default theme is in use. Your selection is kept and will resume once the add-on is available again.',
  'appearance.codeblockRendering': 'Code block rendering',
  'setting.pastePreserveFormatting.title': 'Preserve formatting when pasting',
  'setting.pastePreserveFormatting.description': 'Automatically convert supported rich text formatting to Markdown when pasting.',
  'setting.pasteEmphasisBoundary.title': 'Emphasis boundaries on paste',
  'setting.pasteEmphasisBoundary.description': 'When bold or similar formatting touches text or punctuation and cannot render properly, preserve it with HTML character entities or add a space outside the symbols as needed.',
  'setting.pasteEmphasisBoundary.entity': 'Use character entities (no extra spaces)',
  'setting.pasteEmphasisBoundary.space': 'Add spaces only when needed',
  'setting.pasteAskBefore.title': 'Ask before pasting',
  'setting.pasteSplitUndo.title': 'Undo rich text paste in steps',
  'setting.pasteSplitUndo.description': 'Undo pasted formatting first, then the text. When disabled, undo the entire paste at once.',
  'setting.pasteAskBefore.description': 'Ask whether to keep formatting when pasting rich text (checking "Do not show this message again" in the prompt turns this off; re-enable here anytime).',
  'paste.dialog.question': 'Keep the formatting in the pasted content?',
  'paste.dialog.keep': 'Keep formatting',
  'paste.dialog.plain': 'Paste text only',
  'paste.dialog.cancel': 'Cancel',
  'paste.dialog.remember': 'Do not show this message again',
  'toast.pasteFormattingKept': 'Formatting in the pasted content has been preserved.',
  'toast.pasteFormattingUndone': 'Pasted formatting has been undone. Undo again to remove the pasted text.',
  'toast.pasteFormattingFailed': 'Formatting could not be preserved. Pasted as plain text.',
  'toast.pasteNoText': 'Cannot paste: no usable text could be extracted.',
  'toast.pastePreferencesFailed': 'Paste preferences could not be saved. The choice applies only to this paste.',
  'toast.linkSelectionParagraphBreak': 'Links cannot span paragraphs. Select text within one paragraph.',
  'toast.wikilinkSelectionLineBreak': 'Wikilinks cannot span lines. Select text on one line.',
  'toast.inlineMathSelectionParagraphBreak': 'Inline math cannot span paragraphs. Use a math block instead.',
  'command.clipboard.paste.title': 'Paste',
  'command.clipboard.pastePlain.title': 'Paste as plain text',
  'contextMenu.pastePlain': 'Paste as plain text',
  'toast.pasteImageOnly': 'An image cannot be pasted as plain text. Use {paste} to paste the image.',
  'toast.pasteTextOnly': 'Text pasted without the image. Use {paste} to paste the image.',
  'styleRef.category.toast': 'Toast notifications',
  'styleRef.category.wikilinkSuggest': 'Wikilink suggestions',
  'styleRef.category.minimap': 'Minimap',
  'styleRef.category.headingFold': 'Heading folding',
  'styleRef.category.gitGutter': 'Git change indicators',
  // ---- wikilinkSuggest.（双链文件联想候选，#376 T01）----
  'wikilinkSuggest.list.ariaLabel': 'Wikilink suggestions',
  'wikilinkSuggest.status.loading': 'Searching files…',
  'wikilinkSuggest.status.empty': 'No matching files',
  'wikilinkSuggest.status.noWorkspace': 'No folder open — you can still type the link manually',
  'wikilinkSuggest.status.notReady': 'Index is preparing — you can still type the link manually',
  'wikilinkSuggest.status.updating': 'Index is updating — showing partial results',
  'wikilinkSuggest.status.more': '{count} more — press ↓ to load more',
  // 验收反馈（2026-10-06）：浮层底部键提示条——按阶段裁剪显示当前可用进阶键
  'wikilinkSuggest.hint.heading': 'Type # to link to a heading',
  'wikilinkSuggest.hint.block': 'Type ^ to link to a text block',
  'wikilinkSuggest.hint.alias': 'Type | to set display text',
  // #379 T04：标题阶段状态与候选（明确 Markdown 目标的真实候选；
  // 失败分真实状态，不伪装空结果）
  'wikilinkSuggest.status.headingLoading': 'Loading headings…',
  'wikilinkSuggest.status.headingEmpty': 'No matching headings',
  'wikilinkSuggest.status.headingNotFound': 'Target document not found — you can still type the heading manually',
  'wikilinkSuggest.status.headingNotMd': 'Target is not a Markdown file — no heading candidates',
  'wikilinkSuggest.status.headingReadError': 'Could not read target document — you can still type the heading manually',
  'wikilinkSuggest.heading.meta': 'H{level} · line {line}',
  'wikilinkSuggest.toast.duplicateHeading': 'Duplicate headings exist; navigation goes to the first match',
  // #380 T05: block-stage states and candidates (blocks without an ID listed
  // as usual; accepting goes through host-side ^id insertion)
  'wikilinkSuggest.status.blockLoading': 'Loading blocks…',
  'wikilinkSuggest.status.blockEmpty': 'No matching blocks',
  'wikilinkSuggest.status.blockNotFound': 'Target document not found — you can still type the block reference manually',
  'wikilinkSuggest.status.blockNotMd': 'Target is not a Markdown file — no block candidates',
  'wikilinkSuggest.status.blockReadError': 'Could not read target document — you can still type the block reference manually',
  'wikilinkSuggest.status.targetAmbiguous': 'Multiple files share this name — add a path to specify',
  'wikilinkSuggest.status.targetPending': 'Index is updating — matching files cannot be confirmed yet',
  'wikilinkSuggest.status.blockAccepting': 'Adding block ID…',
  'wikilinkSuggest.block.meta': 'Start line {line}, total {count}',
  'wikilinkSuggest.toast.blockAcceptFailed': 'Could not add block ID — your input was kept',
  // #380 T05: host-side withdraw coordination notices (best-effort removal of
  // the auto-added marker when the origin link is undone)
  'host.wikilinkBlockIdKept': 'Auto-added block ID ^{id} in the target note was kept: {reason}',
  'host.wikilinkBlockIdKeptReason.versionChanged': 'target document changed',
  'host.wikilinkBlockIdKeptReason.markerChanged': 'block ID changed',
  'host.wikilinkBlockIdKeptReason.newUse': 'referenced by another link',
  'host.wikilinkBlockIdKeptReason.applyFailed': 'write failed',
  'host.wikilinkBlockIdKeptReason.notFound': 'target note unreadable',
  'host.wikilinkBlockIdRebuildFailed': 'Could not re-add block ID ^{id} — the link may be broken',
  'styleRef.category.richPaste': 'Paste prompt',
  // ---- settings.（设置页框架：标题、搜索、分类、保存状态、空状态）----
  /** 设置页面板标题（宿主 createWebviewPanel 标题与页面 h1 同源） */
  'settings.pageTitle': 'Vsidian Settings',
  'settings.searchPlaceholder': 'Search settings…',
  'settings.searchAriaLabel': 'Search all settings',
  'settings.navLabel': 'Options',
  'settings.navAriaLabel': 'Setting categories',
  'settings.saving': 'Saving…',
  'settings.saveDone': 'Settings saved',
  'settings.saveFailed': 'Could not save the setting; restored the previous value. Please try again.',
  /** 默认分类（侧栏入口、搜索分组与空 section 兜底共用） */
  'settings.editorCategory': 'Editor',
  'settings.searchResults': 'Search results',
  'settings.searchCount': 'Settings found: {count}',
  'settings.searchEmpty': 'No matching settings found. Try other keywords.',
  'settings.editorSubtitle': 'Adjust editing, input, and code block settings. Changes save automatically.',
  'settings.empty': 'Nothing to configure yet.',
  /** Display page and its three settings groups */
  'settings.displaySection': 'Display',
  'settings.displaySectionDescription': 'Adjust the layout, the minimap, and how notes look in Live Preview and Reading mode. Changes save automatically.',
  'settings.groupLayoutAndMinimap': 'Layout & minimap',
  'settings.groupLivePreview': 'Live Preview',
  'settings.groupReadingMode': 'Reading mode',
  /** 设置页「常规」分组标题（#96 general.* 设置项的归属分组） */
  'settings.generalSection': 'General',
  /** 设置页「常规」分组副文案（对齐「编辑器」分组的说明句式） */
  'settings.generalSectionDescription':
    'Adjust basic Vsidian behavior. Changes save automatically.',
  /** Editor-page section: editor.symbol* input behaviors */
  'settings.groupSymbols': 'Symbols',
  /** Editor-page section: editing capabilities (multi-cursor, #237) */
  'settings.groupEditing': 'Editing',
  /** Editor-page section: codeblock.* presentation */
  'settings.groupCodeblock': 'Code blocks',
  /** Files-and-links page section (moved from editor page in #332): image.* paste settings */
  'settings.groupImage': 'Images',
  /** Files-and-links page section (#556): link.* internal link generation settings */
  'settings.groupLink': 'Internal links',
  /** Files-and-links page section (#298 created, moved with the page in #332):
   *  hover.* preview family and embed.* family */
  'settings.groupRefview': 'Previews & embeds',
  /** Standard groups on the Export settings page */
  'settings.groupMarkdownExport': 'Standard Markdown export',
  'settings.groupPdfExport': 'PDF export',
  // ---- T01（#621）PDF 导出：模态、参数与失败分态 ----
  /** Export modal panel title */
  'pdfExport.modalTitle': 'Export PDF',
  /** Modal input block label: the fixed document of this export */
  'pdfExport.docLabel': 'Document',
  /** Modal parameter labels */
  'pdfExport.paper.label': 'Paper size',
  'pdfExport.orientation.label': 'Orientation',
  'pdfExport.margin.label': 'Margins (mm)',
  'pdfExport.scale.label': 'Scale',
  /** Paper size option labels */
  'pdfExport.paper.a3': 'A3',
  'pdfExport.paper.a4': 'A4',
  'pdfExport.paper.a5': 'A5',
  'pdfExport.paper.b5': 'B5',
  'pdfExport.paper.letter': 'Letter',
  'pdfExport.paper.legal': 'Legal',
  'pdfExport.paper.custom': 'Custom',
  /** Custom paper width/height (mm) */
  'pdfExport.customWidth.label': 'Custom width (mm)',
  'pdfExport.customHeight.label': 'Custom height (mm)',
  /** Header (content items and print-only artifacts) */
  'pdfExport.header.label': 'Header',
  'pdfExport.header.title': 'Show document title in header',
  'pdfExport.header.date': 'Show export date in header',
  /** Page numbers (Chromium native classes — labels feed the footer template) */
  'pdfExport.pageNumber.label': 'Page numbers',
  'pdfExport.pageNumber.position': 'Page number position',
  'pdfExport.pageNumber.position.footerLeft': 'Footer left',
  'pdfExport.pageNumber.position.footerCenter': 'Footer center',
  'pdfExport.pageNumber.position.footerRight': 'Footer right',
  'pdfExport.pageNumber.pre': 'Page ',
  'pdfExport.pageNumber.mid': ' of',
  // 英文页码无尾词：以单个空格占位（语言包契约要求值非空——'Page 3 of 3'
  // 的尾段即该空格，不参与语义）
  'pdfExport.pageNumber.post': ' ',
  /** Heading bookmarks */
  'pdfExport.bookmarks.label': 'Heading bookmarks',
  'pdfExport.bookmarks.added': 'Added {count} heading bookmarks.',
  'pdfExport.bookmarks.partial': 'Added {count} bookmarks ({skipped} headings could not be matched and were skipped).',
  'pdfExport.bookmarks.noneLocated': 'No headings could be matched; no bookmarks were added.',
  'pdfExport.bookmarks.noHeadings': 'This document has no headings; no bookmarks were added.',
  'pdfExport.bookmarks.locateFailed': 'Could not match headings in the PDF; no bookmarks were added.',
  /** Theme override for preview and final render (does not change editor theme) */
  'pdfExport.theme.label': 'Theme',
  'pdfExport.theme.follow': 'Follow editor',
  'pdfExport.theme.light': 'Light',
  'pdfExport.theme.dark': 'Dark',
  /** Orientation option labels */
  'pdfExport.orientation.portrait': 'Portrait',
  'pdfExport.orientation.landscape': 'Landscape',
  /** Primary action: run the export with current parameters */
  'pdfExport.run': 'Export',
  /** Cancel the running export */
  'pdfExport.cancel': 'Cancel',
  /** Preview main-area placeholder (T07/#627: real PDF pages, manual refresh) */
  'pdfExport.previewPlaceholderTitle': 'PDF preview',
  'pdfExport.previewPlaceholderDescription':
    'The preview renders PDF pages using your current export settings. After changing settings or the file list, click "Refresh preview" to update manually.',
  /** T07 (#627) preview toolbar: manual refresh, stale badge, phase and bookmark notices */
  'pdfExport.preview.refresh': 'Refresh preview',
  'pdfExport.preview.generating': 'Generating PDF preview…',
  'pdfExport.preview.failed': 'Preview generation failed',
  'pdfExport.preview.stale': 'Preview outdated',
  'pdfExport.preview.bookmarks': '{count} heading bookmarks',
  /** Preview zoom bar (bottom-left; 100% = printed paper size) */
  'pdfExport.preview.zoomIn': 'Zoom in',
  'pdfExport.preview.zoomOut': 'Zoom out',
  'pdfExport.preview.zoomReset': 'Reset to 100% (actual paper size)',
  /** Task phase labels */
  'pdfExport.phase.idle': 'Ready',
  'pdfExport.phase.generating': 'Generating PDF…',
  'pdfExport.phase.saving': 'Waiting for save location…',
  'pdfExport.phase.done': 'Exported',
  'pdfExport.phase.failed': 'Export failed',
  'pdfExport.phase.cancelled': 'Export cancelled',
  'pdfExport.phaseWithDetail': '{phase}: {detail}',
  /** Failure reasons (visible states per spec §2.5) */
  'pdfExport.fail.noBrowser':
    'No usable Chrome or Edge found. Install Chrome or Edge, or set the browser path on the Vsidian settings page.',
  'pdfExport.fail.configuredPathMissing':
    'The browser path configured in settings does not exist. Check it on the Vsidian settings page.',
  'pdfExport.fail.launchFailed': 'Could not launch the browser for PDF export.',
  'pdfExport.fail.navigateFailed': 'Could not load the export content in the browser.',
  'pdfExport.fail.notReady': 'Timed out waiting for the export content to finish loading.',
  'pdfExport.fail.printFailed': 'The browser failed to produce the PDF.',
  'pdfExport.fail.writeFailed': 'The PDF could not be written to the chosen location.',
  'pdfExport.fail.busy': 'An export is already running.',
  'pdfExport.fail.internal': 'Unexpected error during export.',
  'pdfExport.fail.executorMissing':
    'Exporting PDFs in remote sessions requires matching versions of "Vsidian PDF Export Executor" and the local Vsidian extension installed and enabled locally. Install or update both to matching versions, then retry.',
  'pdfExport.fail.executorUnreachable':
    'Could not reach the local PDF export executor (the connection may have dropped or timed out). Check your connection and retry.',
  /** Cancel kinds */
  'pdfExport.cancelKind.user': 'Stopped manually.',
  'pdfExport.cancelKind.saveDialog': 'No save location chosen; the file was not saved.',
  /** Success detail: saved target path */
  'pdfExport.savedTo': 'Saved to {path}',
  /** Open Vsidian settings from the modal (browser missing recovery path) */
  'pdfExport.openSettings': 'Open settings',
  /** T02 (#622): missing-resource choice and export-page fallback notices */
  'pdfExport.phase.awaitingResources': 'Some resources failed to load — choose how to continue',
  'pdfExport.resume': 'Continue export',
  'pdfExport.issues.title': 'The following resources could not be loaded:',
  'pdfExport.issues.kind.embed': 'Embedded content',
  'pdfExport.issues.kind.image': 'Image',
  'pdfExport.issues.kind.graphic': 'Diagram',
  'pdfExport.issues.kind.media': 'Media embed',
  'pdfExport.issues.kind.unknown': 'Resource',
  'pdfExport.issues.reason.notFound': 'not found',
  'pdfExport.issues.reason.inaccessible': 'inaccessible',
  'pdfExport.issues.reason.blocked': 'path blocked',
  'pdfExport.issues.reason.loadFailed': 'failed to load',
  'pdfExport.issues.reason.anchorMissing': 'heading or block not found',
  'pdfExport.issues.reason.ambiguous': 'multiple files share this name',
  'pdfExport.issues.reason.nonMarkdown': 'not a Markdown file',
  'pdfExport.issues.reason.readFailed': 'read failed',
  'pdfExport.issues.reason.unknown': 'unknown reason',
  /** Export-page fallback notices (visible text inside the page body, kept when export continues) */
  'pdfExport.mediaNotice.media': 'Audio and video are not embedded in PDF — original file: ',
  'pdfExport.mediaNotice.iframe': 'Web content is not embedded in PDF — original URL: ',
  'pdfExport.mediaNotice.pdf': 'Embedded PDF files are not included in the export — original file: ',
  'pdfExport.mediaNotice.web': 'Web content is not embedded in PDF — original URL: ',
  'pdfExport.mediaNotice.mediaOnly': 'Audio and video are not embedded in PDF',
  'pdfExport.mediaNotice.iframeOnly': 'Web content is not embedded in PDF',
  'pdfExport.mediaNotice.pdfOnly': 'Embedded PDF files are not included in the export',
  'pdfExport.mediaNotice.webOnly': 'Web content is not embedded in PDF',
  /** Remote-target fallback badge (Remote SSH — remote path shown as plain text, not clickable) */
  'pdfExport.remoteMediaBadge': 'remote file',
  'pdfExport.embedFailedNotice': 'Could not load embedded content: {target}',
  /** T04 (#624) Batch export list and results table (modal batch-mode UI) */
  'pdfExport.batch.chooseTargetDir': 'Choose target folder',
  'pdfExport.batch.addFiles': 'Add files',
  'pdfExport.batch.addDir': 'Add folder',
  'pdfExport.batch.listTitle': 'Export list',
  /** Unified export page: the current document is a one-item list */
  'pdfExport.batch.singleItemHint': 'Current document only. Add more files or a folder to batch export.',
  'pdfExport.batch.selectedHint': 'Previewing this file',
  'pdfExport.batch.empty': 'The list is empty — add files or a folder to start. Folders are scanned recursively for Markdown; other files are left out.',
  'pdfExport.batch.itemMoveUp': 'Move up',
  'pdfExport.batch.itemMoveDown': 'Move down',
  'pdfExport.batch.itemRemove': 'Remove',
  'pdfExport.batch.run': 'Batch export…',
  'pdfExport.batch.confirmTitle': 'Confirm output files',
  'pdfExport.batch.targetColumn': 'Output path',
  'pdfExport.batch.confirmTarget': 'Target folder',
  'pdfExport.batch.strategy.label': 'Name conflicts',
  'pdfExport.batch.strategy.skip': 'Skip',
  'pdfExport.batch.strategy.overwrite': 'Overwrite',
  'pdfExport.batch.strategy.rename': 'Auto-rename',
  'pdfExport.batch.start': 'Start export',
  'pdfExport.batch.back': 'Back to list',
  'pdfExport.batch.conflict.duplicate': 'same name as another list entry',
  'pdfExport.batch.conflict.exists': 'file already exists at target',
  'pdfExport.batch.conflict.both': 'duplicate name and existing target',
  'pdfExport.batch.skipMark': 'skip',
  'pdfExport.batch.renamedMark': 'auto-renamed',
  'pdfExport.batch.progress': 'Exporting {current} of {total}: {name}',
  'pdfExport.batch.resultsTitle': 'Export results',
  'pdfExport.batch.summary': '{success} succeeded · {failed} failed · {skipped} skipped · {cancelled} cancelled (of {total})',
  'pdfExport.batch.status.success': 'Success',
  'pdfExport.batch.status.failed': 'Failed',
  'pdfExport.batch.status.skipped': 'Skipped',
  'pdfExport.batch.status.cancelled': 'Cancelled',
  'pdfExport.batch.resumeAll': 'Continue all',
  'pdfExport.batch.resumeAllHint': 'Remaining files in this batch will continue automatically if resources are missing.',
  'pdfExport.batch.awaitingResources': 'Some resources failed for the current file — choose how to continue',
  'pdfExport.batch.doneNotice': 'Batch export finished: {success} of {total} succeeded',
  'pdfExport.batch.captureFailed': 'read failed',
  /** Per-item retry entry on failed result rows (spec §2.5 "failed items can be re-run from the list") */
  'pdfExport.batch.retryItem': 'Retry this item',
  /** T06 (#626) merge export: list-modal merge mode UI (list editing reuses
   *  the batch entries) */
  'pdfExport.merge.run': 'Merge export…',
  'pdfExport.merge.listTitle': 'Merge list',
  'pdfExport.merge.empty': 'The list is empty — add files or a folder to merge them into one PDF in order.',
  'pdfExport.merge.pageBreak': 'Start each document on a new page',
  'pdfExport.merge.progress': 'Preparing document {current} of {total}: {name}',
  'pdfExport.merge.generating': 'Generating merged PDF…',
  'pdfExport.merge.captureFailedNotice': 'Could not read document: {name}',
  /** Settings "Files and links" section page (#332: renamed from "Index
   *  maintenance" to host the Images / Reference views / Index maintenance
   *  groups, mirroring Obsidian's Files & links page) */
  'settings.filesLinksSection': 'Files and links',
  /** Settings "Files and links" page subtitle */
  'settings.filesLinksSectionDescription':
    'Manage internal links, image pasting, previews and embeds, and index maintenance. Changes save automatically.',
  'settings.exportSection': 'Export',
  'settings.exportSectionDescription':
    'Choose how to convert standard Markdown and set the browser and defaults for PDF export. Changes save automatically.',
  /** Settings-page "Experimental" sidebar category (home for experimental.*
   *  toggles; defaults follow the shipped behavior, disable to fall back) */
  'settings.experimentalSection': 'Experimental',
  'settings.experimentalSectionDescription':
    'These features are still being refined. Some are on by default; you can turn the others on as needed. Turn a feature off if it causes problems.',
  /** Experimental-page section: experimental.table.* table behaviors */
  'settings.groupExperimentalTable': 'Table behavior',
  'settings.groupExperimentalTabRetention': 'Background tab retention',

  // ---- keybindingSettings.（快捷键分页：标题、模式标签、状态、搜索、按钮）----
  'keybindingSettings.title': 'Shortcuts',
  'keybindingSettings.description': 'Manage shortcuts for Vsidian actions. Conflict checks apply within Vsidian only and cannot detect conflicts with VS Code or other extensions.',
  'keybindingSettings.modeLive': 'Live preview',
  'keybindingSettings.modeReading': 'Reading view',
  /** entries 副文案的模式段（顿号连接） */
  'keybindingSettings.modeBoth': 'Live preview, reading view',
  /** 行首模式标签（中点连接） */
  'keybindingSettings.modeLiveReading': 'Live preview · Reading view',
  /** 冲突文案中操作名的连接符（zh 顿号 / en 逗号加空格） */
  'keybindingSettings.nameSeparator': ', ',
  'keybindingSettings.saving': 'Saving…',
  'keybindingSettings.saved': 'Shortcut saved and effective immediately.',
  'keybindingSettings.saveFailedStorage': 'Failed to save; restored previous shortcuts.',
  'keybindingSettings.conflictInternal': 'Conflict within Vsidian: {names}',
  'keybindingSettings.conflictSave': 'Conflict within Vsidian: {names}. You can replace the existing shortcut.',
  'keybindingSettings.conflictReset': 'Restoring the default conflicts with {names}. You can replace the existing shortcut.',
  'keybindingSettings.conflictRow': 'Conflicts with {names}.',
  'keybindingSettings.invalid': 'Invalid shortcut; not saved.',
  'keybindingSettings.resetFailed': 'Failed to restore the default.',
  'keybindingSettings.searchNamePlaceholder': 'Search action names',
  /** 搜索框内键盘图标按钮（#155）：点击切换为按键捕获过滤模式 */
  'keybindingSettings.keySearchToggle': 'Filter by shortcut',
  /** 键位捕获签占位（#155）：行内就地录制键位 */
  'keybindingSettings.capturePlaceholder': 'Press a shortcut…',
  /** 筛选签（#155）：冲突/全部/已分配/由我分配/未分配 */
  'keybindingSettings.filterAll': 'All',
  'keybindingSettings.filterConflicts': 'Conflicts',
  'keybindingSettings.filterAssigned': 'Assigned',
  'keybindingSettings.filterUserAssigned': 'Custom',
  'keybindingSettings.filterUnassigned': 'Unassigned',
  /** 行内更多操作菜单（⋯）按钮与容器的可访问名 */
  'keybindingSettings.moreActions': 'More actions',
  /** 捕获态提交钮（＋ 原位变更）的可访问名 */
  'keybindingSettings.commitCapture': 'Confirm shortcut',
  'keybindingSettings.resetAll': 'Reset all to defaults',
  'keybindingSettings.noMatch': 'No matching actions.',
  'keybindingSettings.unbound': 'Unbound',
  'keybindingSettings.addBinding': 'Add shortcut',
  'keybindingSettings.clearBindings': 'Clear shortcuts',
  'keybindingSettings.resetDefault': 'Reset to default',
  'keybindingSettings.replaceConflicts': 'Replace existing shortcut',

  // ---- setting.（设置项定义 title/description，经 titleKey/descriptionKey 取词）----
  'setting.editorLineNumbers.title': 'Show line numbers',
  'setting.editorLineNumbers.description': 'Show source file line numbers on the left side of live preview (not shown in reading view).',
  'setting.gitGutter.title': 'Show line-level Git changes',
  'setting.gitGutter.description': 'Mark staged and unstaged changes beside the main live preview editor, even when line numbers are hidden.',
  'gitGutter.added': 'Added',
  'gitGutter.modified': 'Modified',
  'gitGutter.deletedOne': 'Deleted {count} line',
  'gitGutter.deletedMany': 'Deleted {count} lines',
  'gitGutter.changeSeparator': ', ',
  'gitGutter.unstaged': 'Unstaged: {changes}',
  'gitGutter.staged': 'Staged: {changes}',
  'gitGutter.combined': '{unstaged} · {staged}',
  /** #296 tables inside block containers: editable grid rendering for tables
   *  nested in blockquotes/lists and other containers (live preview only) */
  'setting.experimentalTableRender.title': 'Render tables in quotes and lists',
  'setting.experimentalTableRender.description':
    'Render tables inside blockquotes and lists as editable tables in live preview; turn off to show raw Markdown text instead. Reading view always renders tables.',
  'setting.experimentalTabRetentionEnabled.title': 'Keep background tabs active',
  'setting.experimentalTabRetentionEnabled.description': 'Keep background editors ready so you can switch back quickly. Turning this off hibernates background tabs as soon as it is safe to do so. Changes take effect without restarting.',
  'setting.experimentalTabRetentionTtl.title': 'Background retention time',
  'setting.experimentalTabRetentionTtl.description': 'A tab hibernates after this long in the background. With "No limit", only the tab count and memory limits apply.',
  'setting.experimentalTabRetentionNoTtl': 'No limit',
  'setting.experimentalTabRetentionMaxPanels.title': 'Background tab limit',
  'setting.experimentalTabRetentionMaxPanels.description': 'If this limit is exceeded, the oldest background tabs that can safely hibernate go first.',
  'setting.experimentalTabRetentionMaxMemory.title': 'Background memory limit',
  'setting.experimentalTabRetentionMaxMemory.description': 'Uses the estimated memory of retained background tabs. If this limit is exceeded, the oldest background tabs that can safely hibernate go first.',
  'setting.unitMinutes': ' min',
  'setting.unitTabs': ' tabs',
  'setting.unitMegabytes': ' MB',
  'setting.readableLineWidth.title': 'Readable line width',
  'setting.readableLineWidth.description': 'Maximum width of note text in live preview and reading view (set to "Fill" or 0 to use the full width). Setting a specific value centers the text and adjusts automatically when sidebars are open.',
  'setting.minimapLive.title': 'Minimap in Live Preview',
  'setting.minimapLive.description': 'Show a miniature overview of the note on the right side in Live Preview. Click to jump or drag to scroll.',
  'setting.minimapReading.title': 'Minimap in Reading view',
  'setting.minimapReading.description': 'Show a miniature overview of the note on the right side in Reading view. Click to jump or drag to scroll.',
  'setting.minimapWidth.title': 'Minimap width',
  'setting.minimapWidth.description': 'Width of the minimap (shared by Live Preview and Reading view). You can also drag its left edge to resize or double-click to reset.',
  'minimap.resize': 'Resize minimap',
  'minimap.resizeTooltip': 'Drag or use arrow keys to resize; double-click to reset',
  'minimap.scrollUp': 'Scroll up',
  'minimap.scrollDown': 'Scroll down',
  'minimap.scrollbar': 'Minimap scrollbar',
  'setting.readableLineWidthFill': 'Fill',
  /** #318 search reveal open hint (editor.searchRevealHint) */
  'setting.searchRevealHint.title': 'Show "Locate" prompt when opening from search',
  'setting.searchRevealHint.description': 'When opening a note from workspace search results, show a notification in the bottom-right corner with a "Locate" button to jump to the match. Command Palette and shortcut triggers always remain available.',
  /** #423 reading loose line breaks (editor.readingBreaks) */
  'setting.readingBreaks.title': 'Single line breaks in reading view',
  'setting.readingTableLayout.title': 'Table layout in reading view',
  'setting.readingTableLayout.description': 'Wrap fits table columns to the available text width. Keep on one line prevents cell wrapping and shows a horizontal scrollbar at the bottom of reading view for wide tables.',
  'setting.readingTableLayout.wrap': 'Wrap',
  'setting.readingTableLayout.singleLine': 'Keep on one line',
  'setting.readingTableStickyHeader.title': 'Freeze table headers in reading view',
  'setting.readingTableStickyHeader.description': 'Keep table headers pinned to the top while scrolling long tables in reading view. Turn off to let headers scroll with the table.',
  /** #743 HTML 源码淡显（editor.htmlFadedSource）——copy confirmed in the 2026-12-03 interview */
  'setting.htmlFadedSource.title': 'Faded HTML source',
  'setting.htmlFadedSource.description': 'In Live Preview, HTML fragments that render nothing visible (such as empty anchors) show their source in a faded color. Moving the cursor into the fragment restores the editable source.',
  'reading.horizontalScrollbar': 'Scroll reading content horizontally',
  'setting.readingBreaks.description': 'When enabled, a single line break inside a paragraph creates a line break in reading view (including embeds and hover previews), matching live preview. When off, standard Markdown rules join lines into one paragraph unless you end a line with two spaces or add a blank line.',
  /** #222 embed card height cap (embeds scroll internally past it) */
  'setting.embedMaxHeight.title': 'Embedded note max height',
  'setting.embedMaxHeight.description': 'Maximum height of embedded note cards. Taller notes scroll inside the card.',
  'setting.embedMaxDepth.title': 'Embedded note depth',
  'setting.embedMaxDepth.description': 'Maximum nesting depth for expanding embedded notes (1 shows only direct embeds; 3 expands up to three nested levels).',
  /** #298 hover preview master switch (hover.enabled) */
  'setting.hoverEnabled.title': 'Preview links on hover',
  'setting.hoverEnabled.description': 'Hover over a link to open a preview popup in live preview, reading view, and the backlinks/outgoing links panels. Turning this off disables both hovering and the "Preview the current link" keyboard command; embeds written in the note body are not affected.',
  /** #299 jump target tip (hover.targetTip) */
  'setting.hoverTargetTip.title': 'Show jump target on hover',
  'setting.hoverTargetTip.description': 'Show a target path tooltip after hovering briefly when a preview popup will not open (for example, without holding Ctrl in live preview, or when hover preview is off). Remains available even when hover preview is turned off.',
  /** #221 Live hover trigger (Ctrl+hover vs direct hover); #298 renamed + rewritten */
  /** #342 (P3-10) external link preview settings (hover.externalEnabled / hover.externalShape) */
  'setting.hoverExternalEnabled.title': 'Preview external links on hover',
  'setting.hoverExternalEnabled.description': 'When hovering over an external link, fetch the page title, summary, and site icon (the icon may come from another site; off by default). Requests do not include note content, file paths, or sign-in credentials. With Remote SSH, summary requests run on the remote machine.',
  'setting.hoverExternalShape.title': 'External link preview style',
  'setting.hoverExternalShape.description': 'Summary card shows the site, title, and summary (with an optional cover image; fetched on the remote machine with Remote SSH). Embedded web page loads the page locally in the editor and may connect to third-party services used by the site without your browser sign-in; if a site blocks embedding, it falls back to a summary card automatically.',
  'setting.hoverExternalShapeCard': 'Summary card',
  'setting.hoverExternalShapePage': 'Embedded web page',
  'setting.hoverExternalCover.title': 'Show cover images for external links',
  'setting.hoverExternalCover.description': 'Display the page cover image on external link summary cards (off by default). Loading the cover requests its image URL (which may come from another site such as an image CDN) without sending note info or sign-in credentials; cards show text only if unavailable.',
  'setting.hoverLiveDirect.title': 'Preview directly on hover in live preview',
  'setting.hoverLiveDirect.description': 'When enabled, hover directly over a link in live preview to open its preview popup; when off, hold Ctrl (Cmd on macOS) while hovering. Requires "Preview links on hover".',
  'setting.hoverOutlinePreview.title': 'Preview headings on Ctrl+hover in outline',
  'setting.hoverOutlinePreview.description': 'Hold Ctrl (Cmd on macOS) while hovering a heading in the outline panel to preview its content in a popup. Requires "Preview links on hover".',
  'setting.codeblockCard.title': 'Code block card',
  'setting.codeblockCard.description': 'Render fenced code blocks as cards when the cursor moves away (hiding ``` markers and showing a language header). Turn off to show plain Markdown text.',
  'setting.codeblockLineNumbers.title': 'Code block line numbers',
  'setting.codeblockLineNumbers.description': 'Show line numbers inside code block cards in live preview (hidden in reading view). Requires "Code block card".',
  'setting.codeblockCopyButton.title': 'Copy button',
  'setting.codeblockCopyButton.description': 'Show a copy button when hovering over a code block card to copy its code. Requires "Code block card".',
  'setting.codeblockHighlight.title': 'Syntax highlighting',
  'setting.codeblockHighlight.description': 'Enable syntax highlighting for code blocks by language (still applies when "Code block card" is off; unrecognized languages appear as plain text).',
  /** 设置项「符号自动补全」（#123 editor.symbolAutocomplete） */
  'setting.symbolAutocomplete.title': 'Auto-close symbol pairs',
  'setting.symbolAutocomplete.description':
    'Automatically insert closing brackets, quotes, and paired formatting symbols as you type in live preview. Typing the closing symbol skips over it, and Backspace inside an empty pair deletes both.',
  /** 设置项「选区符号包裹」（#124 editor.symbolSelectionWrap） */
  'setting.symbolSelectionWrap.title': 'Wrap selection with symbols',
  'setting.symbolSelectionWrap.description':
    'In live preview, typing a paired symbol (such as *, [, or ") while text is selected wraps the selection and keeps it selected. Repeated typing stacks symbols (e.g. ** for bold, [[ for wikilinks).',
  /** 设置项「符号 Tab 越界」（#125 editor.symbolTabEscape） */
  'setting.symbolTabEscape.title': 'Jump out of paired symbols with Tab',
  'setting.symbolTabEscape.description':
    'In live preview, when the cursor is inside brackets, quotes, or inline formatting with no selection, pressing Tab first moves before the closing symbol and pressing it again jumps outside (exiting nested pairs one by one). Outside pairs, Tab indents or moves between table cells as usual.',
  /** 设置项「多光标」（#237 editor.multicursor） */
  'setting.multicursor.title': 'Multiple cursors',
  'setting.multicursor.description':
    'Enable multiple cursors in live preview: Alt+click adds or removes a cursor, Ctrl+Alt+Up/Down adds cursors on lines above or below, and Esc returns to a single cursor.',
  /** 设置项「界面语言」（#96 general.language，经 titleKey/descriptionKey 取词） */
  'setting.language.title': 'Interface language',
  'setting.language.description':
    'Display language for the interface. Auto follows your VS Code display language (Simplified Chinese in Chinese environments, English otherwise). Selecting a specific language applies immediately.',
  /** 语言下拉 auto 档显示名（随当前语言取词；具体语言为静态自名不自译） */
  'setting.languageAuto': 'Auto',
  /** 测试钩子 fixture 定义（VSIDIAN_TEST_HOOKS 注入设置页的占位开关） */
  'setting.testFlag.title': 'Test flag',

  // ---- appearance.（#231 外观合并分页：侧栏条目标题与描述）----
  'appearance.title': 'Appearance',
  'appearance.description': 'Manage CSS snippets and themes, and browse the style reference.',

  // ---- styleRef.（样式参考：总表/详细查询文案与骨架标签，#132；#231 起为
  // 外观合并分页的页签体，tabOverview/tabDetail 亦作外观页签文案沿用）----
  'styleRef.title': 'Style reference',
  'styleRef.description': 'Browse supported CSS selectors, variables, Obsidian compatibility levels, and limitations for this version.',
  'styleRef.versionNote': 'Matches installed Vsidian version {version}.',
  'styleRef.bridgeNote': 'Entries marked "Direct" support the listed Obsidian selector or variable names as-is: elements carry both class names, and vsidian-prefixed overrides take precedence over Obsidian names.',
  'styleRef.variableTable': 'Obsidian variable aliases',
  'styleRef.varObsidian': 'Obsidian variable',
  'styleRef.varVsidian': 'vsidian variable (precedence)',
  'styleRef.varDefault': 'Default when unset',
  'styleRef.domainFilter': 'Filter by domain',
  'styleRef.supportFilter': 'Filter by support level',
  'styleRef.searchPlaceholder': 'Search entries (id / selector / purpose)',
  'styleRef.filterAll': 'All',
  'styleRef.domainContent': 'Content',
  'styleRef.domainChrome': 'Interface',
  'styleRef.kindContainer': 'Containers',
  'styleRef.kindSelector': 'Selectors',
  'styleRef.kindVariable': 'CSS variables',
  'styleRef.kindLimitation': 'Limitations',
  'styleRef.supportDirect': 'Direct',
  'styleRef.supportSemantic': 'Semantic',
  'styleRef.supportNative': 'Native',
  'styleRef.supportNone': 'None',
  'styleRef.viewLive': 'Live preview',
  'styleRef.viewReading': 'Reading view',
  'styleRef.viewNone': 'Not an editor view',
  'styleRef.obsidianCounterpart': 'Obsidian counterpart',
  'styleRef.aliasTargets': 'Supported aliases',
  'styleRef.deprecated': 'Deprecated',
  'styleRef.removed': 'Removed',
  'styleRef.empty': 'No entries match the current filters.',
  'styleRef.loading': 'Loading style reference...',
  'styleRef.loadFailed': 'Unable to load style reference data. Reopen settings or verify the extension installation.',
  'styleRef.retry': 'Retry',
  // ---- #145 类目分栏分页与契约 JSON 导出 ----
  'styleRef.categoryNav': 'Browse by category',
  // #155 小改：总分页签（总表/详细查询两态）
  'styleRef.tabNav': 'Style reference views',
  'styleRef.tabOverview': 'Style overview',
  'styleRef.tabDetail': 'Detailed lookup',
  'styleRef.exportJson': 'Export JSON',
  'styleRef.prevPage': 'Previous page',
  'styleRef.nextPage': 'Next page',
  'styleRef.pageIndicator': 'Page {page} of {pages}',
  'styleRef.searchCount': '{count} matches across all categories',
  'styleRef.category.viewContainer': 'Containers & views',
  'styleRef.category.heading': 'Headings',
  'styleRef.category.inlineFormat': 'Inline formatting',
  'styleRef.category.listTask': 'Lists & tasks',
  'styleRef.category.lineSyntax': 'Line-level syntax',
  'styleRef.category.table': 'Tables',
  'styleRef.category.readingStructure': 'Reading block structure',
  'styleRef.category.linkImageWikilink': 'Links, images & wikilinks',
  'styleRef.category.contentVariables': 'Public CSS variables',
  'styleRef.category.contentLimits': 'Content limitations',
  'styleRef.category.math': 'Math',
  'styleRef.category.diagram': 'Diagram rendering',
  'styleRef.category.graphicInteract': 'Graphic controls & popup',
  'styleRef.category.codeCard': 'Code block cards',
  'styleRef.category.outline': 'Outline panel',
  'styleRef.category.chromeLimits': 'Interface limitations',
  'styleRef.category.frontmatter': 'Frontmatter table',
  'styleRef.category.toolbarBanner': 'Toolbar & banner',
  'styleRef.category.contextMenu': 'Content context menu',
  'styleRef.category.backlinks': 'Backlinks panel',
  'styleRef.category.outlinks': 'Outgoing links panel',
  'styleRef.category.hoverPreview': 'Hover preview',
  'styleRef.category.findPanel': 'Find panel',
  'styleRef.category.loading': 'Loading placeholder',
  'styleRef.category.tooltip': 'Hover hints',
  'host.styleRefExported': 'Style contract JSON exported: {path}',
  'host.styleRefExportFailed': 'Failed to export style contract JSON: {reason}',
  'host.styleRefExportReasonMissingAsset': 'extension install incomplete (style-reference.json missing)',
  'host.styleRefExportReasonWriteFailed': 'writing the file failed',
  'command.exportStyleReference.title': 'Export style reference JSON',
  'command.openStyleReference.title': 'Open style reference',
  'cssSnippets.title': 'CSS snippets',
  'cssSnippets.directoryLabel': 'Snippets directory',
  'cssSnippets.chooseDirectory': 'Choose directory…',
  'cssSnippets.chooseOpenLabel': 'Select folder',
  'cssSnippets.openDirectory': 'Open in file manager',
  'cssSnippets.refresh': 'Reload snippets',
  'cssSnippets.noDirectory': 'No snippets directory selected. Choose a folder; top-level .css files in that folder appear as snippets (disabled by default).',
  'cssSnippets.emptyDirectory': 'No .css files found in the top level of the selected folder.',
  'cssSnippets.readError': 'Failed to read the snippets directory. The list below is the last successful state; open editors keep the last applied styles.',
  /** #131 暂停/恢复（全局冻结，保留逐片段开关；恢复按原配置生效） */
  'cssSnippets.pauseAll': 'Pause all snippets',
  'cssSnippets.resume': 'Resume snippets',
  'cssSnippets.pausedStatus': 'All CSS snippets are paused. Per-snippet switches are kept; resuming reloads them exactly as configured.',
  'cssSnippets.entryRejected': 'Rejected: references a path outside the snippets directory.',
  'cssSnippets.remoteCacheNote': 'Remote @import stylesheets and @font-face fonts load directly from the network and follow the server\'s HTTP cache headers. "Reload snippets" only refreshes local CSS files and does not monitor or push remote updates.',

  // ---- host.（宿主通知、确认框、QuickPick、链接拦截反馈）----
  'host.conflictInputCopied': 'Unsaved edits copied to clipboard',
  'host.noConflictInputToCopy': 'No unsaved edits to copy',
  'host.copyConflictInput': 'Copy unsaved edits',
  'host.discardAndResync': 'Discard my edits and reload',
  'host.confirmResume': 'This will discard your unsynced edits in "{name}" and restore the current document content. Consider copying your edits first.',
  'host.conflictPaused': 'Syncing for "{name}" is paused: external changes conflict with your recent edits and cannot be merged safely. Your edits are preserved and can be copied at any time.',
  'host.retiredEditFailed': 'Edits made to "{name}" before the editor reloaded could not be written.',
  'host.retiredCompositionInput': 'The editor reloaded with unsaved input in "{name}".',
  /** P2-12 (#289) title of the native diff editor opened by "Compare and
   *  Resolve" (left: temporary copy of the uncommitted input; right: the real
   *  target document) */
  'host.conflictDiffTitle': 'Edit conflict: {name} (Left: your recent edits / Right: current file content)',
  'host.panelClosedWithInput': 'The editor for "{name}" closed (or disconnected) with unsaved edits: {text}',
  /** P2-13 (#290) notice for input from a reference edit port (virtual panel)
   *  that was never written to the target after its parent tab closed (three
   *  immediate choices: compare and resolve / discard current version / cancel) */
  'host.refClosedWithInput': 'The host note closed while embedded edits for "{name}" were not yet saved: {text}',
  'host.conflictCompareLabel': 'Compare and resolve',
  'host.conflictDiscardLabel': 'Discard my edits',
  'host.conflictCancelLabel': 'Cancel',
  'host.handoffFailed': 'Could not open an editor tab for "{name}". Your unsaved edits are still preserved; you can try opening it again.',
  'host.handoffRetry': 'Retry opening',
  'host.wikilinkUnsupported': 'Unsupported wikilink syntax "[[{target}]]"; kept as-is.',
  'host.wikilinkNoWorkspace': 'This file is not in a workspace folder, so wikilinks cannot be resolved or followed (link text kept).',
  'host.wikilinkNotFound': 'Wikilink target not found: [[{target}]] (files are not created automatically).',
  'host.wikilinkOutsideRoot': 'Wikilink target points outside the workspace folder: [[{target}]] (relative paths must stay inside the workspace).',
  'host.wikilinkAmbiguous': 'Multiple files share this name: [[{target}]] (add a folder path to specify; files are not created automatically).',
  'host.wikilinkPending': 'Workspace index is updating; [[{target}]] cannot be resolved yet. Please retry shortly.',
  'host.linkAmbiguous': 'Multiple files share this name: {href} (add a folder path to specify).',
  'host.linkPending': 'Workspace index is updating; {href} cannot be resolved yet. Please retry shortly.',
  'host.wikilinkHeadingMissing': 'Opened {link}, but the heading "{heading}" was not found (matching ignores extra whitespace and letter case).',
  'host.rejectDiffContext': 'View switching is not supported in diff views',
  'host.rejectPanelNotReady': 'The Vsidian editor is not ready yet; please retry shortly.',
  'host.rejectAlreadySource': 'Already in source mode',
  'host.noActiveMarkdown': 'Open or switch to a Markdown document (a Vsidian editor or source mode) before switching view modes',
  'host.noPanelForFind': 'Open or switch to a Vsidian editor before using find',
  'host.readOnlyTableOp': 'Reading view is read-only: switch to live preview before running table operations',
  'host.noPanelForTableCreate': 'Open or switch to a Vsidian editor before creating a table',
  'host.noPanelForTableOp': 'Open or switch to a Vsidian editor (with the cursor inside a table) before running table operations',
  'host.blockedLinkEmpty': 'The link target is empty or uses an unsupported in-document jump.',
  'host.blockedLinkScheme': 'Link protocol "{scheme}" is not allowed: only http/https and in-workspace paths are supported.',
  'host.blockedLinkEscape': 'The link points outside the workspace and was blocked: {detail}',
  'host.blockedLinkWindowsDrive': 'Windows drive-letter paths are not supported in remote Linux/macOS workspaces.',
  'host.blockedLinkMixedAnchor': 'Invalid link location: a line number and a heading/block target cannot be combined ({detail}).',
  'host.linkLineOutOfRange': 'Line number exceeds the target length: {href} line {line} (target has {total} lines; target opened but not located).',
  'host.externalOpenFailed': 'Failed to open the external link: {url}',
  'host.linkNotFound': 'Link target not found: {href} (resolved relative to the current document directory).',
  /** #128 CSS 片段：宿主侧用户提示 */
  'host.cssSnippetLoadFailed': 'Failed to load CSS snippet "{name}"; the last successful styles are kept.',
  'host.cssSnippetReadFailed': 'Failed to read the CSS snippets directory "{directory}".',
  /** #131 暂停/恢复命令反馈（命令面板触发时无 webview 也可见） */
  'host.cssSnippetsPaused': 'All CSS snippets are paused. Per-snippet switches are kept.',
  'host.cssSnippetsResumed': 'CSS snippets resumed; enabled snippets reload as configured.',
  'host.cssSnippetRejectedEscape': 'CSS snippet "{name}" references "{path}", which is outside the snippets directory; loading it is rejected.',
  'host.cssSnippetRejectedSymlink': 'CSS snippet "{name}" points via a symbolic link to "{path}" outside the snippets directory and was rejected.',
  /** #198 索引维护命令反馈（命令面板触发时无 webview 也可见；设置页按钮同链路） */
  'host.indexRebuildDone': 'Index rebuilt from workspace files.',
  'host.indexRebuildCancelled': 'Index rebuild was cancelled; the previous index stays in use.',
  'host.indexRebuildFailed': 'Index rebuild failed: {detail}',
  'host.indexMaintenanceBusy': 'An index maintenance operation is already running. Please try again later.',
  'host.indexCleanupDone': 'Index cache cleaned; removed {count} outdated cache entries.',
  'host.indexCleanupFailed': 'Cache cleanup failed: {detail}',
  /** #318: failure feedback for the search reveal command (success is shown via the flash highlight) */
  'host.searchRevealNotFound': 'Could not locate a selected search result in the current note (select a match in the Search view first).',
  'host.searchRevealNoPanel': 'No active Vsidian editor — open the note in Vsidian (or switch to its tab) before locating a search result.',
  /** #318 open hint (host notification with a locate button; showing it is side-effect free) */
  'host.searchRevealHint': 'Opened from search results? Jump to the selected match here.',
  'host.searchRevealHintLocate': 'Locate',
  /** #638 go to line: input box prompt/placeholder/validation and failures */
  'host.gotoLinePrompt': 'Line number to jump to (1–{total})',
  'host.gotoLinePlaceholder': 'Enter a source line number, e.g. 42',
  'host.gotoLineInvalid': 'Enter a whole line number between 1 and {total}.',
  'host.gotoLineNoPanel': 'No active Vsidian editor — open the note in Vsidian before jumping to a line.',
  /** #656 (T05) callout custom type input (host showInputBox — the existing
   *  input framework; blank/invalid input gets a localized message and never
   *  writes a half declaration) */
  'host.calloutTypePrompt': 'Callout type name (letters, digits, - or _)',
  'host.calloutTypePlaceholder': 'e.g. my-note',
  'host.calloutTypeInvalid': 'Enter a type name with no spaces (letters, digits, - or _).',
  // ---- #199 rename/move reference auto-update (host notices; batch merged) ----
  // #556 T4: targets outside the source root are now rewritten to explicit
  // absolute paths (no longer a skip reason); the only skip reason left is
  // edge-stale (content changed)
  'host.renameRefsUpdated': 'Renamed "{file}". References updated: {count}; files updated: {files}.',
  'host.renameRefsPartiallyUpdated': 'Renamed "{file}". References updated: {count}; skipped: {skipped} (content changed).',
  'host.renameRefsSkippedAll': 'Renamed "{file}"; references were NOT updated: {skipped} skipped (content changed).',
  'host.renameRefsIndexNotReady': 'Renamed "{file}", but the reference index is not ready yet, so references were left unchanged (rebuild the index later from the settings page if needed).',
  // ---- #200 batch/folder moves: skipped-item detail line and reasons ----
  'host.renameRefsSkippedDetail': 'Not updated: {items}',
  'host.renameRefsSkipItem': '{file} ({reason})',
  'host.renameRefsSkipMore': ' … ({count} total)',
  'host.renameRefsSkipEdgeStale': 'content changed',
  'host.renameRefsListSeparator': ', ',
  /** 运行时设置定义注册（测试钩子/懒注册）的拒绝原因 */
  'host.invalidSettingDefinition': 'Invalid setting definition: {definition}',
  'host.duplicateSettingKey': 'Setting key already exists: {key}',

  // ---- #94 编辑器 webview 呈现面 ----

  /** 跨面通用：快捷键提示前缀与连接符（zh 顿号、en 逗号） */
  'common.keybindingHint': 'Shortcut: {keys}',
  'common.keySeparator': ', ',

  /** 快捷操作工具条 24 条操作标题（兼作命令 title 的 NLS 生成源，#97 映射） */
  'format.bold': 'Bold',
  'format.italic': 'Italic',
  'format.strikethrough': 'Strikethrough',
  'format.highlight': 'Highlight',
  'format.inlineCode': 'Inline code',
  'format.heading1': 'Heading 1',
  'format.heading2': 'Heading 2',
  'format.heading3': 'Heading 3',
  'format.heading4': 'Heading 4',
  'format.heading5': 'Heading 5',
  'format.heading6': 'Heading 6',
  'format.headingNone': 'Remove heading',
  'format.bulletList': 'Bullet list',
  'format.orderedList': 'Numbered list',
  'format.taskList': 'Task list',
  'format.quote': 'Quote',
  'format.codeBlock': 'Code block',
  'format.link': 'Link',
  'format.clearInline': 'Clear inline formatting',
  'format.inlineMath': 'Insert inline math',
  'format.blockMath': 'Insert block math',
  'format.wikilink': 'Insert wikilink',
  'format.horizontalRule': 'Insert horizontal rule',
  'format.htmlComment': 'HTML comment',

  /** 快捷操作工具条框架（分组、标题菜单；非命令标题，不进 #97 映射） */
  'format.toolbarAria': 'Formatting quick actions',
  'format.groupText': 'Text',
  'format.groupParagraph': 'Paragraph',
  'format.groupInsert': 'Insert',
  'format.heading': 'Heading',
  'format.headingMenu': 'Heading level',
  /** 标题菜单里「无标题」档的文字图标（与 H1–H6 同宽槽位，取正文术语缩写） */
  'format.bodyText': 'Body',
  'format.insertTable': 'Insert table',

  /** 右侧栏（顶栏按钮与侧栏切换） */
  'sidebar.settings': 'Open Vsidian settings',
  'sidebar.quickActions': 'Quick actions',
  'sidebar.collapse': 'Collapse sidebar',
  'sidebar.expand': 'Expand sidebar',
  /** #141 toolbar dual-state view toggle (aria/title names the target action) */
  'toolbar.switchToReading': 'Switch to reading view',
  'toolbar.switchToLive': 'Switch to live preview',
  /** #208 toolbar refresh button (drop embedded-resource caches and re-render) */
  'toolbar.refresh': 'Refresh embedded resources',
  /** Export toolbar button + menu (four PDF entry points and standard Markdown export) */
  'toolbar.exportPdf': 'Export',
  'toolbar.exportPdfMenu': 'Choose an export option',
  'pdfExport.menu.currentDocument': 'Export current document as PDF',
  'pdfExport.menu.selection': 'Export current selection as PDF',
  'pdfExport.menu.batch': 'Batch export Markdown to PDF',
  'pdfExport.menu.merge': 'Merge Markdown files into one PDF',
  'markdownExport.menu.currentDocument': 'Export current note as standard Markdown',
  'markdownExport.menu.workspace': 'Export current workspace as standard Markdown',
  'markdownExport.menu.folder': 'Export folder as standard Markdown',
  'sidebar.resize': 'Drag to resize sidebar',

  /** 查找控件 */
  'find.placeholder': 'Find',
  'find.label': 'Find in document',
  'find.toggleReplace': 'Toggle replace bar',
  'find.replaceLabel': 'Replace with',
  'find.replaceNext': 'Replace',
  'find.replaceAll': 'Replace all',
  'find.invalid': 'Invalid regular expression',
  'find.matchCase': 'Match case',
  'find.wholeWord': 'Match whole word',
  'find.regexp': 'Use regular expression',
  'find.prev': 'Previous match',
  'find.next': 'Next match',
  'find.close': 'Close find',
  'find.inSelection': 'Find in selection',
  /** Count form (VSCode-style): {n} current index, {total} match total */
  'find.count': '{n} of {total}',
  'find.noResults': 'No results',
  'find.sourceHit': 'Source match',
  'find.sourceReadonly': 'Read-only',
  'find.sourceLocation': 'Line {line}, column {column}',
  /** #238 查找选项条（Ctrl+D 会话期间的迷你三按钮）容器可访问名称 */
  'find.optionsBar': 'Find options',

  /** 外部修改冲突横幅 */
  'conflict.bannerText':
    'External changes were detected and cannot be merged safely: syncing is paused, and your edits are preserved and will not be overwritten.',
  'conflict.copyUnconfirmed': 'Copy unsaved edits',
  'conflict.resume': 'Discard my edits and reload',

  /** 大纲面板（标题、空态、折叠滑块、搜索工具条） */
  'outline.label': 'Outline',
  'outline.empty': 'No headings',
  'outline.chevron': 'Collapse or expand',
  'outline.searchPlaceholder': 'Search headings…',
  'outline.searchLabel': 'Search headings',
  'outline.jumpBottom': 'Jump to end of note',
  'outline.reset': 'Reset',
  'outline.noMatch': 'No match',
  'outline.expandLevels': 'Outline expand level',
  'outline.collapseAll': 'Collapse all',
  'outline.expandLevel1': 'Expand to level 1',
  'outline.expandLevel2': 'Expand to level 2',
  'outline.expandLevel3': 'Expand to level 3',
  'outline.expandLevel4': 'Expand to level 4',
  'outline.expandLevel5': 'Expand to level 5',
  'outline.renameHeading': 'Rename heading',

  /** 大纲右键菜单 */
  'outlineMenu.expandRecursively': 'Expand recursively',
  'outlineMenu.collapseSiblings': 'Collapse siblings',
  'outlineMenu.expandSiblings': 'Expand siblings',
  'outlineMenu.copy': 'Copy',
  'outlineMenu.copyHeading': 'Heading',
  'outlineMenu.copySiblings': 'Heading and sibling headings',
  'outlineMenu.copyChildren': 'Heading and child headings',
  'outlineMenu.copyLink': 'Heading link',
  'outlineMenu.copySection': 'Section content',
  'outlineMenu.adjustLevel': 'Adjust level',
  'outlineMenu.levelUp': 'Demote one level',
  'outlineMenu.levelUpRecursive': 'Demote with subheadings',
  'outlineMenu.levelDown': 'Promote one level',
  'outlineMenu.levelDownRecursive': 'Promote with subheadings',
  'outlineMenu.rename': 'Rename',
  'outlineMenu.delete': 'Delete',

  /** Hover document preview (#218: in-popup state line; error states never
   *  surface host notifications. Since #219 wikilinks and Markdown links share
   *  the states — the raw target is no longer wrapped in wikilink brackets;
   *  anchor-missing covers missing heading/block anchors without falling back
   *  to the full document) */
  /** #342 (P3-10) external card failure states: real network causes, never masked as missing files */
  'hover.errorWebDisabled': 'External link preview is not enabled (turn it on in the Vsidian settings page).',
  'hover.errorWebInvalidAddress': 'The target address was rejected by the safety policy (private network, loopback, credentials, or malformed URL).',
  'hover.errorWebTimeout': 'The target page timed out.',
  'hover.errorWebTooLarge': 'The target page exceeds the response size limit.',
  'hover.errorWebNotHtml': 'The target is not a parsable web page (non-HTML content).',
  'hover.errorWebRedirects': 'The target page redirected too many times.',
  'hover.errorWebUnreachable': 'The target page could not be reached (network error or error status).',
  /** #343 (P3-11) live page shape: fallback reasons (real known causes) and the honest note */
  'hover.webFrameDenied': 'Switched to summary card: this site restricts embedding (X-Frame-Options / CSP frame-ancestors). You can open it in your browser.',
  'hover.webFrameHttp': 'Switched to summary card: unencrypted HTTP pages cannot be embedded. You can open it in your browser.',
  'hover.webPageNote': 'The page loads locally inside this popup and connects to the target site and its third-party services without sharing your browser sign-in. Due to security restrictions, incomplete rendering cannot be detected — if it looks broken, switch to the summary card or open it in your browser.',
  'hover.webFallbackToCard': 'Show summary card',
  'hover.webOpen': 'Open',
  'hover.loading': 'Loading preview…',
  'hover.errorUnsupported': 'This link format cannot be previewed.',
  'hover.errorNoWorkspace': 'The current document is not in any workspace folder: link targets cannot be resolved for preview.',
  'hover.errorEscape': 'The link target points outside the workspace and cannot be previewed.',
  'hover.errorNotFound': 'Target not found: {target} (files are not created automatically).',
  'hover.errorAmbiguous': 'Multiple files share this name: {target} (add a path to specify).',
  'hover.errorPending': 'Workspace index is updating; {target} cannot be resolved yet.',
  'hover.errorAnchorConflict': 'Invalid link location: a line number and a heading/block target cannot be combined ({target} #{anchor}).',
  'hover.errorNonMarkdown': '{target} cannot be previewed here.',
  'hover.errorReadFailed': 'Failed to read the target document.',
  'hover.errorAnchorMissing': 'Heading or block "{anchor}" not found in {target}.',
  /** #337 PDF hover preview: invalid anchor syntax (page=0 / non-numeric /
   *  unknown key / duplicate key - never silently falls back to page 1; fix
   *  the link and retry) */
  'hover.errorAnchorInvalid': 'Invalid page number in {target}#{anchor} (must be a positive integer, such as #page=3).',
  'hover.errorWatchCapacity': 'Too many referenced notes are open. Close another preview or card, then reopen this one.',
  'hover.errorSourceExpired': 'The source note changed or closed. Reopen this reference to refresh it.',
  'hover.errorCycle': 'This note is already in the current reference path.',
  'hover.errorDepth': 'The reference depth limit has been reached.',
  'hover.errorBudget': 'The reference tree has reached its resource limit.',
  /** #340 (P3-08) readable-text admission and anchor error states: reported
   *  in place, never silently falling back to the top or truncating; {maxMb}
   *  is the per-file admission cap in MB; every failure can continue in the
   *  native editor via the popup header open action */
  'hover.errorTextBinary': '{target} is a binary file and cannot be previewed as text. Use the open button in the top-right corner to open it in the native editor.',
  'hover.errorTextEncoding': '{target} is not valid UTF-8 text and cannot be previewed reliably. Use the open button in the top-right corner, then "Reopen with Encoding" to pick the right encoding.',
  'hover.errorTextTooLarge': '{target} exceeds the per-file preview cap ({maxMb} MB); the full content is not read. Use the open button in the top-right corner to open it in the native editor.',
  'hover.errorTextLongLine': '{target} contains extremely long lines; loading stopped to keep the preview responsive (no truncated display). Use the open button in the top-right corner to open it in the native editor.',
  'hover.errorTextAnchorFormat': 'Invalid line anchor: #{anchor} (supports #line=N and #range=start-end with positive integers).',
  'hover.errorTextAnchorOrder': 'Invalid line range: #{anchor} (start line cannot exceed end line).',
  'hover.errorTextAnchorBounds': 'Line number out of range: #{anchor} (exceeds total lines in file).',
  'hover.errorTextAnchorOutside': 'Conflicting line anchor: #{anchor} (line must fall within the specified range).',
  /** #220 referenced Reading content: accessibility labels of the expand/
   *  collapse button of the note-properties section inside the hover popup
   *  (aria-label and title share the word; the button is the only operable
   *  entry, hovering the header row only reveals it) */
  /** #337 PDF hover rendering: page info line and render failure states
   *  (shown in place, never as host notifications; encrypted files prompt to
   *  open the original in a local reader - no password collection) */
  'hover.pdfPageInfo': 'Page {page} of {total}',
  /** #339 zoom feedback on the page-info line (achieved percent vs fit width) */
  'hover.pdfPageInfoZoom': 'Page {page} of {total} - {percent}%',
  /** #339 link-layer disabled tooltips (explicit security boundary) */
  'hover.pdfLinkExternalOnly': 'Only http(s) links can be opened in the browser from the preview',
  'hover.pdfLinkUnsupported': 'This link action is disabled in the preview (security restriction)',
  'hover.pdfLinkUnresolved': 'The link target could not be resolved',
  'hover.pdfErrorCorrupt': 'The PDF file is damaged or not a valid PDF; it cannot be previewed.',
  'hover.pdfErrorEncrypted': 'This PDF is encrypted and cannot be opened in the preview yet. Open the original file in a local PDF reader.',
  'hover.pdfErrorPageRange': 'Page {page} is out of range (this PDF has {total} pages).',
  'hover.pdfErrorResource': 'Failed to load or render the PDF resource; please retry.',
  'hover.pdfErrorLoadFailed': 'The PDF renderer failed to load (the extension installation may be incomplete).',
  'hover.content.fmExpand': 'Expand note properties',
  'hover.content.fmCollapse': 'Collapse note properties',
  /** #222 Reading embed cards: loading line and the open-target entry in the
   *  card header (aria-label and title share the word; opening reuses the
   *  existing Vsidian open behavior, never edits the embed source) */
  'embed.loading': 'Loading embedded note…',
  'embed.openTarget': 'Open target note',
  'embed.selectSource': 'Embed card — click to select source',
  /** P2-04 (#281) embed internal Live: mode toggle / save target / dirty dot
   *  and bind-failed / paused notes (tooltips share the same keys) */
  'embed.modeToLive': 'Edit inside embed (switch to live preview)',
  'embed.modeToReading': 'Switch to reading view',
  'embed.saveTarget': 'Save target note',
  'embed.dirtyDot': 'Target has unsaved changes',
  'embed.liveBindFailed': 'Cannot edit target note here (target unavailable or not Markdown).',
  'embed.livePaused': 'Sync paused: cannot sync safely due to a conflict; your edits are preserved.',
  /** P2-05 (#282) explicit close confirmation: close entry tooltip and the
   *  three-action dialog (cancel is the default focus; the file name and the
   *  document-level discard impact must be spelled out in the confirmation) */
  'embed.closeEditor': 'Close embed editor',
  'embed.closeDialogTitle': 'Close embed editor',
  'embed.closeDialogMessage': '{file} has unsaved changes.',
  'embed.closeDialogDiscardScope': 'Discarding restores the entire file to its saved content, including unsaved changes made in other views.',
  'embed.closeCancel': 'Cancel',
  'embed.closeSave': 'Save and close',
  'embed.closeDiscard': 'Discard changes and close',
  'embed.closeSaveFailed': 'Save failed (the file may be read-only); the current editing state is kept.',
  'embed.closeDiscardFailed': 'Discard failed; the current state is kept.',
  'embed.closeStale': 'The target changed while confirming; please confirm again.',

  /** P2-12 (#289) write-conflict three choices in the paused state row.
   *  The compare hover text is the user-specified wording, translated to
   *  match it word for word in meaning; discard only drops the input that
   *  failed to write (not a document-level rollback); cancel keeps the
   *  pause and the current input. */
  'embed.conflictCompareLabel': 'Compare and resolve',
  'embed.conflictCompareHint': 'Resolve the conflict in a diff view between the temporary copy and the conflicting version',
  'embed.conflictDiscardLabel': 'Discard my edits',
  'embed.conflictDiscardHint': 'Discard your unsynced edits in this embed and restore the current note content.',
  'embed.conflictCancelLabel': 'Cancel',
  'embed.conflictCancelHint': 'Keep the pause and the current input.',
  'embed.conflictReopenLabel': 'Choose again',
  'embed.conflictReopenHint': 'Show the conflict resolution choices again.',
  'embed.conflictCompareFailed': 'Failed to open the diff view. The current input is kept; you can retry.',

  /** 反链面板（#197：四态与条目；形态改版批次：工具栏/排序/搜索/页头） */
  'backlinks.label': 'Backlinks',
  'backlinks.panelTitle': 'Links to this file',
  'backlinks.toolbarLabel': 'Backlinks toolbar',
  'backlinks.sortBy': 'Sort',
  'backlinks.sortNameAsc': 'File name (A-Z)',
  'backlinks.sortNameDesc': 'File name (Z-A)',
  'backlinks.sortMtimeDesc': 'Modified (new to old)',
  'backlinks.sortMtimeAsc': 'Modified (old to new)',
  'backlinks.sortBirthDesc': 'Created (new to old)',
  'backlinks.sortBirthAsc': 'Created (old to new)',
  'backlinks.search': 'Search',
  'backlinks.searchPlaceholder': 'Search backlinks…',
  'backlinks.searchNoMatch': 'No matches',
  'backlinks.collapseAll': 'Collapse all',
  'backlinks.expandAll': 'Expand all',
  'backlinks.moreContext': 'More context',
  'backlinks.countLabel': '{n} backlinks',
  'backlinks.groupCount': '{n} links',
  'backlinks.empty': 'No backlinks',
  'backlinks.loading': 'Loading backlinks…',
  'backlinks.updating': 'Index updating…',
  'backlinks.error': 'Backlinks unavailable',
  'backlinks.errorNoWorkspace': 'Open a workspace to see backlinks',
  'backlinks.jumpTo': 'Jump to reference in {file} (line {n})',

  /** 出链面板（出链面板批次：四态与条目） */
  'outlinks.label': 'Outgoing links',
  'outlinks.panelTitle': 'Links in current note',
  'outlinks.countLabel': '{n} links',
  'outlinks.empty': 'No links',
  'outlinks.loading': 'Loading links…',
  'outlinks.updating': 'Index updating…',
  'outlinks.error': 'Outgoing links unavailable',
  'outlinks.errorNoWorkspace': 'Open a workspace to see outgoing links',
  'outlinks.jumpTo': 'Open {target}',

  /** #332: "Index maintenance" group title inside the Files and links page
   *  (#198: exclude patterns and maintenance ops; the former page title key
   *  is reused for the in-page group, page-level title uses filesLinksSection) */
  'indexMaintenance.title': 'Index maintenance',
  'indexMaintenance.patternsLabel': 'Exclude patterns',
  'indexMaintenance.patternsDescription': 'Glob patterns relative to each workspace root (supports **, *, ?, or plain folder names). Defaults to **/.git/** and **/node_modules/**; does not inherit VS Code search excludes or .gitignore. Excluded files are not scanned, though linked targets inside them stay indexed.',
  'indexMaintenance.addPattern': 'Add pattern',
  'indexMaintenance.removePattern': 'Remove pattern',
  'indexMaintenance.patternPlaceholder': 'e.g. drafts/**',
  'indexMaintenance.patternsAriaLabel': 'Exclude pattern list',
  'indexMaintenance.savePatterns': 'Save patterns',
  'indexMaintenance.resetPatterns': 'Restore defaults',
  'indexMaintenance.rebuild': 'Rebuild index',
  'indexMaintenance.cleanup': 'Clean workspace cache',
  'indexMaintenance.cancel': 'Cancel',
  'indexMaintenance.rebuildProgress': 'Rebuilding: {done} / {total} notes',
  'indexMaintenance.rebuilding': 'Rebuilding index…',
  'indexMaintenance.unavailable': 'No workspace is open. Patterns are still saved and will take effect once a workspace is opened.',
  'indexMaintenance.noticePatternsSaved': 'Exclude patterns saved; updating indexed files.',
  'indexMaintenance.noticePatternsInvalid': 'Some patterns were rejected ({detail}); the valid ones were saved.',
  'indexMaintenance.noticeRebuildDone': 'Index rebuilt from workspace files.',
  'indexMaintenance.noticeRebuildCancelled': 'Rebuild cancelled; the previous index stays in use.',
  'indexMaintenance.noticeRebuildFailed': 'Rebuild failed: {detail}',
  'indexMaintenance.noticeCleanupDone': 'Index cache cleaned; removed {count} outdated cache entries.',
  'indexMaintenance.noticeCleanupFailed': 'Cache cleanup failed: {detail}',

  /** 表格可见行控件 */
  'table.controls': 'Table controls',
  'table.fallback.extraColumns': 'Too many columns: {actual} here, {expected} in separator L{delimiterLine}. Escape any | inside a cell (including wikilink aliases) as \\|.',
  'table.fallback.missingColumns': 'Too few columns: {actual} here, {expected} in separator L{delimiterLine}. Add the missing | separators, including for empty cells.',
  'table.fallback.quoteDepth': 'Quote depth is {actual} here, but {expected} in the header. Check the leading > markers to match the header.',
  'table.fallback.containerDisabled': '"{setting}" is off in Experimental settings. Turn it on to render tables like this.',
  'table.fallback.delimiter': 'Missing or invalid separator row. Keep one separator row right below the header, with --- in each cell.',
  'table.fallback.header': 'Missing or extra header row. Keep one header row, followed directly by a separator row.',
  'table.fallback.structure': 'This row does not fit the table structure. Check whether it is in the same list or quote as the header.',
  'table.insertColumnRight': 'Add column on the right',
  'table.insertRowBelow': 'Add row at the bottom',
  'table.selectRow': 'Select or drag row {n}',
  'table.selectColumn': 'Select or drag column {n}',

  /** 代码块卡片 */
  'codeblock.copy': 'Copy code',
  'codeblock.expand': 'Expand code block',
  'codeblock.collapse': 'Collapse code block',
  'codeblock.wrapEnable': 'Enable word wrap',
  'codeblock.wrapDisable': 'Disable word wrap',

  /** 图形化代码块按钮组与图表弹窗（#111） */
  'graphic.editSource': 'Edit source',
  'graphic.popup': 'Open in popup',
  'graphic.popupZoomIn': 'Zoom in',
  'graphic.popupZoomOut': 'Zoom out',
  'graphic.popupReset': 'Reset zoom',
  'graphic.popupRefresh': 'Refresh',
  'graphic.popupExportSvg': 'Export as SVG',
  'graphic.popupExportPng': 'Export as PNG',
  'graphic.popupClose': 'Close',
  'graphic.exportPngUnavailable': 'PNG export is unavailable here; use SVG export instead.',
  'graphic.exportFailed': 'Diagram export failed',
  'graphic.exportSvgFilter': 'SVG file',
  'graphic.exportPngFilter': 'PNG image',
  'graphic.popupExportImage': 'Save a copy of the original image',
  'graphic.popupExportImageDisabled': 'External images cannot be exported; save a workspace copy first.',
  'graphic.imageExportFailed': 'Image export failed',

  /** Image resize handle (#636): accessible label, drag readout, Shift hint */
  'imageResize.handleAria': 'Resize image',
  'imageResize.readout': '{width} × {height}',
  'imageResize.toast.shiftHint': 'Hold Shift to resize width and height independently',

  /** 图片/公式/任务/Mermaid 装饰与错误占位 */
  'decor.taskCheck': 'Check task',
  'decor.taskUncheck': 'Uncheck task',
  'decor.emptyCell': 'Empty cell',
  'decor.tableCellInput': 'Table cell input',
  'decor.mathError': 'Math failed to parse: source text is shown; move the cursor in to edit',
  'decor.imageError': 'Image failed to load ({reason}). Click to retry',
  'decor.imageNotFound': 'Image not found (file missing or deleted). Click to retry',
  'decor.imageInaccessible': 'Image inaccessible (remote connection or permission issue). Click to retry',
  'imageAccess.outside': 'This image is outside the allowed folder',
  'imageAccess.allow': 'Allow access',
  'permissions.title': 'Permissions',
  'permissions.manage': 'Manage permissions',
  'permissions.description': 'Review which notes can read external resources or run programs. Grants apply only on this host.',
  'permissions.host': 'Host: {host}',
  'permissions.read': 'File and resource access',
  'permissions.execute': 'External programs',
  'permissions.emptyRead': 'No external files or folders have been approved.',
  'permissions.emptyExecute': 'No external programs have been approved.',
  'permissions.images': 'Vsidian images',
  'permissions.consumer': 'Used by: {name}',
  'permissions.target.file': 'Read file',
  'permissions.target.directory': 'Read folder and subfolders',
  'permissions.target.program': 'Run program',
  'permissions.scope.note': 'This note only',
  'permissions.scope.directory': 'Source folder and subfolders',
  'permissions.scope.workspace': 'Workspace folder',
  'permissions.scope.global': 'All notes on this host',
  'permissions.source': 'Source: {scope}',
  'permissions.original': 'Original note',
  'permissions.expand': 'Allow more notes…',
  'permissions.revoke': 'Revoke',
  'permissions.confirm': 'Allow more notes to use this permission?',
  'permissions.detail': 'Host: {host}\nUsed by: {consumer}\nOriginal note: {source}\n\nNew scope: {scope}\n{operation}: {target}',
  'permissions.accept': 'Allow more notes',
  'permissions.saveFailed': 'Could not save permissions. The previous grants have been restored.',
  'imageAccess.save': 'Save this note before loading relative images',
  'imageAccess.unsafe': 'Check the image format and the file’s actual path',
  'imageAccess.large': 'Images over 12 MB cannot be loaded here',
  'imageAccess.confirm': 'Allow Vsidian to read an external image for this note?',
  'rendererAccess.confirm': 'Allow {consumer} to read an external file for this note?',
  'rendererAccess.detail': 'Host: {host}\nThis note only: {source}\nFile: {target}\n\nAllowing the folder also lets this add-on read other files in this folder and its subfolders for this note:\n{directory}',
  'imageAccess.detail': 'Host: {host}\nThis note only: {source}\nImage file: {target}\n\nAllowing the folder also lets this note read images in this folder and its subfolders:\n{directory}',
  'imageAccess.once': 'Allow once',
  'imageAccess.file': 'Always allow this file',
  'imageAccess.directory': 'Always allow this folder',
  'decor.unknownReason': 'unknown reason',
  'decor.mermaidUnavailable': 'Diagram renderer unavailable (mermaid.js failed to load)',
  'decor.mermaidError': 'Diagram failed to render: {message}',

  // ---- frontmatter.（#140 表格卡片：标题栏、修改按钮与 Popover 编辑）----
  /** 卡片标题栏文字（对齐 Obsidian Properties 面板） */
  'frontmatter.title': 'Properties',
  /** 标题栏右上角「修改」按钮（打开属性编辑 Popover） */
  'frontmatter.edit': 'Edit',
  /** 标题栏折叠 chevron：收起键值行区（与代码块折叠同交互） */
  'frontmatter.collapse': 'Collapse properties',
  'frontmatter.expand': 'Expand properties',
  /** 降级源码态轻提示（#424：首围栏行上方一行浅色小字） */
  'frontmatter.degradedHint': 'Complex YAML shown as source',
  /** Popover 容器 aria 标签 */
  'frontmatter.popoverAriaLabel': 'Edit YAML properties',
  'frontmatter.sourceLabel': 'YAML source',
  'frontmatter.delete': 'Delete properties',
  'frontmatter.removeConfirm': 'Confirm delete',
  'frontmatter.save': 'Save',
  'frontmatter.cancel': 'Cancel',
  'frontmatter.discard': 'Discard',
  'frontmatter.unsaved': 'Unsaved YAML changes',
  'frontmatter.unsavedDetail': 'Save the draft, discard your changes, or keep editing.',
  'frontmatter.externalChanged': 'The document has changed outside this editor.',
  'frontmatter.externalHeadChanged': 'The document has changed outside this editor. Reload to replace the draft with the current YAML.',
  'frontmatter.reload': 'Reload',
  'frontmatter.errorAt': 'Line {line}, column {column}: {reason}',
  'frontmatter.errorFence': 'A standalone YAML fence is not allowed here.',
  'frontmatter.errorRoot': 'YAML must be a key–value mapping or empty.',
  'frontmatter.errorTooLong': 'The properties block, including its fences, cannot exceed {limit} bytes.',
  'frontmatter.empty': 'No properties yet',

  // ---- #97 manifest NLS（命令 title 与 displayName/description 生成源）----
  // 工具条 24 条命令直接复用上方 format.* 既有键（FORMAT_OPERATIONS 的
  // titleKey，见 scripts/genNls.mjs 映射）；其余命令的键按 id 推导：
  // onegayi.vsidian.<suffix> → command.<suffix>.title（既有唯一键
  // command.table.create.title 天然吻合该规则，单轨收编，不留双轨）。
  // 这些 command.* 键同时是 KEYBINDING_OPERATIONS extra/UI 源操作名的
  // titleKey（快捷键页与命令面板同源，无第二套文案）；例外是三态切换
  // 三命令（#232）：manifest title 改归属句式，操作名拆到 operation.* 独立键。
  /** 扩展市场 displayName / description（含 customEditors displayName 同源） */
  'manifest.displayName': 'Vsidian',
  'manifest.description': 'Obsidian-like Markdown editing with live preview and reading views',
  /** T08 (#628): companion executor extension (second VSIX of the dual-package
   *  distribution) — marketplace display and bundled README generated from the
   *  dictionaries by scripts/packageExecutor.mjs; no hand-written JSON */
  'executor.manifest.displayName': 'Vsidian PDF Export Executor',
  'executor.manifest.description': 'Companion extension for PDF generation in Vsidian remote sessions (Remote SSH): renders PDFs with your locally installed browser and saves them locally. Install alongside the main Vsidian extension.',
  'executor.readme.body': 'This extension handles local PDF generation during Remote SSH sessions: documents and resources are read from the remote workspace, PDFs are produced by your locally installed Chrome/Edge, and files are saved to your local machine. It is invoked only by the main Vsidian extension in remote sessions; no separate setup is needed.',

  'command.toggleViewMode.title': 'Switch to the next view mode',
  /** #232 归属句式：editor/title 三态切换命令的 manifest title（genNls 生成源），
   *  与快捷键注册表的无前缀操作名键（operation.*）拆键分持 */
  'command.mode.toReading.title': 'Switch Vsidian to reading view',
  'command.mode.toSource.title': 'Switch Vsidian to source mode',
  'command.mode.toLive.title': 'Switch Vsidian to live preview',
  /** #232 拆键：三态切换的无前缀操作名（keybindings 注册表 titleKey，
   *  快捷键页显示不带品牌名；值即拆键前原文案） */
  'operation.toReading': 'Switch to reading view',
  'operation.toSource': 'Switch to source mode',
  'operation.toLive': 'Switch to live preview',
  /** #141 dual-state toggle (live↔reading; shared by toolbar button and Ctrl+Q) */
  'command.mode.toggleDualView.title': 'Toggle reading/live preview',
  'command.find.title': 'Find (in the editor)',
  'command.find.next.title': 'Next match',
  'command.find.previous.title': 'Previous match',
  'command.find.replace.title': 'Replace (in the editor)',
  'command.find.replaceNext.title': 'Replace next match',
  'command.find.replaceAll.title': 'Replace all matches',
  'command.table.create.title': 'Create a table',
  'command.table.insertRowAbove.title': 'Table: insert row above',
  'command.table.insertRowBelow.title': 'Table: insert row below',
  'command.table.deleteRow.title': 'Table: delete row',
  'command.table.insertColumnLeft.title': 'Table: insert column left',
  'command.table.insertColumnRight.title': 'Table: insert column right',
  'command.table.deleteColumn.title': 'Table: delete column',
  'command.openSettings.title': 'Open settings',
  'command.markdownExport.currentDocument.title': 'Export current note as standard Markdown',
  'command.markdownExport.workspace.title': 'Export current workspace as standard Markdown',
  'command.markdownExport.folder.title': 'Export folder as standard Markdown',
  'host.markdownExport.outputChannel': 'Vsidian Markdown Export',
  'host.markdownExport.markdownFilter': 'Markdown',
  'host.markdownExport.saveLabel': 'Export',
  'host.markdownExport.openFile': 'Open export',
  'host.markdownExport.openFolder': 'Open folder',
  'host.markdownExport.showLog': 'Show log',
  'host.markdownExport.untrusted': 'Trust this workspace before exporting a Markdown copy.',
  'host.markdownExport.noDocument': 'Open a .md note before exporting.',
  'host.markdownExport.unsupportedSource': 'Only notes with a .md extension can be exported (.markdown files are not supported).',
  'host.markdownExport.noWorkspace': 'Open the folder containing this note as a workspace to resolve its links and embeds.',
  'host.markdownExport.dirty': 'Save the current note before exporting.',
  'host.markdownExport.busy': 'A Markdown export is already running. Wait for it to finish or cancel it first.',
  'host.markdownExport.differentFileSystem': 'Cannot save to the selected location. Choose a folder on the same machine as the workspace (in Remote SSH, switch back to the remote folder).',
  'host.markdownExport.differentFolder': 'Relative links still use the original note\'s folder. They may break in a different folder. Linked notes and attachments will not be copied.',
  'host.markdownExport.confirmDifferentFolder': 'Export anyway',
  'host.markdownExport.sourceMissing': 'The source note is no longer available in this workspace.',
  'host.markdownExport.outsideVault': 'Cannot export because "{path}" points outside the current vault or workspace. Remove the link or move the target inside, then try again.',
  'host.markdownExport.invalidDestination': 'Choose a destination file ending in .md or .markdown.',
  'host.markdownExport.destinationExists': 'The selected file already exists. Choose a new name. No files were overwritten.',
  'host.markdownExport.engineUnavailable': 'Could not load the Markdown export component. Reinstall Vsidian.',
  'host.markdownExport.skipped': 'This note was skipped and not exported. See the log for details.',
  'host.markdownExport.failed': 'Could not export the Markdown note. See the log for details.',
  'host.markdownExport.completed': 'Exported {name}.',
  'host.markdownExport.completedWithWarnings': 'Exported {name}. Warnings: {count}.',
  'host.markdownExport.progress': 'Files processed: {completed} / {total}',
  'host.markdownExport.singleNoteEmbedDegraded': 'Embedded drawing kept as a link in the single-note export: {path}',
  'host.markdownExport.embedConversionDisabled': 'Embedded drawing conversion is off: "{path}". {fallback}',
  'host.markdownExport.embedConverterUnavailable': 'No enabled add-on can convert "{path}". {fallback}',
  'host.markdownExport.embedConversionFailed': 'Could not convert "{path}": {reason}. {fallback}',
  'host.markdownExport.embedOutsideScope': 'Embedded drawing "{path}" is outside the export folder; embeds keep display text only, without a link.',
  'host.markdownExport.embedFallbackCompanion': 'Embeds and wikilinks fall back to the retained companion "{companion}".',
  'host.markdownExport.embedFallbackText': 'Embeds and wikilinks keep display text only, without a link.',
  'host.markdownExport.diagramFormatFallback': '{path}: used {to} because {from} was unavailable.',
  'host.markdownExport.fenceConversionFailed': '{path}: could not render the {language} code block; kept the source. {reason}',
  'host.markdownExport.diagramAlt': 'Diagram ({language})',
  'host.markdownExport.mermaidTitle': 'Mermaid export',
  'host.markdownExport.mermaidRendering': 'Rendering diagrams for export…',
  'host.markdownExport.mermaidWorkerUnavailable': 'The Mermaid export renderer is unavailable.',
  'host.markdownExport.mermaidRenderFailed': 'Render error: {reason}',
  'host.markdownExport.directoryNoWorkspace': 'Open a workspace folder before exporting.',
  'host.markdownExport.folderOutsideWorkspace': 'Choose a folder inside a trusted workspace to export.',
  'host.markdownExport.directorySourceMissing': 'The export source is no longer an accessible folder.',
  'host.markdownExport.invalidDirectoryDestination': 'Choose an existing, accessible destination folder.',
  'host.markdownExport.destinationInsideSource': 'Choose a destination outside the source folder and its workspace or vault.',
  'host.markdownExport.directoryOutputExists': 'The export subfolder already exists, or the destination folder changed during export. Choose another folder; nothing was overwritten.',
  'host.markdownExport.directoryFailed': 'Could not export the folder. See the log for details.',
  'host.markdownExport.directoryFailedFiles': 'Export did not complete and no files were written to the destination ({failed} failed, {skipped} skipped). See the log for details.',
  'host.markdownExport.directoryCompleted': 'Exported to {name}. Files written: {written}/{total}; skipped: {skipped}; warnings: {warnings}.',
  'host.markdownExport.addonFault': 'The export converter from add-on {addon} failed while {phase}.',
  'host.markdownExport.addonFaultPhaseMatches': 'matching files',
  'host.markdownExport.addonFaultPhaseCreateSession': 'starting the converter',
  'host.markdownExport.addonFaultPhaseConvert': 'converting a diagram',
  'host.markdownExport.addonFaultPhaseDispose': 'cleaning up',
  'host.markdownExport.diagramProgress': 'Scanning and converting drawings: {index} / {total}',
  'host.markdownExport.activeWorkspace': 'Active document workspace',
  'host.markdownExport.chooseWorkspace': 'Choose the workspace folder to export',
  'host.markdownExport.chooseSourceFolder': 'Choose a folder to export',
  'host.markdownExport.selectFolder': 'Select folder',
  'host.markdownExport.chooseDestination': 'Choose where to save the Markdown export',
  'host.markdownExport.confirmSavedVersions': 'Export saved versions',
  'host.markdownExport.directoryDirtyOne': '1 file in the current vault has unsaved changes. Export the saved version without changing your edits?',
  'host.markdownExport.directoryDirty': '{count} files in the current vault have unsaved changes. Export the saved versions without changing your edits?',
  'host.markdownExport.confirmSubdirectory': 'Create subfolder and export',
  'host.markdownExport.createSubdirectory': 'The destination is not empty. Export into a new subfolder named {name}?',
  /** T01（#621）PDF 导出：打开当前文档导出模态（只读操作，默认不绑定） */
  'command.pdfExport.currentDocument.title': 'Export current document to PDF',
  /** T03（#623）选区导出：当前选区（支持多选区）导出为 PDF（只读操作，
   *  仅实时预览有选区语义，默认不绑定） */
  'command.pdfExport.selection.title': 'Export current selection to PDF',
  /** T04 (#624) PDF batch export: open the batch list modal (read-only, unbound by default) */
  'command.pdfExport.batch.title': 'Batch export Markdown to PDF',
  /** T06 (#626) PDF merge export: open the merge list modal (read-only, unbound by default) */
  'command.pdfExport.merge.title': 'Merge Markdown into one PDF',
  /** T01（#621）无活动 Vsidian 文档时的命令提示 */
  'host.pdfExportNoActiveDocument':
    'Open a Markdown document in Vsidian first, then export it to PDF.',
  /** T03（#623）无有效选区时的入口提示（不开模态，不触发全文导出） */
  'host.pdfExportSelectionEmpty':
    'Nothing is selected. Select the content to export in live preview first.',
  /** T03（#623）阅读模式下的选区导出入口提示（阅读只读无选区交互语义） */
  'host.pdfExportSelectionLiveOnly':
    'Selection export works in live preview: switch to live preview, select content, then export.',
  /** #128 CSS 片段刷新命令（快捷键页与命令面板同源） */
  'command.cssSnippets.refresh.title': 'CSS snippets: reload',
  /** #131 暂停/恢复全部片段命令 */
  'command.cssSnippets.pause.title': 'CSS snippets: pause all',
  'command.cssSnippets.resume.title': 'CSS snippets: resume',
  /** #198 索引维护命令（设置页按钮与命令面板共用入口；默认未绑定，
   *  评估记录见 docs/specs/keybindings.md） */
  'command.index.rebuild.title': 'Index: rebuild index',
  'command.index.cleanup.title': 'Index: clean workspace cache',
  /** #318: search reveal (unbound by default; see docs/specs/keybindings.md) */
  'command.searchReveal.locate.title': 'Reveal selected search result',
  /** #638 go to line (default Ctrl+G; see docs/specs/keybindings.md) */
  'command.gotoLine.title': 'Go to line',
  'command.ui.sidebarToggle.title': 'Expand or collapse the right sidebar',
  'command.ui.workspaceFilesToggle.title': 'Expand or collapse the left sidebar',
  'workspaceFiles.expand': 'Expand the left sidebar',
  'workspaceFiles.collapse': 'Collapse the left sidebar',
  'workspaceFiles.title': 'Files',
  'workspaceFiles.opened': 'Open editors',
  'workspaceFiles.resizeWidth': 'Resize the files sidebar',
  'workspaceFiles.resizeOpened': 'Resize the open editors list',
  'workspaceFiles.closeTab': 'Close {name}',
  'workspaceFiles.workspace': 'Workspace',
  'workspaceFiles.loading': 'Loading workspace files…',
  'workspaceFiles.noFolder': 'No workspace folder is open',
  'workspaceFiles.unreadable': 'Could not read this folder',
  'workspaceFiles.createFile': 'New file',
  'workspaceFiles.createFolder': 'New folder',
  'workspaceFiles.exportMarkdown': 'Export as standard Markdown',
  'workspaceFiles.refresh': 'Refresh file tree',
  'workspaceFiles.collapseAll': 'Collapse all folders',
  'workspaceFiles.manage': 'More actions for {name}',
  'workspaceFiles.openFile': 'Open',
  'workspaceFiles.expandFolder': 'Expand folder',
  'workspaceFiles.collapseFolder': 'Collapse folder',
  'workspaceFiles.rename': 'Rename',
  'workspaceFiles.trash': 'Move to Trash',
  'workspaceFiles.chooseFolder': 'Choose a workspace folder',
  'workspaceFiles.filePrompt': 'Enter a file name (e.g. Note.md)',
  'workspaceFiles.folderPrompt': 'Enter a folder name',
  'workspaceFiles.renamePrompt': 'Enter a new name',
  'workspaceFiles.invalidName': 'Enter a single valid file or folder name, without a path.',
  'workspaceFiles.exists': 'An item named {name} already exists here.',
  'workspaceFiles.trashFilePrompt': 'Move "{name}" to the Trash?',
  'workspaceFiles.trashFolderPrompt': 'Move "{name}" and all of its contents to the Trash?',
  'workspaceFiles.dirty': 'Save changes in "{name}" before moving it to the Trash.',
  'workspaceFiles.operationFailed': 'Could not complete the file operation: {reason}',
  'workspaceFiles.storageFailed': 'Could not remember whether the left sidebar is open.',
  'command.ui.outlineToggle.title': 'Show or hide the outline',
  'command.ui.outlineSearch.title': 'Search headings',
  'command.ui.outlineJumpBottom.title': 'Jump to end of note',
  'command.ui.outlineReset.title': 'Reset outline',
  'command.ui.outlineCollapseAll.title': 'Collapse all outline headings',
  'command.ui.outlineExpandAll.title': 'Expand all outline headings',
  /** #197 反链面板：双模式 UI 操作，默认未绑定（评估记录见 keybindings.md） */
  'command.ui.backlinksToggle.title': 'Show or hide the backlinks panel',
  /** 出链面板：双模式 UI 操作，默认未绑定（评估记录见 keybindings.md） */
  'command.ui.outlinksToggle.title': 'Show or hide the outgoing links panel',
  /** #208 refresh embedded resources command (toolbar button and keybinding/command palette share it) */
  'command.editor.toggleMinimap.title': 'Toggle Minimap',
  'command.editor.refresh.title': 'Refresh embedded resources',
  /** #237 multi-cursor: add a cursor on the line above/below (live preview only; Alt+click adds at the pointer) */
  'command.editor.addCursorAbove.title': 'Add cursor above',
  'command.editor.addCursorBelow.title': 'Add cursor below',
  /** VSCode 编辑器操作族：视口按行滚动 / 在上方、下方插入空行（实时预览，默认键对齐 VSCode） */
  'command.editor.scrollLineUp.title': 'Scroll line up',
  'command.editor.scrollLineDown.title': 'Scroll line down',
  'command.editor.insertLineAbove.title': 'Insert line above',
  'command.editor.insertLineBelow.title': 'Insert line below',
  'command.editor.moveLineUp.title': 'Move line up',
  'command.editor.moveLineDown.title': 'Move line down',
  /** #221 preview the link at the cursor/focus (manual hover-popup open; keyboard enters the popup and Esc returns) */
  'command.ui.hoverPreviewLink.title': 'Preview the current link',
  'command.ui.hoverPdfPageNext.title': 'PDF preview: next page',
  'command.ui.hoverPdfPagePrev.title': 'PDF preview: previous page',
  /** #339 PDF zoom trio (read-only preview presentation; unbound by default) */
  'command.ui.hoverPdfZoomIn.title': 'PDF preview: zoom in',
  'command.ui.hoverPdfZoomOut.title': 'PDF preview: zoom out',
  'command.ui.hoverPdfZoomReset.title': 'PDF preview: fit width',
  'command.ui.embedToggleMode.title': 'Toggle embedded note view mode',
  /** P2-10 reference Live action entries (save target / explicit close / conflict trio; all unbound by default) */
  'command.embed.saveTarget.title': 'Save focused embedded note',
  'command.embed.close.title': 'Close focused embedded editor',
  'command.conflict.compare.title': 'Compare and resolve',
  'command.conflict.discard.title': 'Discard my edits',
  'command.conflict.cancel.title': 'Cancel conflict choice',

  // ---- #159 锚点跳转（块引用定位与本文件锚点）----
  /** 块 id 缺失提示（与标题缺失同款「打开后提示」行为） */
  'host.wikilinkBlockMissing': 'Opened {link}, but the block ID "^{blockId}" was not found (block IDs are ^id markers at the end of a block).',
  /** #340 (P3-08) invalid-anchor notice for text-target wikilink jumps (still opened natively at the top) */
  'host.wikilinkTextAnchorInvalid': 'Opened {link}, but the line anchor "#{anchor}" is invalid (supports #line=N and #range=start-end with valid line numbers).',

  // ---- #160 普通链接锚点定位（host 通知）----
  'host.linkAnchorMissing':
    'Opened {href}, but the heading "{heading}" was not found (matching ignores extra whitespace and letter case).',

  // ---- #161 image paste (setting entries + host notifications) ----
  'setting.imagePaste.title': 'Auto-save pasted images',
  'setting.imagePaste.description': 'When pasting an image in live preview, save it to the configured folder and insert an image link at the cursor.',
  'setting.imagePasteLocation.title': 'Image save location',
  'setting.imagePasteLocation.description': 'Choose where pasted images are saved: in the same folder as the note, in a subfolder under the workspace root, or in a subfolder relative to the current note (the subpath applies to the last two modes only).',
  'setting.imagePasteLocationSameDir': 'Same folder as the file',
  'setting.imagePasteLocationWorkspaceRoot': 'Relative to workspace root',
  'setting.imagePasteLocationRelativeToFile': 'Relative to current file',
  'setting.imagePasteSubpath.title': 'Image subpath',
  'setting.imagePasteSubpath.description': 'Subfolder used with workspace-root or relative-to-file modes. Absolute paths and parent paths (..) are not allowed.',
  'setting.imagePasteLinkFormat.title': 'Pasted image link format',
  'setting.imagePasteLinkFormat.description': 'Link syntax inserted after pasting an image. Wikilink embeds use ![[relative path]] and automatically remove unsupported characters (such as #^[]) from the saved file name.',
  'setting.imagePasteLinkFormatMarkdown': 'Markdown link',
  'setting.imagePasteLinkFormatWikilink': 'Wikilink embed',
  // ---- Export settings: standard Markdown ----
  'setting.markdownExportConvertEmbeddedDrawings.title': 'Convert embedded drawings',
  'setting.markdownExportConvertEmbeddedDrawings.description': 'In workspace and folder exports, turn supported embedded drawings (such as Excalidraw) into images using an enabled add-on. Single-note exports keep them as links.',
  'setting.markdownExportRenderMermaid.title': 'Render Mermaid',
  'setting.markdownExportRenderMermaid.description': 'In workspace and folder exports, turn Mermaid code blocks into images. When off or in single-note exports, keep the code blocks.',
  'setting.markdownExportDiagramFormat.title': 'Diagram format',
  'setting.markdownExportDiagramFormat.description': 'Choose the preferred image format for converted drawings and Mermaid diagrams in workspace and folder exports.',
  'setting.markdownExportDiagramFormatSvg': 'SVG',
  'setting.markdownExportDiagramFormatPng': 'PNG',
  'setting.markdownExportDiagramTheme.title': 'Diagram theme',
  'setting.markdownExportDiagramTheme.description': 'Choose the colors for generated images in workspace and folder exports without changing the editor theme.',
  'setting.markdownExportDiagramThemeLight': 'Light',
  'setting.markdownExportDiagramThemeDark': 'Dark',
  'setting.markdownExportDiagramThemeFollow': 'Match current theme',
  'setting.markdownExportComments.title': 'Obsidian comments',
  'setting.markdownExportComments.description': 'Choose how to handle comments marked with %%.',
  'setting.markdownExportCommentsKeep': 'Keep as written',
  'setting.markdownExportCommentsConvert': 'Convert to HTML comments',
  'setting.markdownExportCommentsStrip': 'Remove comments',
  'setting.markdownExportFrontmatter.title': 'YAML properties',
  'setting.markdownExportFrontmatter.description': 'Choose whether the exported copy includes the YAML properties at the start of the document. "Automatic" keeps them only when non-empty.',
  'setting.markdownExportFrontmatterAuto': 'Automatic',
  'setting.markdownExportFrontmatterAlways': 'Always keep',
  'setting.markdownExportFrontmatterNever': 'Never keep',
  // ---- Export settings: PDF ----
  'setting.pdfExportBrowserPath.title': 'Browser for PDF export',
  'setting.pdfExportBrowserPath.description':
    'Path of the Chrome or Edge executable used to generate PDFs. Leave empty to detect an installed browser automatically.',
  'setting.pdfExportPaper.title': 'Default paper size',
  'setting.pdfExportPaper.description': 'Paper size preselected when the export dialog opens.',
  'setting.pdfExportOrientation.title': 'Default orientation',
  'setting.pdfExportOrientation.description': 'Page orientation preselected when the export dialog opens.',
  'setting.pdfExportMargin.title': 'Default margins (mm)',
  'setting.pdfExportMargin.description': 'Page margins preselected when the export dialog opens (0–50 mm).',
  'setting.pdfExportScale.title': 'Default scale',
  'setting.pdfExportScale.description': 'Print scale preselected when the export dialog opens (0.1–2, where 1 is 100%).',
  'setting.pdfExportCustomWidth.title': 'Default custom paper width (mm)',
  'setting.pdfExportCustomWidth.description': 'Paper width preselected when paper size is Custom (20–558 mm).',
  'setting.pdfExportCustomHeight.title': 'Default custom paper height (mm)',
  'setting.pdfExportCustomHeight.description': 'Paper height preselected when paper size is Custom (20–558 mm).',
  'setting.pdfExportHeader.title': 'Default header',
  'setting.pdfExportHeader.description': 'Whether the header is enabled by default when the export dialog opens.',
  'setting.pdfExportHeaderTitle.title': 'Default: show document title in header',
  'setting.pdfExportHeaderTitle.description': 'Show the document title in the header when it is enabled.',
  'setting.pdfExportHeaderDate.title': 'Default: show export date in header',
  'setting.pdfExportHeaderDate.description': 'Show the export date in the header when it is enabled.',
  'setting.pdfExportPageNumber.title': 'Default page numbers',
  'setting.pdfExportPageNumber.description': 'Whether footer page numbers are enabled by default when the export dialog opens.',
  'setting.pdfExportPageNumberPosition.title': 'Default page number position',
  'setting.pdfExportPageNumberPosition.description': 'Alignment of the page number inside the footer.',
  'setting.pdfExportPageNumberPositionLeft': 'Footer left',
  'setting.pdfExportPageNumberPositionCenter': 'Footer center',
  'setting.pdfExportPageNumberPositionRight': 'Footer right',
  'setting.pdfExportBookmarks.title': 'Default heading bookmarks',
  'setting.pdfExportBookmarks.description': 'Whether PDF bookmarks for headings are enabled by default when the export dialog opens.',
  'host.imagePasteInvalidLocation': 'Pasted image was not saved: the configured subpath "{subpath}" is invalid (absolute paths and ".." are not allowed).',
  'host.imagePasteNoWorkspaceFallback': 'No workspace folder is open; the pasted image was saved next to the current file.',
  'host.imagePasteWriteFailed': 'Failed to save the pasted image.',

  // ---- #556 Internal link type (three-mode enum; zh copy is user-given) ----
  'setting.linkInsertPathType.title': 'Internal link type',
  'setting.linkInsertPathType.description': 'The kind of file path inserted inside "[[ ]]" when linking to another file from a note.',
  'setting.linkInsertPathTypeShortest': 'Shortest form whenever possible',
  'setting.linkInsertPathTypeRelative': 'Relative to the current note',
  'setting.linkInsertPathTypeAbsolute': 'Absolute file system path',

  // ---- #183 统一右键菜单（Live 正文全域接管；块链接两项自 #162 迁入）----
  /** 右键菜单：标题行命中的额外项（拼 [[笔记名#标题]]，标题取行面文本） */
  'contextMenu.copyHeadingLink': 'Copy heading link',
  /** 右键菜单/快捷键共用项（拼 [[笔记名#^块id]]，无 id 时先自动补写） */
  'contextMenu.copyBlockLink': 'Copy block link',
  /** 簇 2 父项：行内文本格式子菜单 */
  'contextMenu.textFormat': 'Text format',
  /** 簇 2 父项：段落结构子菜单（列表/标题/引用） */
  'contextMenu.paragraphStyle': 'Paragraph style',
  /** 簇 2 父项：插入子菜单（表格/分隔线/代码块/数学块） */
  'contextMenu.insert': 'Insert',
  /** 剪贴板四项（键位沿用 CM6 默认，提示列固定显示） */
  'contextMenu.cut': 'Cut',
  'contextMenu.copy': 'Copy',
  'contextMenu.paste': 'Paste',
  'contextMenu.selectAll': 'Select all',
  /** #439 链接场景三项（链接文字命中的簇首上下文动作；措辞与块链接两项
   *  区分——address 是链接目标、text 是显示文字，不泛称 "copy link"） */
  'contextMenu.openLink': 'Open link',
  'contextMenu.copyLinkAddress': 'Copy link address',
  'contextMenu.copyLinkText': 'Copy link text',
  /** #439 链接场景三项的键位入口操作名（目标 = 光标处链接命中；默认未
   *  绑定——Ctrl+click 是鼠标语义主入口） */
  'command.link.open.title': 'Open link at cursor',
  'command.link.copyAddress.title': 'Copy link address at cursor',
  'command.link.copyText.title': 'Copy link display text at cursor',
  /** #438 图形专属簇（右键菜单项；只读/导出，编辑入口仍收敛于 edit 按钮） */
  'contextMenu.graphicPopup': 'Open in popup',
  'contextMenu.graphicExportSvg': 'Export as SVG',
  'contextMenu.graphicExportPng': 'Export as PNG',
  'contextMenu.graphicCopySource': 'Copy source',
  /** 块级原生 HTML（#567/T02；#742 起渲染区受点击保护，入口只剩按钮与光标移入） */
  'html.blockTooltip': 'HTML block — move the cursor in or use the button to edit source',
  /** 命令面板/快捷键页操作名（keybindings 注册表 titleKey） */
  'command.block.copyLink.title': 'Copy link to current block',
  // ---- #438 图形块场景簇四操作（右键菜单项的键位评估记录；默认未绑定） ----
  'command.graphic.popup.title': 'Open graphic at cursor in popup',
  'command.graphic.exportSvg.title': 'Export graphic at cursor as SVG',
  'command.graphic.exportPng.title': 'Export graphic at cursor as PNG',
  'command.graphic.copySource.title': 'Copy source of graphic at cursor',
  // ---- #567（T02）块级 HTML 源码编辑操作（默认未绑定，仅 Live 正文） ----
  'command.html.editSource.title': 'Edit current HTML source',

  // ---- #437 表格专属右键簇（tableOps；复制语义沿区域复制口径）----
  /** 表格簇：结构六操作（复用键位注册表既有 id，提示列自动派生） */
  'contextMenu.table.insertRowAbove': 'Insert row above',
  'contextMenu.table.insertRowBelow': 'Insert row below',
  'contextMenu.table.insertColumnLeft': 'Insert column left',
  'contextMenu.table.insertColumnRight': 'Insert column right',
  'contextMenu.table.deleteRow': 'Delete row',
  'contextMenu.table.deleteColumn': 'Delete column',
  /** 表格簇：删除表格（整表层）与选择三项（{n} = 命中行列序号，1 基） */
  'contextMenu.table.deleteTable': 'Delete table',
  'contextMenu.table.selectRow': 'Select row {n}',
  'contextMenu.table.selectColumn': 'Select column {n}',
  'contextMenu.table.selectTable': 'Select whole table',
  /** 表格簇：复制表格 Markdown（活跃格区含命中格 → 格区，否则整表） */
  'contextMenu.table.copyMarkdown': 'Copy table as Markdown',
  /** 表格簇：引用层级两项（blockquote-table 三轮职能转移项） */
  'contextMenu.table.removeQuote': 'Remove quote level',
  'contextMenu.table.addQuote': 'Add quote level',
  /** 表格簇新命令的操作注册表 titleKey（默认未绑定；删除/层级为写操作） */
  'command.table.deleteTable.title': 'Table: delete table',
  'command.table.selectRow.title': 'Table: select row',
  'command.table.selectColumn.title': 'Table: select column',
  'command.table.selectTable.title': 'Table: select whole table',
  'command.table.copyMarkdown.title': 'Table: copy as Markdown',
  'command.table.quoteRemove.title': 'Table: remove quote level',
  'command.table.quoteAdd.title': 'Table: add quote level',

  // ---- #239 中文分词词级移动（操作注册表 + 设置页分页 + 宿主通知）----
  /** 词级移动四操作（默认 ctrl+方向 / alt+方向（mac 词移动惯例）；
   *  Shift 变体单列操作——扩选注册） */
  'command.wordMotion.cursorLeft.title': 'Move left by one word (CJK-aware)',
  'command.wordMotion.cursorRight.title': 'Move right by one word (CJK-aware)',
  'command.wordMotion.selectLeft.title': 'Select left by one word (CJK-aware)',
  'command.wordMotion.selectRight.title': 'Select right by one word (CJK-aware)',
  // ---- #238 select-next-occurrence family（操作注册表 titleKey） ----
  'command.find.selectNext.title': 'Select next occurrence',
  'command.find.selectPrevious.title': 'Select previous occurrence',
  'command.find.skipCurrent.title': 'Skip and select next occurrence',
  'command.find.allOccurrences.title': 'Select all occurrences',
  // ---- #413（#409 T02）标题折叠五操作（操作注册表 titleKey） ----
  'command.heading.fold.title': 'Fold current heading',
  'command.heading.unfold.title': 'Unfold current heading',
  'command.heading.toggleFold.title': 'Toggle current heading fold',
  'command.heading.foldAll.title': 'Fold all headings',
  'command.heading.unfoldAll.title': 'Unfold all headings',
  // ---- #414（#409 T03）折叠 UI 悬停词（箭头/省略号可访问形态） ----
  'headingfold.fold': 'Fold this section',
  'headingfold.unfold': 'Unfold this section',
  // ---- #655（T04）Callout 折叠操作与箭头悬停词 ----
  'command.callout.toggleFold.title': 'Toggle current callout fold',
  'calloutfold.fold': 'Fold this callout',
  'calloutfold.unfold': 'Expand this callout',
  // ---- #656（T05）Callout 源文操作：命令标题与三级类型菜单文案 ----
  'command.callout.insert.title': 'Insert/convert callout',
  'command.callout.changeType.title': 'Change current callout type',
  'contextMenu.insertCallout': 'Callout',
  'contextMenu.calloutType': 'Callout type',
  'contextMenu.calloutNone': 'No callout',
  'contextMenu.calloutCustom': 'Custom…',
  /** 类型显示名（帮助页口径；规格 §3.2——经字典映射，不在 UI 硬编码） */
  'callout.type.note': 'Note',
  'callout.type.abstract': 'Abstract',
  'callout.type.info': 'Info',
  'callout.type.todo': 'To Do',
  'callout.type.tip': 'Tip',
  'callout.type.success': 'Success',
  'callout.type.question': 'Question',
  'callout.type.warning': 'Warning',
  'callout.type.failure': 'Failure',
  'callout.type.danger': 'Danger',
  'callout.type.bug': 'Bug',
  'callout.type.example': 'Example',
  'callout.type.quote': 'Quote',
  /** 设置项：分词引擎（呈现归「中文分词」附加分页） */
  'setting.wordSegmentEngine.title': 'Word segmentation engine',
  'setting.wordSegmentEngine.description': 'How continuous Chinese text is split when moving by word. English and numbers always use built-in rules.',
  'setting.wordSegmentEngineBuiltin': 'Built-in (system default)',
  'setting.wordSegmentEngineJieba': 'jieba (dictionary-based)',
  /** 设置项：jieba 下载源 */
  'setting.wordSegmentSource.title': 'jieba download source',
  'setting.wordSegmentSource.description': 'Where jieba dictionary resources are downloaded from (runs on the remote machine with Remote SSH).',
  'setting.wordSegmentSourceJsdelivr': 'jsDelivr CDN (default)',
  'setting.wordSegmentSourceNpmmirror': 'npmmirror (China mirror)',
  'setting.wordSegmentSourceCustom': 'Custom URL',
  'setting.wordSegmentSourceLocal': 'Local path (offline install)',
  /** 设置项：自定义下载源基址 */
  'setting.wordSegmentCustomUrl.title': 'Custom source URL',
  'setting.wordSegmentCustomUrl.description': 'HTTPS directory URL for the custom download source (plain HTTP is rejected); jieba dictionary files are fetched from this URL.',
  /** 设置项：本地离线安装路径 */
  'setting.wordSegmentLocalPath.title': 'Local install path',
  'setting.wordSegmentLocalPath.description': 'Local folder or .tgz archive path used for offline installation (resolved on the remote machine with Remote SSH).',
  /** 设置页「中文分词」分页框架与资源管理 */
  'wordSegment.title': 'Word segmentation',
  'wordSegment.engineLabel': 'Segmentation engine',
  'wordSegment.engineDescription': 'Controls how continuous Chinese text is split when moving by words. Switching takes effect immediately.',
  'wordSegment.engineBuiltinHint': 'Uses built-in segmentation; no download required and always available.',
  'wordSegment.engineJiebaHint': 'Better dictionary accuracy; requires a one-time resource download and falls back to built-in segmentation if unavailable.',
  'wordSegment.sourceLabel': 'Download source',
  'wordSegment.sourceDescription': 'Applies only when the jieba engine is selected.',
  'wordSegment.customUrlPlaceholder': 'https://example.com/jieba/',
  'wordSegment.localPathPlaceholder': 'D:/resources/jieba-2.4.0 (folder or .tgz)',
  'wordSegment.resourceLabel': 'jieba dictionary resources',
  'wordSegment.resourceDescription': 'Downloads about 4 MB of dictionary files on demand (or installs from a local folder or .tgz archive in Local path mode). Deleting reverts to built-in segmentation.',
  'wordSegment.installed': 'Installed (jieba {version}).',
  'wordSegment.notInstalled': 'Not installed. Built-in segmentation is active.',
  'wordSegment.downloading': 'Downloading…',
  'wordSegment.installing': 'Installing…',
  'wordSegment.download': 'Download',
  'wordSegment.installLocal': 'Install from local',
  'wordSegment.deleteResource': 'Delete resources',
  'wordSegment.openDirectory': 'Open resources folder',
  'wordSegment.noticeDownloaded': 'Download complete.',
  'wordSegment.noticeDownloadFailed': 'Download failed: {detail}',
  'wordSegment.noticeInstalled': 'Installed from local files.',
  'wordSegment.noticeInstallFailed': 'Local install failed: {detail}',
  'wordSegment.noticeDeleted': 'Resources deleted; built-in segmentation is active.',
  'wordSegment.noticeDeleteFailed': 'Delete failed: {detail}',
  'wordSegment.noticeLoadFailed': 'Failed to load resources; built-in segmentation is active. {detail}',
  /** 宿主通知（下载/删除结果） */
  'host.runtimeZip': 'Runtime resources (ZIP)',
  'host.runtimeFolder': 'Choose where to store resources for {addonId} on {host}',
  'host.runtimeImport': 'Import resources for {addonId} on {host}',
  'host.runtimeExport': 'Export resources for {addonId} on {host}',
  'host.runtimeRemove': 'Remove',
  'host.runtimeConfirm': 'Remove {resource} {version} for {addonId} from {host}? Your add-on settings will be kept.',
  'host.jiebaDownloaded': 'Installed jieba {version}. Word motion now uses jieba.',
  'host.jiebaDownloadFailed': 'Failed to download jieba resources: {detail}. {fallback}',
  'host.jiebaInstalled': 'Installed jieba {version} from local files. Word motion now uses jieba.',
  'host.jiebaInstallFailed': 'Failed to install jieba resources from local files: {detail}. {fallback}',
  'host.jiebaKept': 'The existing jieba resources were kept.',
  'host.jiebaBuiltin': 'Word motion keeps using built-in segmentation.',
  'host.jiebaOpenFailed': 'Could not open the jieba resources folder: {detail}',
  'host.jiebaConfirmRemoval': 'Remove jieba {version} from {host}? Your settings will be kept. Word motion will use built-in segmentation.',
  'host.jiebaDirectoryChanged': 'The resource folder failed verification. All files were kept',
  'host.jiebaDeleted': 'jieba resources deleted. Word motion reverted to built-in segmentation.',
  'host.jiebaDeleteFailed': 'Failed to delete jieba resources: {detail}.',
  'host.jiebaLoadFailed': 'Failed to load jieba: {detail}. Built-in segmentation remains active.',
  /** #322 默认编辑器守护：设置项（呈现归 #323 常规页「默认编辑器」委托组） */
  'setting.defaultEditorGuard.title': 'Default editor reminder',
  'setting.defaultEditorGuard.description': 'Notify when another extension becomes the default editor for Markdown files, with a one-click option to restore Vsidian.',
  /** #322 默认编辑器守护：宿主通知（抢占提示 / 修复结果） */
  'host.defaultEditorTakenOver': 'The default editor for Markdown files is currently {name}. Restore Vsidian as the default?',
  'host.defaultEditorBuiltinName': 'the VS Code built-in text editor',
  'host.defaultEditorFixLabel': 'Use Vsidian',
  'host.defaultEditorDismissLabel': 'Dismiss',
  'host.defaultEditorFixed': 'Vsidian is again the default editor for Markdown files.',
  'host.defaultEditorFixFailed': 'Could not restore the default editor automatically (a workspace setting may override it). Opening the editor associations setting for manual review.',
  /** #535 T08 Codex 内核退役：升级用户旧 codex 设置的一次性安装引导（不自动安装、不代选） */
  /** #323 设置页常规页「默认编辑器」委托组：组标题、状态行四形态与手动按钮 */
  'defaultEditor.title': 'Default editor',
  'defaultEditor.statusLabel': 'Current default editor',
  'defaultEditor.statusDescription': 'Which editor opens Markdown files by default. When another extension changes it, restore Vsidian with one click.',
  'defaultEditor.statusPending': 'Checking current setting…',
  'defaultEditor.statusVsidian': 'Vsidian',
  'defaultEditor.statusBuiltin': 'VS Code built-in text editor',
  'defaultEditor.statusOther': 'Another extension: {name}',
  'defaultEditor.statusNone': 'Not set (VS Code chooses automatically when opening Markdown files)',
  'defaultEditor.fixButton': 'Set as default',
  /** #350 T01 附加组件：设置页「附加组件」分页（状态列表与 VSCode 管理入口）。
   *  #465 IA 分页起本页收敛为组件级管理，行为管理独立成页 */
  'settings.addonsSection': 'Add-ons',
  'settings.addonsSectionDescription': 'Vsidian add-ons are separate VS Code extensions. Install, uninstall, or disable them in VS Code, and manage their status and settings here.',
  /** #465/#466 输入行为管理独立分页（原「Behavior conflicts」更名迁出） */
  'settings.addonsBehaviorsSection': 'Input behaviors',
  'settings.addonsBehaviorsSectionDescription': 'Manage input behaviors provided by add-ons. When multiple behaviors apply, they run in list order; reorder or turn off individual items without disabling the add-on.',
  /** #465 组件设置独立分页（附加组件页禁现组件设置项——通道堵死） */
  'settings.addonSettingsSection': 'Add-on settings',
  'settings.addonSettingsSectionDescription': 'Configure settings for installed add-ons, or open an add-on directly from the Add-ons page or sidebar.',
  'addons.groupOfficial': 'Official add-ons',
  'addons.groupThirdParty': 'Third-party add-ons',
  'addons.empty': 'No Vsidian add-ons found.',
  'addons.statusRegistered': 'Ready',
  'addons.statusActivating': 'Loading…',
  'addons.statusAwaitingRegistration': 'Started — waiting for the add-on to finish loading…',
  'addons.statusIncompatible': 'Incompatible: add-on requires API {range}, current Vsidian is {version}',
  'addons.statusActivationFailed': 'Activation failed: {detail}',
  'addons.statusHostUnavailable': 'Extension not found in the current environment — check its installation or local/remote status in VS Code Extensions.',
  'addons.statusInvalidDeclaration': 'Invalid add-on configuration: {detail}',
  'addons.apiVersionLabel': 'Add-on API version {version}',
  'addons.searchMarketplace': 'Search Marketplace for add-ons',
  'addons.openExtensionsView': 'Manage extensions in VS Code',
  'addons.openDetail': 'Extension details',
  'addons.officialBadge': 'Official',
  // #360 T11: add-on UI contribution mount points (platform chrome text; the
  // add-on's own button labels and panel titles are free text from the add-on)
  'addonUi.toolbarSlotLabel': 'Add-on buttons',
  'addonUi.panelDockLabel': 'Add-on panels',
  'addonUi.panelClose': 'Close panel',
  // #351 T02：运行生命周期（功能开关 / 组件设置页 / 故障暂停）
  'addons.enable': 'Enable',
  'addons.disable': 'Disable',
  'addons.closeSettingsPage': 'Close add-on settings page',
  'addons.addonSettingsTitle': 'Add-on settings: {label}',
  'addons.statusEnabledRuntime': 'Enabled',
  'addons.statusDisabled': 'Disabled',
  'addons.statusFaulted': 'Faulted (suspended): {detail}',
  // ---- #353 T04 basic settings area (scope tabs / basic controls / save notice) ----
  'addons.openSettingsArea': 'Settings',
  'addons.settingsAreaTitle': 'Basic settings: {label}',
  'addons.settingsDetailTitle': '{label} settings',
  'addons.detailCustomViewTab': 'Custom settings page',
  'addons.detailBasicsViewTab': 'Basic settings',
  'addons.closeSettingsArea': 'Back to add-on list',
  'addons.scopeUserDefault': 'User default',
  'addons.scopeWorkspace': 'Current workspace',
  'addons.noWorkspaceHint': 'No workspace open — the workspace scope is unavailable',
  'addons.useUserDefault': 'Use user default',
  'addons.sourceDefault': 'Default',
  'addons.sourceUser': 'User default',
  'addons.sourceWorkspace': 'Workspace override',
  'addons.enableSwitchTitle': 'Enable this add-on',
  'addons.enableSwitchDescription': 'Controls all features of this add-on in Vsidian; its settings remain editable when off.',
  'addons.arrayAddItem': 'Add item',
  'addons.arrayRemoveItem': 'Remove',
  'addons.saveChanges': 'Save',
  'addons.savedNotice': 'Saved ({scope})',
  'addons.saveFailedNotice': 'Save failed: {reason}',
  'addons.saveFailedInvalid': 'Invalid values: {keys}',
  'addons.saveFailedUnknownKey': 'Unknown settings: {keys}',
  'addons.saveFailedNoWorkspace': 'No workspace open',
  'addons.saveFailedStore': 'Storage write failed',
  'addons.saveFailedRejected': 'Add-on was reloaded or disabled; please try again',
  'addons.settingsEmpty': 'This add-on has no configurable settings.',
  /** #465 组件设置分页：组件清单（hub）形态 */
  'addons.settingsHubTitle': 'Configurable add-ons',
  'addons.settingsHubEmpty': 'No configurable add-ons yet. Installed add-ons with settings will appear here.',
  'addons.faultedSettingsHint': 'Add-on paused due to an error — its custom settings page is temporarily unavailable. Adjust parameters using the basic controls below, then retry from the add-on list.',
  /** #354 T05 侧栏三组结构（选项/核心组件/第三方组件）与故障排障入口 */
  'settings.sidebarOptions': 'Options',
  'addons.sidebarCoreAddons': 'Official add-ons',
  'addons.sidebarThirdPartyAddons': 'Third-party add-ons',
  'addons.sidebarEnabledGroup': 'Enabled',
  'addons.sidebarDisabledGroup': 'Disabled',
  'addons.sidebarFaultBadge': 'Fault-paused',
  'addons.sidebarEmptyGroup': 'No add-ons yet',
  'addons.openLogs': 'View add-on logs',
  'addons.retryFaulted': 'Retry add-on',
  'addons.faultTroubleshootTitle': 'Add-on faulted',
  'addons.faultTroubleshootHint': 'Due to an error, this add-on\'s features and custom settings page are temporarily disabled. You can still adjust basic settings below, view logs, or retry.',
  // T08（#357）输入行为管理（#465 起独立分页；#466 更名——组头标注清单
  // 范围，页标题与管理说明在 settings.addonsBehaviorsSection* 词条）
  'addons.behaviorsListTitle': 'Input behaviors',
  'addons.behaviorsLoading': 'Loading behaviors…',
  'addons.behaviorsEmpty': 'No input behaviors available yet. Behaviors provided by add-ons appear here once a Markdown document is open.',
  'addons.behaviorsOwnerLabel': 'Add-on: {label}',
  'addons.behaviorsItemDisabledBadge': 'Off',
  'addons.behaviorsAddonDisabledBadge': 'Add-on disabled',
  'addons.behaviorsFaultedBadge': 'Fault-paused',
  'addons.behaviorsMoveUpText': 'Up',
  'addons.behaviorsMoveDownText': 'Down',
  'addons.behaviorsMoveUpAria': 'Move "{name}" up',
  'addons.behaviorsMoveDownAria': 'Move "{name}" down',
  'addons.behaviorsToggleAria': 'Enable "{name}"',
  'addons.behaviorsDetailsSummary': 'Description and examples',
  'addons.behaviorsExamplesLabel': 'Examples: {examples}',
  'addons.behaviorsSavedNotice': 'Behavior settings saved',
  'addons.behaviorsSaveFailedNotice': 'Failed to save behavior settings',
  // #474 pagination & block filter (docs/specs/behavior-manage-pagination.md D1–D15)
  'addons.behaviorQueryAria': 'Filter blocks',
  'addons.behaviorQueryField.behaviorName': 'Behavior name',
  'addons.behaviorQueryField.addonName': 'Add-on name',
  'addons.behaviorQueryField.behaviorId': 'Behavior ID',
  'addons.behaviorQueryField.addonId': 'Add-on ID',
  'addons.behaviorQueryLogic.and': 'AND',
  'addons.behaviorQueryLogic.or': 'OR',
  'addons.behaviorQueryLogic.not': 'NOT',
  'addons.behaviorQueryStatusBlockLabel': 'Status',
  'addons.behaviorQueryStatus.enabled': 'Enabled',
  'addons.behaviorQueryStatus.disabled': 'Off',
  'addons.behaviorQueryStatus.addonDisabled': 'Add-on disabled',
  'addons.behaviorQueryStatus.errorPaused': 'Fault-paused',
  'addons.behaviorQueryGroup.field': 'Field blocks',
  'addons.behaviorQueryGroup.logic': 'Logic blocks',
  'addons.behaviorQueryGroup.status': 'Status blocks',
  'addons.behaviorQueryAddTooltip': 'Add filter block',
  'addons.behaviorQueryLimitTooltip': 'Filter block limit reached (16)',
  'addons.behaviorQueryTrashAria': 'Delete filter block',
  'addons.behaviorQueryTrashTooltip': 'Click to clear all filters. Select a block first (or drag one here) to delete it and its nested blocks.',
  'addons.behaviorsPagerAria': 'Pagination',
  'addons.behaviorsPageFirst': 'First page',
  'addons.behaviorsPagePrev': 'Previous page',
  'addons.behaviorsPageNext': 'Next page',
  'addons.behaviorsPageLast': 'Last page',
  'addons.behaviorsPageIndicator': 'Page {page} of {total}',
  'addons.behaviorsFocusInvalid': 'Target behavior not found; showing the default list.',
  'addons.behaviorsQueryClearedForFocus': 'The target behavior was hidden by the current filter; the filter was cleared to show it.',
  'addons.behaviorsQueryCleared': 'Filter cleared',
  'addons.behaviorsQueryUndo': 'Undo',
  /** #350 T01 附加组件：宿主输出通道名（安装态日志，标明组件 ID 与原因） */
  'host.addonsChannelName': 'Vsidian Add-ons',
  'host.addonExportConverterCancelled': 'Diagram conversion was cancelled.',
  'host.addonExportConverterTimeout': 'Diagram conversion timed out.',
  'host.addonExportConverterDisposeTimeout': 'Cleaning up the diagram converter timed out.',
  'host.addonExportConverterFailed': 'The diagram converter failed.',
  'host.addonExportConverterInvalidResult': 'The diagram converter returned an invalid result.',
  'host.addonExportConverterInvalidSession': 'The diagram converter returned an invalid session.',
} as const satisfies Record<string, string>

/** 字典键：点分扁平键，以本包为类型基准（编译期检查 t() 取词键） */
export type MessageKey = keyof typeof en
