import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { DiagramFence, DiagramSession } from '../../../vendor/obsidian-export/cli-ts/dist/contracts'
import type { ParsedNote } from '../../../vendor/obsidian-export/cli-ts/dist/export/note-analysis'
import type { Event, Tag } from '../../../vendor/obsidian-export/cli-ts/dist/export/events'

export interface MarkdownSnapshot {
  readonly fsPath: string
  readonly version: string
  readonly text: string
}

/** 引擎内部事件到宿主会话的接缝；组件仍然只收到公开转换器请求。 */
export interface MarkdownFence extends DiagramFence {
  origin?: { snapshot: MarkdownSnapshot; line: number; raw: string }
  ordinal?: number
  preserve?: boolean
}

export interface MarkdownDiagramSession extends DiagramSession {
  prepareFences?(fences: readonly MarkdownFence[]): Promise<void>
}

const snapshots = new AsyncLocalStorage<Map<string, Promise<MarkdownSnapshot>>>()

/** 只在集中预检时缓存经库边界保护的原文，不缓存整库解析树。版本只标识本批这次读取。 */
export function loadSnapshot(
  fsPath: string, signal: AbortSignal | undefined, read: (source: string, signal?: AbortSignal) => Promise<string>,
): Promise<MarkdownSnapshot> {
  const notes = snapshots.getStore()
  const cached = notes?.get(fsPath)
  if (cached) return cached
  const result = read(fsPath, signal).then(text => ({ fsPath, version: randomUUID(), text }))
  notes?.set(fsPath, result)
  return result
}

/** 将 mdast 行号绑定到原文件，再由引擎按节选、嵌入、注释规则挑出实际出现项。 */
export function locateFences(note: ParsedNote, snapshot: MarkdownSnapshot): ParsedNote {
  for (const event of note.events) {
    if (event.type !== 'start' || event.tag.kind !== 'codeBlock' || event.tag.info === undefined) continue
    const tag = event.tag as Tag & { sourceLine: number; original: string; origin?: MarkdownFence['origin'] }
    tag.origin = { snapshot, line: tag.sourceLine, raw: tag.original.replace(/\r\n?/g, '\n') }
  }
  return note
}

/** 引用和列表的前缀由序列化器补齐，避免把“> ”等容器标记写入图形源码。 */
export function originalFence(raw: string, value: string, parent: string, column: number): string {
  if (parent === 'root') return ' '.repeat(column - 1) + raw
  const opening = raw.split(/\r\n?|\n/, 1)[0]
  const closing = raw.match(/(?:`{3,}|~{3,})[ \t]*$/)?.[0] ?? ''
  return opening + '\n' + value + closing
}

interface PreparedNote {
  frontmatter: ParsedNote['frontmatter']
  visible: readonly Event[] | string
  blocks: readonly { fence: MarkdownFence }[]
}
type Expand = (source: string) => Promise<PreparedNote | undefined>

/** 单篇与旧组件沿用原流式入口。批量预检只看实际写出的出现项；渲染消费同一组事件，不重新展开。 */
export async function prepareNotes(
  session: MarkdownDiagramSession | undefined, jobs: readonly { source: string }[],
  markdownFile: (source: string) => boolean, expand: Expand, signal?: AbortSignal,
): Promise<Expand> {
  if (!session?.prepareFences) return expand
  const inputs = new Map<string, PreparedNote | undefined | { error: unknown }>()
  const fences: MarkdownFence[] = []
  await snapshots.run(new Map(), async () => {
    for (const { source } of jobs) {
      signal?.throwIfAborted()
      if (!markdownFile(source) || session.covers(source)) continue
      try {
        const input = await expand(source)
        inputs.set(source, input)
        if (input) for (const { fence } of input.blocks) fences.push(fence)
      } catch (error) {
        // 仍由引擎按原路径逐文件报告读取失败；不重读可能已经换版的笔记。
        inputs.set(source, { error })
      }
    }
  })
  signal?.throwIfAborted()
  await session.prepareFences(fences)
  return async source => {
    const input = inputs.get(source)
    inputs.delete(source)
    if (input && 'error' in input) throw input.error
    return input
  }
}
