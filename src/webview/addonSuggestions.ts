// 页面级注册表。组件只给出局部 ID 和候选，来源、编辑权限、故障通道由装载器持有。
import { isUsableBehaviorName, isUsableLocalId, resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang } from '../shared/i18n'
import type { SuggestionController } from './suggestionController'
import type { AddonCommandsRuntime } from './addonCommands'
import { validSuggestionTrigger } from './suggestionTrigger'
import type { AddonSuggestionCellRenderer, AddonSuggestionLayout, AddonSuggestionMount, AddonSuggestionSlot } from '../shared/addonSuggestionLayout'
import { controlSlots, snapshotLayouts, type SuggestionLayouts } from './suggestionLayout'
import { addonLocalIdProblem } from '../shared/addonCommands'
import {
  defaultSuggestionPreferences, rememberSuggestionSources, suggestionRows, type SuggestionDescriptor, type SuggestionPreferences,
} from '../shared/suggestionPreferences'
import type { AddonApplyEditsRequest, AddonApplyEditsResult } from '../shared/addonEditApi'
import type {
  AddonSuggestionCommandContext, AddonSuggestionAction, AddonSuggestionControls, AddonSuggestionItem, AddonSuggestionPreviewRenderer, AddonSuggestionRegistration, AddonSuggestionRegisterResult,
} from '../shared/addonSuggestions'

interface SuggestionOwner {
  /** 仅平台持有；公开候选图标仍是纯文本。按列表帧释放正文外观探针。 */
  decorateList?(view: import('@codemirror/view').EditorView, rows: readonly HTMLElement[],
    items: readonly AddonSuggestionItem[]): () => void
  addonId: string
  generation: number
  commands?: AddonCommandsRuntime
  apply(instanceId: string, request: AddonApplyEditsRequest): Promise<AddonApplyEditsResult>
  command(instanceId: string, id: string, accepted?: AddonSuggestionCommandContext): boolean
  reportFault(detail: string): void
}

export interface SuggestionProvider extends SuggestionOwner {
  key: string
  registration: AddonSuggestionRegistration
  preview?: { render: AddonSuggestionPreviewRenderer; signal: AbortSignal }
  cell?: { render: AddonSuggestionCellRenderer; signal: AbortSignal }
  layout?: SuggestionLayouts & { signal: AbortSignal }
  render?: { slot: AddonSuggestionSlot; mount: AddonSuggestionMount; signal: AbortSignal }
  signal: AbortSignal
  dispose(): void
}

function validButtonAction(action: AddonSuggestionAction | { kind: 'accept' }): boolean {
  switch (action?.kind) {
    case 'insert':
      return typeof action.text === 'string' && !action.text.includes('\r') &&
        (action.cursorOffset === undefined || (Number.isInteger(action.cursorOffset) &&
          action.cursorOffset >= 0 && action.cursorOffset <= action.text.length)) &&
        (action.keepOpen === undefined || typeof action.keepOpen === 'boolean')
    case 'command':
      return addonLocalIdProblem(action.id) === null
    case 'stage':
      return typeof action.stage === 'string' && !!action.stage.trim() &&
        (action.query === undefined || typeof action.query === 'string')
    case 'refresh':
    case 'close':
    case 'accept':
      return true
    default:
      return false
  }
}

function validControls(controls: AddonSuggestionControls): boolean {
  const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0
  if (!controls || typeof controls !== 'object' || Array.isArray(controls)) return false
  const { search, preview, filters, buttons, hints } = controls
  if (search !== undefined && (!text(search?.label) ||
    (search.gridNavigation !== undefined && !['auto', 'afterVertical'].includes(search.gridNavigation)) ||
    (search.autoFocus !== undefined && typeof search.autoFocus !== 'boolean'))) return false
  if (preview !== undefined && !text(preview?.label)) return false
  if (filters !== undefined && (!Array.isArray(filters) ||
    !filters.every(f => isUsableLocalId(f?.id) && text(f.label)) ||
    new Set(filters.map(f => f.id)).size !== filters.length)) return false
  if (buttons !== undefined && (!Array.isArray(buttons) ||
    !buttons.every(b => text(b?.label) && validButtonAction(b.action)))) return false
  return hints === undefined || (Array.isArray(hints) && hints.every(text))
}

function snapshotControls(controls: AddonSuggestionControls): AddonSuggestionControls {
  const { search, preview, filters, buttons, hints } = controls
  return Object.freeze({
    search: search && Object.freeze({ ...search }),
    preview: preview && Object.freeze({ ...preview }),
    filters: filters && Object.freeze(filters.map(filter => Object.freeze({ ...filter }))),
    buttons: buttons && Object.freeze(buttons.map(button =>
      Object.freeze({ label: button.label, action: Object.freeze({ ...button.action }) }))),
    hints: hints && Object.freeze([...hints]),
  })
}

