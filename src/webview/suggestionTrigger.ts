import type { EditorState } from '@codemirror/state'
import type { AddonSuggestionContext, AddonSuggestionRegistration } from '../shared/addonSuggestions'

export type SuggestionSource = Pick<AddonSuggestionContext, 'instanceId' | 'docUri' | 'version' | 'revision'>

/** 只看光标所在行。查询用左侧前缀，替换覆盖右侧同一个词，但保留标点和其余正文。 */
export function matchSuggestion(
  state: EditorState, source: SuggestionSource, { trigger }: AddonSuggestionRegistration,
): AddonSuggestionContext | null {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  const col = head - line.from
  const start = line.text.slice(0, col).lastIndexOf(trigger)
  if (start < 0) return null
  const query = line.text.slice(start + trigger.length, col)
  if (!/^[\p{L}\p{M}\p{N}_+-]*$/u.test(query)) return null
  const suffix = /^[\p{L}\p{M}\p{N}_+-]*/u.exec(line.text.slice(col))![0]
  return { ...source, head, from: line.from + start, to: head + suffix.length, query }
}
