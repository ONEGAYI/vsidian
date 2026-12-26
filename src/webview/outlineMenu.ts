// 大纲右键菜单（#69；#183 迁移到统一右键菜单内核）：菜单结构模型（内核
// 描述符化——danger/disabled/子菜单均由 shared/contextMenu 的
// MenuItemDescriptor 字段承载）、结构命令（消费折叠状态机的展开集合操作）
// 与定位纯函数（侧栏坐标系）。DOM 装配经 contextMenuDom.buildMenuDom，
// 保留 vsidian-outline-menu* 锚点，与正文共用分组、图标和菜单行样式；
// 控制器装配（contextmenu 委托、命令分派到写回管线）在 syncController；
// 写操作的文本变换在 outlineSection。
//
// 语义单一事实源（供契约测试 outlineMenu.test.ts 对拍）：
//
// 1. 菜单结构：结构命令四（递归与同级各一对折叠/展开）+
//    复制子菜单五（标题/标题和兄弟标题/标题和子标题/标题链接/该段内容）+
//    调级子菜单四（增加/递归增加/减少/递归减少）+ 重命名 + 删除。
//    无子项条目禁用两条递归命令。同级命令仍可作用于其他分支。
//
// 2. 结构命令作用于展开集合（outlineExpanded，父节点索引集合——与
//    outlineCollapse 状态机同一载体）：
//    - 递归折叠/展开 = 子树内全部父节点键删除/并入（含自身及已隐藏的后代）
//    - 折叠同级 = 同级组（同父直接子级，跨级挂靠语义与折叠树一致）内
//      全部父节点键删除（含自身）
//    - 展开同级 = 同级组内全部父节点键加入
//    无变化返回原集合引用（调用方零成本判无变化）。
//
// 3. 菜单项为 button，命令 id 落 data-vsidian-command。子菜单保留在父项
//    宿主内，显隐和键盘导航由内核处理，按视口余量翻转、上移或滚动。
//
// 4. 定位：侧栏坐标系内 clamp（右缘贴齐、底部上翻），点击点落在目标
//    条目内时垂直让位到条目下方（条目保持可见——菜单不遮挡目标）；
//    下方放不下翻到条目上方，再放不下 clamp 到侧栏内。
import type { OutlineMenuCommand } from '../shared/protocol'
import {
  PLAIN_MENU_LINE,
  buildMenuModel,
  type MenuContextSnapshot,
  type MenuItemDescriptor,
} from '../shared/contextMenu'
import { buildMenuDom, type MenuDomClassNames } from './contextMenuDom'
import { outlineSiblingIndices, outlineSubtreeIndices } from './outlineSection'

export type { OutlineMenuCommand }

/** 大纲菜单的稳定类名（样式与断言的公共锚点；内核装配的类名映射） */
export const OUTLINE_MENU_CLASS_NAMES = {
  /** 菜单容器（侧栏内 absolute 定位） */
  menu: 'vsidian-outline-menu',
  /** 菜单项宿主（顶级项与子菜单项共用；含子菜单的父项内嵌 submenu） */
  itemHost: 'vsidian-outline-menu-host',
  /** 菜单项按钮（键盘可达的激活目标） */
  item: 'vsidian-outline-menu-item',
  /** 级联子菜单容器（CSS :hover/:focus-within 显隐） */
  submenu: 'vsidian-outline-menu-submenu',
  /** 破坏性命令（删除）的视觉差异锚点 */
  danger: 'vsidian-outline-menu-danger',
  /** 子菜单指示箭头（▸） */
  cue: 'vsidian-outline-menu-cue',
  /** #69 重命名编辑态的行内输入框（条目内容区替换；控制器装配） */
  renameInput: 'vsidian-outline-rename-input',
} as const

/** 保留侧栏公开类名；分组、分隔线、图标、文字和 open/flip 使用内核默认类名。 */
const OUTLINE_MENU_DOM_NAMES: Partial<MenuDomClassNames> = {
  menu: OUTLINE_MENU_CLASS_NAMES.menu,
  itemHost: OUTLINE_MENU_CLASS_NAMES.itemHost,
  item: OUTLINE_MENU_CLASS_NAMES.item,
  submenu: OUTLINE_MENU_CLASS_NAMES.submenu,
  danger: OUTLINE_MENU_CLASS_NAMES.danger,
  cue: OUTLINE_MENU_CLASS_NAMES.cue,
}

/** 大纲菜单的固定上下文快照（谓词不消费区域/选区/行结构——模型仅由
 *  hasChildren 驱动；内核渲染管线要求 ctx 形参，此处为常量） */
const OUTLINE_MENU_CONTEXT: MenuContextSnapshot = {
  zone: 'normal',
  hasSelection: false,
  blockTarget: null,
  line: PLAIN_MENU_LINE,
}

/** 结构、常用操作和删除分组；子菜单沿用同一套组间分隔线。 */
const outlineItem = (
  id: OutlineMenuCommand | 'copy' | 'level',
  group: string,
  order: number,
  iconKey: string,
  extra: Partial<MenuItemDescriptor> = {},
): MenuItemDescriptor => ({
  id,
  group,
  order,
  command: id,
  labelKey: id === 'level' ? 'outlineMenu.adjustLevel' : `outlineMenu.${id}`,
  iconKey,
  ...extra,
})

