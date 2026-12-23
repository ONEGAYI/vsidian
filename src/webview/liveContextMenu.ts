import type { Text } from '@codemirror/state'
import { scanFenceBlocks } from '../shared/blockId'
import { frontmatterRange } from '../shared/markdownDoc'
import { contextMenuItemSources, type RenderedMenuGroup, type RenderedMenuItem } from '../shared/contextMenu'
import { escapeHtml } from '../shared/escapeHtml'
import type { MessageKey } from '../shared/locales/en'
import { renderActions, type LiveMenuInput, type LiveMenuPlan, type MenuAction } from './contextActions'
import { htmlGuardSelection } from './liveHtml'
import { splitReadingBlocks } from './readingBlocks'
import { serializeReadingSelection } from './readingSelectionSerialize'
import { liveTableActions } from './tableContextActions'
import { liveColumnAlignment } from './tableContextAlignment'
import { tableRegionField } from './tableRegionField'

/** 菜单命中、块 id 查重与选区围栏判断共用正文起点，跳过 YAML。 */
export function menuDocumentLines(doc: Text): { lines: string[]; bodyStart: number } {
  const text = doc.toString()
  const fm = frontmatterRange(text)
  return { lines: text.split('\n'), bodyStart: fm ? doc.lineAt(fm.end).number : 0 }
}

function insideFenceBody(doc: Text, from: number, to: number): boolean {
  const { lines, bodyStart } = menuDocumentLines(doc)
  const start = doc.lineAt(from).number - 1
  return scanFenceBlocks(lines, bodyStart).some(fence => start > fence.start &&
    to <= (fence.closed ? doc.line(fence.end + 1).from : doc.length))
}

/** 仅在用户真正执行格式转换时解析选中片段，沿用阅读模式的安全标签和纯文本规则。 */
function formatted(source: string, code: boolean) {
  if (!code) {
    const value = serializeReadingSelection(splitReadingBlocks(source),
      { srcStart: 0, offset: 0 }, { srcStart: Infinity, offset: Infinity })
    if (value.text) return value
  }
  // 围栏内部的局部源码或没有显示文本的 Markdown，不能二次解释成格式标记。
  return { text: source, html: '<pre>' + escapeHtml(source) + '</pre>' }
}

function textCopies({ view, snapshot, services }: LiveMenuInput): MenuAction[] {
  const { doc, selection } = view.state
  const { hasSelection, renderedSelectionAtOpen, blockTarget, zone } = snapshot
  const quote = (text: string) => services.copy(text.replace(/^/gm, '> '))
  // #742 渲染区的选区与 CM6 选区无关，原生复制仍由控制器在关闭菜单前执行。
  if (renderedSelectionAtOpen) {
    const text = htmlGuardSelection(view)?.toString()
    return !text ? [] : [
      { command: 'copyPlain', labelKey: 'contextMenu.copyPlain', iconKey: 'copy', scope: 'selection', run: () => services.copy(text) },
      { command: 'copyQuote', labelKey: 'contextMenu.copyQuote', iconKey: 'quote', scope: 'selection', run: () => quote(text) },
    ]
  }
  if (!hasSelection && (!blockTarget || zone === 'table' || zone === 'graphic')) return []
  const scope = hasSelection ? 'selection' : 'hit'
  const { from, to } = hasSelection ? selection.main : {
    from: doc.line(blockTarget!.block.start + 1).from,
    to: doc.line(blockTarget!.block.end + 1).to,
  }
  const source = () => doc.sliceString(from, to)
  const convert = () => formatted(source(), hasSelection && insideFenceBody(doc, from, to))
  return [
    { command: 'copyPlain', labelKey: 'contextMenu.copyPlain', iconKey: 'copy', scope,
      run: () => services.copy(convert().text) },
    { command: 'copyRich', labelKey: 'contextMenu.copyRich', iconKey: 'copy', scope,
      run: () => { const { text, html } = convert(); services.copy(text, html) } },
    { command: 'copyMarkdown', labelKey: 'contextMenu.copyMarkdown', iconKey: 'copy', scope,
      run: () => services.copy(source()) },
    { command: 'copyQuote', labelKey: 'contextMenu.copyQuote', iconKey: 'quote', scope, run: () => quote(source()) },
  ]
}

/** #437 原 copyTableMarkdown 的命中规则；与选中格或整表复制合并为一项，保留原命令和键位。 */
function hitInRegion({ view, snapshot: { table } }: LiveMenuInput): boolean {
  if (!table || table.rowIndex === null || table.columnIndex === null) return false
  const region = view.state.field(tableRegionField, false)
  return !!region && region.tableFrom === view.state.doc.line(table.lines.start + 1).from &&
    region.rowFrom <= table.rowIndex && table.rowIndex <= region.rowTo &&
    region.columnFrom <= table.columnIndex && table.columnIndex <= region.columnTo
}

