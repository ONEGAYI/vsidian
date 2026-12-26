// 消息协议结构校验契约：宿主与 webview 两侧收到的每条消息都必须先通过
// isWebviewToHost / isHostToWebview 校验，非法消息整体丢弃（不抛错、不部分读取字段）。
import { describe, it, expect } from 'vitest'
import {
  isHostToWebview,
  isWebviewToHost,
  type SerChange,
} from '../../src/shared/protocol'

const validChange: SerChange = { offset: 3, length: 0, text: '中文' }

it('#871 Callout 定位和来源选择只允许规范类型标识和明确来源', () => {
  expect(isWebviewToHost({ kind: 'addonCallouts.locate', id: 'review' })).toBe(true)
  expect(isWebviewToHost({ kind: 'addonCallouts.locate', id: '../settings' })).toBe(false)
  expect(isWebviewToHost({ kind: 'addonCallouts.select', id: 'review', addonId: 'a.demo' })).toBe(true)
  expect(isWebviewToHost({ kind: 'addonCallouts.select', id: 'review', addonId: '' })).toBe(false)
  expect(isWebviewToHost({ kind: 'addonCallouts.select', id: 'review' })).toBe(false)
})

it('#862 Callout 快照只接受规范化、无冲突且选中来源可用的注册', () => {
  const source = { id: 'review', aliases: ['rv'], addonId: 'fixture.demo', color: '#df389e', icon: 'check' }
  const valid = { version: 1, sources: [source], selected: { review: source.addonId } }
  const accepts = (snapshot: unknown) => isHostToWebview({ kind: 'addonCallouts.snapshot', snapshot })
  expect(accepts(valid)).toBe(true)
  for (const fields of [{ version: -1 }, { sources: [source, source] }, { selected: {} },
    { selected: { review: 'other.demo' } }, { sources: [{ ...source, aliases: ['TIP'] }] },
    { sources: [{ ...source, aliases: ['Review'] }] }, { sources: [{ ...source, color: 'red;}body{display:none' }] },
    { sources: [{ ...source, aliases: ['bad"]'] }] }, { sources: [{ ...source, id: 'Review' }] },
    { sources: [null] }]) expect(accepts({ ...valid, ...fields })).toBe(false)
})

it('权限操作只接受单条编号或互不重复的组编号，不能同时携带两种选择', () => {
  for (const command of [{ kind: 'permissions.revoke' }, { kind: 'permissions.expand', scope: 'directory' }]) {
    expect(isWebviewToHost({ ...command, id: 1 })).toBe(true)
    expect(isWebviewToHost({ ...command, ids: [1, 2] })).toBe(true)
    for (const selection of [{ id: 1, ids: [1, 2] }, { ids: [2, 2] }, { ids: [] }, { ids: [1, '2'] }, { ids: [1, 0] }]) {
      expect(isWebviewToHost({ ...command, ...selection })).toBe(false)
    }
  }
})

it('R4-1：编辑页和脚本启动身份可随上行消息携带，字段在场时必须是字符串', () => {
  expect(isWebviewToHost({ kind: 'ready' })).toBe(true)
  expect(isWebviewToHost({ kind: 'ready', pageId: '1' })).toBe(true)
  expect(isWebviewToHost({ kind: 'ready', pageId: 1 })).toBe(false)
  expect(isWebviewToHost({ kind: 'ready', pageId: '1', bootId: 'b1' })).toBe(true)
  expect(isWebviewToHost({ kind: 'ready', pageId: '1', bootId: 1 })).toBe(false)
  expect(isWebviewToHost({ kind: 'addonPage.ready', pageId: '1', bootId: null })).toBe(false)
})

it('休眠探针、确认和输入状态带可核对的同一请求号', () => {
  expect(isHostToWebview({ kind: 'panel.hibernate.probe', probeId: 1 })).toBe(true)
  expect(isHostToWebview({ kind: 'panel.hibernate.probe', probeId: -1 })).toBe(false)
  expect(isWebviewToHost({ kind: 'panel.hibernate.probe.ack', probeId: 1, canHibernate: false })).toBe(true)
  expect(isWebviewToHost({ kind: 'panel.hibernate.probe.ack', probeId: 1, canHibernate: 'true' })).toBe(false)
  for (const kind of ['panel.input.idle', 'panel.input.busy']) {
    expect(isWebviewToHost({ kind, probeId: 1 })).toBe(true)
    expect(isWebviewToHost({ kind })).toBe(false)
  }
})

it('DOM 组合测试钩子只接受明确阶段和字符串候选', () => {
  for (const phase of ['start', 'update', 'end']) {
    expect(isHostToWebview({ kind: 'sync.test.composition', phase, text: '中文' })).toBe(true)
  }
  expect(isHostToWebview({ kind: 'sync.test.composition', phase: 'unknown', text: '中文' })).toBe(false)
  expect(isHostToWebview({ kind: 'sync.test.composition', phase: 'update', text: null })).toBe(false)
})