/** hasChildren 仅决定递归命令可用性。 */
export function outlineMenuSpec(hasChildren: boolean): MenuItemDescriptor[] {
  const recursive = { enable: () => hasChildren }
  return [
    outlineItem('collapseRecursively', 'outlineTree', 0, 'foldHeading', recursive),
    outlineItem('expandRecursively', 'outlineTree', 1, 'unfoldHeading', recursive),
    outlineItem('collapseSiblings', 'outlineTree', 2, 'collapseSiblings'),
    outlineItem('expandSiblings', 'outlineTree', 3, 'expandSiblings'),
    outlineItem('copy', 'outlineActions', 0, 'copy', {
      children: [
        outlineItem('copyHeading', 'outlineHeadings', 0, 'heading'),
        outlineItem('copySiblings', 'outlineHeadings', 1, 'bulletList'),
        outlineItem('copyChildren', 'outlineHeadings', 2, 'headingTree'),
        outlineItem('copyLink', 'outlineContent', 0, 'link'),
        outlineItem('copySection', 'outlineContent', 1, 'normalText'),
      ],
    }),
    outlineItem('level', 'outlineActions', 1, 'headingTree', {
      children: [
        outlineItem('levelUp', 'outlineDemote', 0, 'demote'),
        outlineItem('levelUpRecursive', 'outlineDemote', 1, 'demoteTree'),
        outlineItem('levelDown', 'outlinePromote', 0, 'promote'),
        outlineItem('levelDownRecursive', 'outlinePromote', 1, 'promoteTree'),
      ],
    }),
    outlineItem('rename', 'outlineActions', 2, 'editHere'),
    outlineItem('delete', 'outlineDelete', 0, 'deleteSection', { danger: true }),
  ]
}

/** 菜单 DOM 装配（#183 内核装配）：容器 role=menu；项为 button
 *  （data-vsidian-command 携带命令 id）；子菜单嵌父项内。onCommand 只接收
 *  叶命令（父项容器无回调） */
export function buildOutlineMenuDom(
  hasChildren: boolean,
  onCommand: (id: OutlineMenuCommand) => void,
): HTMLElement {
  return buildMenuDom(buildMenuModel(outlineMenuSpec(hasChildren), OUTLINE_MENU_CONTEXT), {
    classNames: OUTLINE_MENU_DOM_NAMES,
    // 协议校验器已限定合法菜单命令（isOutlineMenuCommand），收窄安全
    onCommand: (command) => onCommand(command as OutlineMenuCommand),
  })
}

/** 结构命令消费的条目形状（折叠状态机同款） */
type CollapseLike = { level: number }

/** 结构命令 → 新展开集合：见模块头 2。无变化/未知命令/越界返回原集合引用 */
export function outlineStructuralExpand(
  command: OutlineMenuCommand | string,
  items: readonly CollapseLike[],
  expanded: ReadonlySet<number>,
  index: number,
): ReadonlySet<number> {
  if (index < 0 || index >= items.length) {
    return expanded
  }
  const recursive = command === 'collapseRecursively' || command === 'expandRecursively'
  if (!recursive && command !== 'collapseSiblings' && command !== 'expandSiblings') {
    return expanded
  }
  const group = recursive ? outlineSubtreeIndices(items, index) : outlineSiblingIndices(items, index)
  const expand = command === 'expandRecursively' || command === 'expandSiblings'
  let next: Set<number> | undefined
  for (const i of group) {
    // 仅父节点持有展开键；有实际变化才复制集合。
    if (i + 1 >= items.length || items[i + 1]!.level <= items[i]!.level || expanded.has(i) === expand) continue
    next ??= new Set(expanded)
    if (expand) next.add(i)
    else next.delete(i)
  }
  return next ?? expanded
}

/** 菜单定位（视口系 left/top）：见模块头 4。click = 点击点，menu = 菜单
 *  尺寸，bounds = 定位边界（侧栏 rect），target = 目标条目纵向区间 */
export function outlineMenuPosition(
  click: { x: number; y: number },
  menu: { w: number; h: number },
  bounds: { left: number; top: number; width: number; height: number },
  target: { top: number; bottom: number },
): { left: number; top: number } {
  const right = bounds.left + bounds.width
  const bottom = bounds.top + bounds.height
  // 水平：点击点起，右缘贴齐 clamp（侧栏比菜单窄时贴左缘）
  const left = Math.max(bounds.left, Math.min(click.x, right - menu.w))
  // 垂直首选：点击点落在目标条目内 → 让位到条目下方（条目保持可见）
  const overTarget = click.y >= target.top && click.y <= target.bottom
  let top = overTarget ? target.bottom : click.y
  if (top + menu.h > bottom) {
    // 底部放不下：优先翻到条目上方（条目是稳定锚且保持可见）；上方也
    // 放不下才整体 clamp 到侧栏底
    const above = target.top - menu.h
    top = above >= bounds.top ? above : Math.max(bounds.top, bottom - menu.h)
  }
  return { left, top }
}
