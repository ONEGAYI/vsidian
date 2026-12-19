import type { AddonSuggestionKeyboard, AddonSuggestionRegistration } from '../shared/addonSuggestions'
import { isHistoryStep } from '../shared/keybindings'
import { isCompositionKey, keyStep, type KeybindingRouter } from './keybindingRouter'

const arbitrated = new WeakSet<KeyboardEvent>()
/** 单格把未消费的结构键转到 CM6 时，副本不得重新进入快捷键路由。 */
export function inheritSuggestionArbitration(original: KeyboardEvent, forwarded: KeyboardEvent): void {
  if (arbitrated.has(original)) arbitrated.add(forwarded)
}

export function wasArbitrated(event: KeyboardEvent): boolean {
  return arbitrated.has(event)
}

const modifiers = new Set(['Control', 'Meta', 'Shift', 'Alt', 'CapsLock'])
const navigation = new Set(['ArrowUp', 'ArrowDown', 'Enter'])

interface KeyboardSession {
  source: AddonSuggestionKeyboard['source']
  signal: AbortSignal
  composing: boolean
  escape(): void
  handle(keyboard: AddonSuggestionKeyboard, notify: boolean, defaults: boolean): boolean
  policy: AddonSuggestionRegistration['keyPolicy']
  gridKey: boolean
}

/** 1.11 的字符键包括 Shift 生成的 #、^、| 等。结构键的 Shift 变体则是新组合键。 */
function dispatch(event: KeyboardEvent, session: KeyboardSession, chord: string | null): boolean {
  const { source, policy, gridKey } = session
  const { key, code, ctrlKey, metaKey, shiftKey, altKey, repeat } = event
  if (modifiers.has(key)) return false
  const modified = ctrlKey || metaKey || altKey || (shiftKey && key.length !== 1)
  const legacy = navigation.has(key) || gridKey ||
    (source === 'editor' && (key === 'Tab' || key.length === 1))
  // 搜索框的 Tab 始终用于面板切焦；其他控件默认保留原生语义。
  const defaults = source !== 'control' && !modified && legacy
  const notify = source === 'control' ? !!policy?.control :
    source === 'search' ? !!policy?.search || defaults : legacy || modified
  const subscribed = notify && (!modified || policy?.modified === true)
  if (!defaults && !subscribed) return false
  const snapshot = Object.freeze({ chord, key, code, ctrlKey, metaKey, shiftKey, altKey, repeat, source })
  if (!session.handle(snapshot, subscribed, defaults)) return false
  event.preventDefault()
  event.stopPropagation()
  return true
}

/** 仅针对命中当前会话的真实输入通道。未消费的事件自然到达控件或 CM6，不重派。 */
export function arbitrateSuggestionKey(
  event: KeyboardEvent, session: KeyboardSession, router: KeybindingRouter, allowWrites: boolean,
): void {
  if (arbitrated.has(event) || event.defaultPrevented) return
  arbitrated.add(event)
  const step = keyStep(event)
  if (session.composing || !step && isCompositionKey(event)) { router.cancel(); return }
  // 正文由 Live 的 Prec.highest 转发，搜索框保留浏览器的原生历史。
  if (step && isHistoryStep(step)) { router.cancel(); return }
  if (event.key === 'Escape') {
    router.cancel()
    event.preventDefault()
    event.stopPropagation()
    session.escape()
    return
  }
  const editor = session.source === 'editor'
  let handled: boolean | undefined
  const offer = () => handled ??= dispatch(event, session, step)
  if (!router.handle(event, 'live', editor, editor && allowWrites, {
    context: 'suggestion', session: session.signal, nativePaste: editor, step, beforeEditorDefault: offer,
  })) offer()
}
