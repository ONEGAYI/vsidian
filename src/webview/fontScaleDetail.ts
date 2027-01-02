import { t } from '../shared/i18n'
import {
  APPEARANCE_EDITOR_THEME_KEY, FONT_SCALE_GROUPS, FONT_SCALE_SETTINGS, settingsDefaults,
  type FontScaleRole, type SettingsPayload,
} from '../shared/settings'
import { typographyStyles } from './editorThemeDom'
import type { SettingsDetail } from './settingsDetail'
import { groupIcon } from './settingsPageView'

const base = 'appearance.font.size'
const headingDefaults = { h1: 1.55, h2: 1.35, h3: 1.2, h4: 1.1, h5: 1, h6: 1 }
const examples = {
  inlineCode: () => 'sunrise', codeBlock: () => t('typography.sampleCode'),
  quote: () => t('scale.exampleQuote'), list: () => '•  ' + t('scale.exampleList'),
  table: () => t('scale.exampleTable') + '   │   06:30', footnote: () => '1.  ' + t('scale.exampleFootnote'),
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const el = document.createElement(tag)
  el.className = cls
  if (text) el.textContent = text
  return el
}

/** 两页用同一套主题优先级与正文基准。设置页装配 --vt-*，不运行用户 CSS。 */
export function applySampleTypography(sample: HTMLElement, values: SettingsPayload) {
  const style = typographyStyles(values)
  const preferTheme = values['appearance.font.priority'] === 'fallback'
  const fontValue = (token: string, custom: string, normal: string) =>
    custom && !preferTheme ? custom : `var(--vt-${token}, ${custom || normal})`
  sample.style.fontFamily = fontValue('font', style.family, 'var(--vscode-editor-font-family, monospace)')
  sample.style.fontSize = fontValue('size', style.size, 'var(--vscode-editor-font-size, 14px)')
  sample.style.lineHeight = style.height
  sample.style.letterSpacing = style.tracking
  return (el: HTMLElement, role: FontScaleRole) => {
    const custom = style.scales[role] ? style.scales[role] + 'em' : ''
    if (role in headingDefaults) {
      const normal = headingDefaults[role as keyof typeof headingDefaults] + 'em'
      el.style.fontSize = fontValue(role + '-size', custom, normal)
      el.style.fontFamily = fontValue('display', style.heading, 'inherit')
      el.style.color = role === 'h1' || role === 'h2' ? style.primary : style.secondary
    } else {
      el.style.fontSize = custom || (role === 'footnote' ? '0.9em' : '')
      el.style.fontFamily = role === 'inlineCode' || role === 'codeBlock'
        ? fontValue('mono', style.code, 'var(--vscode-editor-font-family, monospace)') : ''
    }
  }
}

function createPreview() {
  const panel = node('details', 'vsidian-scale-preview')
  panel.open = true
  const summary = node('summary', '', t('scale.preview'))
  const readout = node('span', 'vsidian-scale-readout')
  summary.append(readout)
  const sample = node('div', 'vsidian-type-sample')
  const title = node('strong', '', t('typography.sampleTitle'))
  const topic = node('b', '', t('typography.sampleTopic'))
  const body = node('div', '', t('typography.sampleText'))
  const example = node('div', 'vsidian-scale-example')
  sample.append(title, topic, body, example)
  panel.append(summary, sample)

  function paint(values: SettingsPayload, active: string) {
    const paintRole = applySampleTypography(sample, values)
    const field = FONT_SCALE_SETTINGS.find(def => def.key === active)
    const role = field?.role ?? 'h1'
    const level = role in headingDefaults ? role : 'h1'
    for (const [el, key] of [[title, 'h1'], [topic, level === 'h1' ? 'h2' : level]] as const) {
      el.dataset.scaleSample = key
      paintRole(el, key)
    }
    const other = role in examples
    title.hidden = other
    topic.hidden = other
    example.hidden = !other
    if (other) {
      example.textContent = examples[role as keyof typeof examples]()
      example.dataset.scaleSample = role
      paintRole(example, role)
    }
    const current = !field ? body : other ? example : role === 'h1' ? title : topic
    const px = parseFloat(getComputedStyle(current).fontSize)
    if (panel.open && sample.scrollHeight > sample.clientHeight) {
      // 大字号或窄窗时仅滚动样张内部，让正在调整的那一行始终可见。
      const top = current.getBoundingClientRect().top - sample.getBoundingClientRect().top
      if (top < 0 || top + current.offsetHeight > sample.clientHeight) sample.scrollTop += top - 4
    }
    readout.textContent = t(field?.titleKey ?? 'typography.size') + (Number.isFinite(px) ? ' · ' + Number(px.toFixed(2)) + ' px' : '')
  }
  return { panel, paint }
}

export const fontScaleDetail: SettingsDetail = {
  id: 'appearance.scale', titleKey: 'scale.title', target: { group: 'typography.font' },
  parent: { titleKey: 'appearance.typography', entry: 'typography', rootEntry: APPEARANCE_EDITOR_THEME_KEY },
  keys: FONT_SCALE_SETTINGS.map(def => def.key),
  summary(values) {
    const count = Object.values(typographyStyles(values).scales).filter(Boolean).length
    return count ? t('scale.summary', { count }) : t('typography.auto')
  },
  mount({ container, renderRows, save }) {
    const preview = createPreview()
    const actions = node('div', 'vsidian-type-actions', t('scale.hint'))
    const reset = node('button', '', t('scale.resetAll'))
    reset.type = 'button'
    reset.addEventListener('click', () => save(settingsDefaults(FONT_SCALE_SETTINGS)))
    actions.append(reset)
    container.append(actions, preview.panel)
    renderRows(container, [base], true)
    for (const group of FONT_SCALE_GROUPS) {
      const defs = FONT_SCALE_SETTINGS.filter(def => group.roles.some(role => role === def.role))
      const card = node('div', 'vsidian-settings-group')
      const heading = node('h3', 'vsidian-settings-group-title')
      const button = node('button', 'vsidian-scale-reset', t('scale.resetGroup'))
      button.type = 'button'
      button.addEventListener('click', () => save(settingsDefaults(defs)))
      heading.append(groupIcon(group.titleKey === 'scale.headings' ? 'editing' : group.titleKey === 'scale.code' ? 'codeblock' : 'layers'),
        t(group.titleKey), button)
      card.append(heading)
      container.append(card)
      renderRows(card, defs.map(def => def.key), true)
    }
    let saved: SettingsPayload = {}
    let active = container.querySelector<HTMLInputElement>('.vsidian-settings-item-located input')?.dataset.settingKey ?? base
    const update = (event?: Event) => {
      const target = event?.target
      if (target instanceof HTMLInputElement) active = target.dataset.settingKey ?? target.dataset.numberFor ?? active
      const values = { ...saved }
      for (const range of container.querySelectorAll<HTMLInputElement>('input[data-setting-key]')) {
        values[range.dataset.settingKey!] = range.valueAsNumber
      }
      preview.paint(values, active)
    }
    container.addEventListener('input', event => {
      if (event.target instanceof HTMLInputElement && event.target.type === 'range') update(event)
    })
    preview.panel.addEventListener('toggle', () => update())
    container.addEventListener('focusin', update)
    return { sync(values) { saved = values; update() } }
  },
}
