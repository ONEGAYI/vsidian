import { t } from '../shared/i18n'
import { PDF_EXPORT_OPTIONS_DEFAULTS } from '../shared/pdfExportOptions'
import {
  EXPORT_SETTINGS_SECTION_ID, PDF_EXPORT_BOOKMARKS_KEY, PDF_EXPORT_BROWSER_PATH_KEY,
  PDF_EXPORT_CUSTOM_HEIGHT_MM_KEY, PDF_EXPORT_CUSTOM_WIDTH_MM_KEY, PDF_EXPORT_HEADER_DATE_KEY,
  PDF_EXPORT_HEADER_KEY, PDF_EXPORT_HEADER_TITLE_KEY, PDF_EXPORT_MARGIN_KEY,
  PDF_EXPORT_PAGE_NUMBER_KEY, PDF_EXPORT_PAGE_NUMBER_POSITION_KEY, PDF_EXPORT_PAPER_KEY, PDF_EXPORT_SCALE_KEY,
} from '../shared/settings'
import { groupedDetail } from './settingsDetail'
import type { SettingsPageSection } from './settingsPageView'

/** 导出选项完全由标准设置行装配，没有自绘内容。 */
export class ExportSettingsSection implements SettingsPageSection {
  readonly id = EXPORT_SETTINGS_SECTION_ID
  readonly icon = 'export' as const
  readonly bare = true
  readonly defsGroups = [
    { titleKey: 'settings.groupMarkdownExport', icon: 'markdownExport', prefixes: ['markdownExport.'] },
    { titleKey: 'settings.groupPdfExport', icon: 'pdfExport', prefixes: ['pdfExport.'] },
  ] as const
  readonly entries = []
  readonly details = [groupedDetail({
    id: 'pdfExport.advanced', titleKey: 'settings.pdfDetail', target: { group: 'settings.groupPdfExport' },
    summary(values) {
      const defaults = PDF_EXPORT_OPTIONS_DEFAULTS
      const scale = Math.round(Number(values[PDF_EXPORT_SCALE_KEY] ?? defaults.scale) * 100)
      if (values[PDF_EXPORT_PAPER_KEY] === 'custom') {
        const width = values[PDF_EXPORT_CUSTOM_WIDTH_MM_KEY] ?? defaults.customWidthMm
        const height = values[PDF_EXPORT_CUSTOM_HEIGHT_MM_KEY] ?? defaults.customHeightMm
        return `${width} × ${height} mm · ${scale}%`
      }
      return t('settings.pdfDetailSummary', { margin: Number(values[PDF_EXPORT_MARGIN_KEY] ?? defaults.marginMm), scale })
    },
    groups: [
      { titleKey: 'settings.pdfLayout', icon: 'sliders', keys: [
        PDF_EXPORT_MARGIN_KEY, PDF_EXPORT_SCALE_KEY, PDF_EXPORT_CUSTOM_WIDTH_MM_KEY, PDF_EXPORT_CUSTOM_HEIGHT_MM_KEY,
      ] },
      { titleKey: 'settings.pdfHeaderPages', icon: 'openBook', keys: [
        PDF_EXPORT_HEADER_KEY, PDF_EXPORT_HEADER_TITLE_KEY, PDF_EXPORT_HEADER_DATE_KEY,
        PDF_EXPORT_PAGE_NUMBER_KEY, PDF_EXPORT_PAGE_NUMBER_POSITION_KEY,
      ] },
      { titleKey: 'settings.pdfOutput', icon: 'pdfExport', keys: [PDF_EXPORT_BOOKMARKS_KEY, PDF_EXPORT_BROWSER_PATH_KEY] },
    ],
  })]

  get title(): string { return t('settings.exportSection') }
  get description(): string { return t('settings.exportSectionDescription') }

  mount(): void {}
}