describe('isWebviewToHost', () => {
  it('fm.test.click 白名单接受源码编辑与折叠动作，仅 set-source 可携带文本', () => {
    const kind = 'fm.test.click'
    for (const action of [
      'edit-button', 'popover-close', 'fold-button', 'fold-hotspot', 'delete-button',
      'popover-save', 'popover-cancel', 'popover-reload', 'popover-confirm-save',
      'popover-confirm-discard', 'popover-confirm-cancel', 'popover-set-source',
    ]) {
      expect(isHostToWebview({ kind, action, index: 0 }), action).toBe(true)
    }
    expect(isHostToWebview({ kind, action: 'popover-set-source', text: '' })).toBe(true)
    expect(isHostToWebview({ kind, action: 'popover-set-source', text: 123 })).toBe(false)
    expect(isHostToWebview({ kind, action: 'popover-save', text: 'not a draft' })).toBe(false)
    expect(isHostToWebview({ kind, action: 'popover-add-entry' })).toBe(false)
    expect(isHostToWebview({ kind, action: 'fold' })).toBe(false)
    expect(isHostToWebview({ kind, action: 'fold-button', index: -1 })).toBe(false)
  })

  it('view.state.paint.fm 探针字段校验（2026-10 折叠链路）：五计数非负整数，缺一即拒', () => {
    // isPaintProbe 为模块私有，经外层 view.state 校验间接触达；fm 分支
    // 校验回退时集成侧表现为探针缺失（waitViewState 拿不到值），此处
    // 正负样本钉住字段契约（对齐 fm.test.click 白名单钉子的动机）
    const base = {
      kind: 'view.state',
      text: '---\ntitle: a\n---\n',
      docLength: 17,
      lineCount: 4,
      renderedLines: 4,
      paint: {
        textVisible: true,
        scrollerDisplay: 'block',
        gutterUserSelect: null,
        darkTheme: false,
        caretColor: null,
        fm: { rowCount: 2, foldedCount: 1, editCount: 0, cardFoldedCount: 1, tableFoldedCount: 0 },
      },
    }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, paint: { ...base.paint, fm: null } })).toBe(true)
    expect(isWebviewToHost({ ...base, paint: { ...base.paint, fm: undefined } })).toBe(true)
    expect(isWebviewToHost({
      ...base,
      paint: { ...base.paint, fm: { ...base.paint.fm, rowCount: -1 } },
    })).toBe(false)
    expect(isWebviewToHost({
      ...base,
      paint: { ...base.paint, fm: { rowCount: 2, foldedCount: 1 } },
    })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...base.paint, fm: 'folded' } })).toBe(false)
    for (const [popoverSource, accepted] of [['title: retained\ncount: 3', true], ['', true], [123, false]] as const) {
      expect(isWebviewToHost({ ...base, paint: { ...base.paint, fm: { ...base.paint.fm, popoverSource } } })).toBe(accepted)
    }
    expect(isWebviewToHost({
      ...base,
      paint: { ...base.paint, fm: { ...base.paint.fm, cardFoldedCount: 1.5 } },
    })).toBe(false)
  })

  it('联想绘制探针独立校验搜索焦点和正文预览，二者均可缺省', () => {
    const valid = (extra: object) => isWebviewToHost({
      kind: 'view.state', text: ':s', docLength: 2, lineCount: 1, renderedLines: 1,
      paint: { textVisible: true, scrollerDisplay: 'block', gutterUserSelect: null,
        darkTheme: false, caretColor: null, suggestions: { visible: true, activeLabel: 'smile', itemCount: 1, ...extra } },
    })
    expect(valid({})).toBe(true)
    expect(valid({ searchFocused: true, preview: '😄' })).toBe(true)
    expect(valid({ searchFocused: 'true' })).toBe(false)
    expect(valid({ preview: 1 })).toBe(false)
    expect(valid({ blockResultVersion: 2 })).toBe(true)
    expect(valid({ blockResultVersion: -1 })).toBe(false)
    expect(valid({ blockResultVersion: '2' })).toBe(false)
  })

  it('候选探针兼容旧载荷，校验文件新鲜度和块候选版本', () => {
    const suggest = { visible: true, display: 'flex', itemCount: 1,
      activeIndex: 0, activeText: 'target.md', statusText: null, names: ['target.md'] }
    const state = { kind: 'view.state', text: '[[]]', docLength: 4, lineCount: 1, renderedLines: 1,
      paint: { textVisible: true, scrollerDisplay: 'block', gutterUserSelect: null,
        darkTheme: false, caretColor: null, wikilinkSuggest: suggest } }
    expect(isWebviewToHost(state)).toBe(true)
    for (const [fresh, accepted] of [[true, true], [false, true], ['true', false]] as const) {
      expect(isWebviewToHost({ ...state, paint: { ...state.paint,
        wikilinkSuggest: { ...suggest, fileResultFresh: fresh } } })).toBe(accepted)
    }
    for (const [version, accepted] of [[2, true], [-1, false], ['2', false]] as const) {
      expect(isWebviewToHost({ ...state, paint: { ...state.paint,
        wikilinkSuggest: { ...suggest, blockResultVersion: version } } })).toBe(accepted)
    }
  })

  it('view.switch.request 消息校验（#141）：target 仅 live/reading（双态裁剪，源码路径不可达）', () => {
    expect(isWebviewToHost({ kind: 'view.switch.request', target: 'live' })).toBe(true)
    expect(isWebviewToHost({ kind: 'view.switch.request', target: 'reading' })).toBe(true)
    // 源码模式入口是右上角三态按钮（宿主命令），本消息不得触达源码路径
    expect(isWebviewToHost({ kind: 'view.switch.request', target: 'source' })).toBe(false)
    expect(isWebviewToHost({ kind: 'view.switch.request' })).toBe(false)
    expect(isWebviewToHost({ kind: 'view.switch.request', target: 'both' })).toBe(false)
    expect(isWebviewToHost({ kind: 'view.switch.request', target: 1 })).toBe(false)
  })

  it('addonCommands.report defaults 条数封顶（#450）：4 条通过、5 条拒绝', () => {
    const msg = (defaults: string[]) => ({
      kind: 'addonCommands.report',
      addonId: 'publisher.addon',
      generation: 1,
      commands: [{
        commandId: 'publisher.addon.stamp', addonId: 'publisher.addon', localId: 'stamp',
        title: 'stamp', mode: 'both', writes: false, defaults,
      }],
    })
    expect(isWebviewToHost(msg(['ctrl+f1', 'ctrl+f2', 'ctrl+f3', 'ctrl+f4']))).toBe(true)
    expect(isWebviewToHost(msg(['ctrl+f1', 'ctrl+f2', 'ctrl+f3', 'ctrl+f4', 'ctrl+f5']))).toBe(false)
  })

  it('view.locate.ack 送达确认校验（#163 反馈）：offset 为非负整数', () => {
    expect(isWebviewToHost({ kind: 'view.locate.ack', offset: 0 })).toBe(true)
    expect(isWebviewToHost({ kind: 'view.locate.ack', offset: 128 })).toBe(true)
    // 负数 / 非整数 / 字符串 / 缺失整体丢弃
    expect(isWebviewToHost({ kind: 'view.locate.ack', offset: -1 })).toBe(false)
    expect(isWebviewToHost({ kind: 'view.locate.ack', offset: 1.5 })).toBe(false)
    expect(isWebviewToHost({ kind: 'view.locate.ack', offset: '7' })).toBe(false)
    expect(isWebviewToHost({ kind: 'view.locate.ack' })).toBe(false)
  })

  it('接受合法 ready', () => {
    expect(isWebviewToHost({ kind: 'ready' })).toBe(true)
  })

  it('休眠提交与取消仅接受正整数探针代次', () => {
    for (const kind of ['panel.hibernate.commit', 'panel.hibernate.cancel']) {
      expect(isHostToWebview({ kind, probeId: 2 })).toBe(true)
      expect(isHostToWebview({ kind, probeId: 0 })).toBe(false)
      expect(isHostToWebview({ kind, probeId: '2' })).toBe(false)
    }
    expect(isWebviewToHost({ kind: 'panel.hibernate.commit.ack', probeId: 2 })).toBe(true)
    expect(isWebviewToHost({ kind: 'panel.hibernate.commit.ack' })).toBe(false)
  })

  it('R11-S3：取消确认只接受正整数 probeId', () => {
    const kind = 'panel.hibernate.cancel.ack'
    expect(isWebviewToHost({ kind, probeId: 2 })).toBe(true)
    expect(isWebviewToHost({ kind })).toBe(false)
    for (const probeId of [0, -1, 1.5, NaN, Infinity, '2', null]) {
      expect(isWebviewToHost({ kind, probeId })).toBe(false)
    }
  })

  it('键入段只接受正整数，不能混入附加组件来源', () => {
    const request = { kind: 'edit.request', sessionId: 's', docUri: 'u', seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 0, text: 'a' }], typingSegment: 1 }
    expect(isWebviewToHost(request)).toBe(true)
    for (const typingSegment of [0, -1, 0.1, '1']) {
      expect(isWebviewToHost({ ...request, typingSegment })).toBe(false)
    }
    expect(isWebviewToHost({ ...request, origin: { addonId: 'a.b', opId: 'x', undo: 'atomic' } })).toBe(false)
  })

  it('接受合法 edit.request', () => {
    expect(
      isWebviewToHost({
        kind: 'edit.request',
        sessionId: 's1',
        docUri: 'file:///a.md',
        seq: 1,
        baseVersion: 3,
        changes: [validChange],
      }),
    ).toBe(true)
  })

  it('接受合法 view.state', () => {
    expect(
      isWebviewToHost({
        kind: 'view.state',
        text: '# t',
        docLength: 4,
        lineCount: 1,
        renderedLines: 40,
      }),
    ).toBe(true)
  })

  it('接受携带未知扩展字段的 view.state（前向兼容）', () => {
    // 校验器只校验已知字段、不拒绝未知字段——这是新观测面可以先行上车、
    // 协议后补正式字段的扩展前提（#32 的 typography 即经此通道先行后于
    // #34 正式入协议）。本用例固化该前向兼容契约，防止未来收紧时静默破坏。
    expect(
      isWebviewToHost({
        kind: 'view.state',
        text: '# t',
        docLength: 4,
        lineCount: 1,
        renderedLines: 40,
        futureExtension: { any: ['payload', 1] },
      }),
    ).toBe(true)
  })

  it('view.state 的 typography 观测（#32）：合法样本接受、字段非法拒绝', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    const validTypography = {
      live: { fontFamily: 'monospace', fontSizePx: 14, lineHeightPx: 19.6, textInsetPx: 24 },
      reading: null,
      liveList: { fontFamily: 'monospace', fontSizePx: 14 },
      readingList: null,
      liveQuote: { fontFamily: 'monospace', fontSizePx: null },
      readingQuote: null,
      liveTable: null,
      readingTable: { fontFamily: null, fontSizePx: null },
    }
    // 合法：八个采样位均可为 null；样本数值非负（亚像素小数常态）
    expect(isWebviewToHost({ ...base, typography: validTypography })).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        typography: {
          live: null, reading: null, liveList: null, readingList: null,
          liveQuote: null, readingQuote: null, liveTable: null, readingTable: null,
        },
      }),
    ).toBe(true)
    // 非法：fontSizePx 负数 / fontFamily 非字符串非 null / textInsetPx 非数
    expect(
      isWebviewToHost({ ...base, typography: { ...validTypography, live: { ...validTypography.live!, fontSizePx: -1 } } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, typography: { ...validTypography, live: { ...validTypography.live!, fontFamily: 14 } } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, typography: { ...validTypography, live: { ...validTypography.live!, textInsetPx: '24' } } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, typography: { ...validTypography, liveList: { fontFamily: 'x', fontSizePx: 1.5 } } }),
    ).toBe(true) // 继承样本字号允许小数
    expect(isWebviewToHost({ ...base, typography: { ...validTypography, liveTable: 42 } })).toBe(false)
    expect(isWebviewToHost({ ...base, typography: null })).toBe(false)
    // 缺省合法（向后兼容：#32 之前的旧 webview 不回报该字段）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('接受空 changes 的 edit.request', () => {
    expect(
      isWebviewToHost({
        kind: 'edit.request',
        sessionId: 's1',
        docUri: 'file:///a.md',
        seq: 1,
        baseVersion: 1,
        changes: [],
      }),
    ).toBe(true)
  })

  it('接受合法 history.request（undo/redo）', () => {
    expect(isWebviewToHost({ kind: 'history.request', op: 'undo' })).toBe(true)
    expect(isWebviewToHost({ kind: 'history.request', op: 'redo' })).toBe(true)
  })

  it('拒绝非法 op 或缺字段的 history.request', () => {
    expect(isWebviewToHost({ kind: 'history.request' })).toBe(false)
    expect(isWebviewToHost({ kind: 'history.request', op: 'Undo' })).toBe(false)
    expect(isWebviewToHost({ kind: 'history.request', op: 'other' })).toBe(false)
    expect(isWebviewToHost({ kind: 'history.request', op: 1 })).toBe(false)
  })

  it('接受合法 sync.request', () => {
    expect(isWebviewToHost({ kind: 'sync.request' })).toBe(true)
  })

  it('接受合法 conflict.report，拒绝缺字段或类型错误', () => {
    const base = { kind: 'conflict.report', sessionId: 's1', docUri: 'file:///a.md', version: 3, revision: 1, text: '本地全文' }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, compositionPending: true })).toBe(true)
    expect(isWebviewToHost({ ...base, compositionPending: false })).toBe(true)
    expect(isWebviewToHost({ ...base, compositionPending: 'yes' })).toBe(false)
    expect(isWebviewToHost({ ...base, sessionId: 1 })).toBe(false)
    expect(isWebviewToHost({ ...base, docUri: null })).toBe(false)
    expect(isWebviewToHost({ ...base, version: -1 })).toBe(false)
    expect(isWebviewToHost({ ...base, revision: 0 })).toBe(false)
    expect(isWebviewToHost({ ...base, text: 42 })).toBe(false)
    expect(isWebviewToHost({ kind: 'conflict.report', sessionId: 's1', docUri: 'u', version: 1 })).toBe(false)
  })

  it('组合候选增量须含合法序号和源坐标变更', () => {
    const base = { kind: 'composition.changed', sessionId: 's1', docUri: 'file:///a.md',
      revision: 2, changes: [{ offset: 3, length: 1, text: '你' }] }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, revision: 0 })).toBe(false)
    expect(isWebviewToHost({ ...base, changes: [{ offset: -1, length: 0, text: '你' }] })).toBe(false)
  })

  it('接受合法 conflict.action，拒绝非法 action 或缺字段', () => {
    const base = { kind: 'conflict.action', sessionId: 's1', docUri: 'file:///a.md', action: 'copy' as const }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, action: 'resume' })).toBe(true)
    expect(isWebviewToHost({ ...base, action: 'other' })).toBe(false)
    expect(isWebviewToHost({ ...base, action: 1 })).toBe(false)
    expect(isWebviewToHost({ kind: 'conflict.action', sessionId: 's1', docUri: 'u' })).toBe(false)
  })

  it('view.state 的 suspended 为可选布尔', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    expect(isWebviewToHost({ ...base, suspended: true })).toBe(true)
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, suspended: 'yes' })).toBe(false)
  })

  it('view.state 的 lineGutter 观测（#34）：合法样本接受、字段非法拒绝', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    // 合法：on 布尔、count 非负整数、first/last 字符串或 null
    expect(
      isWebviewToHost({
        ...base,
        lineGutter: { on: true, count: 12, first: '1', last: '12' },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        lineGutter: { on: false, count: 0, first: null, last: null },
      }),
    ).toBe(true)
    // #116 alignment 合法：null 或条目数组（num + deltaBaseline + deltaBottom 均必填）
    expect(
      isWebviewToHost({
        ...base,
        lineGutter: { on: true, count: 2, first: '1', last: '3', alignment: null },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        lineGutter: {
          on: true, count: 2, first: '1', last: '3',
          alignment: [{ num: '3', deltaBaseline: 0.4, deltaBottom: -0.6 }],
        },
      }),
    ).toBe(true)
    // 非法：on 非布尔 / count 负数或小数 / first 非字符串非 null /
    // alignment 条目缺基线差或底边差（两口径都为必填数字）
    expect(isWebviewToHost({ ...base, lineGutter: { on: 1, count: 1, first: null, last: null } })).toBe(false)
    expect(isWebviewToHost({ ...base, lineGutter: { on: true, count: -1, first: null, last: null } })).toBe(false)
    expect(isWebviewToHost({ ...base, lineGutter: { on: true, count: 1.5, first: null, last: null } })).toBe(false)
    expect(isWebviewToHost({ ...base, lineGutter: { on: true, count: 1, first: 3, last: null } })).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        lineGutter: {
          on: true, count: 1, first: '1', last: '1',
          alignment: [{ num: '1', deltaBottom: 0 }],
        },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        lineGutter: {
          on: true, count: 1, first: '1', last: '1',
          alignment: [{ num: '1', deltaBaseline: 0 }],
        },
      }),
    ).toBe(false)
    // 缺省合法（向后兼容：行号扩展未装配的旧 webview）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('view.state 的 paint 观测（P0 回归）：合法样本接受、字段非法拒绝', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    // 合法：textVisible/darkTheme 布尔；display/userSelect/caretColor 字符串或 null
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true,
          scrollerDisplay: 'flex',
          gutterUserSelect: 'none',
          darkTheme: true,
          caretColor: 'rgb(255, 255, 255)',
        },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: false,
          scrollerDisplay: null,
          gutterUserSelect: null,
          darkTheme: false,
          caretColor: null,
        },
      }),
    ).toBe(true)
    // #237 绘制光标色：字符串或 null 合法、缺省合法（多光标关/元素不在场）
    expect(isWebviewToHost({ ...base, paint: {
      textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: null,
      readingFindSource: { visible: 'yes', text: '| a |', current: '|', background: 'rgb(20, 120, 200)' },
    } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: {
      textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: null,
      readingFindSource: { visible: true, text: '| a |', current: '|', background: 'rgb(20, 120, 200)' },
    } })).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true,
          scrollerDisplay: 'flex',
          gutterUserSelect: 'none',
          darkTheme: true,
          caretColor: 'transparent',
          drawnCursorColor: 'rgb(221, 221, 221)',
        },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        paint: { textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: null, drawnCursorColor: null },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        paint: { textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: null, drawnCursorColor: 0 },
      }),
    ).toBe(false)
    // 非法：textVisible 非布尔 / scrollerDisplay 非字符串非 null / darkTheme 非布尔 / caretColor 非字符串非 null
    expect(
      isWebviewToHost({ ...base, paint: { textVisible: 1, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: null } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, paint: { textVisible: true, scrollerDisplay: 3, gutterUserSelect: 'none', darkTheme: false, caretColor: null } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, paint: { textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: [], darkTheme: false, caretColor: null } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, paint: { textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: 'dark', caretColor: null } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...base, paint: { textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: 0 } }),
    ).toBe(false)
    // 缺省合法（向后兼容：探针未装配的旧 webview）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('view.state 的 sidebar 观测（#53）：合法样本接受、字段非法拒绝', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    const sidebar = {
      open: true,
      sidebarToolbarPainted: true,
      togglePainted: true,
      settingsPainted: true,
      toggleBarStrokeWidth: '1.5px',
      toggleFrameStrokeWidth: '1.5px',
      resizerPainted: true,
      mainWidthPx: 620,
      sidebarWidthPx: 280,
      toggleAriaLabel: '收起右侧栏',
      settingsAriaLabel: '打开 Vsidian 设置',
    }
    const accepts = (fields: Record<string, unknown>) =>
      isWebviewToHost({ ...base, sidebar: { ...sidebar, ...fields } })
    expect(accepts({})).toBe(true) // 旧 webview 不含竖线可见性和填色字段
    expect(accepts({ toggleBarVisible: false, toggleFillColor: 'rgb(222, 222, 222)' })).toBe(true)
    expect(accepts({ open: false, toggleBarVisible: true, toggleFillColor: null })).toBe(true)
    expect(accepts({ toggleBarVisible: null })).toBe(false)
    expect(accepts({ toggleBarVisible: 'false' })).toBe(false)
    expect(accepts({ toggleFillColor: 0 })).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        sidebar: {
          open: false,
          sidebarToolbarPainted: false,
          togglePainted: false,
          settingsPainted: false,
          toggleBarStrokeWidth: null,
          toggleFrameStrokeWidth: null,
          mainWidthPx: null,
          sidebarWidthPx: null,
          toggleAriaLabel: null,
          settingsAriaLabel: null,
        },
      }),
    ).toBe(true)
    // 非法：open 非布尔 / 命中字段非布尔 / 线宽非字符串非 null / 宽度负数
    expect(accepts({ open: 1 })).toBe(false)
    expect(accepts({ togglePainted: 'yes' })).toBe(false)
    expect(accepts({ toggleBarStrokeWidth: 3 })).toBe(false)
    expect(accepts({ mainWidthPx: -5 })).toBe(false)
    // 缺省合法（向后兼容：侧栏观测未装配的旧 webview）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('sidebar.test.click 测试钩子消息校验（#53）', () => {
    expect(isHostToWebview({ kind: 'sidebar.test.click' })).toBe(true)
    expect(isHostToWebview({ kind: 'sidebar.test.click', extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'sidebar.test.clickx' })).toBe(false)
  })

  it('refresh.test.click 测试钩子消息校验（#208）', () => {
    expect(isHostToWebview({ kind: 'refresh.test.click' })).toBe(true)
    expect(isHostToWebview({ kind: 'refresh.test.click', extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'refresh.test.clickx' })).toBe(false)
  })

  it('view.state 图片槽位探针只接受契约字段（#208）', () => {
    const base = { kind: 'view.state', text: 't', docLength: 1, lineCount: 1, renderedLines: 1 }
    // 合法：src/naturalWidth 可空，state 限 loading/loaded/error
    expect(isWebviewToHost({ ...base, imageProbe: [
      { src: 'https://x/y.png?v=1', naturalWidth: 2, state: 'loaded' },
      { src: null, naturalWidth: null, state: 'loading' },
    ] })).toBe(true)
    // 缺省合法（向后兼容：旧 webview / 无图片槽位）
    expect(isWebviewToHost(base)).toBe(true)
    // 非法：state 越界 / naturalWidth 负数与 NaN / 槽位非对象 / src 非串
    expect(isWebviewToHost({ ...base, imageProbe: [
      { src: 'https://x/y.png', naturalWidth: 1, state: 'gone' },
    ] })).toBe(false)
    expect(isWebviewToHost({ ...base, imageProbe: [
      { src: 'https://x/y.png', naturalWidth: -1, state: 'loaded' },
    ] })).toBe(false)
    expect(isWebviewToHost({ ...base, imageProbe: [
      { src: 'https://x/y.png', naturalWidth: Number.NaN, state: 'loaded' },
    ] })).toBe(false)
    expect(isWebviewToHost({ ...base, imageProbe: ['x'] })).toBe(false)
    expect(isWebviewToHost({ ...base, imageProbe: [
      { src: 3, naturalWidth: 1, state: 'loaded' },
    ] })).toBe(false)
  })

  it('sidebar.test.resize 测试钩子只接受有限数位移（负值收窄合法）', () => {
    expect(isHostToWebview({ kind: 'sidebar.test.resize', delta: 120 })).toBe(true)
    expect(isHostToWebview({ kind: 'sidebar.test.resize', delta: -60 })).toBe(true)
    expect(isHostToWebview({ kind: 'sidebar.test.resize', delta: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'sidebar.test.resize', delta: Number.NaN })).toBe(false)
    expect(isHostToWebview({ kind: 'sidebar.test.resize', delta: Number.POSITIVE_INFINITY })).toBe(false)
    expect(isHostToWebview({ kind: 'sidebar.test.resize', delta: '120' })).toBe(false)
    expect(isHostToWebview({ kind: 'sidebar.test.resize' })).toBe(false)
  })

  it('quick.test.click 与快速操作绘制探针只接受契约字段（#89）', () => {
    expect(isHostToWebview({ kind: 'quick.test.click', action: 'toggle' })).toBe(true)
    expect(isHostToWebview({ kind: 'quick.test.click', action: 'heading1' })).toBe(true)
    expect(isHostToWebview({ kind: 'quick.test.click', action: 'missing' })).toBe(false)
    const quickActions = {
      open: true, togglePainted: true, barPainted: true, boldPainted: true,
      activePainted: false, menuPainted: false, barBelowToolbar: true, editorBelowBar: true,
    }
    const base = { kind: 'view.state', text: 't', docLength: 1, lineCount: 1, renderedLines: 1,
      paint: { textVisible: false, scrollerDisplay: null, gutterUserSelect: null,
        darkTheme: false, caretColor: null, quickActions } }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, paint: { ...base.paint,
      quickActions: { ...quickActions, barPainted: 'yes' } } })).toBe(false)
  })

  it('view.state 的 outline 高亮透传（#105）：highlight kind 的 span 须被接受', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    // 大纲白名单（OutlineSpanKind）#105 起含 highlight：运行时校验漏登会令
    // 宿主丢弃整条 view.state（highlight.md 集成超时的根因，字段形态见上例）
    expect(
      isWebviewToHost({
        ...base,
        outline: {
          active: false,
          togglePainted: false,
          panelPainted: false,
          toggleIconSizePx: null,
          panelScrollHeightPx: null,
          panelClientHeightPx: null,
          items: [
            { level: 2, text: '嵌套 ==**粗亮**== 标题', plainText: '嵌套 粗亮 标题', line: 1,
              spans: [{ kind: 'highlight', start: 3, end: 5 }] },
          ],
          toggleAriaLabel: null,
          panelAriaLabel: null,
          locatedItemIndex: null,
          locatedText: null,
          locatedPainted: false,
          expandLevel: 0,
          visibleIndices: [0],
          sliderPainted: false,
          sliderActiveDotPainted: false,
          chevronPainted: false,
          searchQuery: '',
          searchActive: false,
          filteredVisibleIndices: [0],
          toolbarPainted: false,
          jumpBottomAriaLabel: null,
          resetAriaLabel: null,
          searchPlaceholder: null,
          searchHitPainted: false,
          nomatchPainted: false,
          menuOpen: false,
          menuTargetIndex: null,
          menuPainted: false,
          submenuVisible: false,
          renamingIndex: null,
          draggingIndex: null,
          dropTargetIndex: null,
          dropPosition: null,
          dropHintPainted: false,
        },
      }),
    ).toBe(true)
  })

  it('view.state 的 outline 观测（#54/#65）：合法样本接受、字段非法拒绝', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    // 合法：active 布尔；绘制命中布尔；图标尺寸与滚动几何 null 或非负数
    // （jsdom 无布局时 null）；items 每项 level 1-6 整数 + 字符串文字 +
    // plainText（#65 剥标记可见文本）+ 白名单标记区间数组 + 非负行号；
    // 名称字符串或 null；style（#65 绘制证据）缺省或字段全为字符串或 null
    expect(
      isWebviewToHost({
        ...base,
        outline: {
          active: true,
          togglePainted: true,
          panelPainted: true,
          toggleIconSizePx: 16,
          panelScrollHeightPx: 1328,
          panelClientHeightPx: 570,
          items: [
            { level: 1, text: '**重点** 结论', plainText: '重点 结论', line: 1,
              spans: [{ kind: 'strong', start: 0, end: 2 }] },
            { level: 2, text: '', plainText: '', line: 5, spans: [] },
          ],
          toggleAriaLabel: '大纲',
          panelAriaLabel: '大纲',
          style: {
            itemFontWeight: '400',
            strongFontWeight: '700',
            codeFontFamily: 'monospace',
            itemFontFamily: 'sans-serif',
            itemColor: 'rgb(204, 204, 204)',
            headingColor: 'rgb(204, 204, 204)',
          },
          locatedItemIndex: 1,
          locatedText: '',
          locatedPainted: true,
          // #67 折叠观测（必填：probe 形态演进，旧样本同步补齐）
          expandLevel: 5,
          visibleIndices: [0, 1],
          sliderPainted: true,
          sliderActiveDotPainted: true,
          chevronPainted: true,
          // #68 搜索与工具条观测（必填）
          searchQuery: '',
          searchActive: false,
          filteredVisibleIndices: [0, 1],
          toolbarPainted: true,
          jumpBottomAriaLabel: '跳转到笔记末尾',
          resetAriaLabel: '重置',
          searchPlaceholder: '输入以搜索',
          searchHitPainted: false,
          nomatchPainted: false,
          // #69 菜单观测（必填）
          menuOpen: false,
          menuTargetIndex: null,
          menuPainted: false,
          submenuVisible: false,
          renamingIndex: null,
          // #70 拖拽观测（必填：悬停态样本，dropHintPainted 由真宿主断言）
          draggingIndex: 0,
          dropTargetIndex: 1,
          dropPosition: 'inside',
          dropHintPainted: true,
        },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...base,
        outline: {
          active: false,
          togglePainted: false,
          panelPainted: false,
          toggleIconSizePx: null,
          panelScrollHeightPx: null,
          panelClientHeightPx: null,
          items: [],
          toggleAriaLabel: null,
          panelAriaLabel: null,
          locatedItemIndex: null,
          locatedText: null,
          locatedPainted: false,
          expandLevel: 0,
          visibleIndices: [],
          sliderPainted: false,
          sliderActiveDotPainted: false,
          chevronPainted: false,
          searchQuery: '甲',
          searchActive: true,
          filteredVisibleIndices: [],
          toolbarPainted: false,
          jumpBottomAriaLabel: null,
          resetAriaLabel: null,
          searchPlaceholder: null,
          searchHitPainted: true,
          nomatchPainted: true,
          menuOpen: false,
          menuTargetIndex: null,
          menuPainted: false,
          submenuVisible: false,
          renamingIndex: null,
          draggingIndex: null,
          dropTargetIndex: null,
          dropPosition: null,
          dropHintPainted: false,
        },
      }),
    ).toBe(true)
    // 非法：active 非布尔 / 图标尺寸非 null 负数 / level 超界（0、7、
    // 非整数） / text 非字符串 / line 负数
    expect(isWebviewToHost({ ...base, outline: { active: 1 } })).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: {
          active: true,
          toggleIconSizePx: -16,
          panelScrollHeightPx: null,
          panelClientHeightPx: null,
          items: [],
          toggleAriaLabel: null,
          panelAriaLabel: null,
        },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 0, text: 'x', plainText: 'x', spans: [], line: 1 }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 7, text: 'x', plainText: 'x', spans: [], line: 1 }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 3, plainText: 'x', spans: [], line: 1 }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 'x', plainText: 'x', spans: [], line: -1 }] },
      }),
    ).toBe(false)
    // 非法（#65）：缺 plainText / spans 非数组 / 白名单外 kind / 负偏移 /
    // 区间倒置 / style 字段非字符串
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 'x', spans: [], line: 1 }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 'x', plainText: 'x', spans: 'strong', line: 1 }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 'x', plainText: 'x', line: 1,
          spans: [{ kind: 'highlight', start: 0, end: 1 }] }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 'x', plainText: 'x', line: 1,
          spans: [{ kind: 'strong', start: -1, end: 1 }] }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [{ level: 2, text: 'x', plainText: 'x', line: 1,
          spans: [{ kind: 'strong', start: 2, end: 1 }] }] },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        outline: { active: true, items: [], style: { itemFontWeight: 400 } },
      }),
    ).toBe(false)
    // 缺省合法（向后兼容：大纲观测未装配的旧 webview）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('view.state 的 outline 观测（#66）：located 字段非法拒绝', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    const legal = {
      active: true,
      togglePainted: false,
      panelPainted: false,
      toggleIconSizePx: null,
      panelScrollHeightPx: null,
      panelClientHeightPx: null,
      items: [] as unknown[],
      toggleAriaLabel: null,
      panelAriaLabel: null,
    }
    // locatedItemIndex：null 或非负整数（负数、小数、字符串拒绝）
    expect(isWebviewToHost({ ...base, outline: { ...legal, locatedItemIndex: -1, locatedText: null, locatedPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, locatedItemIndex: 1.5, locatedText: null, locatedPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, locatedItemIndex: '0', locatedText: null, locatedPainted: false } })).toBe(false)
    // locatedText：字符串或 null；locatedPainted：布尔
    expect(isWebviewToHost({ ...base, outline: { ...legal, locatedItemIndex: 0, locatedText: 7, locatedPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, locatedItemIndex: 0, locatedText: null, locatedPainted: 1 } })).toBe(false)
  })

  it('outline.test.click 测试钩子消息校验（#54）', () => {
    expect(isHostToWebview({ kind: 'outline.test.click' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.click', extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.clickx' })).toBe(false)
  })

  it('outline.test.itemClick 测试钩子消息校验（#66）：非负整数 index', () => {
    expect(isHostToWebview({ kind: 'outline.test.itemClick', index: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.itemClick', index: 12, extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.itemClick', index: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.itemClick', index: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.itemClick', index: '0' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.itemClick' })).toBe(false)
  })

  it('view.state 的 outline 观测（#67）：expandLevel/visibleIndices/滑块与箭头绘制字段校验', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    const legal = {
      active: true,
      togglePainted: false,
      panelPainted: false,
      toggleIconSizePx: null,
      panelScrollHeightPx: null,
      panelClientHeightPx: null,
      items: [] as unknown[],
      toggleAriaLabel: null,
      panelAriaLabel: null,
      locatedItemIndex: null,
      locatedText: null,
      locatedPainted: false,
      // #68 必填字段（本测试的 spread 断言自动携带）
      searchQuery: '',
      searchActive: false,
      filteredVisibleIndices: [] as number[],
      toolbarPainted: false,
      jumpBottomAriaLabel: null,
      resetAriaLabel: null,
      searchPlaceholder: null,
      searchHitPainted: false,
      nomatchPainted: false,
      // #70 必填字段（同上）
      draggingIndex: null,
      dropTargetIndex: null,
      dropPosition: null,
      dropHintPainted: false,
    }
    // 合法：档位 0-5 整数、可见索引非负整数数组、三个绘制命中布尔
    expect(isWebviewToHost({
      ...base,
      outline: { ...legal, expandLevel: 0, visibleIndices: [0, 1, 3],
        sliderPainted: true, sliderActiveDotPainted: true, chevronPainted: false,
        menuOpen: false, menuTargetIndex: null, menuPainted: false, submenuVisible: false, renamingIndex: null },
    })).toBe(true)
    expect(isWebviewToHost({
      ...base,
      outline: { ...legal, expandLevel: 5, visibleIndices: [], sliderPainted: false,
        sliderActiveDotPainted: false, chevronPainted: false,
        menuOpen: false, menuTargetIndex: null, menuPainted: false, submenuVisible: false, renamingIndex: null },
    })).toBe(true)
    // 非法：档位越界（-1、6）、小数、字符串
    for (const level of [-1, 6, 2.5, '2']) {
      expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: level,
        visibleIndices: [], sliderPainted: false, sliderActiveDotPainted: false, chevronPainted: false } }))
        .toBe(false)
    }
    // 非法：visibleIndices 非数组 / 含负数 / 含非整数
    expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: 2, visibleIndices: '0',
      sliderPainted: false, sliderActiveDotPainted: false, chevronPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: 2, visibleIndices: [0, -1],
      sliderPainted: false, sliderActiveDotPainted: false, chevronPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: 2, visibleIndices: [0.5],
      sliderPainted: false, sliderActiveDotPainted: false, chevronPainted: false } })).toBe(false)
    // 非法：绘制字段非布尔
    expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: 2, visibleIndices: [],
      sliderPainted: 1, sliderActiveDotPainted: false, chevronPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: 2, visibleIndices: [],
      sliderPainted: false, sliderActiveDotPainted: 'x', chevronPainted: false } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, expandLevel: 2, visibleIndices: [],
      sliderPainted: false, sliderActiveDotPainted: false, chevronPainted: null } })).toBe(false)
  })

  it('outline.test.expandClick / outline.test.chevronClick 测试钩子消息校验（#67）', () => {
    // expandClick：档位 0-5 整数
    for (const level of [0, 1, 2, 3, 4, 5]) {
      expect(isHostToWebview({ kind: 'outline.test.expandClick', level })).toBe(true)
    }
    expect(isHostToWebview({ kind: 'outline.test.expandClick', level: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.expandClick', level: 6 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.expandClick', level: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.expandClick', level: '2' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.expandClick' })).toBe(false)
    // chevronClick：非负整数 index（与 itemClick 同口径）
    expect(isHostToWebview({ kind: 'outline.test.chevronClick', index: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.chevronClick', index: 3, extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.chevronClick', index: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.chevronClick', index: '0' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.chevronClick' })).toBe(false)
  })

  it('clipboard.write 消息校验（#69）：text 直写或 linkHeading 由宿主拼标题链接', () => {
    expect(isWebviewToHost({ kind: 'clipboard.write', text: '标题文本' })).toBe(true)
    expect(isWebviewToHost({ kind: 'clipboard.write', text: '' })).toBe(true)
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      linkHeading: { docUri: 'file:///d%3A/notes/a.md', heading: '剥标记标题' },
    })).toBe(true)
    // 非法：text 非字符串
    expect(isWebviewToHost({ kind: 'clipboard.write', text: 7 })).toBe(false)
    expect(isWebviewToHost({ kind: 'clipboard.write' })).toBe(false)
    // 非法：linkHeading 字段缺失/类型不对
    expect(isWebviewToHost({ kind: 'clipboard.write', linkHeading: {} })).toBe(false)
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      linkHeading: { docUri: 1, heading: 'x' },
    })).toBe(false)
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      linkHeading: { docUri: 'file:///a.md', heading: null },
    })).toBe(false)
  })

  it('clipboard.write linkBlock 变体校验（#162）：宿主拼 [[笔记名#^块id]]', () => {
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      linkBlock: { docUri: 'file:///d%3A/notes/a.md', blockId: 'abcd' },
    })).toBe(true)
    // 非法：字段缺失/类型不对/变体混装
    expect(isWebviewToHost({ kind: 'clipboard.write', linkBlock: {} })).toBe(false)
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      linkBlock: { docUri: 'file:///a.md', blockId: 9 },
    })).toBe(false)
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      text: 'x',
      linkBlock: { docUri: 'file:///a.md', blockId: 'abcd' },
    })).toBe(false)
    expect(isWebviewToHost({
      kind: 'clipboard.write',
      linkHeading: { docUri: 'file:///a.md', heading: 'h' },
      linkBlock: { docUri: 'file:///a.md', blockId: 'abcd' },
    })).toBe(false)
  })

  it('blockLink.copy 消息校验与 block.test.* 钩子退役（#162/#183）', () => {
    expect(isHostToWebview({ kind: 'blockLink.copy' })).toBe(true)
    expect(isHostToWebview({ kind: 'blockLink.copy', extra: 1 })).toBe(true)
    // blockMenu 退役：block.test.* 三条钩子随模块删除（用例全部迁移到
    // contextMenu.test.*，见上方统一菜单通道校验）
    expect(isHostToWebview({ kind: 'block.test.contextMenu', pos: 12 })).toBe(false)
    expect(isHostToWebview({ kind: 'block.test.menuClick', command: 'copyBlockLink' })).toBe(false)
    expect(isHostToWebview({ kind: 'block.test.menuClose' })).toBe(false)
  })

  it('clipboard.read 消息校验（#183）：webview 请求宿主读剪贴板（粘贴桥）', () => {
    expect(isWebviewToHost({ kind: 'clipboard.read', reqId: 1 })).toBe(true)
    // 非法：reqId 缺失/非正整数
    expect(isWebviewToHost({ kind: 'clipboard.read' })).toBe(false)
    expect(isWebviewToHost({ kind: 'clipboard.read', reqId: 0 })).toBe(false)
    expect(isWebviewToHost({ kind: 'clipboard.read', reqId: '1' })).toBe(false)
  })

  it('clipboard.read.result 消息校验（#183）：ok 携 LF 归一文本 / 失败附原因', () => {
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: true, text: '粘贴文本' })).toBe(true)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: true, text: '' })).toBe(true)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: false, reason: 'read-failed' })).toBe(true)
    // 非法：ok 缺失、text 非 string、失败缺 reason 或 reason 越枚举
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, text: 'x' })).toBe(false)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: true, text: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: true })).toBe(false)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: false })).toBe(false)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 1, ok: false, reason: 'other' })).toBe(false)
    expect(isHostToWebview({ kind: 'clipboard.read.result', reqId: 0, ok: true, text: 'x' })).toBe(false)
  })

  it('contextMenu.test.* 测试钩子消息校验（#183）：统一菜单注入通道', () => {
    expect(isHostToWebview({ kind: 'contextMenu.test.contextMenu', pos: 12 })).toBe(true)
    expect(isHostToWebview({ kind: 'contextMenu.test.contextMenu', pos: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'contextMenu.test.contextMenu', pos: '4' })).toBe(false)
    // command 为非空字符串（运行期注册项开放——枚举校验拦不住插件自定义命令）
    expect(isHostToWebview({ kind: 'contextMenu.test.menuClick', command: 'copyBlockLink' })).toBe(true)
    expect(isHostToWebview({ kind: 'contextMenu.test.menuClick', command: 'customFromExtension' })).toBe(true)
    expect(isHostToWebview({ kind: 'contextMenu.test.menuClick', command: '' })).toBe(false)
    expect(isHostToWebview({ kind: 'contextMenu.test.menuClick', command: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'contextMenu.test.menuClose' })).toBe(true)
  })

  it('outline.test.contextMenu / menuClick / menuClose / renameKey 测试钩子消息校验（#69）', () => {
    expect(isHostToWebview({ kind: 'outline.test.contextMenu', index: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.contextMenu', index: 4, extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.contextMenu', index: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.contextMenu', index: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.contextMenu' })).toBe(false)
    // menuClick：command 为已知菜单命令字符串
    expect(isHostToWebview({ kind: 'outline.test.menuClick', command: 'delete' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.menuClick', command: 'copyLink' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.menuClick', command: 'collapseRecursively' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.menuClick', command: 'unknown' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.menuClick', command: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.menuClick' })).toBe(false)
    // menuClose：无参
    expect(isHostToWebview({ kind: 'outline.test.menuClose' })).toBe(true)
    // renameKey：text 字符串 + enter/escape
    expect(isHostToWebview({ kind: 'outline.test.renameKey', text: '新名', key: 'enter' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.renameKey', text: '', key: 'escape' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.renameKey', text: 'x', key: 'tab' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.renameKey', text: 7, key: 'enter' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.renameKey', key: 'enter' })).toBe(false)
  })

  it('find.test.toggle 测试钩子消息校验（#14/#236）：三开关键枚举', () => {
    expect(isHostToWebview({ kind: 'find.test.toggle', key: 'matchCase' })).toBe(true)
    expect(isHostToWebview({ kind: 'find.test.toggle', key: 'wholeWord' })).toBe(true)
    expect(isHostToWebview({ kind: 'find.test.toggle', key: 'regexp' })).toBe(true)
    expect(isHostToWebview({ kind: 'find.test.toggle', key: 'case' })).toBe(false)
    expect(isHostToWebview({ kind: 'find.test.toggle', key: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'find.test.toggle' })).toBe(false)
  })

  it('outline.test.drag 测试钩子消息校验（#70）：非负索引 + 三态 + 三动作', () => {
    for (const position of ['before', 'after', 'inside'] as const) {
      for (const action of ['hover', 'drop', 'escape'] as const) {
        expect(isHostToWebview({ kind: 'outline.test.drag', from: 0, to: 3, position, action })).toBe(true)
      }
    }
    expect(isHostToWebview({ kind: 'outline.test.drag', from: 1, to: 0, position: 'inside', action: 'drop', extra: 1 })).toBe(true)
    // 非法：索引负数/小数/缺失、三态外取值、动作外取值
    expect(isHostToWebview({ kind: 'outline.test.drag', from: -1, to: 0, position: 'before', action: 'drop' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.drag', from: 0, to: 1.5, position: 'before', action: 'drop' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.drag', from: 0, position: 'before', action: 'drop' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.drag', from: 0, to: 1, position: 'onto', action: 'drop' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.drag', from: 0, to: 1, position: 'before', action: 'cancel' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.drag' })).toBe(false)
  })

  it('view.state 的 outline 观测（#68/#69）：搜索、工具条与菜单字段校验', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 40 }
    const legal = {
      active: true,
      togglePainted: false,
      panelPainted: false,
      toggleIconSizePx: null,
      panelScrollHeightPx: null,
      panelClientHeightPx: null,
      items: [] as unknown[],
      toggleAriaLabel: null,
      panelAriaLabel: null,
      locatedItemIndex: null,
      locatedText: null,
      locatedPainted: false,
      expandLevel: 5,
      visibleIndices: [] as number[],
      sliderPainted: false,
      sliderActiveDotPainted: false,
      chevronPainted: false,
      searchQuery: '',
      searchActive: false,
      filteredVisibleIndices: [] as number[],
      toolbarPainted: false,
      jumpBottomAriaLabel: null,
      resetAriaLabel: null,
      searchPlaceholder: null,
      searchHitPainted: false,
      nomatchPainted: false,
      menuOpen: false,
      menuTargetIndex: null,
      menuPainted: false,
      submenuVisible: false,
      renamingIndex: null,
      draggingIndex: null,
      dropTargetIndex: null,
      dropPosition: null,
      dropHintPainted: false,
    }
    // 合法：词条字符串 + 搜索态布尔 + 组合可见索引数组 + 绘制布尔 + 名称/占位文案
    expect(isWebviewToHost({
      ...base,
      outline: { ...legal, searchQuery: '标题', searchActive: true,
        filteredVisibleIndices: [0, 2], toolbarPainted: true,
        jumpBottomAriaLabel: '跳转到笔记末尾', resetAriaLabel: '重置',
        searchPlaceholder: '输入以搜索', searchHitPainted: true, nomatchPainted: false },
    })).toBe(true)
    // 非法：searchQuery 非字符串 / searchActive 非布尔
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: 1, searchActive: false,
      filteredVisibleIndices: [], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: 1,
      filteredVisibleIndices: [], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    // 非法：filteredVisibleIndices 非数组 / 含负数 / 含非整数
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: '0,1', toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [0, -1], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [1.5], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    // 非法：绘制字段非布尔、名称/占位文案非字符串非 null
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [], toolbarPainted: 1, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [], toolbarPainted: false, jumpBottomAriaLabel: 7,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: true, searchHitPainted: false, nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: 'x', nomatchPainted: false } }))
      .toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, searchQuery: '', searchActive: false,
      filteredVisibleIndices: [], toolbarPainted: false, jumpBottomAriaLabel: null,
      resetAriaLabel: null, searchPlaceholder: null, searchHitPainted: false, nomatchPainted: null } }))
      .toBe(false)
    // 合法：菜单打开态 + 目标索引 + 绘制布尔 + 重命名索引
    expect(isWebviewToHost({
      ...base,
      outline: { ...legal, menuOpen: true, menuTargetIndex: 2, menuPainted: true, renamingIndex: 2 },
    })).toBe(true)
    // 非法：menuOpen/menuPainted/submenuVisible 非布尔
    expect(isWebviewToHost({ ...base, outline: { ...legal, menuOpen: 1 } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, menuPainted: 'x' } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, submenuVisible: null } })).toBe(false)
    // 非法：menuTargetIndex/renamingIndex 非 null 非非负整数
    expect(isWebviewToHost({ ...base, outline: { ...legal, menuTargetIndex: -1 } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, menuTargetIndex: 1.5 } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, renamingIndex: '0' } })).toBe(false)
    // 合法：拖拽悬停态（#70）
    expect(isWebviewToHost({
      ...base,
      outline: { ...legal, draggingIndex: 0, dropTargetIndex: 2, dropPosition: 'after', dropHintPainted: true },
    })).toBe(true)
    // 非法：拖拽索引负数/小数、三态外取值、绘制布尔非布尔
    expect(isWebviewToHost({ ...base, outline: { ...legal, draggingIndex: -1 } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, dropTargetIndex: 1.5 } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, dropPosition: 'onto' } })).toBe(false)
    expect(isWebviewToHost({ ...base, outline: { ...legal, dropHintPainted: 1 } })).toBe(false)
  })

  it('outline.test.searchInput / outline.test.toolbarClick 测试钩子消息校验（#68）', () => {
    expect(isHostToWebview({ kind: 'outline.test.searchInput', text: '' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.searchInput', text: '标题', extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.searchInput', text: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.searchInput' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.toolbarClick', action: 'jump-bottom' })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.toolbarClick', action: 'reset', extra: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'outline.test.toolbarClick', action: 'top' })).toBe(false)
    expect(isHostToWebview({ kind: 'outline.test.toolbarClick' })).toBe(false)
  })

  it('表格绘制样本校验：可见性和边框计算值类型必须可信', () => {
    const base = { kind: 'view.state', text: '| A |', docLength: 5, lineCount: 1, renderedLines: 1 }
    const table = {
      cellVisible: true, gridDisplay: 'grid', cellBorderWidth: '1px',
      rowOutlineColor: null, rowOutlineWidth: null, rowBackgroundColor: null,
      columnBorderColor: null, columnBorderWidth: null, columnRightBorderWidth: null,
      columnTopBorderWidth: null, columnBottomBorderWidth: null, columnBackgroundColor: null,
    }
    const paint = {
      textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
      darkTheme: false, caretColor: 'rgb(0, 0, 0)', table,
    }
    expect(isWebviewToHost({ ...base, paint })).toBe(true)
    expect(isWebviewToHost({ ...base, paint: { ...paint, table: { ...table, cellVisible: 'yes' } } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...paint, table: { ...table, rowOutlineWidth: 2 } } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...paint, table: { ...table, columnBorderColor: [] } } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...paint, table: { ...table, columnRightBorderWidth: 2 } } })).toBe(false)
  })

  it('公式观测与绘制样本校验（#59）：计数/字体/paint.math 类型必须可信', () => {
    const base = { kind: 'view.state', text: '$x$', docLength: 3, lineCount: 1, renderedLines: 1 }
    // 合法：计数非负整数、字体串或 null、paint.math 形态正确
    expect(
      isWebviewToHost({
        ...base,
        liveMathCount: 1,
        readingMathCount: 0,
        cssProbe: {
          liveHeadingDecorationColor: null, readingHeadingDecorationColor: null, readingVarProbe: null,
          liveStrongDecorationColor: null, liveInlineCodeDecorationColor: null,
          liveHtmlCommentDecorationColor: null,
          liveCodeLineDecorationColor: null, readingStrongDecorationColor: null,
          liveTaskCheckboxDecorationColor: null, readingTaskCheckboxDecorationColor: null,
          liveLinkDecorationColor: null, readingLinkDecorationColor: null,
          readingImageDecorationColor: null, liveTablePipeDecorationColor: null,
          readingTableDecorationColor: null, liveWikilinkDecorationColor: null,
          readingWikilinkDecorationColor: null,
          liveMathFontFamily: 'KaTeX_Main, Times New Roman, serif',
          readingMathFontFamily: null,
        },
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          math: { visible: true, display: 'inline', count: 1 },
        },
      }),
    ).toBe(true)
    // 非法：计数负数 / 非整数、paint.math 字段类型错误
    expect(isWebviewToHost({ ...base, liveMathCount: -1 })).toBe(false)
    expect(isWebviewToHost({ ...base, readingMathCount: 1.5 })).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          math: { visible: 'true', display: 'inline', count: 1 },
        },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          math: { visible: true, display: 3, count: 1 },
        },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          math: { visible: true, display: 'inline', count: -2 },
        },
      }),
    ).toBe(false)
    // 缺省合法（旧 webview 无公式字段）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('Mermaid 观测与绘制样本校验（#60）：计数/paint.mermaid 类型必须可信', () => {
    const base = { kind: 'view.state', text: '```mermaid\nA-->B\n```', docLength: 23, lineCount: 3, renderedLines: 3 }
    // 合法：计数非负整数、paint.mermaid 形态正确（含分态计数）
    expect(
      isWebviewToHost({
        ...base,
        liveMermaidCount: 1,
        readingMermaidCount: 1,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          mermaid: { visible: true, display: 'block', rendered: 1, error: 0, count: 1 },
        },
      }),
    ).toBe(true)
    // 非法：计数负数 / 非整数、paint.mermaid 字段类型与分态计数错误
    expect(isWebviewToHost({ ...base, liveMermaidCount: -1 })).toBe(false)
    expect(isWebviewToHost({ ...base, readingMermaidCount: 1.5 })).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          mermaid: { visible: 'true', display: 'block', rendered: 1, error: 0, count: 1 },
        },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          mermaid: { visible: true, display: null, rendered: -1, error: 0, count: 1 },
        },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...base,
        paint: {
          textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
          darkTheme: false, caretColor: null,
          mermaid: { visible: true, display: 'block', rendered: 1, error: 'x', count: 1 },
        },
      }),
    ).toBe(false)
    // 缺省合法（无 mermaid 字段的旧样本）
    expect(isWebviewToHost(base)).toBe(true)
  })

  it('标题绘制样本校验（#55）：计数非负整数、计算值数组元素为字符串', () => {
    const base = { kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 1 }
    const paint = {
      textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none',
      darkTheme: false, caretColor: 'rgb(0, 0, 0)',
      heading: { inviewCount: 2, boxShadowValues: ['none'], borderLeftWidthValues: ['0px'] },
    }
    // 合法：有挂载标题行 / 无挂载标题行（null）/ 字段缺省（旧 webview 兼容）
    expect(isWebviewToHost({ ...base, paint })).toBe(true)
    expect(isWebviewToHost({ ...base, paint: { ...paint, heading: null } })).toBe(true)
    expect(isWebviewToHost({ ...base, paint: { textVisible: true, scrollerDisplay: 'flex', gutterUserSelect: 'none', darkTheme: false, caretColor: null } })).toBe(true)
    // 非法：inviewCount 负数/非整数、计算值数组元素非字符串
    expect(isWebviewToHost({ ...base, paint: { ...paint, heading: { ...paint.heading, inviewCount: -1 } } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...paint, heading: { ...paint.heading, inviewCount: 1.5 } } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...paint, heading: { ...paint.heading, boxShadowValues: ['none', 3] } } })).toBe(false)
    expect(isWebviewToHost({ ...base, paint: { ...paint, heading: { ...paint.heading, borderLeftWidthValues: '0px' } } })).toBe(false)
  })

  it('拒绝 null、非对象与数组', () => {
    expect(isWebviewToHost(null)).toBe(false)
    expect(isWebviewToHost(undefined)).toBe(false)
    expect(isWebviewToHost('ready')).toBe(false)
    expect(isWebviewToHost(42)).toBe(false)
    expect(isWebviewToHost([{ kind: 'ready' }])).toBe(false)
  })

  it('拒绝缺 kind 与未知 kind', () => {
    expect(isWebviewToHost({})).toBe(false)
    expect(isWebviewToHost({ kind: 'unknown' })).toBe(false)
    expect(isWebviewToHost({ kind: 'init', version: 1, text: '' })).toBe(false)
  })

  it('拒绝字段缺失或类型错误的 edit.request', () => {
    const base = {
      kind: 'edit.request',
      sessionId: 's1',
      docUri: 'file:///a.md',
      seq: 1,
      baseVersion: 1,
      changes: [validChange],
    }
    expect(isWebviewToHost({ ...base, sessionId: 1 })).toBe(false)
    expect(isWebviewToHost({ ...base, docUri: null })).toBe(false)
    expect(isWebviewToHost({ ...base, seq: '1' })).toBe(false)
    expect(isWebviewToHost({ ...base, seq: 0 })).toBe(false) // seq 必须为正整数
    expect(isWebviewToHost({ ...base, seq: 1.5 })).toBe(false)
    expect(isWebviewToHost({ ...base, baseVersion: -1 })).toBe(false)
    expect(isWebviewToHost({ ...base, changes: 'x' })).toBe(false)
    expect(isWebviewToHost({ ...base, changes: [{}] })).toBe(false)
  })

  it('拒绝字段非法的 SerChange', () => {
    expect(isWebviewToHost({ kind: 'edit.request', sessionId: 's', docUri: 'u', seq: 1, baseVersion: 1, changes: [{ offset: -1, length: 0, text: '' }] })).toBe(false)
    expect(isWebviewToHost({ kind: 'edit.request', sessionId: 's', docUri: 'u', seq: 1, baseVersion: 1, changes: [{ offset: 1, length: -2, text: '' }] })).toBe(false)
    expect(isWebviewToHost({ kind: 'edit.request', sessionId: 's', docUri: 'u', seq: 1, baseVersion: 1, changes: [{ offset: 1, length: 0, text: 1 }] })).toBe(false)
    expect(isWebviewToHost({ kind: 'edit.request', sessionId: 's', docUri: 'u', seq: 1, baseVersion: 1, changes: [{ offset: 1, length: 0 }] })).toBe(false)
  })

  it('拒绝字段缺失的 view.state', () => {
    expect(isWebviewToHost({ kind: 'view.state', text: 'a' })).toBe(false)
    expect(
      isWebviewToHost({ kind: 'view.state', text: 'a', docLength: 1, lineCount: 1, renderedLines: 'x' }),
    ).toBe(false)
  })
})

