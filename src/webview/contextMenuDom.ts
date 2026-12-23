// 统一右键菜单 DOM 装配（#183）：内核渲染模型（shared/contextMenu 的
// RenderedMenuGroup）→ 菜单浮层 DOM。稳定类名走 CONTEXT_MENU_CLASS_NAMES
// （新命名空间 vsidian-context-menu*，样式契约 entry: context-menu）；
// 类名表参数化——大纲菜单迁移传入 vsidian-outline-menu* 子集映射，内核
// 装配产出既有类名（视觉不变的迁移前提）。
//
// 语义单一事实源（供契约测试 contextMenuDom.test.ts 对拍）：
//
// 1. 容器 role=menu；项为 button（键盘 Tab/Enter/空格原生可达），命令 id
//    落 data-vsidian-command；勾选能力项 role=menuitemcheckbox + aria-checked
//    （其余 menuitem）；置灰用原生 disabled（键盘跳过、点击无回调）。
//
// 2. 分组线只在组间产出（首组之前无）；组内可见项为零时模型层已整组收起，
//    DOM 不出现孤立分隔线。#658（T07）例外：itemSeparators 子菜单（Callout
//    类型页）改为相邻可见项之间各一条（同色类型也有清晰边界），首尾无孤线，
//    分隔线 role=presentation 不进键盘焦点序列（导航只取 button）。
//
// 3. 子菜单显隐由 CSS :hover/:focus-within 驱动；多路径冲突时以最近输入为准；
//    父项点击展开是兜底通道（宿主挂 open 类 + aria-expanded 派生）；父项
//    点击不执行命令（无叶命令）。
//
// 4. 子菜单右缘放不下自动翻左侧：applySubmenuFlip 在菜单挂载后一次判定
//    （临时显形量宽 → shared/contextMenu.submenuSide 纯函数 → flip 类；
//    无布局环境安全跳过）。
//
// 5. 键盘方向键导航（规格「交互契约」）：菜单容器 tabindex=-1 承载编程焦
//    点（打开时 focusMenuDom 聚焦容器，不进 Tab 序列），容器 keydown 承载
//    ArrowUp/Down（当前菜单面内循环移动，跳过置灰）、ArrowRight（父项进
//    子菜单首项）、ArrowLeft（子菜单面退回父项）。当前面判定走 role=menu
//    锚点（不依赖类名，大纲参数化同样生效）；Enter/Space 留给原生 button
//    激活（不 preventDefault），Esc 关整个菜单由消费方 document capture
//    通道承担（既有）。父项 aria-expanded 镜像 CSS 显隐语义（宿主 open
//    类或 :focus-within 即展开）。
import type { MessageKey } from '../shared/locales/en'
import { t } from '../shared/i18n'
import { submenuSide, type RenderedMenuGroup, type RenderedMenuItem } from '../shared/contextMenu'

/** 菜单 DOM 稳定类名（样式与断言的公共锚点；样式契约 entry: context-menu） */
export interface MenuDomClassNames {
  menu: string
  /** 组容器（分隔线的兄弟单元；当前仅作语义锚，样式落在组间线上） */
  group: string
  /** 组间分组线 */
  separator: string
  /** 菜单项宿主（顶级项与子菜单项共用；含子菜单的父项内嵌 submenu） */
  itemHost: string
  /** 菜单项按钮（键盘可达的激活目标） */
  item: string
  /** 图标位（data-icon 携 key；CSS 无规则即留空——资产后补即生效） */
  icon: string
  /** 文字徽标位（H1–H6） */
  badge: string
  /** 勾选指示槽（✓） */
  check: string
  /** 文案槽（与 hint/cue 并列） */
  label: string
  /** 快捷键提示列（右对齐、小字号 + 低不透明度；未绑定不占位） */
  hint: string
  /** 级联子菜单容器（CSS :hover/:focus-within 显隐） */
  submenu: string
  /** 子菜单左翻态（装配期判定加类；right:100% 承载） */
  submenuFlip: string
  /** 子菜单指示箭头（▸） */
  cue: string
  /** 破坏性命令红字 */
  danger: string
  /** 父项宿主展开态（点击兜底通道） */
  open: string
}

