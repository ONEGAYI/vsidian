import { t } from '../shared/i18n'
import { EXPORT_SETTINGS_SECTION_ID } from '../shared/settings'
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

  get title(): string { return t('settings.exportSection') }
  get description(): string { return t('settings.exportSectionDescription') }

  mount(): void {}
}