describe('isHostToWebview', () => {
  it('表格选中测试钩子只接受行或列的非负索引', () => {
    expect(isHostToWebview({ kind: 'table.test.select', axis: 'row', index: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.select', axis: 'column', index: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.select', axis: 'cell', index: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.select', axis: 'row', index: -1 })).toBe(false)
  })

  it('接受合法 init', () => {
    expect(
      isHostToWebview({ kind: 'init', sessionId: 's1', docUri: 'file:///a.md', version: 2, text: '# 中文' }),
    ).toBe(true)
  })

  it('接受成功与失败的 edit.ack', () => {
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: true, version: 4 })).toBe(true)
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: false, reason: 'conflict', version: 4, text: '全文' })).toBe(true)
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: false, reason: 'error', version: 4 })).toBe(true)
  })

  it('拒绝已废除的 stale reason 与非法 conflict 字段', () => {
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: false, reason: 'stale', version: 4, text: '全文' })).toBe(false)
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: false, reason: 'conflict', version: -1 })).toBe(false)
  })

  it('接受合法 session.suspended，拒绝非法 reason 或缺字段', () => {
    expect(isHostToWebview({ kind: 'session.suspended', version: 4, reason: 'conflict' })).toBe(true)
    expect(isHostToWebview({ kind: 'session.suspended', version: 4, reason: 'host-error' })).toBe(true)
    expect(isHostToWebview({ kind: 'session.suspended', version: 4, reason: 'other' })).toBe(false)
    expect(isHostToWebview({ kind: 'session.suspended', reason: 'conflict' })).toBe(false)
    expect(isHostToWebview({ kind: 'session.suspended', version: '4', reason: 'conflict' })).toBe(false)
  })

  it('拒绝未知 reason 的失败 ack', () => {
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: false, reason: 'other', version: 4 })).toBe(false)
  })

  it('拒绝 ok 布尔值缺失或字段类型错误', () => {
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, version: 4 })).toBe(false)
    expect(isHostToWebview({ kind: 'edit.ack', seq: 1, ok: 'yes', version: 4 })).toBe(false)
    expect(isHostToWebview({ kind: 'init', sessionId: 's', docUri: 'u', version: '2', text: '' })).toBe(false)
  })

  it('接受合法 doc.changed 与 view.state.request', () => {
    expect(
      isHostToWebview({ kind: 'doc.changed', version: 5, changes: [validChange], origin: 'external' }),
    ).toBe(true)
    expect(isHostToWebview({ kind: 'view.state.request' })).toBe(true)
  })

  it('拒绝 changes 非法的 doc.changed 与未知 origin', () => {
    expect(isHostToWebview({ kind: 'doc.changed', version: 5, changes: null, origin: 'external' })).toBe(false)
    expect(isHostToWebview({ kind: 'doc.changed', version: 5, changes: [], origin: 'other' })).toBe(false)
  })

  it('接受合法 doc.resync，拒绝缺失或非法字段', () => {
    expect(isHostToWebview({ kind: 'doc.resync', version: 7, text: '权威全文' })).toBe(true)
    expect(isHostToWebview({ kind: 'doc.resync', version: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'doc.resync', version: -1, text: 'x' })).toBe(false)
    expect(isHostToWebview({ kind: 'doc.resync', version: 1.5, text: 'x' })).toBe(false)
    expect(isHostToWebview({ kind: 'doc.resync', version: 7, text: 42 })).toBe(false)
  })

  it('拒绝 null、非对象与 webview 方向的消息', () => {
    expect(isHostToWebview(null)).toBe(false)
    expect(isHostToWebview({ kind: 'ready' })).toBe(false)
    expect(isHostToWebview({ kind: 'edit.request', sessionId: 's', docUri: 'u', seq: 1, baseVersion: 1, changes: [] })).toBe(false)
  })

  it('接受全部合法 table.command 操作码，拒绝未知操作码与缺字段（#13）', () => {
    for (const op of [
      'insertRowAbove',
      'insertRowBelow',
      'deleteRow',
      'insertColumnLeft',
      'insertColumnRight',
      'deleteColumn',
    ]) {
      expect(isHostToWebview({ kind: 'table.command', op })).toBe(true)
    }
    expect(isHostToWebview({ kind: 'table.command', op: 'mergeCells' })).toBe(false)
    expect(isHostToWebview({ kind: 'table.command' })).toBe(false)
    expect(isHostToWebview({ kind: 'table.command', op: 1 })).toBe(false)
  })

  it('创建空表格是宿主到 webview 的独立命令消息', () => {
    expect(isHostToWebview({ kind: 'table.create' })).toBe(true)
    expect(isWebviewToHost({ kind: 'table.create' })).toBe(false)
  })

  it('接受合法 table.test.key，拒绝未知键名（#13 测试钩子）', () => {
    expect(isHostToWebview({ kind: 'table.test.key', key: 'tab' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.key', key: 'shift-tab' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.key', key: 'enter' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.key', key: 'unknown' })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.key' })).toBe(false)
  })

  it('双链文件候选确认钩子只接受默认 Enter 或转标题的 #', () => {
    const message = { kind: 'wikilink.test.confirmFile', name: '方案.md', deadline: 1000 }
    expect(isHostToWebview(message)).toBe(true)
    expect(isHostToWebview({ ...message, key: 'Enter' })).toBe(true)
    expect(isHostToWebview({ ...message, key: '#' })).toBe(true)
    expect(isHostToWebview({ ...message, key: '^' })).toBe(false)
    expect(isHostToWebview({ ...message, embedInner: '目录/目标.md' })).toBe(true)
    expect(isHostToWebview({ ...message, embedInner: '' })).toBe(false)
    expect(isHostToWebview({ ...message, embedInner: 1 })).toBe(false)
  })

  it('table.test.history 只接受 undo/redo 操作（#148 测试钩子）', () => {
    expect(isHostToWebview({ kind: 'table.test.history', op: 'undo' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.history', op: 'redo' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.history', op: 'other' })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.history' })).toBe(false)
  })

  it('table.test.compose 只接受非负整数起点与文本（#148 测试钩子）', () => {
    expect(isHostToWebview({ kind: 'table.test.compose', from: 3, text: '拼' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.compose', from: 0, text: '' })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.compose', from: -1, text: '拼' })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.compose', from: 1.5, text: '拼' })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.compose', from: 1 })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.compose', text: '拼' })).toBe(false)
  })

  it('table.test.drag 只接受非负整数行索引与有效目标槽位（#43）', () => {
    expect(isHostToWebview({ kind: 'table.test.drag', sourceIndex: 2, targetSlot: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'table.test.drag', sourceIndex: -1, targetSlot: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.drag', sourceIndex: 2.5, targetSlot: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'table.test.drag', sourceIndex: 2, targetSlot: -1 })).toBe(false)
  })
})


describe('perf 探针协议（#5）', () => {
  const validReport = {
    kind: 'perf.report',
    typingRounds: 30,
    scrollRounds: 10,
    docLines: 1000,
    firstInputSettledEpochMs: 1760000000000,
    baseline: { renderedLines: 60, contentDomCount: 500, headingLineCount: 3, inviewHeadingCount: 3 },
    afterTyping: { renderedLines: 60, contentDomCount: 501, headingLineCount: 3, inviewHeadingCount: 3 },
    afterScroll: { renderedLines: 61, contentDomCount: 505, headingLineCount: 3, inviewHeadingCount: 3 },
    inputDelayMs: { samples: [4, 5, 6], avgMs: 5, maxMs: 6 },
    longTasks: { count: 0, maxMs: 0, totalMs: 0 },
    headingStats: { totalUpdates: 31, lastUpdateScannedLines: 1, fullBuildLines: 1000 },
  }

  it('接受合法 perf.probe', () => {
    expect(isHostToWebview({ kind: 'perf.probe', typingRounds: 30, scrollRounds: 10 })).toBe(true)
  })

  it('拒绝缺字段或非正整数的 perf.probe', () => {
    expect(isHostToWebview({ kind: 'perf.probe', typingRounds: 0, scrollRounds: 10 })).toBe(false)
    expect(isHostToWebview({ kind: 'perf.probe', typingRounds: 30 })).toBe(false)
    expect(isHostToWebview({ kind: 'perf.probe' })).toBe(false)
  })

  it('接受合法 perf.report', () => {
    expect(isWebviewToHost(validReport)).toBe(true)
    expect(isWebviewToHost({ ...validReport, firstInputSettledEpochMs: -1 })).toBe(false)
    const { firstInputSettledEpochMs: _timestamp, ...missingTimestamp } = validReport
    expect(isWebviewToHost(missingTimestamp)).toBe(false)
  })

  it('接受 longTasks 为 null 的 perf.report（宿主不支持 longtask 观测）', () => {
    expect(isWebviewToHost({ ...validReport, longTasks: null })).toBe(true)
  })

  it('拒绝缺快照或字段非法的 perf.report', () => {
    const { baseline: _baseline, ...noBaseline } = validReport
    expect(isWebviewToHost(noBaseline)).toBe(false)
    expect(isWebviewToHost({ ...validReport, inputDelayMs: { samples: 'x', avgMs: 1, maxMs: 1 } })).toBe(false)
    expect(isWebviewToHost({ ...validReport, docLines: '1000' })).toBe(false)
  })

  // #15：快照可选携带 webview JS 堆读数（Chromium performance.memory）
  it('perf.report 快照接受 jsHeapBytes（正整数 / null / 缺省），拒绝非法类型', () => {
    const withHeap = {
      ...validReport,
      baseline: { ...validReport.baseline, jsHeapBytes: 12_345_678 },
    }
    expect(isWebviewToHost(withHeap)).toBe(true)
    expect(
      isWebviewToHost({
        ...validReport,
        afterTyping: { ...validReport.afterTyping, jsHeapBytes: null },
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        ...validReport,
        afterScroll: { ...validReport.afterScroll, jsHeapBytes: -5 },
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        ...validReport,
        afterScroll: { ...validReport.afterScroll, jsHeapBytes: '12' },
      }),
    ).toBe(false)
  })

  it('view.state 接受新增装饰诊断可选字段，拒绝类型错误', () => {
    expect(
      isWebviewToHost({
        kind: 'view.state',
        text: '# t',
        docLength: 4,
        lineCount: 1,
        renderedLines: 40,
        contentDomCount: 300,
        headingLineCount: 1,
        headingActiveText: '# t',
        headingHiddenText: '二级',
      }),
    ).toBe(true)
    expect(
      isWebviewToHost({
        kind: 'view.state',
        text: '# t',
        docLength: 4,
        lineCount: 1,
        renderedLines: 40,
        contentDomCount: '300',
      }),
    ).toBe(false)
    expect(
      isWebviewToHost({
        kind: 'view.state',
        text: '# t',
        docLength: 4,
        lineCount: 1,
        renderedLines: 40,
        headingActiveText: 42,
      }),
    ).toBe(false)
  })
})

describe('模式切换协议（#6）', () => {
  const baseViewState = {
    kind: 'view.state' as const,
    text: '# t\n正文',
    docLength: 5,
    lineCount: 2,
    renderedLines: 2,
  }

  it('接受合法 view.mode.set（live/reading/toggle）', () => {
    expect(isHostToWebview({ kind: 'view.mode.set', mode: 'live' })).toBe(true)
    expect(isHostToWebview({ kind: 'view.mode.set', mode: 'reading' })).toBe(true)
    expect(isHostToWebview({ kind: 'view.mode.set', mode: 'toggle' })).toBe(true)
  })

  it('拒绝非法 mode、缺字段与方向颠倒', () => {
    expect(isHostToWebview({ kind: 'view.mode.set', mode: 'preview' })).toBe(false)
    expect(isHostToWebview({ kind: 'view.mode.set', mode: 1 })).toBe(false)
    expect(isHostToWebview({ kind: 'view.mode.set' })).toBe(false)
    // view.mode.set 是宿主方向：不得经 webview → 宿主校验
    expect(isWebviewToHost({ kind: 'view.mode.set', mode: 'toggle' })).toBe(false)
  })

  it('接受合法 view.locate，拒绝负数/非整数/缺字段', () => {
    expect(isHostToWebview({ kind: 'view.locate', offset: 12 })).toBe(true)
    expect(isHostToWebview({ kind: 'view.locate', offset: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'view.locate', offset: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'view.locate', offset: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'view.locate', offset: '12' })).toBe(false)
    expect(isHostToWebview({ kind: 'view.locate' })).toBe(false)
  })

  it('view.locate 可选 head（#318）：非负整数接受，负数/字符串拒绝', () => {
    expect(isHostToWebview({ kind: 'view.locate', offset: 3, head: 5 })).toBe(true)
    expect(isHostToWebview({ kind: 'view.locate', offset: 3, head: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'view.locate', offset: 3, head: '7' })).toBe(false)
    expect(isHostToWebview({ kind: 'view.locate', offset: 3, head: 1.5 })).toBe(false)
  })

  it('view.state 接受模式诊断可选字段，拒绝类型错误', () => {
    expect(
      isWebviewToHost({ ...baseViewState, viewMode: 'reading', selectionOffset: 3, readingBlockCount: 5, readingAnchorStart: 0 }),
    ).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, viewMode: 'preview' })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, viewMode: 1 })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, selectionOffset: -1 })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, selectionOffset: '3' })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, readingBlockCount: 1.5 })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, readingAnchorStart: null })).toBe(false)
  })

  it('view.state 接受 obsidianAliases 探针 record（#132），拒绝非法键值', () => {
    const probe = {
      liveHeadingDecorationColor: null,
      readingHeadingDecorationColor: null,
      readingVarProbe: null,
      liveStrongDecorationColor: null,
      liveInlineCodeDecorationColor: null,
      liveHtmlCommentDecorationColor: null,
      liveCodeLineDecorationColor: null,
      readingStrongDecorationColor: null,
      liveTaskCheckboxDecorationColor: null,
      readingTaskCheckboxDecorationColor: null,
      liveLinkDecorationColor: null,
      readingLinkDecorationColor: null,
      readingImageDecorationColor: null,
      liveTablePipeDecorationColor: null,
      readingTableDecorationColor: null,
      liveWikilinkDecorationColor: null,
      readingWikilinkDecorationColor: null,
      obsidianAliases: { 'inline-strong': 'rgb(110, 111, 112)', 'reading-hr': null },
    }
    expect(isWebviewToHost({ ...baseViewState, cssProbe: probe })).toBe(true)
    expect(
      isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, obsidianAliases: { x: 7 } } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, obsidianAliases: { '': 'rgb(1, 2, 3)' } } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, obsidianAliases: ['live-link'] } }),
    ).toBe(false)
  })

  it('view.state 接受合法 cssProbe（字段可为 null），拒绝结构错误', () => {
    const probe = {
      liveHeadingDecorationColor: 'rgb(1, 2, 3)',
      readingHeadingDecorationColor: null,
      readingVarProbe: 'contract-ok',
      liveStrongDecorationColor: null,
      liveInlineCodeDecorationColor: 'rgb(7, 8, 9)',
      liveHtmlCommentDecorationColor: null,
      liveCodeLineDecorationColor: null,
      readingStrongDecorationColor: 'rgb(10, 11, 12)',
      liveTaskCheckboxDecorationColor: null,
      readingTaskCheckboxDecorationColor: 'rgb(19, 20, 21)',
      // #10 链接/图片探针字段
      liveLinkDecorationColor: 'rgb(19, 20, 21)',
      readingLinkDecorationColor: null,
      readingImageDecorationColor: 'rgb(25, 26, 27)',
      // #12 表格探针字段
      liveTablePipeDecorationColor: 'rgb(19, 20, 21)',
      readingTableDecorationColor: null,
      // #11 双链探针字段
      liveWikilinkDecorationColor: 'rgb(28, 29, 30)',
      readingWikilinkDecorationColor: null,
    }
    expect(isWebviewToHost({ ...baseViewState, cssProbe: probe })).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, readingVarProbe: 42 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, liveStrongDecorationColor: 7 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, liveLinkDecorationColor: 3 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, readingImageDecorationColor: [] } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, liveTablePipeDecorationColor: 9 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, liveWikilinkDecorationColor: 9 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: { liveHeadingDecorationColor: 'x' } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: null })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, cssProbe: 'x' })).toBe(false)
  })

  it('view.state 接受 #8 语法统计探针（liveSyntax/readingSyntax），拒绝结构错误', () => {
    const live = {
      headingLines: 2,
      headerSpans: 2,
      strongSpans: 1,
      emphasisSpans: 1,
      inlineCodeSpans: 1,
      quoteLines: 2,
      codeLines: 3,
      listLines: 3,
      hrLines: 1,
      frontmatterLines: 0,
      taskGlyphs: 2,
      taskChecked: 1,
      tableLines: 4,
      tableCells: 6,
    }
    const reading = {
      headings: 2,
      strongCount: 1,
      emphasisCount: 1,
      inlineCodeCount: 1,
      blockquoteBlocks: 1,
      codeBlocks: 1,
      hrCount: 1,
      listItems: 3,
      taskCheckboxes: 2,
      taskChecked: 1,
      tables: 1,
    }
    expect(isWebviewToHost({ ...baseViewState, liveSyntax: live, readingSyntax: reading })).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, liveSyntax: { ...live, strongSpans: -1 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, liveSyntax: { ...live, taskGlyphs: '2' } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, liveSyntax: { ...live, tableCells: -1 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, readingSyntax: { ...reading, tables: '1' } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, readingSyntax: { ...reading, headings: 1.5 } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, liveSyntax: null })).toBe(false)
  })
})