export class AddonSuggestionRegistry {
  private readonly entries = new Map<string, SuggestionProvider>()
  private preferences = defaultSuggestionPreferences
  private enabled = suggestionRows([], this.preferences)
  private readonly instances = new Set<SuggestionController>()

  constructor(private readonly report?: (addonId: string, generation: number, entries: SuggestionDescriptor[]) => void) {}

  attach(instance: SuggestionController): () => void {
    this.instances.add(instance)
    return () => this.instances.delete(instance)
  }

  forTarget(target: EventTarget | null): SuggestionController | undefined {
    for (const instance of this.instances) if (instance.owns(target)) return instance
    return undefined
  }

  cycle(): boolean {
    for (const instance of this.instances) if (instance.cycle()) return true
    return false
  }

  applyPreferences(preferences: SuggestionPreferences): void {
    this.preferences = preferences
    this.rebuild()
  }

  /** 内置与组件按用途先选来源，获选后才参与触发。 */
  resolved() { return this.enabled }
  provider(key: string) { return this.entries.get(key) }

  private rebuild(owner?: SuggestionOwner): void {
    const catalog: SuggestionDescriptor[] = []
    for (const { addonId, registration: { id, name, purpose } } of this.entries.values()) {
      if (addonId !== '@builtin') catalog.push({ addonId, id, name, purpose })
    }
    // 等待宿主统一快照期间，同页连续注册也不能抢占已打开的会话。
    this.preferences = rememberSuggestionSources(this.preferences, catalog)
    this.enabled = suggestionRows(catalog, this.preferences).filter(r => r.enabled)
    for (const instance of this.instances) instance.reconcile()
    if (owner && owner.addonId !== '@builtin') {
      this.report?.(owner.addonId, owner.generation, catalog.filter(r => r.addonId === owner.addonId))
    }
  }

  register(owner: SuggestionOwner, spec: AddonSuggestionRegistration): AddonSuggestionRegisterResult {
    if (!spec || !isUsableLocalId(spec.id) || !isUsableLocalId(spec.purpose) ||
      !isUsableBehaviorName(spec.name) || typeof spec.query !== 'function' ||
      (spec.onAccept !== undefined && typeof spec.onAccept !== 'function') ||
      (spec.onKey !== undefined && typeof spec.onKey !== 'function') ||
      (spec.keyPolicy !== undefined && (!spec.keyPolicy || typeof spec.keyPolicy !== 'object' ||
        Array.isArray(spec.keyPolicy) || [spec.keyPolicy.modified, spec.keyPolicy.search, spec.keyPolicy.control]
          .some(flag => flag !== undefined && typeof flag !== 'boolean'))) ||
      (spec.initialSelection !== undefined && !['auto', 'first', 'none'].includes(spec.initialSelection)) ||
      (spec.controls !== undefined && !validControls(spec.controls)) ||
      !validSuggestionTrigger(spec)) {
      return { ok: false, reason: 'invalid-registration' }
    }
    const key = `${owner.addonId}#${spec.id}`
    if (this.entries.has(key)) return { ok: false, reason: 'duplicate-id' }
    const { shortcut } = spec
    if (shortcut !== undefined && (!shortcut ||
      (shortcut.defaultBindings !== undefined && !Array.isArray(shortcut.defaultBindings)))) {
      return { ok: false, reason: 'invalid-registration' }
    }
    const binding = shortcut && owner.commands?.registerSuggestionShortcut(owner.addonId, owner.generation, {
      id: shortcut.id, title: resolveAddonBehaviorName(spec.name, currentLocaleLang()), mode: 'live',
      defaultBindings: shortcut.defaultBindings,
    }, key)
    if (shortcut && !binding?.ok) return { ok: false, reason: 'invalid-registration' }
    const lifetime = new AbortController()
    const dispose = () => {
      if (lifetime.signal.aborted) return
      this.entries.delete(key)
      binding?.dispose()
      lifetime.abort()
      this.rebuild(owner)
    }
    const registration = {
      ...spec, on: spec.on?.slice(), trigger: spec.trigger, query: spec.query,
      controls: spec.controls && snapshotControls(spec.controls),
      keyPolicy: spec.keyPolicy && Object.freeze({ ...spec.keyPolicy }),
    }
    this.entries.set(key, { ...owner, key, registration, signal: lifetime.signal, dispose })
    this.rebuild(owner)
    return { ok: true, dispose }
  }

  providers(): Iterable<SuggestionProvider> {
    return this.entries.values()
  }

