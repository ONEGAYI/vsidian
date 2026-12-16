// 页面级注册表。组件只给出局部 ID 和候选，来源、编辑权限、故障通道由装载器持有。
import { isUsableBehaviorName, isUsableLocalId } from '../shared/addonBehaviors'
import type { AddonApplyEditsRequest, AddonApplyEditsResult } from '../shared/addonEditApi'
import type {
  AddonSuggestionItem, AddonSuggestionPreviewRenderer, AddonSuggestionRegistration, AddonSuggestionRegisterResult,
} from '../shared/addonSuggestions'

interface SuggestionOwner {
  addonId: string
  generation: number
  apply(instanceId: string, request: AddonApplyEditsRequest): Promise<AddonApplyEditsResult>
  command(instanceId: string, id: string): boolean
  reportFault(detail: string): void
}

export interface SuggestionProvider extends SuggestionOwner {
  key: string
  registration: AddonSuggestionRegistration
  preview?: { render: AddonSuggestionPreviewRenderer; signal: AbortSignal }
  signal: AbortSignal
  dispose(): void
}

export class AddonSuggestionRegistry {
  private readonly entries = new Map<string, SuggestionProvider>()

  register(owner: SuggestionOwner, spec: AddonSuggestionRegistration): AddonSuggestionRegisterResult {
    if (!spec || !isUsableLocalId(spec.id) || !isUsableLocalId(spec.purpose) ||
      !isUsableBehaviorName(spec.name) || typeof spec.query !== 'function' ||
      (spec.onAccept !== undefined && typeof spec.onAccept !== 'function') ||
      (spec.onKey !== undefined && typeof spec.onKey !== 'function') ||
      typeof spec.trigger !== 'string' || !spec.trigger || /\s/.test(spec.trigger)) {
      return { ok: false, reason: 'invalid-registration' }
    }
    const key = `${owner.addonId}#${spec.id}`
    if (this.entries.has(key)) return { ok: false, reason: 'duplicate-id' }
    const lifetime = new AbortController()
    const dispose = () => {
      if (lifetime.signal.aborted) return
      this.entries.delete(key)
      lifetime.abort()
    }
    this.entries.set(key, { ...owner, key, registration: { ...spec, query: spec.query }, signal: lifetime.signal, dispose })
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
      [row.icon, row.subtitle, row.group, row.badge].some(value => value !== undefined && typeof value !== 'string') ||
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
