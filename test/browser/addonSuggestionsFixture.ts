// 复用联想编辑器夹具的真实输入、ack 和宿主撤销回流，组件通过生产装载器注册。
import { EditorState } from '@codemirror/state'
import { installSuggestionFixture } from './addonSuggestionLoader'
import { controller, hostMessages } from './wikilinkSuggestFixture'

Object.assign(window, {
  ...installSuggestionFixture(controller),
  suggestionPrefs: (preferences: import('../../src/shared/suggestionPreferences').SuggestionPreferences) =>
    controller.handleHostMessage({ kind: 'addon.suggestions.state', preferences }),
  suggestionReport: () => [...hostMessages].reverse().find(m => (m as { kind: string }).kind === 'addon.suggestions.report'),
  suggestionBindings: (overrides: Record<string, string[]>) =>
    controller.handleHostMessage({ kind: 'keybindings.changed', overrides }),
  suggestionReadOnly: (on: boolean) => controller.reconfigureAddonExtensions(on ? [EditorState.readOnly.of(true)] : []),
  suggestionPaint() {
    controller.handleHostMessage({ kind: 'view.state.request' })
    const message = hostMessages.at(-1) as { paint?: { suggestions?: unknown } }
    return message.paint?.suggestions
  },
  lastEdit: () => [...hostMessages].reverse().find(m => (m as { kind: string }).kind === 'edit.request'),
  disposeEditor: () => controller.dispose(),
})
