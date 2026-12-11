import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

interface CommandContribution {
  command: string
  icon?: string | { light?: string; dark?: string }
}

const EXPECTED_TITLEBAR_ICONS = [
  { command: 'onegayi.vsidian.mode.toReading', key: 'mode-reading', grad: 'x1="1" y1="1" x2="15" y2="15"' },
  { command: 'onegayi.vsidian.mode.toSource', key: 'mode-source', grad: 'x1="1" y1="1" x2="15" y2="15"' },
  // 斜铅笔主轴垂直于 45° 渐变方向，收紧跨度贴合铅笔上下两棱以对齐四枚图标的双色对比度
  { command: 'onegayi.vsidian.mode.toLive', key: 'mode-live', grad: 'x1="5.8" y1="5.8" x2="10.2" y2="10.2"' },
  { command: 'onegayi.vsidian.markdownExport.currentDocument', key: 'markdown-export', grad: 'x1="1" y1="1" x2="15" y2="15"' },
] as const

const THEME_PALETTE = {
  light: { blue: '#007ACC', purple: '#7C3AED' },
  dark: { blue: '#42B4FF', purple: '#B278FF' },
} as const

describe('原生顶栏（editor/title）双主题拼色图标契约', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
    contributes: { commands: CommandContribution[] }
  }
  const byCommand = new Map(manifest.contributes.commands.map((c) => [c.command, c]))

  it.each(EXPECTED_TITLEBAR_ICONS)('$command 应声明明暗双主题 SVG 路径对象', ({ command, key }) => {
    const entry = byCommand.get(command)
    expect(entry, `package.json 缺少命令 ${command}`).toBeDefined()
    expect(entry?.icon).toEqual({
      light: `media/titlebar/light/${key}.svg`,
      dark: `media/titlebar/dark/${key}.svg`,
    })
  })

  for (const theme of ['light', 'dark'] as const) {
    const colors = THEME_PALETTE[theme]
    it.each(EXPECTED_TITLEBAR_ICONS)(
      `${theme} 主题 $key 图标应存在且满足 16×16 斜向蓝紫渐变与静态色值契约`,
      ({ key, grad }) => {
        const rel = `media/titlebar/${theme}/${key}.svg`
        expect(existsSync(rel), `缺少顶栏图标文件 ${rel}`).toBe(true)
        const stat = statSync(rel)
        expect(stat.size).toBeGreaterThan(200)
        expect(stat.size).toBeLessThan(4096)

        const svg = readFileSync(rel, 'utf8')
        const expectedGradId = `vsidian-tb-${key}-${theme}`
        expect(svg).toContain('viewBox="0 0 16 16"')
        expect(svg).toContain('width="16"')
        expect(svg).toContain('height="16"')
        expect(svg).toContain(`<linearGradient id="${expectedGradId}" ${grad} gradientUnits="userSpaceOnUse">`)
        expect(svg).toContain(`<stop offset="15%" stop-color="${colors.blue}"/>`)
        expect(svg).toContain(`<stop offset="85%" stop-color="${colors.purple}"/>`)
        expect(svg).toContain(`fill="url(#${expectedGradId})"`)
        expect(svg).toContain('fill-rule="evenodd"')
        expect(svg).toMatch(/<path\b[^>]*\bd="M[^"]{20,}"/)
        // 外部 SVG 由宿主独立加载，不能依赖未注入的宿主 CSS 变量
        expect(svg).not.toContain('var(')
      },
    )
  }

  it('四枚图标轮廓路径互异且明暗两套共享同一轮廓', () => {
    const extractD = (file: string) => {
      const m = readFileSync(path.resolve(file), 'utf8').match(/\bd="([^"]+)"/)
      return m?.[1] ?? ''
    }
    const lightPaths = EXPECTED_TITLEBAR_ICONS.map(({ key }) => extractD(`media/titlebar/light/${key}.svg`))
    const darkPaths = EXPECTED_TITLEBAR_ICONS.map(({ key }) => extractD(`media/titlebar/dark/${key}.svg`))
    expect(new Set(lightPaths).size).toBe(EXPECTED_TITLEBAR_ICONS.length)
    expect(darkPaths).toEqual(lightPaths)
  })
})
