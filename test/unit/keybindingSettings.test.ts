// @vitest-environment jsdom
// #95 i18n：分页文案经 t() 取词——装配生产 zh-cn 语言包，断言与字典同源。
// #93 收尾：全部操作名（含 extra/UI 源）经 titleKey 直取字典（command.* 与
// manifest NLS 同源；#232 起三态切换三操作例外，持独立 operation.* 键），
// 不再持字面量存量。
// #155 视觉刷新：筛选签过滤、捕获签（＋原位变 ✓、Enter/✓ 提交、Esc/失焦
// 取消）、⋯ 菜单（清空/恢复默认）与按键捕获过滤模式的 DOM 契约。
import { describe, expect, it } from 'vitest'
import { KeybindingSettingsSection } from '../../src/webview/keybindingSettings'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

// #94 起文案经 t() 取词：装配生产中文包，断言与字典同源
installLocale('zh-cn', zhCn)

/** blur 取消判定在下一帧执行（rAF 焦点锚定）：测试等待一帧再断言 */
const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

function chord(key: string, ctrl = true): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, ctrlKey: ctrl, bubbles: true })
}

describe('快捷键设置页', () => {
  it('extra/UI 源操作名经 titleKey 直取字典渲染（与 manifest NLS 同源）', () => {
    const section = new KeybindingSettingsSection({ postMessage: () => {} })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    for (const [id, key] of [
      ['find', 'command.find.title'],
      ['toggleViewMode', 'command.toggleViewMode.title'],
      ['outlineSearch', 'command.ui.outlineSearch.title'],
      // #232 拆键：三态切换操作名持无前缀键，设置页操作名维持原文案
      ['toReading', 'operation.toReading'],
      ['toSource', 'operation.toSource'],
      ['toLive', 'operation.toLive'],
    ] as const) {
      const row = root.querySelector<HTMLElement>(`[data-operation-id="${id}"]`)!
      expect(row.querySelector('strong')?.textContent, id).toBe(zhCn[key])
    }
    root.remove()
  })

  it('筛选签：冲突实时计数，四维过滤与 aria-pressed 单选', () => {
    const section = new KeybindingSettingsSection({ postMessage: () => {} })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    section.handleHostMessage({
      kind: 'keybindings.snapshot',
      // italic 与 find 同改 ctrl+b（生效模式可交叠）→ 双方冲突；
      // bold 显式清空（空数组=明确禁用）→ 归「未分配」且算「由我分配」
      overrides: { bold: [], italic: ['ctrl+b'], find: ['ctrl+b'] },
    })
    const rowIds = () => [...root.querySelectorAll('.vsidian-keybindings-row')]
      .map((r) => r.getAttribute('data-operation-id'))
    const chip = (kind: string) =>
      root.querySelector<HTMLButtonElement>(`.vsidian-keybindings-filter[data-filter="${kind}"]`)!
    expect(chip('conflict').textContent)
      .toBe(`${zhCn['keybindingSettings.filterConflicts']} (2)`)
    expect(chip('all')!.getAttribute('aria-pressed')).toBe('true')
    chip('conflict').click()
    expect(rowIds()).toEqual(['italic', 'find'])
    chip('userAssigned').click()
    expect(rowIds()).toEqual(['bold', 'italic', 'find'])
    chip('unassigned').click()
    expect(rowIds()).toContain('bold')
    expect(rowIds()).not.toContain('italic')
    expect(chip('unassigned').getAttribute('aria-pressed')).toBe('true')
    chip('assigned').click()
    expect(rowIds()).toContain('italic')
    expect(rowIds()).not.toContain('bold')
    root.remove()
  })

  it('捕获签：focusEntry 就地打开，＋ 原位变 ✓，Enter 提交走冲突显式替换', () => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root, 'italic')
    const row = () => root.querySelector<HTMLElement>('[data-operation-id="italic"]')!
    // 全局搜索定位：捕获签就地打开并聚焦，＋ 已被 ✓ 取代
    const capture = row().querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    expect(document.activeElement).toBe(capture)
    expect(row().querySelector('.vsidian-keybindings-add')).toBeNull()
    const commit = row().querySelector<HTMLButtonElement>('.vsidian-keybindings-commit')!
    expect(commit.getAttribute('aria-label')).toBe(zhCn['keybindingSettings.commitCapture'])
    expect(commit.disabled, '草稿为空时提交禁用').toBe(true)
    capture.dispatchEvent(chord('b'))
    expect(capture.value).toBe('Ctrl+B')
    expect(commit.disabled).toBe(false)
    // 提交钮 pointerdoen 保持捕获签焦点（不触发失焦取消），点击提交
    commit.dispatchEvent(new Event('pointerdown', { cancelable: true }))
    commit.click()
    // 与粗体默认键冲突：暂不发保存，行内警示条待显式替换
    expect(root.querySelector('.vsidian-keybindings-conflict')?.textContent).toContain(zhCn['format.bold'])
    expect(sent).toEqual([])
    root.querySelector<HTMLButtonElement>('.vsidian-keybindings-conflict button')!.click()
    expect(sent).toMatchObject([{ kind: 'keybindings.set', id: 'italic', bindings: ['ctrl+i', 'ctrl+b'], replaceConflicts: true }])
    root.remove()
  })

  it('捕获签：Enter 提交两段键位直接保存', () => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    const row = () => root.querySelector<HTMLElement>('[data-operation-id="inlineMath"]')!
    row().querySelector<HTMLButtonElement>('.vsidian-keybindings-add')!.click()
    const capture = row().querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    capture.dispatchEvent(chord('k'))
    capture.dispatchEvent(chord('m'))
    expect(capture.value).toBe('Ctrl+K Ctrl+M')
    capture.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(sent).toMatchObject([{ kind: 'keybindings.set', id: 'inlineMath', bindings: ['ctrl+k ctrl+m'], replaceConflicts: false }])
    root.remove()
  })

  it.each(['ctrlKey', 'shiftKey', 'metaKey'] as const)('录制 %s+Enter 和 Shift+Backspace，拒绝历史键', modifier => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: m => sent.push(m) })
    const root = document.body.appendChild(document.createElement('div'))
    section.mount(root)
    const row = rowOf(root, 'inlineMath')
    row.querySelector<HTMLButtonElement>('.vsidian-keybindings-add')!.click()
    const input = rowOf(root, 'inlineMath').querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    const press = (key: string, mod: string) =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key, [mod]: true, bubbles: true }))
    press('z', 'ctrlKey')
    expect(root.querySelector('[role=status]')?.textContent).toBe(zhCn['keybindingSettings.reserved'])
    press('Enter', modifier)
    expect(input.value).toMatch(/\+Enter$/)
    press('Backspace', 'shiftKey')
    expect(input.value).toMatch(/\+Enter Shift\+Backspace$/)
    expect(sent).toEqual([])
    root.remove()
  })

  it('捕获签：shift 符号键归一为物理键名（美式布局上档形态可捕获，#413 审查轮 A4）', () => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    const row = () => root.querySelector<HTMLElement>('[data-operation-id="inlineMath"]')!
    row().querySelector<HTMLButtonElement>('.vsidian-keybindings-add')!.click()
    const capture = row().querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    // 美式布局 Ctrl+Shift+; 的 event.key 是 ':'——捕获链路经 keyStep 别名
    // 归一为 semicolon（与键位路由同源；bracketleft/right 同理）
    capture.dispatchEvent(new KeyboardEvent('keydown', { key: ':', ctrlKey: true, shiftKey: true, bubbles: true }))
    expect(capture.value).toBe('Ctrl+Shift+;')
    capture.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(sent).toMatchObject([{ kind: 'keybindings.set', id: 'inlineMath', bindings: ['ctrl+shift+semicolon'], replaceConflicts: false }])
    root.remove()
  })


  it('捕获签：Esc 与失焦取消录制，草稿不残留、不发送', async () => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    const row = () => root.querySelector<HTMLElement>('[data-operation-id="bold"]')!
    const add = () => row().querySelector<HTMLButtonElement>('.vsidian-keybindings-add')!
    const capture = () => row().querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    add().click()
    capture().focus()
    capture().dispatchEvent(chord('k'))
    expect(capture().value).toBe('Ctrl+K')
    capture().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(row().querySelector('.vsidian-keybindings-capture')).toBeNull()
    // 取消后回退默认键位牌（bold 默认绑定仍在），无任何保存发出
    expect(row().querySelector('kbd')?.textContent).toBe('Ctrl+B')
    add().click()
    capture().focus()
    capture().dispatchEvent(chord('k'))
    // 失焦取消在下一帧以实际焦点位置判定（焦点已随 blur 回落 body）
    capture().blur()
    await nextFrame()
    expect(row().querySelector('.vsidian-keybindings-capture')).toBeNull()
    expect(sent).toEqual([])
    root.remove()
  })

  it('⋯ 菜单：清空绑定与恢复默认经行内菜单发送', () => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    const row = () => root.querySelector<HTMLElement>('[data-operation-id="bold"]')!
    row().querySelector<HTMLButtonElement>('.vsidian-keybindings-menu-btn')!.click()
    const menu = row().querySelector('.vsidian-keybindings-menu')!
    expect(menu.querySelectorAll('button')[0].textContent).toBe(zhCn['keybindingSettings.clearBindings'])
    menu.querySelectorAll<HTMLButtonElement>('button')[0].click()
    expect(sent[0]).toMatchObject({ kind: 'keybindings.set', id: 'bold', bindings: [] })
    section.handleHostMessage({ kind: 'keybindings.changed', overrides: { bold: [] }, requestId: 1, ok: true })
    expect(row().querySelector('.vsidian-keybindings-unbound')?.textContent)
      .toBe(zhCn['keybindingSettings.unbound'])
    row().querySelector<HTMLButtonElement>('.vsidian-keybindings-menu-btn')!.click()
    expect(row().querySelector('.vsidian-keybindings-menu')!.getAttribute('role')).toBe('menu')
    row().querySelectorAll<HTMLButtonElement>('.vsidian-keybindings-menu button')[1].click()
    expect(sent[1]).toMatchObject({ kind: 'keybindings.reset', id: 'bold' })
    root.remove()
  })

  it('按键捕获过滤模式：键盘图标切换、录制过滤、Esc 退回清空', () => {
    const section = new KeybindingSettingsSection({ postMessage: () => {} })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    section.handleHostMessage({
      kind: 'keybindings.snapshot',
      overrides: { inlineMath: ['ctrl+k ctrl+m'] },
    })
    const rowIds = () => [...root.querySelectorAll('.vsidian-keybindings-row')]
      .map((r) => r.getAttribute('data-operation-id'))
    root.querySelector<HTMLButtonElement>('.vsidian-keybindings-key-toggle')!.click()
    const toggle = root.querySelector<HTMLButtonElement>('.vsidian-keybindings-key-toggle')!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(toggle.classList.contains('is-active')).toBe(true)
    const search = root.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
    expect(search.placeholder).toBe(zhCn['keybindingSettings.capturePlaceholder'])
    search.focus()
    search.dispatchEvent(chord('k'))
    search.dispatchEvent(chord('m'))
    expect(search.value).toBe('Ctrl+K Ctrl+M')
    expect(rowIds()).toEqual(['inlineMath'])
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    const searchAfter = root.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
    expect(searchAfter.placeholder).toBe(zhCn['keybindingSettings.searchNamePlaceholder'])
    expect(root.querySelector('.vsidian-keybindings-key-toggle')!.getAttribute('aria-pressed')).toBe('false')
    expect(rowIds().length).toBeGreaterThan(1)
    root.remove()
  })
})