describe('阅读视图按需挂载协议（#7）', () => {
  const baseViewState = {
    kind: 'view.state' as const,
    text: '# t\n正文',
    docLength: 5,
    lineCount: 2,
    renderedLines: 2,
  }
  const emptySnapshot = { mountedBlocks: 0, contentDomCount: 0, scrollTopPx: 0, scrollHeightPx: 0 }
  const validSnapshot = { mountedBlocks: 28, contentDomCount: 30, scrollTopPx: 1200.5, scrollHeightPx: 3700.25 }

  it('接受合法 reading.perf，拒绝非正整数轮数', () => {
    expect(isHostToWebview({ kind: 'reading.perf', scrollRounds: 10 })).toBe(true)
    expect(isHostToWebview({ kind: 'reading.perf', scrollRounds: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'reading.perf', scrollRounds: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'reading.perf' })).toBe(false)
  })

  it('接受合法 reading.test.image，拒绝负数/缺字段', () => {
    expect(
      isHostToWebview({ kind: 'reading.test.image', srcStart: 12, initialHeightPx: 20, finalHeightPx: 240, delayMs: 300 }),
    ).toBe(true)
    expect(
      isHostToWebview({ kind: 'reading.test.image', srcStart: -1, initialHeightPx: 20, finalHeightPx: 240, delayMs: 300 }),
    ).toBe(false)
    expect(isHostToWebview({ kind: 'reading.test.image', srcStart: 12 })).toBe(false)
  })

  it('接受合法 reading.perf.report（px 允许小数），拒绝结构错误', () => {
    const report = {
      kind: 'reading.perf.report' as const,
      scrollRounds: 10,
      totalBlocks: 1000,
      baseline: validSnapshot,
      afterScroll: validSnapshot,
      parseCount: 1,
      maxMountedBlocks: 46,
      ok: true,
    }
    expect(isWebviewToHost(report)).toBe(true)
    // 滚动位置为亚像素小数是常态：不得因此丢弃整条回报
    expect(isWebviewToHost({ ...report, afterScroll: { ...validSnapshot, scrollTopPx: 1234.75 } })).toBe(true)
    expect(isWebviewToHost({ ...report, parseCount: -1 })).toBe(false)
    expect(isWebviewToHost({ ...report, ok: 'yes' })).toBe(false)
    expect(isWebviewToHost({ ...report, baseline: emptySnapshot, afterScroll: { ...emptySnapshot, mountedBlocks: 1.5 } })).toBe(false)
    // 失败态报告（非 reading 模式）合法
    expect(
      isWebviewToHost({
        kind: 'reading.perf.report',
        scrollRounds: 10,
        totalBlocks: 0,
        baseline: emptySnapshot,
        afterScroll: emptySnapshot,
        parseCount: 0,
        maxMountedBlocks: 0,
        ok: false,
      }),
    ).toBe(true)
  })

  it('view.state 接受 #7 挂载观测可选字段，拒绝类型错误', () => {
    expect(
      isWebviewToHost({
        ...baseViewState,
        viewMode: 'reading',
        readingTotalBlocks: 1000,
        readingMountedBlocks: 46,
        readingContentDomCount: 48,
        readingParseCount: 1,
        readingVirtualized: true,
        readingAnchorTopPx: 1200.5,
        readingScrollTopPx: 1188.25,
        readingScrollHeightPx: 36000,
      }),
    ).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, readingTotalBlocks: 1.5 })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, readingVirtualized: 'yes' })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, readingParseCount: -1 })).toBe(false)
    // px 观测允许小数（亚像素滚动）
    expect(isWebviewToHost({ ...baseViewState, readingScrollTopPx: 12.5 })).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, readingScrollTopPx: -0.1 })).toBe(false)
  })

  it('方向校验：reading.perf 系宿主方向、report 系 webview 方向，互不接受', () => {
    expect(isWebviewToHost({ kind: 'reading.perf', scrollRounds: 10 })).toBe(false)
    expect(isHostToWebview({ kind: 'reading.perf.report', scrollRounds: 10, totalBlocks: 0, baseline: emptySnapshot, afterScroll: emptySnapshot, parseCount: 0, maxMountedBlocks: 0, ok: true })).toBe(false)
  })
})