export const CONTEXT_MENU_CLASS_NAMES: MenuDomClassNames = {
  menu: 'vsidian-context-menu',
  group: 'vsidian-context-menu-group',
  separator: 'vsidian-context-menu-separator',
  itemHost: 'vsidian-context-menu-host',
  item: 'vsidian-context-menu-item',
  icon: 'vsidian-context-menu-icon',
  badge: 'vsidian-context-menu-badge',
  check: 'vsidian-context-menu-check',
  label: 'vsidian-context-menu-label',
  hint: 'vsidian-context-menu-hint',
  submenu: 'vsidian-context-menu-submenu',
  submenuFlip: 'vsidian-menu-flip',
  cue: 'vsidian-context-menu-cue',
  danger: 'vsidian-context-menu-danger',
  open: 'vsidian-menu-open',
} as const

export interface BuildMenuDomOptions {
  /** 类名映射（缺省 CONTEXT_MENU_CLASS_NAMES；大纲迁移传 vsidian-outline-menu* 子集） */
  classNames?: Partial<MenuDomClassNames>
  /** 叶命令回调（父项不触发） */
  onCommand: (command: string) => void
  /** 取词器（缺省 t()；测试注入绕过语言包装配态。params 为 #437 起的
   *  文案插值参数（选择第 {n} 行类），透传 t() 第二参 */
  resolveLabel?: (key: MessageKey, params?: Record<string, string | number>) => string
}