describe('审查修复（PR #156 复核轮：焦点与菜单编排）', () => {
  function setup(overrides: Record<string, string[]> = {}, focusEntry?: string) {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root, focusEntry)
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides })
    return { section, root, sent, cleanup: () => root.remove() }
  }
  const addOf = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLButtonElement>(`[data-operation-id="${id}"] .vsidian-keybindings-add`)!
  const captureOf = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLInputElement>(`[data-operation-id="${id}"] .vsidian-keybindings-capture`)!
  const commitOf = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLButtonElement>(`[data-operation-id="${id}"] .vsidian-keybindings-commit`)!

  it('点 ＋ 后捕获签自动聚焦（术语契约：立即捕获键盘输入）', () => {
    const { root, cleanup } = setup()
    addOf(root, 'bold').click()
    const capture = captureOf(root, 'bold')
    expect(capture).toBeTruthy()
    expect(document.activeElement).toBe(capture)
    // 焦点在捕获签上时按键直接进草稿（不经二次聚焦）
    capture.dispatchEvent(chord('b'))
    expect(capture.value).toBe('Ctrl+B')
    cleanup()
  })

  it('⋯ 菜单点击别处收起（规格：点击别处或再点 ⋯ 收起），菜单内点击不收起', () => {
    const { root, cleanup } = setup()
    root.querySelector<HTMLButtonElement>('[data-operation-id="bold"] .vsidian-keybindings-menu-btn')!.click()
    expect(root.querySelector('[data-operation-id="bold"] .vsidian-keybindings-menu')).toBeTruthy()
    // 菜单外的 pointerdown（目标 document）应收起菜单
    document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(root.querySelector('[data-operation-id="bold"] .vsidian-keybindings-menu')).toBeNull()
    // 重开菜单，pointerdown 落在菜单内目标时不收起
    root.querySelector<HTMLButtonElement>('[data-operation-id="bold"] .vsidian-keybindings-menu-btn')!.click()
    const menu2 = root.querySelector<HTMLElement>('[data-operation-id="bold"] .vsidian-keybindings-menu')!
    menu2.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(root.querySelector('[data-operation-id="bold"] .vsidian-keybindings-menu')).toBeTruthy()
    cleanup()
  })

  it('Backspace 清空草稿后 ✓ 回到禁用态（规格：✓ 在草稿为空时禁用）', () => {
    const { root, cleanup } = setup({}, 'bold')
    const capture = captureOf(root, 'bold')
    capture.dispatchEvent(chord('b'))
    expect(commitOf(root, 'bold').disabled).toBe(false)
    capture.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    expect(capture.value).toBe('')
    expect(commitOf(root, 'bold').disabled).toBe(true)
    cleanup()
  })

  it('blur 移焦到结果区内控件不取消捕获（× 一击 / Tab ✓ / 点另一行 ＋ 均不吞击）', async () => {
    const { root, cleanup } = setup()
    addOf(root, 'bold').click()
    const capture = captureOf(root, 'bold')
    capture.dispatchEvent(chord('b'))
    // 焦点实际移到另一行的 ＋（结果区内）：blur 一帧后录制继续（草稿保留）
    addOf(root, 'italic').focus()
    capture.dispatchEvent(new FocusEvent('blur'))
    await nextFrame()
    expect(root.querySelector('.vsidian-keybindings-capture')).toBeTruthy()
    expect(capture.value).toBe('Ctrl+B')
    // 焦点实际移到搜索框（结果区外）：blur 一帧后取消捕获
    const search = root.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
    search.focus()
    capture.dispatchEvent(new FocusEvent('blur'))
    await nextFrame()
    expect(root.querySelector('.vsidian-keybindings-capture')).toBeNull()
    cleanup()
  })

  it('宿主键位回推不吞捕获草稿：捕获签重建、草稿回填并重聚焦', () => {
    const { section, root, cleanup } = setup({}, 'bold')
    const capture = captureOf(root, 'bold')
    capture.dispatchEvent(chord('b'))
    // 宿主回推（如另一窗口保存后的快照）：重渲染后捕获签仍在、草稿回填、焦点恢复
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides: { italic: ['ctrl+b'] } })
    const captureAfter = captureOf(root, 'bold')
    expect(captureAfter).toBeTruthy()
    expect(captureAfter.value).toBe('Ctrl+B')
    expect(document.activeElement).toBe(captureAfter)
    cleanup()
  })

  it('按键捕获过滤模式：搜索框 readOnly 且可访问名随模式切换', () => {
    const { root, cleanup } = setup()
    const searchOf = () => root.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
    expect(searchOf().readOnly).toBe(false)
    expect(searchOf().getAttribute('aria-label')).toBe(zhCn['keybindingSettings.searchNamePlaceholder'])
    root.querySelector<HTMLButtonElement>('.vsidian-keybindings-key-toggle')!.click()
    // setKeyMode 走全量重渲染：断言落在重建后的新节点上
    expect(searchOf().readOnly).toBe(true)
    expect(searchOf().getAttribute('aria-label')).toBe(zhCn['keybindingSettings.capturePlaceholder'])
    // 切回文字模式恢复可编辑与原名
    root.querySelector<HTMLButtonElement>('.vsidian-keybindings-key-toggle')!.click()
    expect(searchOf().readOnly).toBe(false)
    expect(searchOf().getAttribute('aria-label')).toBe(zhCn['keybindingSettings.searchNamePlaceholder'])
    cleanup()
  })
})