describe('任务勾选协议（#9）', () => {
  const baseViewState = {
    kind: 'view.state' as const,
    text: '- [ ] 任务',
    docLength: 7,
    lineCount: 1,
    renderedLines: 1,
  }

  it('接受合法 task.test.click（宿主 → webview 测试钩子）', () => {
    expect(isHostToWebview({ kind: 'task.test.click', view: 'live', index: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'task.test.click', view: 'reading', index: 3 })).toBe(true)
  })

  it('拒绝非法 view / 负数或非整数 index 与 webview 方向伪造', () => {
    expect(isHostToWebview({ kind: 'task.test.click', view: 'preview', index: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'task.test.click', view: 'live', index: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'task.test.click', view: 'live', index: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'task.test.click', view: 'live' })).toBe(false)
    expect(isWebviewToHost({ kind: 'task.test.click', view: 'live', index: 0 })).toBe(false)
  })

  it('cssProbe 接受任务勾选新探针字段（可为 null），拒绝类型错误', () => {
    const probe = {
      liveHeadingDecorationColor: null,
      readingHeadingDecorationColor: null,
      readingVarProbe: null,
      liveStrongDecorationColor: null,
      liveInlineCodeDecorationColor: null,
      liveHtmlCommentDecorationColor: null,
      liveCodeLineDecorationColor: null,
      readingStrongDecorationColor: null,
      liveTaskCheckboxDecorationColor: 'rgb(19, 20, 21)',
      readingTaskCheckboxDecorationColor: null,
      liveLinkDecorationColor: null,
      readingLinkDecorationColor: null,
      readingImageDecorationColor: null,
      liveTablePipeDecorationColor: null,
      readingTableDecorationColor: null,
      liveWikilinkDecorationColor: null,
      readingWikilinkDecorationColor: null,
    }
    expect(isWebviewToHost({ ...baseViewState, cssProbe: probe })).toBe(true)
    expect(
      isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, liveTaskCheckboxDecorationColor: 19 } }),
    ).toBe(false)
    expect(
      isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, readingTaskCheckboxDecorationColor: 'x' } }),
    ).toBe(true) // 字符串颜色值本身合法
    expect(
      isWebviewToHost({ ...baseViewState, cssProbe: { ...probe, readingTaskCheckboxDecorationColor: undefined } }),
    ).toBe(false) // 缺字段（undefined 违反 isNullOrString）
  })
})

