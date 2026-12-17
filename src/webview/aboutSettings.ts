// 设置页「关于」分页：承载官方 Agent Skill 安装提示词一键复制（经宿主写剪贴板 +
// 设置页 ToastChannel 气泡反馈）与当前扩展/附加组件 API 版本信息。
// 采用 bare 双组卡片布局，不套外层大卡片，复用 ui-patterns 既有圆角、主按钮与行间距档位。
import { t } from '../shared/i18n'
import { isHostToWebview } from '../shared/protocol'
import {
  groupIcon,
  SETTINGS_PAGE_CLASS_NAMES,
  type SettingsGroupIcon,
  type SettingsPageBridge,
  type SettingsPageSection,
} from './settingsPageView'
import type { ToastChannel } from './toast'

export const ABOUT_SETTINGS_SECTION_ID = 'about'
export const ABOUT_AGENT_SKILL_ENTRY = 'agent-skill'
export const ABOUT_VERSION_ENTRY = 'version'
export const ABOUT_API_VERSION_ENTRY = 'api-version'

type AboutStateMessage = Extract<import('../shared/protocol').HostToWebview, { kind: 'about.state' }>

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

function buildGroupCard(titleKey: Parameters<typeof t>[0], iconKind: SettingsGroupIcon): HTMLElement {
  const card = createElement('div', 'vsidian-settings-group')
  const title = createElement('h3', 'vsidian-settings-group-title')
  title.append(groupIcon(iconKind), document.createTextNode(t(titleKey)))
  card.append(title)
  return card
}

export class AboutSettingsSection implements SettingsPageSection {
  readonly id = ABOUT_SETTINGS_SECTION_ID
  readonly icon = 'info' as const
  readonly bare = true