describe('审查修复第 2 轮（N-1：离开意图不被重聚焦劫持）', () => {
  function setup2() {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides: {} })
    return { section, root, sent, cleanup: () => root.remove() }
  }
  const add2 = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLButtonElement>(`[data-operation-id="${id}"] .vsidian-keybindings-add`)!

  it('捕获中点筛选签：录制同步取消（筛选是离开意图；用 all 签避免行被过滤的假阳性）', () => {
    const { root, sent, cleanup } = setup2()
    add2(root, 'bold').click()
    const capture = root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    capture.dispatchEvent(chord('b'))
    root.querySelector<HTMLButtonElement>('.vsidian-keybindings-filter[data-filter="all"]')!.click()
    expect(root.querySelector('[data-operation-id="bold"]')).toBeTruthy()
    expect(root.querySelector('.vsidian-keybindings-capture')).toBeNull()
    expect(sent.filter((m) => (m as { kind: string }).kind === 'keybindings.set')).toEqual([])
    cleanup()
  })

  it('捕获中菜单外点收起：目标在结果区外时录制一并取消', () => {
    const { root, cleanup } = setup2()
    add2(root, 'bold').click()
    root.querySelector<HTMLButtonElement>('[data-operation-id="bold"] .vsidian-keybindings-menu-btn')!.click()
    expect(root.querySelector('[data-operation-id="bold"] .vsidian-keybindings-menu')).toBeTruthy()
    document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(root.querySelector('[data-operation-id="bold"] .vsidian-keybindings-menu')).toBeNull()
    expect(root.querySelector('.vsidian-keybindings-capture')).toBeNull()
    cleanup()
  })

  it('捕获中点「全部恢复默认」：录制取消且 resetAll 消息照发', () => {
    const { root, sent, cleanup } = setup2()
    add2(root, 'bold').click()
    root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!.dispatchEvent(chord('b'))
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button')]
    buttons.find((b) => b.textContent === zhCn['keybindingSettings.resetAll'])!.click()
    expect(root.querySelector('.vsidian-keybindings-capture')).toBeNull()
    expect(sent.filter((m) => (m as { kind: string }).kind === 'keybindings.resetAll')).toHaveLength(1)
    cleanup()
  })

  it('行内动作与宿主回推仍保留录制（重聚焦白名单路径回归）', async () => {
    const { section, root, sent, cleanup } = setup2()
    add2(root, 'bold').click()
    const capture = root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    capture.dispatchEvent(chord('b'))
    root.querySelector<HTMLButtonElement>('[data-operation-id="italic"] .vsidian-keybindings-remove')!.click()
    await nextFrame()
    const captureAfter = root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')
    expect(captureAfter).toBeTruthy()
    expect(captureAfter!.value).toBe('Ctrl+B')
    expect(document.activeElement).toBe(captureAfter)
    expect(sent.filter((m) => (m as { kind: string }).kind === 'keybindings.set')).toHaveLength(1)
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides: { italic: [] } })
    const captureAgain = root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')
    expect(captureAgain?.value).toBe('Ctrl+B')
    expect(document.activeElement).toBe(captureAgain)
    cleanup()
  })
})

