import { createSearchableInput } from './searchableInput'
import { t } from '../shared/i18n'
import { validAppearanceText } from '../shared/settings'

/** 远程工作区不能枚举服务器字体。客户端允许读取时，字体列表只留在本页。 */
async function clientFonts(): Promise<string[][]> {
  const client = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
  if (!client.queryLocalFonts) return []
  const fonts = await client.queryLocalFonts()
  return [...new Set(fonts.map(font => font.family))].map(name => [name])
}

/** 按页缓存成功的目录；搜索和预览都不经过宿主，读取失败下次打开可重试。 */
export class FontFamilyPicker {
  private catalog?: Promise<string[][]>
  private resolve?: (families: string[][] | null) => void

  constructor(private readonly request: () => void) {}

  receive(families: string[][] | null): void {
    this.resolve?.(families)
    this.resolve = undefined
  }

  private load(): Promise<string[][]> {
    if (this.catalog) return this.catalog
    const reply = new Promise<string[][] | null>(resolve => {
      this.resolve = resolve
      this.request()
    })
    this.catalog = reply.then(families => families ?? clientFonts()).catch(() => []).then(rows => {
      const fonts = rows.filter(row => row[0] && validAppearanceText('fontFamily', fontValue(row[0])))
      if (!fonts.length) this.catalog = undefined
      return fonts.sort(([a], [b]) => a!.localeCompare(b!, undefined, { sensitivity: 'base', numeric: true }))
    })
    return this.catalog
  }

  wrap(input: HTMLInputElement, refreshSample: () => void): HTMLElement {
    return createSearchableInput(input, {
      triggerLabel: t('typography.pickFont', { field: input.getAttribute('aria-label') ?? '' }),
      searchLabel: t('typography.searchFonts'),
      unavailableText: t('typography.fontsUnavailable'),
      load: () => this.load(),
      label: names => names.join(' · '),
      isCurrent: names => {
        const current = input.value.split(',')[0]!.trim().replace(/^["']|["']$/g, '').toLowerCase()
        return names.some(name => name.toLowerCase() === current)
      },
      value: names => {
        const comma = input.value.indexOf(',')
        return fontValue(names[0]!) + (comma === -1 ? '' : input.value.slice(comma))
      },
      renderPreview: names => {
        const sample = document.createElement('span')
        sample.className = 'vsidian-font-preview'
        sample.setAttribute('aria-hidden', 'true')
        sample.textContent = t('typography.fontPreview')
        sample.dataset.family = names[0]!
        sample.style.fontFamily = fontValue(names[0]!)
        return sample
      },
      onPreview: value => {
        if (value === undefined) delete input.dataset.previewFont
        else input.dataset.previewFont = value
        refreshSample()
      },
    })
  }
}

function fontValue(name: string): string {
  return /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name) ? name : JSON.stringify(name)
}