describe('设置消息协议（#33）', () => {
  const baseViewState = {
    kind: 'view.state' as const,
    text: '# t',
    docLength: 4,
    lineCount: 1,
    renderedLines: 1,
  }

  it('接受合法 settings.open 与 settings.get，拒绝携带多余非法形态', () => {
    expect(isWebviewToHost({ kind: 'settings.open' })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.get' })).toBe(true)
    expect(isWebviewToHost({ kind: 'markdownExport.currentDocument' })).toBe(true)
    // 方向校验：宿主方向不接受
    expect(isHostToWebview({ kind: 'settings.open' })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.get' })).toBe(false)
    expect(isHostToWebview({ kind: 'markdownExport.currentDocument' })).toBe(false)
  })

  it('设置页按需取字体族及别名：拒绝错向消息与空名，null 只表示由客户端查询', () => {
    const request = { kind: 'settings.fonts.get' }
    const response = { kind: 'settings.fonts', families: [['Microsoft YaHei', '微软雅黑'], ['Arial']] }
    expect(isWebviewToHost(request)).toBe(true)
    expect(isHostToWebview(request)).toBe(false)
    expect(isWebviewToHost(response)).toBe(false)
    expect(isHostToWebview(response)).toBe(true)
    expect(isHostToWebview({ ...response, families: null })).toBe(true)
    expect(isHostToWebview({ ...response, families: [] })).toBe(true)
    for (const families of ['bad', [[]], [['']], [['Arial', 1]]]) {
      expect(isHostToWebview({ ...response, families })).toBe(false)
    }
  })

  it('接受合法 settings.set（标量键值对，含空对象），拒绝非对象 values 与非标量值', () => {
    expect(isWebviewToHost({ kind: 'settings.set', values: {} })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.set', values: { 'editor.lineNumbers': true } })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.set', values: { 'a.b': 3, 'c.d': 'x' } })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.set' })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.set', values: null })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.set', values: 'x' })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.set', values: { nested: { a: 1 } } })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.set', values: { arr: [true] } })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.set', values: { nul: null } })).toBe(false)
    // 方向校验
    expect(isHostToWebview({ kind: 'settings.set', values: {} })).toBe(false)
  })

  it('接受合法 settings.snapshot 与 settings.changed，拒绝非法 values', () => {
    expect(isHostToWebview({ kind: 'settings.snapshot', values: {} })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': false } })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.changed', values: { 'a.b': true, 'c.d': 2 } })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.snapshot' })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.changed', values: [] })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.changed', values: { bad: undefined } })).toBe(false)
    // 方向校验：webview 方向不接受
    expect(isWebviewToHost({ kind: 'settings.snapshot', values: {} })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.changed', values: {} })).toBe(false)
  })

  it('view.state 接受 settings 可选快照字段，拒绝类型错误', () => {
    expect(isWebviewToHost({ ...baseViewState, settings: { 'editor.lineNumbers': true } })).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, settings: {} })).toBe(true)
    expect(isWebviewToHost({ ...baseViewState, settings: { bad: { x: 1 } } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, settings: { bad: null } })).toBe(false)
    expect(isWebviewToHost({ ...baseViewState, settings: 'x' })).toBe(false)
  })

  it('settings.focusSection（#231）：section 必填，entry 可选字符串（缺省向后兼容），非法形态拒绝', () => {
    // 缺 entry：#132 起的既有形态（向后兼容）
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance' })).toBe(true)
    // 带 entry：#231 起定位外观页内页签（overview / 契约条目 id 等）
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance', entry: 'overview' })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance', entry: 'outline-search-hit' })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.focusSection' })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.focusSection', entry: 'overview' })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance', entry: 3 })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance', entry: null })).toBe(false)
    // 方向校验：webview 方向不接受
    expect(isWebviewToHost({ kind: 'settings.focusSection', section: 'appearance', entry: 'overview' })).toBe(false)
  })

  it('settings.focusSection scroll（会话内恢复）：可选非负整数，缺省向后兼容，浮点/负数拒绝', () => {
    // 恢复形态：section + scroll（与 entry 不同时使用）
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'editor', scroll: 0 })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'editor', scroll: 120 })).toBe(true)
    // 缺 scroll：既有定位形态不变（向后兼容）
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance' })).toBe(true)
    // 守卫只收非负整数：浮点 scrollTop 须在 webview 侧取整后再上送/补发
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'editor', scroll: 33.6 })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'editor', scroll: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'editor', scroll: '120' })).toBe(false)
  })

  it('settings.uiState（会话内恢复上报）：section 字符串 + 非负整数 scrollTop，非法形态拒绝', () => {
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'editor', scrollTop: 0 })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'general', scrollTop: 133 })).toBe(true)
    // 宿主侧忽略空 section 的契约由发送方执行，守卫层面空串放行（形态合法）
    expect(isWebviewToHost({ kind: 'settings.uiState', section: '', scrollTop: 0 })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'editor' })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'editor', scrollTop: -1 })).toBe(false)
    // 浮点 scrollTop 必拒：webview 侧 Math.round 取整是该契约的发送方义务
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'editor', scrollTop: 33.6 })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'editor', scrollTop: '120' })).toBe(false)
    expect(isWebviewToHost({ kind: 'settings.uiState', scrollTop: 120 })).toBe(false)
    // 方向校验：宿主方向不接受
    expect(isHostToWebview({ kind: 'settings.uiState', section: 'editor', scrollTop: 0 })).toBe(false)
  })

  it('settings.uiState state（会话内恢复输入态载荷）：可选透传，缺失兼容旧端，不可序列化形态拒绝', () => {
    // 带 state：分页内输入态透传（宿主不解释内容，捕获方自查内部形态），
    // 协议层只拦 postMessage 不可序列化的值（函数等）
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 0, state: { query: '粗体', filter: 'userAssigned' } })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'appearance', scrollTop: 88, state: { tab: 'overview' } })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 0, state: [] })).toBe(true)
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 0, state: null })).toBe(true)
    // 缺 state：旧端（无输入态载荷的上报）兼容，整条仍合法
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'editor', scrollTop: 30 })).toBe(true)
    // 拒绝：函数值不可 postMessage 序列化
    expect(isWebviewToHost({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 0, state: () => {} })).toBe(false)
    // 方向校验：宿主方向不接受
    expect(isHostToWebview({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 0, state: {} })).toBe(false)
  })

  it('settings.focusSection state（会话内恢复输入态回放）：可选透传，缺失兼容旧端，不可序列化形态拒绝', () => {
    // 恢复形态：section + scroll + state（重载后按记忆回放分页内输入态）
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'keybindings', scroll: 88, state: { query: '粗体', searchMode: 'text', filter: 'userAssigned' } })).toBe(true)
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'appearance', scroll: 0, state: { tab: 'detail' } })).toBe(true)
    // 缺 state：既有恢复形态（分页 + 滚动）不变，向后兼容
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'editor', scroll: 120 })).toBe(true)
    // 拒绝：函数值不可序列化
    expect(isHostToWebview({ kind: 'settings.focusSection', section: 'keybindings', scroll: 0, state: () => {} })).toBe(false)
    // 方向校验：webview 方向不接受
    expect(isWebviewToHost({ kind: 'settings.focusSection', section: 'keybindings', scroll: 0, state: {} })).toBe(false)
  })
})