describe('审查修复第 3 轮（新-1：复合状态保留录制）', () => {
  it('捕获中+菜单开着时点结果区内控件：收菜单但录制保留、草稿不清空', () => {
    const sent: unknown[] = []
    const section = new KeybindingSettingsSection({ postMessage: (m) => sent.push(m) })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides: {} })
    // 开捕获（bold）录一键，再开另一行 ⋯ 菜单
    root.querySelector<HTMLButtonElement>('[data-operation-id="bold"] .vsidian-keybindings-add')!.click()
    const capture = root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    capture.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }))
    root.querySelector<HTMLButtonElement>('[data-operation-id="italic"] .vsidian-keybindings-menu-btn')!.click()
    expect(root.querySelector('[data-operation-id="italic"] .vsidian-keybindings-menu')).toBeTruthy()
    // 点结果区内但不在该菜单容器内的目标（捕获行的 ✓ 提交钮，即复核指出的
    // 最疼场景）触发菜单外点收起：菜单收、录制留
    const commit = root.querySelector<HTMLButtonElement>('[data-operation-id="bold"] .vsidian-keybindings-commit')!
    commit.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(root.querySelector('[data-operation-id="italic"] .vsidian-keybindings-menu')).toBeNull()
    const captureAfter = root.querySelector<HTMLInputElement>('.vsidian-keybindings-capture')
    expect(captureAfter, '结果区内目标不是离开意图，录制应保留').toBeTruthy()
    expect(captureAfter!.value).toBe('Ctrl+B')
    root.remove()
  })
})

