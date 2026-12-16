// 复用联想编辑器夹具的真实输入、ack 和宿主撤销回流，组件通过生产装载器注册。
import { EditorState } from '@codemirror/state'
import { installSuggestionFixture } from './addonSuggestionLoader'
import { controller, hostMessages } from './wikilinkSuggestFixture'

Object.assign(window, {
  suggestionEdits: () => hostMessages.filter(m => (m as { kind?: string }).kind === 'edit.request').length,
  switchMode: (mode: 'live' | 'reading') => controller.handleHostMessage({ kind: 'view.mode.set', mode }),
  ...installSuggestionFixture(controller),
  publishCallouts: (snapshot: import('../../src/shared/addonCallouts').CalloutRegistrySnapshot) =>
    controller.handleHostMessage({ kind: 'addonCallouts.snapshot', snapshot }),
  suggestionBindings: (overrides: Record<string, string[]>) =>
    controller.handleHostMessage({ kind: 'keybindings.changed', overrides }),
  suggestionReadOnly: (on: boolean) => controller.reconfigureAddonExtensions(on ? [EditorState.readOnly.of(true)] : []),
  // #874：显式选择已通过 SDK 装载的实现；持久偏好与自动仲裁由 S04 验证。
  openFileProvider() {
    const provider = [...controller.addonSuggestions.providers()].find(p => p.registration.id === 'reverse')
    return provider && controller['live']?.['addonSuggestions']?.openWikilink(provider)
  },
  suggestionPaint() {
    controller.handleHostMessage({ kind: 'view.state.request' })
    const message = hostMessages.at(-1) as { paint?: { suggestions?: unknown } }
    return message.paint?.suggestions
  },
  lastEdit: () => [...hostMessages].reverse().find(m => (m as { kind: string }).kind === 'edit.request'),
  disposeEditor: () => controller.dispose(),
})