export function buildMenuDom(
  groups: readonly RenderedMenuGroup[],
  options: BuildMenuDomOptions,
): HTMLElement {
  const names: MenuDomClassNames = { ...CONTEXT_MENU_CLASS_NAMES, ...options.classNames }
  const resolveLabel = options.resolveLabel ??
    ((key: MessageKey, params?: Record<string, string | number>) => t(key, params))
  const menu = document.createElement('div')
  menu.className = names.menu
  menu.setAttribute('role', 'menu')
  // 键盘导航起点：容器可编程聚焦（打开时 focusMenuDom），-1 不进 Tab 序列
  menu.tabIndex = -1
  let keyboard = false
  let pointer: PointerEvent | undefined
  menu.addEventListener('keydown', event => {
    if (event.key.startsWith('Arrow')) keyboard = true
    handleMenuKeydown(event, menu, names)
  })
  menu.addEventListener('focusin', event => {
    if (event.target instanceof Element) syncSubmenus(menu, names, event.target)
  })
  const syncPointer = (event: PointerEvent) => {
    if (!(event.target instanceof Element)) return
    // 键盘收起子面、滚动焦点会在静止指针下触发原生边界事件；它不是鼠标
    // 接管，既不能挪焦点，也不能让下游 hover 预览替换当前键盘目标。
    // 子面也可能展开在从未进入过菜单的指针下，首次 pointerover 同样
    // 不算移动。真实移入紧随 pointermove，此时再同步按钮焦点和预览。
    if (keyboard && (event.type === 'pointerover' ||
        (event.type === 'pointerleave' && pointer?.clientX === event.clientX && pointer.clientY === event.clientY))) {
      pointer = event
      event.stopImmediatePropagation()
      return
    }
    pointer = event
    if (event.type === 'pointermove' && !keyboard) return
    keyboard = false
    const target = event.type === 'pointerleave' ? menu : event.target
    const button = target.closest<HTMLButtonElement>('button[data-vsidian-command]')
    const active = menu.ownerDocument.activeElement
    // 菜单容器是初始键盘起点。已有可激活按钮时，Enter 必须与最新预览
    // 一致；离开菜单、移到置灰项/分隔线则解除旧目标，不能误执行删除。
    if (active instanceof HTMLButtonElement && menu.contains(active) && active !== button) {
      const next = button && !button.disabled ? button : menu
      next.focus({ preventScroll: true })
    }
    syncSubmenus(menu, names, target)
  }
  menu.addEventListener('pointerover', syncPointer)
  menu.addEventListener('pointermove', syncPointer)
  menu.addEventListener('pointerleave', syncPointer)

  const appendItem = (host: HTMLElement, def: RenderedMenuItem): void => {
    const itemHost = document.createElement('div')
    itemHost.className = names.itemHost
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = names.item
    btn.dataset['vsidianCommand'] = def.command
    if (!def.enabled) {
      btn.disabled = true
    }
    if (def.danger) {
      btn.classList.add(names.danger)
    }
    // 勾选语义按当前布尔渲染：勾选项 role=menuitemcheckbox + aria-checked
    // （aria-checked 在 menuitem 上不合法，未勾选项回落 menuitem、无 ✓ 槽）
    if (def.checked) {
      btn.setAttribute('role', 'menuitemcheckbox')
      btn.setAttribute('aria-checked', 'true')
    } else {
      btn.setAttribute('role', 'menuitem')
    }
    if (def.iconKey !== undefined) {
      const icon = document.createElement('span')
      icon.className = names.icon
      icon.setAttribute('aria-hidden', 'true')
      icon.dataset['icon'] = def.iconKey
      btn.appendChild(icon)
    }
    if (def.badge !== undefined) {
      const badge = document.createElement('span')
      badge.className = names.badge
      badge.setAttribute('aria-hidden', 'true')
      badge.textContent = def.badge
      btn.appendChild(badge)
    }
    if (def.checked) {
      const check = document.createElement('span')
      check.className = names.check
      check.setAttribute('aria-hidden', 'true')
      check.textContent = '✓'
      btn.appendChild(check)
    }
    const label = document.createElement('span')
    label.className = names.label
    // #359 T10：显式文字（附加组件项的自由文本）优先于字典键取词；
    // #437：labelParams（选择第 {n} 行类插值）随 labelKey 透传 t()
    label.textContent = def.label !== undefined ? def.label : resolveLabel(def.labelKey, def.labelParams)
    btn.appendChild(label)
    if (def.hint !== undefined) {
      const hint = document.createElement('span')
      hint.className = names.hint
      hint.setAttribute('aria-hidden', 'true')
      hint.textContent = def.hint
      btn.appendChild(hint)
    }
    itemHost.appendChild(btn)
    if (def.children && def.children.length > 0) {
      const cue = document.createElement('span')
      cue.className = names.cue
      cue.setAttribute('aria-hidden', 'true')
      cue.textContent = '▸'
      btn.appendChild(cue)
      btn.setAttribute('aria-haspopup', 'true')
      btn.setAttribute('aria-expanded', 'false')
      // 父项点击展开兜底；父项无叶命令，点击不进 onCommand
      btn.addEventListener('click', () => {
        if (btn.disabled) {
          return
        }
        const open = itemHost.classList.toggle(names.open)
        btn.setAttribute('aria-expanded', String(open))
        submenu.style.display = open ? '' : 'none'
      })
      const submenu = document.createElement('div')
      submenu.className = names.submenu
      submenu.setAttribute('role', 'menu')
      // 子菜单分组（#183 验收反馈）：组边界落分隔线——复用顶级 separator
      // 类与 presentation 角色，观感与顶级三簇一致；模型层 children 已按
      // 组聚排（sortMenuDefsByGroup），隐藏组不产出、相邻交界自然单线。
      // #658（T07）itemSeparators 子菜单（Callout 类型页）：改为相邻可见项
      // 之间各一条（同色类型也有清晰边界），替代组边界线——跨组交界不叠加
      // 双线；children 是模型层过滤后的可见序列，隐藏/置灰不产生重复线
      const appendSeparator = (): void => {
        const separator = document.createElement('div')
        separator.className = names.separator
        separator.setAttribute('role', 'presentation')
        submenu.appendChild(separator)
      }
      let prevGroup: string | undefined
      for (const child of def.children) {
        if (def.itemSeparators === true) {
          if (submenu.children.length > 0) {
            appendSeparator()
          }
        } else if (prevGroup !== undefined && child.group !== prevGroup) {
          appendSeparator()
        }
        prevGroup = child.group
        appendItem(submenu, child)
      }
      itemHost.appendChild(submenu)
    } else {
      btn.addEventListener('click', () => {
        if (btn.disabled) {
          return
        }
        options.onCommand(def.command)
      })
    }
    host.appendChild(itemHost)
  }

  let firstGroup = true
  for (const group of groups) {
    if (group.items.length === 0) {
      continue
    }
    if (!firstGroup) {
      const separator = document.createElement('div')
      separator.className = names.separator
      separator.setAttribute('role', 'presentation')
      menu.appendChild(separator)
    }
    firstGroup = false
    const groupEl = document.createElement('div')
    groupEl.className = names.group
    for (const def of group.items) {
      appendItem(groupEl, def)
    }
    menu.appendChild(groupEl)
  }
  return menu
}