describe('#164 装载快照幂等（间歇竞态源）', () => {
  // 机制：装载回流的 keybindings.snapshot（无 requestId、overrides 与当前
  // 相同）触发 renderRows 的 replaceChildren 整体重建——Playwright
  // locator.evaluate 在协议往返间隙持有的行节点被替换为 detached，
  // computed backgroundColor 取空串（CI 负载下回流漂移到断言窗口即间歇红，
  // issue #164）。幂等快照必须跳过重建；真实变更与保存回执仍全量重渲染。
  it('相同 overrides 的装载快照不重建行 DOM，外部变更仍重建', () => {
    const section = new KeybindingSettingsSection({ postMessage: () => {} })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    const tag = root.querySelector<HTMLElement>('[data-operation-id="bold"] .vsidian-keybindings-tag')!
    expect(tag.isConnected).toBe(true)

    // 装载回流：overrides 与初始态等价（无用户覆盖）、无 requestId → 幂等
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides: {} })
    expect(tag.isConnected, '幂等快照不得替换行节点（#164：重建使已解析节点 detached）').toBe(true)

    // 保存回执（带 requestId）不受幂等短路影响：仍走全渲染（status 更新依赖）
    section.handleHostMessage({ kind: 'keybindings.changed', overrides: {}, requestId: 1, ok: true })
    const afterReceipt = root.querySelector<HTMLElement>('[data-operation-id="bold"] .vsidian-keybindings-tag')!
    expect(afterReceipt.isConnected).toBe(true)

    // 外部变更（overrides 不同、无 requestId）→ 全量重建
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides: { bold: ['ctrl+alt+b'] } })
    const fresh = root.querySelector<HTMLElement>('[data-operation-id="bold"] .vsidian-keybindings-tag')!
    expect(fresh).not.toBe(tag)
    expect(fresh.textContent).toContain('Ctrl+Alt+B')
    root.remove()
  })
})

