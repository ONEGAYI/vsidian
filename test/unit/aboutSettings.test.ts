// @vitest-environment jsdom
// 设置页「关于」分页单测：双组 bare 卡片、版本回显、点击「获取 Agent Skill」复制提示词与
// ToastChannel 气泡提示、全局搜索定位与中英文切换。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import {
  ABOUT_AGENT_SKILL_ENTRY,
  ABOUT_SETTINGS_SECTION_ID,
  AboutSettingsSection,
} from '../../src/webview/aboutSettings'
import { SettingsPageView } from '../../src/webview/settingsPageView'
import { ToastChannel } from '../../src/webview/toast'

installLocale('zh-cn', zhCn)

afterEach(() => {
  installLocale('zh-cn', zhCn)
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('设置页「关于」分页（AboutSettingsSection）', () => {
  it('挂载即拉取版本快照，回显扩展版本与附加组件 API 版本，点击复制按钮发消息并弹气泡提示', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const toast = new ToastChannel(host)
    const postMessage = vi.fn()
    const about = new AboutSettingsSection({ postMessage }, toast)

    const parent = document.createElement('div')
    host.append(parent)
    const dispose = about.mount(parent)

    expect(postMessage).toHaveBeenCalledWith({ kind: 'about.get' })
    const groups = parent.querySelectorAll<HTMLElement>('.vsidian-settings-group')
    expect(groups).toHaveLength(2)
    expect(groups[0]!.textContent).toContain(zhCn['about.groupAgentSkill'])
    expect(groups[1]!.textContent).toContain(zhCn['about.groupVersion'])
    expect(groups[1]!.textContent).toContain(zhCn['about.versionPending'])

    about.handleHostMessage({ kind: 'about.state', version: '1.23.0', apiVersion: '1.11.0' })
    const values = [...parent.querySelectorAll('.vsidian-about-value')].map((el) => el.textContent)
    expect(values).toEqual(['v1.23.0', '1.11.0'])

    const copyBtn = parent.querySelector<HTMLButtonElement>('.vsidian-about-primary-btn')!
    expect(copyBtn.textContent).toBe(zhCn['about.copySkillPromptButton'])
    copyBtn.click()
    expect(copyBtn.disabled).toBe(true)
    expect(postMessage).toHaveBeenLastCalledWith({ kind: 'about.copySkillPrompt' })

    about.handleHostMessage({ kind: 'about.copySkillPromptResult', ok: true })
    expect(copyBtn.disabled).toBe(false)
    const okToast = host.querySelector<HTMLElement>('.vsidian-toast')
    expect(okToast?.dataset.severity).toBe('neutral')
    expect(okToast?.textContent).toContain(zhCn['about.copySkillPromptSuccess'])

    copyBtn.click()
    about.handleHostMessage({ kind: 'about.copySkillPromptResult', ok: false })
    const errToast = host.querySelector<HTMLElement>('.vsidian-toast')
    expect(errToast?.dataset.severity).toBe('error')
    expect(errToast?.textContent).toContain(zhCn['about.copySkillPromptFailed'])

    dispose()
    toast.dispose()
  })

  it('接入 SettingsPageView 侧栏导航、全局搜索定位（含高亮退场）与语言切换', () => {
    vi.useFakeTimers()
    const host = document.createElement('div')
    document.body.append(host)
    const postMessage = vi.fn()
    const toast = new ToastChannel(host)
    const about = new AboutSettingsSection({ postMessage }, toast)
    const view = new SettingsPageView({ postMessage }, [], [about])
    view.mount(host)

    // bare 分页直挂组卡片，不套外层大卡
    expect(host.querySelector('.vsidian-settings-section-content')).toBeNull()
    expect(host.querySelectorAll('.vsidian-settings-group')).toHaveLength(2)

    // 全局搜索「Agent Skill」命中并点击定位
    const search = host.querySelector<HTMLInputElement>('.vsidian-settings-search')!
    search.value = 'Agent Skill'
    search.dispatchEvent(new Event('input'))
    const resultBtn = host.querySelector<HTMLButtonElement>('.vsidian-settings-result')
    expect(resultBtn?.textContent).toContain(zhCn['about.agentSkillTitle'])
    resultBtn!.click()

    const located = host.querySelector<HTMLElement>(`[data-about-entry="${ABOUT_AGENT_SKILL_ENTRY}"]`)
    expect(located?.classList.contains('vsidian-settings-item-located')).toBe(true)
    vi.advanceTimersByTime(1600)
    expect(located?.classList.contains('vsidian-settings-item-located')).toBe(false)

    // 切换英文即时刷新文案
    installLocale('en', en)
    view.selectSection(ABOUT_SETTINGS_SECTION_ID)
    expect(host.querySelector('.vsidian-settings-heading')?.textContent).toBe(en['settings.aboutSection'])
    expect(host.querySelector('.vsidian-about-primary-btn')?.textContent).toBe(en['about.copySkillPromptButton'])

    view.dispose()
    toast.dispose()
  })
})