/** 更新已打开的子菜单内容，保留父项、展开状态、键盘焦点所属路径及滚动位置。
 *  同一叶命令可挂在两处，因此不能从整棵菜单按命令查找还焦目标。 */
export function replaceSubmenuItems(menu: HTMLElement, next: HTMLElement, parentCommand: string): void {
  const selector = `button[data-vsidian-command="${CSS.escape(parentCommand)}"]`
  const parent = menu.querySelector<HTMLButtonElement>(selector)
  const face = parent?.nextElementSibling
  const replacement = next.querySelector(selector)?.nextElementSibling
  if (!parent || !(face instanceof HTMLElement) || !replacement) return
  const focused = document.activeElement instanceof HTMLButtonElement && face.contains(document.activeElement)
    ? document.activeElement.dataset.vsidianCommand : undefined
  const scrollTop = face.scrollTop
  // 键盘单独展开时仅靠 :focus-within 保持可见；先把焦点停在父项，
  // 否则移除旧行会先隐藏菜单，下一行即使还在也无法聚焦。
  if (focused) parent.focus({ preventScroll: true })
  face.replaceChildren(...replacement.children)
  face.scrollTop = scrollTop
  if (focused) {
    const button = face.querySelector<HTMLButtonElement>(`button[data-vsidian-command="${CSS.escape(focused)}"]`)
    if (button && !button.disabled) button.focus()
  }
}

/** 打开菜单时的键盘导航起点：聚焦容器（tabindex=-1 由内核装配），首个
 *  方向键从顶级面起步（ArrowDown 首项 / ArrowUp 末项） */
export function focusMenuDom(menu: HTMLElement): void {
  menu.focus()
}

/** 菜单面直属可聚焦项：face 内 item 按钮，过滤更深层子菜单项（最近
 *  role=menu 祖先必须就是 face——嵌套子菜单各归各面）与置灰项 */
function menuFaceItems(face: Element, names: MenuDomClassNames): HTMLButtonElement[] {
  return Array.from(face.querySelectorAll<HTMLButtonElement>(`button.${names.item}`)).filter(
    (btn) => btn.closest('[role="menu"]') === face && !btn.disabled,
  )
}

/** 在键鼠交替、点击固定父项后只保留当前路径，避免多个兄弟面板叠在一起。
 *  沿用 :hover / :focus-within，只有竞争路径或显式退出时才抑制默认展开。 */
function syncSubmenus(menu: HTMLElement, names: MenuDomClassNames, active: Element | null): void {
  for (const btn of Array.from(
    menu.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="true"]'),
  )) {
    const host = btn.parentElement!
    const submenu = btn.nextElementSibling as HTMLElement
    const expanded = host.contains(active)
    if (!expanded) host.classList.remove(names.open)
    submenu.style.display = !expanded && (host.matches(':hover') || host.contains(menu.ownerDocument.activeElement))
      ? 'none' : ''
    btn.setAttribute('aria-expanded', String(expanded))
  }
}

/** 菜单级 keydown：ArrowUp/Down 面内循环移动、ArrowRight 进子级首项、
 *  ArrowLeft 退回父项。Enter/Space 不在此处理（原生 button 激活语义），
 *  Esc 关整个菜单由消费方 document capture 承担（既有通道）。 */