  registerPreview(
    addonId: string, generation: number, id: string, render: AddonSuggestionPreviewRenderer,
  ): AddonSuggestionRegisterResult {
    if (!isUsableLocalId(id)) return { ok: false, reason: 'invalid-registration' }
    const provider = this.entries.get(`${addonId}#${id}`)
    if (!provider || provider.generation !== generation || typeof render !== 'function') {
      return { ok: false, reason: 'invalid-registration' }
    }
    if (provider.preview) return { ok: false, reason: 'duplicate-id' }
    const lifetime = new AbortController()
    const { signal } = lifetime
    provider.preview = { render, signal }
    const dispose = () => {
      if (signal.aborted) return
      delete provider.preview
      lifetime.abort()
    }
    provider.signal.addEventListener('abort', dispose, { signal })
    return { ok: true, dispose }
  }

  registerCell(addonId: string, generation: number, id: string,
    render: AddonSuggestionCellRenderer): AddonSuggestionRegisterResult {
    const provider = isUsableLocalId(id) && this.entries.get(`${addonId}#${id}`)
    if (!provider || provider.generation !== generation || typeof render !== 'function' ||
      provider.render?.slot === 'list' || provider.render?.slot === 'panel') {
      return { ok: false, reason: 'invalid-registration' }
    }
    if (provider.cell) return { ok: false, reason: 'duplicate-id' }
    const lifetime = new AbortController()
    const { signal } = lifetime
    provider.cell = { render, signal }
    const dispose = () => {
      if (signal.aborted) return
      delete provider.cell
      lifetime.abort()
    }
    provider.signal.addEventListener('abort', dispose, { signal })
    return { ok: true, dispose }
  }

  registerRender(addonId: string, generation: number, id: string, slot: AddonSuggestionSlot,
    mount: AddonSuggestionMount): AddonSuggestionRegisterResult {
    const provider = isUsableLocalId(id) && this.entries.get(`${addonId}#${id}`)
    if (!provider || provider.generation !== generation || typeof mount !== 'function') {
      return { ok: false, reason: 'invalid-registration' }
    }
    if (provider.render) return { ok: false, reason: 'duplicate-id' }
    if ((provider.cell && (slot === 'panel' || slot === 'list')) ||
      (slot !== 'panel' && !controlSlots(provider.registration.controls).has(slot))) {
      return { ok: false, reason: 'invalid-registration' }
    }
    const lifetime = new AbortController()
    const { signal } = lifetime
    provider.render = { slot, mount, signal }
    const dispose = () => {
      if (signal.aborted) return
      delete provider.render
      lifetime.abort()
    }
    provider.signal.addEventListener('abort', dispose, { signal })
    return { ok: true, dispose }
  }

  registerLayout(addonId: string, generation: number, id: string, layout: AddonSuggestionLayout,
    stages?: Readonly<Record<string, AddonSuggestionLayout>>): AddonSuggestionRegisterResult {
    if (!isUsableLocalId(id)) return { ok: false, reason: 'invalid-registration' }
    const provider = this.entries.get(`${addonId}#${id}`)
    if (!provider || provider.generation !== generation) return { ok: false, reason: 'invalid-registration' }
    if (provider.layout) return { ok: false, reason: 'duplicate-id' }
    const layouts = snapshotLayouts(provider.registration.controls, layout, stages)
    if (!layouts) return { ok: false, reason: 'invalid-registration' }
    const lifetime = new AbortController()
    const { signal } = lifetime
    provider.layout = { ...layouts, signal }
    const dispose = () => {
      if (signal.aborted) return
      delete provider.layout
      lifetime.abort()
    }
    provider.signal.addEventListener('abort', dispose, { signal })
    return { ok: true, dispose }
  }

  releaseAddon(addonId: string, generation: number): void {
    for (const entry of this.entries.values()) {
      if (entry.addonId === addonId && entry.generation === generation) entry.dispose()
    }
  }
}

/** 复制并核对组件返回的可确认内容，不让展示后被复用的对象改写用户所选的文本。 */
export function snapshotSuggestionItems(items: readonly AddonSuggestionItem[]): AddonSuggestionItem[] {
  if (!Array.isArray(items)) throw new TypeError('expected suggestion list')
  const ids = new Set<string>()
  return items.map((item: AddonSuggestionItem) => {
    const row = { ...item }
    if (typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id) ||
      typeof row.label !== 'string' || !row.label.trim() || typeof row.insertText !== 'string' ||
      row.insertText.includes('\r') ||
      (row.disabled !== undefined && typeof row.disabled !== 'boolean') ||
      [row.disabledReason, row.icon, row.subtitle, row.group, row.badge, row.preview].some(value => value !== undefined && typeof value !== 'string') ||
      (row.cursorOffset !== undefined && (!Number.isInteger(row.cursorOffset) ||
        row.cursorOffset < 0 || row.cursorOffset > row.insertText.length))) {
      throw new TypeError('invalid suggestion item')
    }
    ids.add(row.id)
    if (row.highlights !== undefined) {
      let last = 0
      row.highlights = row.highlights.map(({ from, to }) => {
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < last || to <= from || to > row.label.length) {
          throw new TypeError('invalid suggestion highlight')
        }
        last = to
        return { from, to }
      })
    }
    return row
  })
}
