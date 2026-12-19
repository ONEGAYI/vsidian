import { t } from '../shared/i18n'
import { AddonBehaviorManageSection, type BehaviorManageToastChannel } from './addonBehaviorManageSection'
import type { SettingsPageBridge, SettingsPageSection } from './settingsPageView'
import { mountSettingsTabs } from './settingsTabs'
import { SuggestionSettingsSection, SUGGESTIONS_ORDER_ENTRY } from './suggestionSettingsSection'

type InputTab = 'behaviors' | 'suggestions'

/** 两个视图各自接收宿主回显，只挂载当前视图，避免隐藏的筛选菜单、定位和
 *  调序回执干扰另一张列表的焦点。 */
export class InputManagementSection implements SettingsPageSection {
  readonly id = 'input-management'
  readonly bare = true
  readonly icon = 'inputCursor' as const
  get title(): string { return t('settings.inputManagement') }
  get description(): string { return t('settings.inputManagement.description') }
  get entries() { return [...this.behaviors.entries, ...this.suggestions.entries] }

  private readonly behaviors: AddonBehaviorManageSection
  private readonly suggestions: SuggestionSettingsSection
  readonly legacyTabs: ReadonlyMap<string, InputTab>
  private activeTab: InputTab = 'behaviors'
  private stateSink?: () => void

  constructor(bridge: SettingsPageBridge, toast?: BehaviorManageToastChannel) {
    this.behaviors = new AddonBehaviorManageSection(bridge, toast)
    this.suggestions = new SuggestionSettingsSection(bridge)
    this.legacyTabs = new Map([[this.behaviors.id, 'behaviors'], [this.suggestions.id, 'suggestions']])
  }

  handleHostMessage(message: unknown): void {
    this.behaviors.handleHostMessage(message)
    this.suggestions.handleHostMessage(message)
  }

  setStateSink(sink: () => void): void {
    this.stateSink = sink
    this.behaviors.setStateSink(sink)
  }

  // 沿用原行为分页的 page、query 字段；切到联想时也保留这两个值。
  captureState() {
    return { tab: this.activeTab, ...this.behaviors.captureState() }
  }

  restoreState(state: unknown): void {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return
    const { tab } = state as { tab?: unknown }
    if (tab === 'suggestions' || tab === 'behaviors') this.activeTab = tab
    this.behaviors.restoreState(state)
  }

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    parent.replaceChildren()
    const behaviors = document.createElement('div')
    const suggestions = document.createElement('div')
    let dispose: (() => void) | undefined
    const select = mountSettingsTabs<InputTab>(parent, 'primary', this.title, [
      { id: 'behaviors', label: this.behaviors.title, panel: behaviors },
      { id: 'suggestions', label: this.suggestions.title, panel: suggestions },
    ], tab => {
      if (tab !== this.activeTab) show(tab)
    })
    const show = (tab: InputTab, entry?: string): void => {
      dispose?.()
      const changed = tab !== this.activeTab
      this.activeTab = tab
      select(tab)
      const panel = tab === 'behaviors' ? behaviors : suggestions
      const unmount = tab === 'behaviors'
        ? this.behaviors.mount(panel, entry)
        : this.suggestions.mount(panel)
      dispose = () => {
        unmount?.()
        panel.replaceChildren()
      }
      if (changed) this.stateSink?.()
    }
    const initial = focusEntry === undefined ? this.activeTab
      : focusEntry === SUGGESTIONS_ORDER_ENTRY ? 'suggestions' : 'behaviors'
    show(initial, focusEntry)
    return () => dispose?.()
  }
}