  private state: AboutStateMessage | undefined
  private parent: HTMLElement | undefined
  private versionValueEl: HTMLElement | undefined
  private apiVersionValueEl: HTMLElement | undefined
  private copyBtnEl: HTMLButtonElement | undefined
  private locateTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly bridge: SettingsPageBridge,
    private readonly toast?: ToastChannel,
  ) {}

  get title(): string {
    return t('settings.aboutSection')
  }

  get description(): string {
    return t('settings.aboutSectionDescription')
  }

  get entries() {
    return [
      {
        id: ABOUT_AGENT_SKILL_ENTRY,
        title: t('about.agentSkillTitle'),
        description: t('about.agentSkillDescription'),
      },
      {
        id: ABOUT_VERSION_ENTRY,
        title: t('about.versionTitle'),
        description: t('about.versionDescription'),
      },
      {
        id: ABOUT_API_VERSION_ENTRY,
        title: t('about.apiVersionTitle'),
        description: t('about.apiVersionDescription'),
      },
    ]
  }

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    this.parent = parent
    this.clearLocateTimer()
    this.render(parent, focusEntry)
    this.bridge.postMessage({ kind: 'about.get' })
    return () => {
      this.clearLocateTimer()
      this.parent = undefined
      this.versionValueEl = undefined
      this.apiVersionValueEl = undefined
      this.copyBtnEl = undefined
    }
  }

  handleHostMessage(message: unknown): void {
    if (!isHostToWebview(message)) return
    if (message.kind === 'about.state') {
      this.state = message
      this.syncVersionValues()
      return
    }
    if (message.kind === 'about.copySkillPromptResult') {
      if (this.copyBtnEl) this.copyBtnEl.disabled = false
      this.toast?.show(
        t(message.ok ? 'about.copySkillPromptSuccess' : 'about.copySkillPromptFailed'),
        message.ok ? 'neutral' : 'error',
        'about-skill-prompt',
      )
    }
  }

  private render(parent: HTMLElement, focusEntry?: string): void {
    parent.replaceChildren()
    const skillCard = buildGroupCard('about.groupAgentSkill', 'sparkles')
    const skillItem = createElement('div', SETTINGS_PAGE_CLASS_NAMES.item)
    skillItem.dataset.aboutEntry = ABOUT_AGENT_SKILL_ENTRY
    const skillRow = createElement('div', 'vsidian-about-row')
    const skillCopy = createElement('span', 'vsidian-settings-item-copy')
    const skillTitle = createElement('span', SETTINGS_PAGE_CLASS_NAMES.itemTitle, t('about.agentSkillTitle'))
    const skillDesc = createElement('span', SETTINGS_PAGE_CLASS_NAMES.itemDescription, t('about.agentSkillDescription'))
    skillDesc.id = 'description-about-agent-skill'
    skillCopy.append(skillTitle, skillDesc)
    const copyBtn = createElement('button', 'vsidian-about-primary-btn', t('about.copySkillPromptButton'))
    copyBtn.type = 'button'
    copyBtn.setAttribute('aria-describedby', skillDesc.id)
    copyBtn.addEventListener('click', () => {
      copyBtn.disabled = true
      this.bridge.postMessage({ kind: 'about.copySkillPrompt' })
    })
    this.copyBtnEl = copyBtn
    skillRow.append(skillCopy, copyBtn)
    skillItem.append(skillRow)
    skillCard.append(skillItem)

    const versionCard = buildGroupCard('about.groupVersion', 'info')
    const versionRow = this.buildValueRow(
      ABOUT_VERSION_ENTRY,
      t('about.versionTitle'),
      t('about.versionDescription'),
    )
    this.versionValueEl = versionRow.valueEl
    const apiRow = this.buildValueRow(
      ABOUT_API_VERSION_ENTRY,
      t('about.apiVersionTitle'),
      t('about.apiVersionDescription'),
    )
    this.apiVersionValueEl = apiRow.valueEl
    versionCard.append(versionRow.itemEl, apiRow.itemEl)

    parent.append(skillCard, versionCard)
    this.syncVersionValues()

    if (focusEntry) {
      const target = parent.querySelector<HTMLElement>(`[data-about-entry="${focusEntry}"]`)
      if (target) {
        target.classList.add('vsidian-settings-item-located')
        target.scrollIntoView?.({ block: 'nearest' })
        if (focusEntry === ABOUT_AGENT_SKILL_ENTRY) {
          copyBtn.focus()
        }
        this.locateTimer = setTimeout(() => {
          target.classList.remove('vsidian-settings-item-located')
          this.locateTimer = undefined
        }, 1500)
      }
    }
  }

  private buildValueRow(entryId: string, title: string, description: string): {
    itemEl: HTMLElement
    valueEl: HTMLElement
  } {
    const itemEl = createElement('div', SETTINGS_PAGE_CLASS_NAMES.item)
    itemEl.dataset.aboutEntry = entryId
    const rowEl = createElement('div', 'vsidian-about-row')
    const copyEl = createElement('span', 'vsidian-settings-item-copy')
    copyEl.append(
      createElement('span', SETTINGS_PAGE_CLASS_NAMES.itemTitle, title),
      createElement('span', SETTINGS_PAGE_CLASS_NAMES.itemDescription, description),
    )
    const valueEl = createElement('span', 'vsidian-about-value')
    rowEl.append(copyEl, valueEl)
    itemEl.append(rowEl)
    return { itemEl, valueEl }
  }

  private syncVersionValues(): void {
    if (!this.parent) return
    if (this.versionValueEl) {
      this.versionValueEl.textContent = !this.state
        ? t('about.versionPending')
        : this.state.version
          ? `v${this.state.version}`
          : t('about.versionUnknown')
    }
    if (this.apiVersionValueEl) {
      this.apiVersionValueEl.textContent = !this.state
        ? t('about.versionPending')
        : this.state.apiVersion || t('about.versionUnknown')
    }
  }

  private clearLocateTimer(): void {
    if (this.locateTimer !== undefined) {
      clearTimeout(this.locateTimer)
      this.locateTimer = undefined
    }
  }
}