function parent(command: string, labelKey: MessageKey, iconKey: string, children: readonly RenderedMenuItem[]): RenderedMenuItem {
  return {
    id: command, command, labelKey, iconKey, children, group: children[0]!.group, order: children[0]!.order,
    enabled: children.some(item => item.enabled), checked: false, danger: false,
  }
}

const families = [
  ['tableInsert', 'contextMenu.tableInsert', 'insertPlus', ['insertRowAbove', 'insertRowBelow', 'insertColumnLeft', 'insertColumnRight']],
  ['tableDelete', 'contextMenu.tableDelete', 'deleteRow', ['deleteRow', 'deleteColumn', 'deleteTable']],
  ['tableSelect', 'contextMenu.tableSelect', 'table', ['selectTableRow', 'selectTableColumn', 'selectWholeTable']],
  ['tableQuote', 'contextMenu.tableQuote', 'quote', ['tableQuoteRemove', 'tableQuoteAdd']],
  ['graphicExport', 'contextMenu.graphicExport', 'exportSvg', ['graphicExportSvg', 'graphicExportPng']],
] as const

/** 仅折叠已有的可见命令。排序、插值、勾选、禁用、快捷键与插件项均取基模型。 */
function fold(items: readonly RenderedMenuItem[]): RenderedMenuItem[] {
  let result = [...items]
  for (const [command, label, icon, ids] of families) {
    const children = result.filter(item => ids.some(id => id === item.id))
    if (children.length < 2) continue
    const group = parent(command, label, icon, children)
    result = result.flatMap(item => item === children[0] ? [group] : children.includes(item) ? [] : [item])
  }
  return result
}

const sceneCopies = new Set(['copyLinkAddress', 'copyLinkText', 'graphicCopySource', 'graphicCopyImage', 'graphicCopySvg'])
const linkCopies = new Set(['copyHeadingLink', 'copyBlockLink'])

/** 新动作沿用双模式的渲染规则，归入 Live 已有簇。 */
function liveItem(action: MenuAction, group: string): RenderedMenuItem {
  return { ...renderActions({ primary: action })[0]!.items[0]!, group }
}

export function liveMenuPlan(input: LiveMenuInput, base: readonly RenderedMenuGroup[]): LiveMenuPlan {
  const all = base.flatMap(group => group.items)
  const sources = contextMenuItemSources()
  let primary = all.find(item => item.id === 'copy')
  const legacy = all.find(item => item.id === 'copyTableMarkdown')
  const { snapshot } = input
  const table = liveTableActions(input)
  const useTable = table && (table.selected || !snapshot.hasSelection)
  const variants = useTable ? [...table.more ?? []] : textCopies(input)
  const cell = useTable && table.primary?.command === 'copyCell' ? table.primary : undefined
  const actions: MenuAction[] = []
  if (cell && primary && sources.copy === 'builtin') {
    primary = liveItem(cell, 'link')
    actions.push(cell)
  } else if (cell) {
    variants.unshift(cell)
  }

  // 在生成菜单前合并同义的 Markdown 项。旧命令仍由控制器分派；
  // 插件显式隐藏或覆写时，不能用一条同义的新命令绕过它。
  const equivalent = useTable && snapshot.table
    ? hitInRegion(input) ? 'copyMarkdown' : 'copyWholeTable'
    : undefined
  const more = all.filter(item => sceneCopies.has(item.id))
  for (const action of variants) {
    if (action.command !== equivalent) {
      actions.push(action)
      more.push(liveItem(action, 'copyFormats'))
    } else if (legacy) {
      const labelKey = sources.copyTableMarkdown === 'builtin' ? action.labelKey : legacy.labelKey
      more.push({ ...legacy, group: 'copyFormats', labelKey })
      actions.push({ command: legacy.command, labelKey, scope: action.scope })
    }
  }
  if (legacy && !variants.some(action => action.command === equivalent)) more.push(legacy)
  more.push(...all.filter(item => linkCopies.has(item.id)))
  const copies = primary ? [primary] : []
  if (more.length) copies.push(parent('moreCopy', 'contextMenu.moreCopy', 'copy', more))
  const groups = base.map(({ id, items }) => ({
    id, items: fold(items.filter(item => item.id !== 'copy' && item !== legacy &&
      !sceneCopies.has(item.id) && !linkCopies.has(item.id))),
  }))
  const tableOps = groups.find(group => group.id === 'tableOps')
  if (tableOps) {
    const alignment = input.editable === true && snapshot.table?.columnIndex != null
      ? liveColumnAlignment(input) : null
    const extras = [...table?.groups?.flat() ?? []]
    if (alignment) extras.unshift(alignment)
    for (const action of extras) {
      tableOps.items.push(liveItem(action, tableOps.id))
      actions.push(action)
    }
  }
  let link = groups.find(group => group.id === 'link')
  if (!link) {
    link = { id: 'link', items: [] }
    groups.splice(groups[0]?.id === 'calloutOps' ? 1 : 0, 0, link)
  }
  link.items.splice(link.items[0]?.id === 'openLink' ? 1 : 0, 0, ...copies)
  return { groups: groups.filter(group => group.items.length), actions }
}