describe('图表导出协议校验（#111）', () => {
  const base = {
    kind: 'diagram.export',
    sessionId: 's1',
    docUri: 'file:///d/a.md',
    reqId: 3,
    format: 'svg',
    fileName: 'mermaid-diagram.svg',
    content: '<svg/>',
  }
  it('合法载荷通过 isWebviewToHost', () => {
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, format: 'png', content: 'aGk=' })).toBe(true)
  })
  it('非法格式/缺字段拒绝', () => {
    expect(isWebviewToHost({ ...base, format: 'exe' })).toBe(false)
    expect(isWebviewToHost({ ...base, reqId: 0 })).toBe(false)
    expect(isWebviewToHost({ ...base, content: 1 })).toBe(false)
  })
  it('diagram.export.result 双向校验：ok 必填、reason 枚举', () => {
    expect(isHostToWebview({ kind: 'diagram.export.result', reqId: 3, ok: true })).toBe(true)
    expect(isHostToWebview({ kind: 'diagram.export.result', reqId: 3, ok: false, reason: 'cancelled' })).toBe(true)
    expect(isHostToWebview({ kind: 'diagram.export.result', reqId: 3, ok: false, reason: 'nope' })).toBe(false)
    expect(isHostToWebview({ kind: 'diagram.export.result', reqId: 3 })).toBe(false)
  })

  it('graphic.test.popup：action 可选且只认导出枚举', () => {
    const base = { kind: 'graphic.test.popup', view: 'live', index: 0 } as const
    expect(isHostToWebview({ ...base })).toBe(true)
    expect(isHostToWebview({ ...base, action: 'export-svg' })).toBe(true)
    expect(isHostToWebview({ ...base, action: 'export-png' })).toBe(true)
    expect(isHostToWebview({ ...base, action: 'export-tiff' })).toBe(false)
    expect(isHostToWebview({ kind: 'graphic.test.popup', view: 'both', index: 0 })).toBe(false)
  })
})

describe('样式参考导出消息协议（#145）', () => {
  it('接受合法 styleRef.export（无载荷开关类），不误入宿主→webview 方向', () => {
    expect(isWebviewToHost({ kind: 'styleRef.export' })).toBe(true)
    expect(isWebviewToHost({ kind: 'styleRef.export', extra: 1 })).toBe(true) // 多余字段不整体拒绝（与既有开关类消息同口径）
    expect(isWebviewToHost({ kind: 'styleRef.exports' })).toBe(false)
    expect(isHostToWebview({ kind: 'styleRef.export' })).toBe(false)
  })

  it('接受合法 styleRef.get 与 styleRef.data（按需数据通道）并拒绝非法形态', () => {
    expect(isWebviewToHost({ kind: 'styleRef.get' })).toBe(true)
    expect(isWebviewToHost({ kind: 'styleRef.get', includeEn: true })).toBe(true)
    expect(isWebviewToHost({ kind: 'styleRef.get', includeEn: 'yes' })).toBe(false)
    expect(isHostToWebview({ kind: 'styleRef.data', data: null })).toBe(true)
    expect(isHostToWebview({
      kind: 'styleRef.data',
      data: { version: '1.15.0', variableAliases: [], categories: [], entries: [], enOverrides: {}, hasEnOverrides: false },
    })).toBe(true)
    expect(isHostToWebview({ kind: 'styleRef.data', data: { version: 1 } })).toBe(false)
  })
})
describe('CSS 片段消息协议（#128）', () => {
  it('接受合法 snippets.get / chooseDirectory / refresh / openDirectory（无载荷开关类）', () => {
    for (const kind of ['snippets.get', 'snippets.chooseDirectory', 'snippets.refresh', 'snippets.openDirectory']) {
      expect(isWebviewToHost({ kind }), kind).toBe(true)
      expect(isWebviewToHost({ kind, extra: 1 }), kind).toBe(true) // 多余字段不整体拒绝（与既有开关类消息同口径）
    }
  })

  it('接受合法 snippets.setDirectory（绝对路径字符串或 null），拒绝空串/数字/缺字段', () => {
    expect(isWebviewToHost({ kind: 'snippets.setDirectory', directory: 'D:\样式 片段' })).toBe(true)
    expect(isWebviewToHost({ kind: 'snippets.setDirectory', directory: null })).toBe(true)
    expect(isWebviewToHost({ kind: 'snippets.setDirectory', directory: '' })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.setDirectory', directory: 7 })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.setDirectory' })).toBe(false)
  })

  it('接受合法 snippets.setEnabled，拒绝空名/非布尔/缺字段', () => {
    expect(isWebviewToHost({ kind: 'snippets.setEnabled', name: 'a.css', enabled: true })).toBe(true)
    expect(isWebviewToHost({ kind: 'snippets.setEnabled', name: '', enabled: false })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.setEnabled', name: 'a.css', enabled: 'on' })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.setEnabled', name: 'a.css' })).toBe(false)
  })

  it('接受合法 snippets.setPaused（#131 设置页暂停/恢复入口），拒绝非布尔/缺字段', () => {
    expect(isWebviewToHost({ kind: 'snippets.setPaused', paused: true })).toBe(true)
    expect(isWebviewToHost({ kind: 'snippets.setPaused', paused: false })).toBe(true)
    expect(isWebviewToHost({ kind: 'snippets.setPaused', paused: 'yes' })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.setPaused', paused: 1 })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.setPaused' })).toBe(false)
    expect(isHostToWebview({ kind: 'snippets.setPaused', paused: true })).toBe(false) // 方向：webview 发起
  })

  it('接受合法 snippets.loadResult，拒绝负版本/缺 ok/方向颠倒（宿主侧不接受）', () => {
    expect(isWebviewToHost({ kind: 'snippets.loadResult', name: 'a.css', version: 3, ok: false })).toBe(true)
    expect(isWebviewToHost({ kind: 'snippets.loadResult', name: 'a.css', version: -1, ok: true })).toBe(false)
    expect(isWebviewToHost({ kind: 'snippets.loadResult', name: 'a.css', version: 3 })).toBe(false)
    expect(isHostToWebview({ kind: 'snippets.loadResult', name: 'a.css', version: 3, ok: true })).toBe(false)
  })

  it('接受合法 snippets.snapshot（有序 name+uri 清单），拒绝非数组/条目缺字段/负版本', () => {
    const base = {
      kind: 'snippets.snapshot',
      version: 2,
      snippets: [
        { name: 'a.css', uri: 'https://webview/res/a.css?v=2' },
        { name: 'b.css', uri: 'https://webview/res/b%20c.css?v=2' },
      ],
    }
    expect(isHostToWebview(base)).toBe(true)
    expect(isHostToWebview({ ...base, snippets: [] })).toBe(true)
    expect(isHostToWebview({ ...base, snippets: [{ name: 'a.css' }] })).toBe(false)
    expect(isHostToWebview({ ...base, snippets: [{ name: 1, uri: 'x' }] })).toBe(false)
    expect(isHostToWebview({ ...base, snippets: 'a.css' })).toBe(false)
    expect(isHostToWebview({ ...base, version: -1 })).toBe(false)
    expect(isWebviewToHost(base)).toBe(false) // 方向：snapshot 系宿主方向
  })

  it('#129 接受条目级缓存击穿版本 v（非负整数或缺省），拒绝负数/小数/字符串', () => {
    const base = {
      kind: 'snippets.snapshot',
      version: 2,
      snippets: [{ name: 'a.css', uri: 'https://webview/res/a.css?v=3', v: 3 }],
    }
    expect(isHostToWebview(base)).toBe(true)
    expect(isHostToWebview({
      kind: 'snippets.snapshot',
      version: 2,
      snippets: [{ name: 'a.css', uri: 'https://webview/res/a.css?v=2' }],
    })).toBe(true) // v 缺省合法（仅列表级语义）
    expect(isHostToWebview({ ...base, snippets: [{ name: 'a.css', uri: 'x', v: -1 }] })).toBe(false)
    expect(isHostToWebview({ ...base, snippets: [{ name: 'a.css', uri: 'x', v: 1.5 }] })).toBe(false)
    expect(isHostToWebview({ ...base, snippets: [{ name: 'a.css', uri: 'x', v: '3' }] })).toBe(false)
  })

  it('接受合法 snippets.state（设置页形态），拒绝非法 directory/readError/entries', () => {
    const base = {
      kind: 'snippets.state',
      directory: 'D:/snips',
      readError: false,
      paused: false,
      version: 1,
      entries: [
        { name: 'a.css', enabled: false },
        { name: 'b.css', enabled: true },
      ],
    }
    expect(isHostToWebview(base)).toBe(true)
    expect(isHostToWebview({ ...base, directory: null })).toBe(true)
    expect(isHostToWebview({ ...base, directory: '' })).toBe(false)
    expect(isHostToWebview({ ...base, readError: 'yes' })).toBe(false)
    expect(isHostToWebview({ ...base, entries: [{ name: 'a.css' }] })).toBe(false)
    expect(isHostToWebview({ ...base, entries: [{ name: 'a.css', enabled: 1 }] })).toBe(false)
    expect(isHostToWebview({ ...base, version: 1.5 })).toBe(false)
    expect(isWebviewToHost(base)).toBe(false) // 方向：state 系宿主方向
  })

  it('接受合法 snippets.state.paused（#131 暂停回显），拒绝缺字段/非布尔', () => {
    const base = {
      kind: 'snippets.state',
      directory: null,
      readError: false,
      paused: false,
      version: 0,
      entries: [],
    }
    expect(isHostToWebview(base)).toBe(true)
    expect(isHostToWebview({ ...base, paused: true })).toBe(true)
    expect(isHostToWebview({ ...base, paused: undefined })).toBe(false) // 字段必填（宿主两处推送同形）
    expect(isHostToWebview({ ...base, paused: 'yes' })).toBe(false)
  })

  it('#129 接受合法 rejections（name → reason/path），拒绝非法 reason/缺 path/非对象', () => {
    const base = {
      kind: 'snippets.state',
      directory: 'D:/snips',
      readError: false,
      paused: false,
      version: 1,
      entries: [{ name: 'bad.css', enabled: true }],
      rejections: { 'bad.css': { reason: 'path-escape', path: 'D:/outside.css' } },
    }
    expect(isHostToWebview(base)).toBe(true)
    expect(isHostToWebview({ ...base, rejections: { 'bad.css': { reason: 'symlink-escape', path: 'E:/x.css' } } })).toBe(true)
    expect(isHostToWebview({ ...base, rejections: {} })).toBe(true)
    expect(isHostToWebview({ ...base, rejections: undefined })).toBe(true) // 缺省合法
    expect(isHostToWebview({ ...base, rejections: { 'bad.css': { reason: 'other', path: 'x' } } })).toBe(false)
    expect(isHostToWebview({ ...base, rejections: { 'bad.css': { reason: 'path-escape' } } })).toBe(false)
    expect(isHostToWebview({ ...base, rejections: [1, 2] })).toBe(false)
  })
})

describe('图片粘贴消息协议（#161）', () => {
  const base = {
    kind: 'image.paste',
    sessionId: 'panel-1',
    docUri: 'file:///d/a.md',
    reqId: 2,
    mime: 'image/png',
    dataBase64: 'aGk=',
  }
  it('合法载荷通过 isWebviewToHost（fileNameHint 可选）', () => {
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, fileNameHint: 'shot.png' })).toBe(true)
  })
  it('mime 必须 image/*、base64 严格形态、reqId 正整数；非法整体丢弃', () => {
    expect(isWebviewToHost({ ...base, mime: 'text/plain' })).toBe(false)
    expect(isWebviewToHost({ ...base, mime: 'image' })).toBe(false)
    expect(isWebviewToHost({ ...base, dataBase64: 'not base64!' })).toBe(false)
    expect(isWebviewToHost({ ...base, dataBase64: '' })).toBe(false)
    expect(isWebviewToHost({ ...base, reqId: 0 })).toBe(false)
    expect(isWebviewToHost({ ...base, sessionId: 1 })).toBe(false)
    expect(isWebviewToHost({ ...base, fileNameHint: 42 })).toBe(false)
    expect(isWebviewToHost({ ...base, fileNameHint: 'x'.repeat(300) })).toBe(false)
  })
  it('dataBase64 超上限拒绝（约 12MB 二进制）', () => {
    const tooBig = 'A'.repeat(16_000_001)
    expect(isWebviewToHost({ ...base, dataBase64: tooBig })).toBe(false)
    const atLimit = 'A'.repeat(16_000_000)
    expect(isWebviewToHost({ ...base, dataBase64: atLimit })).toBe(true)
  })
  it('image.paste.result 双向校验：ok 携 markdown、失败 reason 枚举', () => {
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: true, markdown: '![a](a.png)' })).toBe(true)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: false, reason: 'invalid-location' })).toBe(true)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: false, reason: 'write-failed' })).toBe(true)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: false, reason: 'invalid' })).toBe(true)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: false, reason: 'nope' })).toBe(false)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: false })).toBe(false)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: true, markdown: 1 })).toBe(false)
    expect(isHostToWebview({ kind: 'image.paste.result', reqId: 2, ok: true })).toBe(false)
    // 方向校验
    expect(isWebviewToHost({ kind: 'image.paste.result', reqId: 2, ok: true, markdown: 'x' })).toBe(false)
    expect(isHostToWebview({ ...base })).toBe(false)
  })

  it('image.test.pending 校验：正整数 reqId（集成测试补登记在途表）', () => {
    expect(isHostToWebview({ kind: 'image.test.pending', reqId: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'image.test.pending', reqId: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'image.test.pending', reqId: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'image.test.pending', reqId: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'image.test.pending', reqId: '1' })).toBe(false)
    expect(isHostToWebview({ kind: 'image.test.pending' })).toBe(false)
    // 方向校验
    expect(isWebviewToHost({ kind: 'image.test.pending', reqId: 1 })).toBe(false)
  })
})

describe('手动刷新消息协议（#208）', () => {
  it('接受合法 refresh.request（会话守卫字段 + 正整数 reqId），拒绝缺字段/非法 reqId/宿主方向', () => {
    expect(
      isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md', reqId: 1 }),
    ).toBe(true)
    // reqId 与 image.request 同惯例：正整数（会话面板内自增）
    expect(
      isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md', reqId: 0 }),
    ).toBe(false)
    expect(
      isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md', reqId: -1 }),
    ).toBe(false)
    expect(
      isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md', reqId: 1.5 }),
    ).toBe(false)
    expect(
      isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md', reqId: '1' }),
    ).toBe(false)
    // 缺字段整体丢弃
    expect(
      isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md' }),
    ).toBe(false)
    expect(isWebviewToHost({ kind: 'refresh.request', sessionId: 'panel-1', reqId: 1 })).toBe(false)
    // 方向校验：请求只从 webview 发出
    expect(
      isHostToWebview({ kind: 'refresh.request', sessionId: 'panel-1', docUri: 'file:///a.md', reqId: 1 }),
    ).toBe(false)
  })

  it('接受合法 refresh.invalidated（正整数 reqId/generation），拒绝非法形态/webview 方向伪造', () => {
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3, generation: 1 })).toBe(true)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3, generation: 2 })).toBe(true)
    // generation 为宿主自增后的资源代次：恒 ≥ 1（0 是未刷新初值，不回发）
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3, generation: 0 })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3, generation: -1 })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3, generation: 1.5 })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3, generation: '1' })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 0, generation: 1 })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: '3', generation: 1 })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', reqId: 3 })).toBe(false)
    expect(isHostToWebview({ kind: 'refresh.invalidated', generation: 1 })).toBe(false)
    // 方向校验：失效通知只从宿主发出
    expect(isWebviewToHost({ kind: 'refresh.invalidated', reqId: 3, generation: 1 })).toBe(false)
  })
})