function handleMenuKeydown(event: KeyboardEvent, menu: HTMLElement, names: MenuDomClassNames): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
    return
  }
  const doc = menu.ownerDocument
  const active =
    doc.activeElement instanceof HTMLElement && menu.contains(doc.activeElement)
      ? doc.activeElement
      : null
  const activeBtn = active instanceof HTMLButtonElement && active.classList.contains(names.item)
    ? active
    : null
  // 当前菜单面：焦点按钮所在的最近 role=menu（顶级容器或子菜单）；焦点
  // 不在项上（容器/丢失）时以顶级面起步
  const face = activeBtn?.closest('[role="menu"]') ?? menu

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const items = menuFaceItems(face, names)
    if (items.length === 0) {
      return
    }
    event.preventDefault()
    const delta = event.key === 'ArrowDown' ? 1 : -1
    const idx = activeBtn ? items.indexOf(activeBtn) : -1
    const next =
      idx === -1
        ? delta === 1
          ? items[0]!
          : items[items.length - 1]!
        : items[(idx + delta + items.length) % items.length]!
    next.focus()
    return
  }

  if (!activeBtn) {
    return
  }
  const host = activeBtn.closest(`.${names.itemHost}`)
  const submenu =
    host?.querySelector<HTMLElement>(`:scope > .${names.submenu}`) ?? null

  if (event.key === 'ArrowRight') {
    if (!submenu) {
      return
    }
    const first = menuFaceItems(submenu, names)[0]
    if (!first) {
      return // 子项全置灰：无可聚焦项，保持不动
    }
    event.preventDefault()
    submenu.style.display = ''
    first.focus()
    return
  }

  // ArrowLeft：退回父项并显式收起子面，下一次右键或移入可重新展开。
  if (face !== menu) {
    const parentHost = face.parentElement // 子菜单嵌父项宿主内（装配契约）
    const parentBtn = parentHost?.querySelector<HTMLElement>(`:scope > button.${names.item}`)
    if (parentBtn) {
      event.preventDefault()
      parentBtn.focus()
      parentHost!.classList.remove(names.open)
      parentBtn.setAttribute('aria-expanded', 'false')
      ;(face as HTMLElement).style.display = 'none'
    }
  }
}

/**
 * 子菜单翻转装配期判定：菜单挂载后对每个子菜单量自然宽度（临时显形），
 * 按内核 submenuSide 判定右/左，左翻加 flip 类（CSS right:100% 承载）。
 * 正文菜单低视口时只滚动放不下的菜单面。滚动面的直属子菜单改用视口
 * 定位，绕开父级溢出裁剪，仍留在父项 DOM 内以保留悬停、焦点和样式入口。
 */
