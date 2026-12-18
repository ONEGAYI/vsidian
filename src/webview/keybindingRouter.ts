import { normalizeChord, resolveKeybinding, type KeybindingOverrides, type BindingScope } from '../shared/keybindings'

type KeyInput = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'isComposing'> &
  Partial<Pick<KeyboardEvent, 'keyCode' | 'getModifierState'>>

export function isCompositionKey(event: KeyInput): boolean {
  return event.isComposing || event.keyCode === 229 || ['Process', 'Dead', 'Unidentified', 'AltGraph'].includes(event.key) ||
    event.getModifierState?.('AltGraph') === true
}

/** 录制和执行使用同一份美式布局符号表，修饰键仍由事件提供。 */
const aliases: Record<string, string> = {
  ' ': 'space', Escape: 'escape', ArrowUp: 'up', ArrowDown: 'down',
  ArrowLeft: 'left', ArrowRight: 'right', PageUp: 'pageup', PageDown: 'pagedown',
  '+': 'equal', '=': 'equal', Add: 'equal',
  '-': 'minus', Subtract: 'minus',
  ',': 'comma', '.': 'period', '/': 'slash',
  '\\': 'backslash', ';': 'semicolon', "'": 'quote', '[': 'bracketleft', ']': 'bracketright',
  '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
  '{': 'bracketleft', '}': 'bracketright', '_': 'minus', '<': 'comma',
  '>': 'period', '?': 'slash', '|': 'backslash', ':': 'semicolon', '"': 'quote',
}

export function keyStep(event: KeyInput): string | null {
  if (isCompositionKey(event)) return null
  const key = aliases[event.key] ?? event.key.toLowerCase()
  return normalizeChord(`${event.ctrlKey ? 'ctrl+' : ''}${event.altKey ? 'alt+' : ''}${event.shiftKey ? 'shift+' : ''}${event.metaKey ? 'meta+' : ''}${key}`)
}

export class KeybindingRouter {
  private prefix: { step: string; scope: BindingScope; context?: BindingScope; session?: AbortSignal; target: EventTarget | null } | null = null
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private overrides: KeybindingOverrides, private readonly execute: (id: string) => void,
    /** 情境命令仅在实际处理时消费。undefined 表示常规命令，沿用原执行链。 */
    private readonly contextual?: (id: string) => boolean | undefined,
  ) {}

  update(overrides: KeybindingOverrides): void { this.overrides = overrides; this.cancel() }
  private readonly clearPrefix = () => this.cancel()

  cancel(): void {
    this.prefix?.session?.removeEventListener('abort', this.clearPrefix)
    this.prefix = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }

  handle(event: KeyboardEvent, mode: 'live' | 'reading', inEditor: boolean, allowWrites = true,
    { context, nativePaste = false, session, beforeEditorDefault, step = keyStep(event) }: {
      context?: Exclude<BindingScope, 'editor'>
      nativePaste?: boolean
      step?: string | null
      session?: AbortSignal
      beforeEditorDefault?: () => boolean
    } = {},
  ): boolean {
    if (session?.aborted || !step && isCompositionKey(event)) { this.cancel(); return false }
    if (this.prefix && (this.prefix.session !== session || this.prefix.target !== event.target ||
        this.prefix.context !== context || (!inEditor && this.prefix.scope === 'editor'))) {
      this.cancel()
    }
    if (!inEditor && !context) return false
    if (event.key === 'Escape' && this.prefix) { this.cancel(); event.preventDefault(); event.stopPropagation(); return true }
    if (!step) return false

    const candidates: [BindingScope, string][] = []
    if (this.prefix) {
      // 首段选定的场景拥有该弦。第二段未完成时，才按单键重新路由。
      candidates.push([this.prefix.scope, `${this.prefix.step} ${step}`])
      this.cancel()
    }
    if (context) candidates.push([context, step])
    if (inEditor) candidates.push(['editor', step])
    for (const [scope, chord] of candidates) {
      const result = resolveKeybinding(this.overrides, mode, chord, allowWrites, scope)
      if (result.kind === 'none') continue
      // 已配置的编辑键和已开始的弦优先；单段出厂默认键允许会话先处理。
      if (scope === 'editor' && chord === step && result.kind === 'command' &&
        !Object.hasOwn(this.overrides, result.id) && beforeEditorDefault?.()) return true
      const handled = result.kind === 'command' ? this.contextual?.(result.id) : undefined
      if (handled === false) continue
      // 截断 VS Code webview 预加载脚本在 window 冒泡阶段向工作台转发。
      event.stopPropagation()
      // 普通粘贴要保留原生 paste 事件（文件和多格式剪贴板）；仅对实际命中
      // 的单键普通粘贴放行，不覆盖浮层命令或两段键。
      if (nativePaste && result.kind === 'command' && result.id === 'paste' &&
          (chord === 'ctrl+v' || chord === 'meta+v')) return true
      event.preventDefault()
      if (result.kind === 'prefix') {
        this.prefix = { step, scope, context, session, target: event.target }
        session?.addEventListener('abort', this.clearPrefix, { once: true })
        this.timer = setTimeout(() => this.cancel(), 1200)
      } else if (handled !== true) {
        this.execute(result.id)
      }
      return true
    }
    return false
  }
}
