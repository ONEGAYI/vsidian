import { describe, expect, it } from 'vitest'
import { computeGitGutterDiff, type GitGutterLayer } from '../../src/shared/gitGutterDiff'

const layers: GitGutterLayer[] = ['staged', 'unstaged']
const bar = (layer: GitGutterLayer, kind: 'added' | 'modified') => ({ layer, kind })
const deletion = (layer: GitGutterLayer, deletedCount: number) => ({ layer, deletedCount })
const lines = (...text: string[]) => text.join('\n') + '\n'

describe('双层 Git 行级差异', () => {
  it.each(layers)('精确分类 %s 的纯增、替换、首尾删除和替换后剩余删除', (layer) => {
    const baseline = lines('top1', 'top2', 'anchor', 'old1', 'old2', 'same', 'keep', 'tail1', 'tail2')
    const current = lines('anchor', 'new1', 'same', 'added1', 'added2', 'keep')
    expect(computeGitGutterDiff(baseline, layer === 'staged' ? current : baseline, current)).toEqual([
      { line: 1, deletedTop: deletion(layer, 2) },
      { line: 2, bar: bar(layer, 'modified'), deletedBottom: deletion(layer, 1) },
      { line: 4, bar: bar(layer, 'added') },
      { line: 5, bar: bar(layer, 'added') },
      { line: 6, deletedBottom: deletion(layer, 2) },
    ])
  })

  it.each(layers)('把 %s 替换 hunk 中多出的新行标作新增', (layer) => {
    const baseline = lines('before', 'old', 'after')
    const current = lines('before', 'new', 'extra', 'after')
    expect(computeGitGutterDiff(baseline, layer === 'staged' ? current : baseline, current)).toEqual([
      { line: 2, bar: bar(layer, 'modified') },
      { line: 3, bar: bar(layer, 'added') },
    ])
  })

  it('新建已暂存文件再编辑：只把有 Index 对应行的位置标为已暂存', () => {
    const result = computeGitGutterDiff(null, lines('first', 'second'), lines('prefix', 'first', 'second edit'))
    expect(result).toEqual([
      { line: 1, bar: bar('unstaged', 'added') },
      { line: 2, bar: bar('staged', 'added') },
      { line: 3, bar: bar('unstaged', 'modified'), stagedBar: bar('staged', 'added') },
    ])
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })

  it('把已暂存修改与删除独立映射到编辑器当前行号', () => {
    const head = lines('stay', 'removed in index', 'old', 'last')
    const index = lines('stay', 'staged', 'last')
    const current = lines('prefix', 'stay', 'unstaged', 'last')
    expect(computeGitGutterDiff(head, index, current)).toEqual([
      { line: 1, bar: bar('unstaged', 'added') },
      {
        line: 3,
        bar: bar('unstaged', 'modified'),
        stagedBar: bar('staged', 'modified'),
        deletedBottom: deletion('staged', 1),
      },
    ])
  })

  it('两个删除边界各自保留两层状态和删除行数', () => {
    const head = lines('head1', 'head2', 'indexTop', 'keep', 'last', 'headTail1', 'headTail2', 'indexTail')
    const index = lines('indexTop', 'keep', 'last', 'indexTail')
    const current = lines('keep', 'last')
    expect(computeGitGutterDiff(head, index, current)).toEqual([
      {
        line: 1,
        deletedTop: deletion('unstaged', 1),
        stagedDeletedTop: deletion('staged', 2),
      },
      {
        line: 2,
        deletedBottom: deletion('unstaged', 1),
        stagedDeletedBottom: deletion('staged', 2),
      },
    ])
  })

  it('同一当前行的竖条、顶沿删除、底沿删除互不覆盖', () => {
    const head = lines('headTop', 'keep', 'old', 'headTail')
    const index = lines('keep', 'staged')
    const current = lines('keep', 'unstaged')
    expect(computeGitGutterDiff(head, index, current)).toEqual([
      { line: 1, deletedTop: deletion('staged', 1) },
      {
        line: 2, bar: bar('unstaged', 'modified'), stagedBar: bar('staged', 'modified'),
        deletedBottom: deletion('staged', 1),
      },
    ])
    expect(computeGitGutterDiff(lines('top', 'anchor', 'bottom'), lines('anchor'), lines('changed'))).toEqual([
      {
        line: 1, bar: bar('unstaged', 'modified'),
        deletedTop: deletion('staged', 1), deletedBottom: deletion('staged', 1),
      },
    ])
  })

  it('已暂存删除的锚点被删除时回到前一保留边界，折叠的同层删除合计行数', () => {
    const head = lines('a', 'goneA', 'b', 'goneB', 'c', 'tail')
    const index = lines('a', 'b', 'c', 'tail')
    expect(computeGitGutterDiff(head, index, lines('tail'))).toEqual([
      { line: 1, deletedTop: deletion('unstaged', 3), stagedDeletedTop: deletion('staged', 2) },
    ])
    expect(computeGitGutterDiff(head, index, lines('a', 'tail'))).toEqual([
      { line: 1, deletedBottom: deletion('unstaged', 2), stagedDeletedBottom: deletion('staged', 2) },
    ])
    expect(computeGitGutterDiff(lines('a', 'before', 'tail'), index, lines('a', 'tail'))).toEqual([
      { line: 1, deletedBottom: deletion('unstaged', 2) },
    ])
  })

  it('归一 CRLF 与 LF，只忽略结尾的分隔符而不丢掉实际空行', () => {
    expect(computeGitGutterDiff('a\r\n\r\nb\r\n', 'a\n\nb', 'a\r\n\r\nb')).toEqual([])
    expect(computeGitGutterDiff(null, 'a\r\n\r\n', 'a\n\n')).toEqual([
      { line: 1, bar: bar('staged', 'added') },
      { line: 2, bar: bar('staged', 'added') },
    ])
    expect(computeGitGutterDiff('', '', '\n')).toEqual([{ line: 1, bar: bar('unstaged', 'added') }])
  })

  it('区分空文件、未跟踪与已暂存整文件删除后在内存里重建', () => {
    expect(computeGitGutterDiff(null, null, 'untracked\n')).toEqual([])
    expect(computeGitGutterDiff('', '', '')).toEqual([])
    expect(computeGitGutterDiff(null, '', '')).toEqual([])
    expect(computeGitGutterDiff('a\nb\n', 'a\nb\n', '')).toEqual([
      { line: 1, deletedTop: deletion('unstaged', 2) },
    ])
    expect(computeGitGutterDiff('a\nb\n', null, 'recreated\n')).toEqual([
      { line: 1, bar: bar('unstaged', 'added'), deletedTop: deletion('staged', 2) },
    ])
  })

  it('穷举短文本反复行，标记总编辑代价等于独立 LCS 参考值', () => {
    const samples: string[][] = [[]]
    for (let size = 1; size <= 4; size++) {
      for (let bits = 0; bits < 2 ** size; bits++) {
        samples.push(Array.from({ length: size }, (_, i) => ((bits >> i) & 1) ? 'a' : 'b'))
      }
    }
    for (const before of samples) {
      for (const after of samples) {
        const lcs = Array.from({ length: before.length + 1 }, () => new Uint8Array(after.length + 1))
        for (let x = 1; x <= before.length; x++) {
          for (let y = 1; y <= after.length; y++) {
            lcs[x][y] = before[x - 1] === after[y - 1]
              ? lcs[x - 1][y - 1] + 1 : Math.max(lcs[x - 1][y], lcs[x][y - 1])
          }
        }
        const baseline = before.join('\n')
        const marks = computeGitGutterDiff(baseline, baseline, after.join('\n'))
        const edits = marks.reduce((sum, mark) => sum + (mark.bar?.kind === 'modified' ? 2 : mark.bar ? 1 : 0)
          + (mark.deletedTop?.deletedCount ?? 0) + (mark.deletedBottom?.deletedCount ?? 0), 0)
        expect(edits).toBe(before.length + after.length - 2 * lcs[before.length][after.length])
      }
    }
  })

  it('在两万行中准确定位分散的小改动', () => {
    const original = Array.from({ length: 20_000 }, (_, i) => 'line-' + i)
    const index = [...original]
    index[100] = 'staged'
    const current = [...index]
    current[18_000] = 'unstaged'
    current.splice(10_000, 1)
    const started = performance.now()
    expect(computeGitGutterDiff(original.join('\n'), index.join('\n'), current.join('\n'))).toEqual([
      { line: 101, bar: bar('staged', 'modified') },
      { line: 10_000, deletedBottom: deletion('unstaged', 1) },
      { line: 18_000, bar: bar('unstaged', 'modified') },
    ])
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('预算用尽时仍精确处理无公共行的整段替换，不伪造复杂对齐', () => {
    const before = Array.from({ length: 6000 }, (_, i) => 'old-' + i)
    const after = Array.from({ length: 4000 }, (_, i) => 'new-' + i)
    const started = performance.now()
    const marks = computeGitGutterDiff('', before.join('\n'), after.join('\n'))
    expect(marks).toHaveLength(4000)
    expect(marks.at(-1)).toEqual({
      line: 4000, bar: bar('unstaged', 'modified'), stagedBar: bar('staged', 'added'),
      deletedBottom: deletion('unstaged', 2000),
    })
    expect(computeGitGutterDiff('', '', '\n'.repeat(120_000))).toEqual([])
    expect(computeGitGutterDiff('', '', 'x'.repeat(4 * 1024 * 1024 + 1))).toEqual([])
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('超过 512 行修改且区间内有公共空行时粗标差异段，保留段外的独立已暂存变更', () => {
    const before = Array.from({ length: 600 }, (_, i) => i === 300 ? '' : 'old-' + i)
    const after = Array.from({ length: 620 }, (_, i) => i === 300 ? '' : 'new-' + i)
    const head = lines('prefix', 'old stage A', 'keep A', ...before, 'keep B', 'old stage B', 'suffix')
    const index = lines('prefix', 'staged A', 'keep A', ...before, 'keep B', 'staged B', 'suffix')
    const current = lines('prefix', 'staged A', 'keep A', ...after, 'keep B', 'staged B', 'suffix')

    expect(computeGitGutterDiff(head, index, current)).toEqual([
      { line: 2, bar: bar('staged', 'modified') },
      ...after.map((_, i) => ({ line: i + 4, bar: bar('unstaged', i < before.length ? 'modified' : 'added') })),
      { line: after.length + 5, bar: bar('staged', 'modified') },
    ])
  })
})