describe('会话内恢复：captureState/restoreState（分页内输入态透传载荷）', () => {
  /** 生产口径装配：mount 后推快照，返回句柄 */
  function setupRestore(overrides: Record<string, string[]> = {}) {
    const section = new KeybindingSettingsSection({ postMessage: () => {} })
    const root = document.createElement('div')
    document.body.append(root)
    section.mount(root)
    section.handleHostMessage({ kind: 'keybindings.snapshot', overrides })
    return { section, root, cleanup: () => root.remove() }
  }
  const searchOf = (root: HTMLElement) => root.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
  const chipOf = (root: HTMLElement, kind: string) =>
    root.querySelector<HTMLButtonElement>(`.vsidian-keybindings-filter[data-filter="${kind}"]`)!
  const rowIds = (root: HTMLElement) => [...root.querySelectorAll('.vsidian-keybindings-row')]
    .map((r) => r.getAttribute('data-operation-id'))

  it('captureState 序列化四项输入态（query/keyQuery/searchMode/filter）', () => {
    const { section, root, cleanup } = setupRestore({ bold: [] })
    searchOf(root).value = '粗体'
    searchOf(root).dispatchEvent(new Event('input', { bubbles: true }))
    chipOf(root, 'userAssigned').click()
    const state = section.captureState() as Record<string, unknown>
    expect(state).toEqual({ query: '粗体', keyQuery: '', searchMode: 'text', filter: 'userAssigned' })
    cleanup()
  })

  it('录制现场不入载荷：捕获中 captureState 仍只产出四项（selected/draft/菜单开合不产出）', () => {
    const { section, root, cleanup } = setupRestore()
    rowOf(root, 'bold').querySelector<HTMLButtonElement>('.vsidian-keybindings-add')!.click()
    const capture = rowOf(root, 'bold').querySelector<HTMLInputElement>('.vsidian-keybindings-capture')!
    capture.dispatchEvent(chord('b'))
    rowOf(root, 'bold').querySelector<HTMLButtonElement>('.vsidian-keybindings-menu-btn')!.click()
    const state = section.captureState() as Record<string, unknown>
    // 边界契约：录制（selected/draft）与 ⋯ 菜单开合恢复无意义且可能误存键位，
    // 载荷不得携带这些键
    expect(Object.keys(state).sort()).toEqual(['filter', 'keyQuery', 'query', 'searchMode'])
    cleanup()
  })

  it('restoreState 恢复四项并反映到渲染：搜索词、筛选签、行过滤', () => {
    const { section, root, cleanup } = setupRestore({
      bold: [], italic: ['ctrl+b'], find: ['ctrl+b'],
    })
    // 模拟面板重载：全新 mount 前 restore（selectSection 链路的调用时序）
    section.restoreState({ query: '粗', searchMode: 'text', keyQuery: '', filter: 'userAssigned' })
    expect(searchOf(root).value).toBe('')  // 旧 DOM 不受影响（restore 只改字段）
    const fresh = document.createElement('div')
    document.body.append(fresh)
    section.mount(fresh)
    expect(searchOf(fresh).value).toBe('粗')
    expect(chipOf(fresh, 'userAssigned').getAttribute('aria-pressed')).toBe('true')
    // userAssigned 命中 bold/italic/find，query「粗」仅匹配操作名「粗体」
    expect(rowIds(fresh)).toEqual(['bold'])
    fresh.remove()
    cleanup()
  })

  it('restoreState 恢复键位过滤模式：searchMode=key 时搜索框为捕获面（readOnly）', () => {
    const { section, cleanup } = setupRestore({ inlineMath: ['ctrl+k ctrl+m'] })
    section.restoreState({ query: '', keyQuery: 'ctrl+k ctrl+m', searchMode: 'key', filter: 'all' })
    const fresh = document.createElement('div')
    document.body.append(fresh)
    section.mount(fresh)
    const search = fresh.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
    expect(search.readOnly).toBe(true)
    expect(search.value).toBe('Ctrl+K Ctrl+M')
    expect(rowIds(fresh)).toEqual(['inlineMath'])
    fresh.remove()
    cleanup()
  })

  it('restoreState 形态不符整条忽略（null/字符串/未知 filter 值不落入字段）', () => {
    const { section, cleanup } = setupRestore()
    section.restoreState(null)
    section.restoreState('keybindings')
    section.restoreState({ query: 42, filter: 'nonsense', searchMode: 'voice' })
    const state = section.captureState() as Record<string, unknown>
    expect(state).toEqual({ query: '', keyQuery: '', searchMode: 'text', filter: 'all' })
    cleanup()
  })

  it('restore 不重建录制现场：恢复后无捕获签、＋在位（selected/draft 不入载荷的回放侧）', () => {
    const { section, cleanup } = setupRestore()
    section.restoreState({ query: '粗体', searchMode: 'text', keyQuery: '', filter: 'all' })
    const fresh = document.createElement('div')
    document.body.append(fresh)
    section.mount(fresh)
    expect(fresh.querySelector('.vsidian-keybindings-capture')).toBeNull()
    expect(rowOf(fresh, 'bold').querySelector('.vsidian-keybindings-add')).toBeTruthy()
    fresh.remove()
    cleanup()
  })

  it('显式定位优先于恢复：mount 带 focusEntry 时输入态清空（既有清空分支保持）', () => {
    const { section, cleanup } = setupRestore()
    section.restoreState({ query: '粗体', searchMode: 'text', keyQuery: '', filter: 'userAssigned' })
    const fresh = document.createElement('div')
    document.body.append(fresh)
    section.mount(fresh, 'italic')
    expect(searchOf(fresh).value).toBe('')
    expect(chipOf(fresh, 'all').getAttribute('aria-pressed')).toBe('true')
    // 定位目标行在场（捕获签就地打开，与全局搜索定位行为一致）
    expect(rowOf(fresh, 'italic').querySelector('.vsidian-keybindings-capture')).toBeTruthy()
    fresh.remove()
    cleanup()
  })

  it('setStateSink：输入态变化经 sink 通知（视图据此重报 uiState 携带 state）', () => {
    const sinkCalls: number[] = []
    const { section, root, cleanup } = setupRestore()
    section.setStateSink(() => sinkCalls.push(1))
    const before = sinkCalls.length
    searchOf(root).value = '粗体'
    searchOf(root).dispatchEvent(new Event('input', { bubbles: true }))
    expect(sinkCalls.length).toBe(before + 1)
    chipOf(root, 'conflict').click()
    expect(sinkCalls.length).toBe(before + 2)
    root.querySelector<HTMLButtonElement>('.vsidian-keybindings-key-toggle')!.click()
    expect(sinkCalls.length).toBe(before + 3)
    cleanup()
  })
})

function rowOf(root: HTMLElement, id: string): HTMLElement {
  return root.querySelector<HTMLElement>(`[data-operation-id="${id}"]`)!
}
