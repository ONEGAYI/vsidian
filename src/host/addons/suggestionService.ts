import { mergeBehaviorOrderPreservingUnknown } from '../../shared/addonBehaviors'
import {
  defaultSuggestionPreferences, isSuggestionPreferences, suggestionRows,
  type SuggestionChange, type SuggestionDescriptor, type SuggestionPreferences,
} from '../../shared/suggestionPreferences'

/** 与命令目录一样，编辑器关闭后保留最后已知注册表。组件退出只撤来源，不丢用户选择。 */
export class SuggestionService {
  private readonly reports = new Map<string, { generation: number; entries: SuggestionDescriptor[] }>()
  private state: SuggestionPreferences
  private pending = Promise.resolve(true)

  constructor(initial: unknown, private readonly persist: (state: SuggestionPreferences) => PromiseLike<void>) {
    this.state = isSuggestionPreferences(initial) ? initial : defaultSuggestionPreferences
  }

  get preferences(): SuggestionPreferences { return this.state }

  report(addonId: string, generation: number, entries: SuggestionDescriptor[]): void {
    if (!entries.length) this.reports.delete(addonId)
    else this.reports.set(addonId, { generation, entries })
  }

  releaseStale(current: (id: string, generation: number) => boolean): boolean {
    const before = this.reports.size
    for (const [id, report] of this.reports) {
      if (!current(id, report.generation)) this.reports.delete(id)
    }
    return before !== this.reports.size
  }

  catalog(): SuggestionDescriptor[] {
    return [...this.reports.values()].flatMap(r => r.entries)
  }

  update(change: SuggestionChange): Promise<boolean> {
    this.pending = this.pending.then(async () => {
      const next = { ...this.state }
      const rows = suggestionRows(this.catalog(), next)
      if (change.type === 'order') {
        if (rows.length !== change.order.length || !rows.every(r => change.order.includes(r.purpose))) return false
        next.order = mergeBehaviorOrderPreservingUnknown(change.order, next.order)
      } else {
        const row = rows.find(r => r.purpose === change.purpose)
        if (!row) return false
        if (change.type === 'source') {
          if (!row.providers.some(p => p.key === change.key)) return false
          next.sources = next.sources.filter(s => s.purpose !== change.purpose)
          next.sources.push({ purpose: change.purpose, key: change.key })
        } else {
          next.disabled = next.disabled.filter(id => id !== change.purpose)
          if (!change.enabled) next.disabled.push(change.purpose)
        }
      }
      try {
        await this.persist(next)
      } catch {
        return false
      }
      this.state = next
      return true
    })
    return this.pending
  }
}