export function applySubmenuFlip(
  menu: HTMLElement,
  viewportWidth: number,
  classNames?: Partial<MenuDomClassNames>,
  viewportHeight?: number,
): void {
  const names: MenuDomClassNames = { ...CONTEXT_MENU_CLASS_NAMES, ...classNames }
  const placements: Array<() => void> = []
  const childWidths = new Map<HTMLElement, number>()
  for (const submenu of Array.from(menu.querySelectorAll<HTMLElement>(`.${names.submenu}`))) {
    const host = submenu.parentElement
    if (!host) {
      continue
    }
    // 子菜单默认 display:none（CSS :hover 显隐）——临时显形量宽后恢复。
    // #656（T05）三级路径修复：孙级 submenu 的祖先 submenu 同样默认
    // display:none，祖先隐藏下 offsetWidth 恒 0（量宽无效、翻转与低高度
    // 封顶都不判定——三级菜单在视口右缘会溢出屏幕）。量宽前显形整条
    // submenu 祖先链，量毕恢复
    const hiddenAncestors: HTMLElement[] = []
    let walk: HTMLElement | null = submenu.parentElement
    while (walk && walk !== menu) {
      if (walk.classList.contains(names.submenu) && getComputedStyle(walk).display === 'none') {
        walk.style.display = 'block'
        walk.style.visibility = 'hidden'
        hiddenAncestors.push(walk)
      }
      walk = walk.parentElement
    }
    submenu.style.display = 'block'
    submenu.style.visibility = 'hidden'
    let width = submenu.offsetWidth
    if (width > 0) {
      const height = submenu.scrollHeight + submenu.offsetHeight - submenu.clientHeight
      const face = host.closest<HTMLElement>('[role="menu"]')!
      childWidths.set(face, Math.max(childWidths.get(face) ?? 0, width))
      const place = (): void => {
        const hostRect = host.getBoundingClientRect()
        if (hostRect.width === 0) {
          return // 宿主还在收起的祖先菜单内；展开时随焦点或指针更新
        }
        if (viewportHeight === undefined) {
          submenu.classList.toggle(names.submenuFlip,
            submenuSide(hostRect, width, viewportWidth) === 'left')
          // 大纲菜单仍使用原有的底部封顶，不启用正文菜单的滚动与重定位。
          const rect = submenu.getBoundingClientRect()
          if (window.innerHeight > 0 && rect.bottom > window.innerHeight) {
            submenu.style.maxHeight = `${Math.max(120, Math.floor(window.innerHeight - rect.top - 8))}px`
          }
          return
        }
        width = submenu.offsetWidth || width
        // 给下一级预留空间；三级若能继续向左就不折回一级上方。极窄分栏
        // 不足以平铺三面时，让当前子面绘制在祖先按钮上方，保持可命中。
        const chainWidth = width + (childWidths.get(submenu) ?? 0)
        const flip = (face.classList.contains(names.submenuFlip) && hostRect.left >= width) ||
          submenuSide(hostRect, chainWidth, viewportWidth) === 'left'
        submenu.classList.toggle(names.submenuFlip, flip)
        const sideLeft = flip ? hostRect.left - width : hostRect.right
        const left = Math.max(0, Math.min(sideLeft, viewportWidth - width))
        const overlap = left !== sideLeft
        const fixed = face.style.overflowY === 'auto' || overlap
        // 两侧都不够时靠视口边缘，错开触发项向下/上展开；其余情况优先
        // 上移让出整张子面所需高度，不让本来放得下的短菜单也要滚动。
        const above = overlap && viewportHeight - hostRect.bottom < Math.min(height + 8, hostRect.top)
        const anchorTop = hostRect.top - 5
        const limit = above ? hostRect.top : viewportHeight - 8
        const top = overlap && !above ? hostRect.bottom : Math.max(8, Math.min(anchorTop, limit - height))
        const maxHeight = Math.max(0, Math.floor(limit - top))
        const scroll = height > maxHeight
        submenu.style.maxHeight = scroll ? `${maxHeight}px` : ''
        submenu.style.overflowY = scroll ? 'auto' : ''
        submenu.style.position = fixed ? 'fixed' : ''
        submenu.style.zIndex = '1'
        submenu.style.left = fixed ? `${left}px` : ''
        submenu.style.right = fixed ? 'auto' : ''
        submenu.style.top = fixed ? `${top}px` : top === anchorTop ? '' : `${top - hostRect.top}px`
      }
      place()
      if (viewportHeight !== undefined) {
        placements.push(place)
      }
    }
    submenu.style.display = ''
    submenu.style.visibility = ''
    for (const ancestor of hiddenAncestors) {
      ancestor.style.display = ''
      ancestor.style.visibility = ''
    }
  }
  if (viewportHeight !== undefined) {
    // 热更新需要按新子项高度重新量取，但同一菜单只安装一次监听。
    const previous = menuPlacements.get(menu)
    if (previous) {
      previous.splice(0, previous.length, ...placements)
      return
    }
    menuPlacements.set(menu, placements)
    const reposition = (): void => {
      for (const place of placements) place()
    }
    menu.addEventListener('scroll', reposition, true)
    menu.addEventListener('pointerover', reposition)
    menu.addEventListener('focusin', reposition)
  }
}

const menuPlacements = new WeakMap<HTMLElement, Array<() => void>>()