describe('默认编辑器守护消息协议（#323 设置页委托组）', () => {
  it('接受合法 defaultEditor.get / defaultEditor.fix（无载荷开关类）', () => {
    for (const kind of ['defaultEditor.get', 'defaultEditor.fix']) {
      expect(isWebviewToHost({ kind }), kind).toBe(true)
      // 多余字段不整体拒绝（与既有开关类消息同口径）
      expect(isWebviewToHost({ kind, extra: 1 }), kind).toBe(true)
      // 方向校验：宿主不发起
      expect(isHostToWebview({ kind }), kind).toBe(false)
    }
  })

  it('接受合法 defaultEditor.state 四形态，拒绝未知形态/类型不符/缺字段/方向伪造', () => {
    // 四形态合法样例（other 带 label，builtin 不带可读名——展示文本由设置页组句）
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'vsidian', viewType: null, label: null })).toBe(true)
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'none', viewType: null, label: null })).toBe(true)
    expect(isHostToWebview({
      kind: 'defaultEditor.state', status: 'builtin', viewType: 'default', label: null,
    })).toBe(true)
    expect(isHostToWebview({
      kind: 'defaultEditor.state', status: 'other', viewType: 'cweijan.vscode-office.editor', label: 'Office Viewer',
    })).toBe(true)
    // 未知形态 / 类型不符 / 缺字段
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'unknown', viewType: null, label: null })).toBe(false)
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 7, viewType: null, label: null })).toBe(false)
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'other', viewType: 7, label: 'x' })).toBe(false)
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'other', viewType: 'x', label: 7 })).toBe(false)
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'other', viewType: 'x' })).toBe(false)
    expect(isHostToWebview({ kind: 'defaultEditor.state', status: 'vsidian' })).toBe(false)
    // 方向校验：webview 不发起
    expect(isWebviewToHost({ kind: 'defaultEditor.state', status: 'none', viewType: null, label: null })).toBe(false)
  })
})

describe('isWebviewToHost / isHostToWebview：wikilink 查询分页字段（#377 T02）', () => {
  it('wikilink.query 可选 offset：非负整数放行、负数与非数拒绝、缺省兼容', () => {
    const base = { kind: 'wikilink.query', sessionId: 's1', docUri: 'file:///d/a.md', reqId: 1, generation: 1, query: '方' }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, offset: 50 })).toBe(true)
    expect(isWebviewToHost({ ...base, offset: 0 })).toBe(true)
    expect(isWebviewToHost({ ...base, offset: -1 })).toBe(false)
    expect(isWebviewToHost({ ...base, offset: '50' })).toBe(false)
  })
  it('wikilink.query.result 可选 catalogGen：非负整数放行、负数与非数拒绝、缺省兼容', () => {
    const base = { kind: 'wikilink.query.result', sessionId: 's1', docUri: 'file:///d/a.md', reqId: 1, generation: 1, status: 'ready', items: [], total: 0 }
    expect(isHostToWebview(base)).toBe(true)
    expect(isHostToWebview({ ...base, catalogGen: 7 })).toBe(true)
    expect(isHostToWebview({ ...base, catalogGen: 0 })).toBe(true)
    expect(isHostToWebview({ ...base, catalogGen: -1 })).toBe(false)
    expect(isHostToWebview({ ...base, catalogGen: '7' })).toBe(false)
  })
})

describe('isWebviewToHost / isHostToWebview：wikilink 标题查询（#379 T04）', () => {
  it('wikilink.heading.query：身份/代次/前缀/目标齐备放行，缺字段或未知原因拒绝', () => {
    const base = { kind: 'wikilink.heading.query', sessionId: 's1', docUri: 'file:///d/a.md', reqId: 1, generation: 1, query: '预', target: '../资料/方案.md' }
    expect(isWebviewToHost(base)).toBe(true)
    expect(isWebviewToHost({ ...base, query: '', target: '' })).toBe(true)
    expect(isWebviewToHost({ ...base, reqId: -1 })).toBe(false)
    expect(isWebviewToHost({ ...base, generation: 'x' })).toBe(false)
    expect(isWebviewToHost({ ...base, target: undefined })).toBe(false)
    // 方向校验：宿主不发起
    expect(isHostToWebview(base as never)).toBe(false)
  })
  it('wikilink.heading.query.result：分态与载荷校验（items 形态、reason 枚举、targetVersion 非负）', () => {
    const base = { kind: 'wikilink.heading.query.result', sessionId: 's1', docUri: 'file:///d/a.md', reqId: 1, generation: 1, status: 'ready' }
    const item = { id: 'C:\\vault\\t.md#3', heading: '预算', level: 2, line: 3, duplicate: true, alias: '预算' }
    expect(isHostToWebview({ ...base, items: [item], targetVersion: 4 })).toBe(true)
    expect(isHostToWebview({ ...base, items: [] })).toBe(true)
    expect(isHostToWebview({ ...base, items: [{ ...item, level: 0 }] })).toBe(false)
    expect(isHostToWebview({ ...base, items: [{ ...item, level: 7 }] })).toBe(false)
    expect(isHostToWebview({ ...base, items: [{ ...item, line: 0 }] })).toBe(false)
    expect(isHostToWebview({ ...base, items: [{ ...item, duplicate: 'yes' }] })).toBe(false)
    expect(isHostToWebview({ ...base, items: [{ ...item, heading: 3 }] })).toBe(false)
    // 空标题是 ATX 合法形态（「# 」行）——载荷放行；确认计划侧另有防御
    expect(isHostToWebview({ ...base, items: [{ ...item, heading: '' }] })).toBe(true)
    expect(isHostToWebview({ ...base, status: 'unavailable', reason: 'target-not-found' })).toBe(true)
    expect(isHostToWebview({ ...base, status: 'unavailable', reason: 'target-not-md' })).toBe(true)
    expect(isHostToWebview({ ...base, status: 'unavailable', reason: 'read-error' })).toBe(true)
    expect(isHostToWebview({ ...base, status: 'unavailable', reason: 'no-workspace' })).toBe(true)
    expect(isHostToWebview({ ...base, status: 'unavailable', reason: 'not-ready' })).toBe(false)
    expect(isHostToWebview({ ...base, targetVersion: -1 })).toBe(false)
    expect(isHostToWebview({ ...base, targetVersion: '4' })).toBe(false)
    // 方向校验：webview 不发起
    expect(isWebviewToHost({ ...base, items: [] } as never)).toBe(false)
  })
})

describe('addonRenderers 消息守卫（#358 T09）', () => {
  it('addonRenderers.registered：合法候选上报接受，缺名称/空语言拒绝', () => {
    const okMessage = {
      kind: 'addonRenderers.registered' as const,
      payload: {
        addonId: 'pub.a',
        providers: [
          { rendererId: 'r1', label: 'R1', languages: ['mermaid', 'draw'], modes: ['live', 'reading'], exportFormats: ['svg'] },
        ],
      },
    }
    expect(isWebviewToHost(okMessage)).toBe(true)
    expect(isWebviewToHost({ ...okMessage, payload: { addonId: 'pub.a', providers: [{ rendererId: 'r1', label: '', languages: ['x'], modes: ['live'], exportFormats: [] }] } })).toBe(false)
    expect(isWebviewToHost({ ...okMessage, payload: { addonId: 'pub.a', providers: [{ rendererId: 'r1', label: 'R1', languages: [], modes: ['live'], exportFormats: [] }] } })).toBe(false)
    expect(isWebviewToHost({ ...okMessage, payload: { addonId: '', providers: [] } })).toBe(false)
  })

  it('addonRenderers.table：生效表广播接受，版本非整数/来源非法拒绝', () => {
    const tableMessage = {
      kind: 'addonRenderers.table' as const,
      table: {
        version: 3,
        providers: [
          { addonId: 'pub.a', rendererId: 'r1', providerId: 'pub.a/r1', label: 'R1', languages: ['mermaid'], modes: ['live'], exportFormats: [] },
        ],
        languages: [
          { language: 'mermaid', effective: 'pub.a/r1', source: 'auto' as const },
          { language: 'draw', effective: 'none', source: 'user' as const },
        ],
      },
    }
    expect(isHostToWebview(tableMessage)).toBe(true)
    expect(isHostToWebview({ kind: 'addonRenderers.table', table: { ...tableMessage.table, version: 1.5 } })).toBe(false)
    expect(isHostToWebview({ kind: 'addonRenderers.table', table: { ...tableMessage.table, languages: [{ language: 'mermaid', effective: 'pub.a/r1', source: 'system' }] } })).toBe(false)
  })
})

describe('isWebviewToHost / isHostToWebview：T08 行为冲突管理消息（#357）', () => {
  const info = { addonId: 'pub.a', id: 'dash-fill', name: '破折填充', history: 'atomic' as const }

  it('addon.behaviors.report：载荷形态、空表（全撤信号）与方向校验', () => {
    const base = { kind: 'addon.behaviors.report', addonId: 'pub.a', generation: 2 }
    expect(isWebviewToHost({ ...base, behaviors: [info] })).toBe(true)
    expect(isWebviewToHost({ ...base, behaviors: [] })).toBe(true)
    expect(isWebviewToHost({ ...base, behaviors: [{ ...info, name: '' }] })).toBe(false)
    expect(isWebviewToHost({ ...base, behaviors: [{ ...info, history: 'merge' as never }] })).toBe(false)
    expect(isWebviewToHost({ ...base, behaviors: 'x' as never })).toBe(false)
    expect(isWebviewToHost({ ...base, generation: -1, behaviors: [] })).toBe(false)
    expect(isWebviewToHost({ ...base, addonId: '', behaviors: [] })).toBe(false)
    // 方向校验：宿主不发起
    expect(isHostToWebview({ ...base, behaviors: [] } as never)).toBe(false)
  })

  it('addons.behaviorsGet / behaviorsSetDisabled / behaviorsSetOrder：载荷与方向校验', () => {
    expect(isWebviewToHost({ kind: 'addons.behaviorsGet' })).toBe(true)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetDisabled', keys: ['pub.a#x'], disabled: true })).toBe(true)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetDisabled', keys: [], disabled: false })).toBe(true)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetDisabled', keys: 'pub.a#x' as never, disabled: true })).toBe(false)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetDisabled', keys: [1] as never, disabled: true })).toBe(false)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetDisabled', keys: [], disabled: 'yes' as never })).toBe(false)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetOrder', order: ['pub.a#x', 'pub.b#y'] })).toBe(true)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetOrder', order: [] })).toBe(true)
    expect(isWebviewToHost({ kind: 'addons.behaviorsSetOrder', order: [null] as never })).toBe(false)
    expect(isHostToWebview({ kind: 'addons.behaviorsGet' } as never)).toBe(false)
  })

  it('addons.behaviors：注册表 + 用户态 + notice 形态与方向校验', () => {
    const base = { kind: 'addons.behaviors', behaviors: [info] }
    expect(isHostToWebview({ ...base, state: null })).toBe(true)
    expect(isHostToWebview({ ...base, state: { version: 1, order: ['pub.a#dash-fill'], disabled: [] } })).toBe(true)
    expect(isHostToWebview({ ...base, state: null, notice: { kind: 'saved' } })).toBe(true)
    expect(isHostToWebview({ ...base, state: null, notice: { kind: 'save-failed' } })).toBe(true)
    expect(isHostToWebview({ ...base, state: null, notice: { kind: 'other' as never } })).toBe(false)
    expect(isHostToWebview({ ...base, state: { version: 2, order: [], disabled: [] } as never })).toBe(false)
    expect(isHostToWebview({ ...base, state: null, behaviors: [{ ...info, examples: 'x' }] })).toBe(false)
    expect(isHostToWebview({ ...base, state: undefined as never })).toBe(false)
    // 方向校验：webview 不发起
    expect(isWebviewToHost({ ...base, state: null } as never)).toBe(false)
  })
})

describe('addonPage.outbound 守卫：出站消息页面种类字段（评审 R2）', () => {
  // 代次按面比对依赖消息自带 page——缺字段或非法值整条拒绝（守卫层
  // 先于 runtime.handleOutbound 拦下，不进代次比对）
  const wrapped = (outbound: Record<string, unknown>) => ({ kind: 'addonPage.outbound' as const, outbound })

  it('faulted/loaded/channel.request 带 page 通过；缺 page 或非法 page 拒绝', () => {
    expect(isWebviewToHost(wrapped({
      type: 'addon.faulted', addonId: 'pub.a', generation: 1, page: 'editor', reason: 'boom',
    }))).toBe(true)
    expect(isWebviewToHost(wrapped({
      type: 'addon.faulted', addonId: 'pub.a', generation: 1, reason: 'boom',
    }))).toBe(false)
    expect(isWebviewToHost(wrapped({
      type: 'addon.faulted', addonId: 'pub.a', generation: 1, page: 'webview', reason: 'boom',
    }))).toBe(false)
    expect(isWebviewToHost(wrapped({
      type: 'addon.channel.request', addonId: 'pub.a', generation: 1, page: 'settings', requestId: 'r1', topic: 't', payload: null,
    }))).toBe(true)
    expect(isWebviewToHost(wrapped({
      type: 'addon.channel.request', addonId: 'pub.a', generation: 1, requestId: 'r1', topic: 't', payload: null,
    }))).toBe(false)
    expect(isWebviewToHost(wrapped({
      type: 'addon.loaded', addonId: 'pub.a', generation: 1, page: 'editor', outcome: { ok: true, css: [] },
    }))).toBe(true)
    expect(isWebviewToHost(wrapped({
      type: 'addon.loaded', addonId: 'pub.a', generation: 1, outcome: { ok: true, css: [] },
    }))).toBe(false)
  })

  it('unloaded 不要求 page（宿主对其无代次记账，权威在装载器侧）', () => {
    expect(isWebviewToHost(wrapped({
      type: 'addon.unloaded', addonId: 'pub.a', generation: 1,
      outcome: { ok: true }, disposals: 0, releasedRequests: 0,
    }))).toBe(true)
  })
})

it('view.state.paint.code accepts bounded token paint samples and rejects malformed observations (#389)', () => {
  const token = { text: 'puts', classes: 'tok-keyword', color: 'rgb(175, 0, 219)', visible: true }
  const base = {
    kind: 'view.state', text: 'puts', docLength: 4, lineCount: 1, renderedLines: 1,
    paint: {
      textVisible: true, scrollerDisplay: 'block', gutterUserSelect: null, darkTheme: false, caretColor: null,
      code: { visible: true, display: 'flex', label: 'Tcl', headerCount: 1, cardLineCount: 1, tokenPaint: [token] },
    },
  }
  const withSamples = (tokenPaint: unknown) => ({ ...base, paint: { ...base.paint, code: { ...base.paint.code, tokenPaint } } })
  expect(isWebviewToHost(base)).toBe(true)
  expect(isWebviewToHost(withSamples(Array.from({ length: 64 }, () => token)))).toBe(true)
  expect(isWebviewToHost(withSamples(Array.from({ length: 65 }, () => token)))).toBe(false)
  for (const bad of [null, 'paint', [{ ...token, visible: 'true' }], [{ ...token, color: 42 }], [{ ...token, classes: null }], [{ ...token, text: 'x'.repeat(161) }]]) {
    expect(isWebviewToHost(withSamples(bad))).toBe(false)
  }
})
