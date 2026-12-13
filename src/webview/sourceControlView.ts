import MarkdownIt, { type Env } from 'markdown-it'
import { t, onLocaleChanged } from '../shared/i18n'
import type { MessageKey } from '../shared/locales/en'
import { graphLanes, type ChangeRow, type GitGraph, type Group, type RepoInfo, type ScmAction, type ScmSnapshot } from '../shared/sourceControl'
import { bindLocale, bindLocaleAttrs } from './localeDom'
import { attachOverlayScrollbar } from './overlayScrollbar'
import { bindSplitDrag } from './workspaceFilesLayout'

type Send = (action: ScmAction) => void
type Paint = typeof import('./workspaceFileIcons').paintFileIcon
export interface CommitHost {
  copyText(text: string): void
  openWebLink(href: string): void
}
const paths = {
  files: 'M8 2h8l5 5v11H8z M16 2v6h5 M4 6H3v16h13v-1',
  git: 'M6 3a2.5 2.5 0 1 0 .01 0M6 8v8m0 0a2.5 2.5 0 1 0 .01 0M18 3a2.5 2.5 0 1 0 .01 0M18 8c0 6-8 3-11 8',
  repo: 'M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M3 19a2 2 0 0 1 2-2h14M8 5v9',
  arrow: 'm9 6 6 6-6 6', down: 'm5 9 7 7 7-7', commit: 'm4 12 5 5L20 6',
  refresh: 'M20 9a8.5 8.5 0 1 0 .5 6 M20 4v5h-5',
  menu: 'M5 12h.01 M12 12h.01 M19 12h.01',
  stage: 'M4 12h16M12 4v16', unstage: 'M4 12h16', discard: 'M4 10h9a6 6 0 1 1 0 12 M4 10l6-6 M4 10l6 6',
  open: 'M14 3h7v7 M21 3 11 13 M17 14v6H4V7h6',
  fetch: 'M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5',
  pull: 'M12 2v12m-5-5 5 5 5-5M3 18h6m6 0h6M12 15a3 3 0 1 0 .01 0',
  push: 'M12 14V2M7 7l5-5 5 5M3 18h6m6 0h6M12 15a3 3 0 1 0 .01 0',
  sync: 'M21 9A9 9 0 0 0 5 6M21 3v6h-6M3 15a9 9 0 0 0 16 3M3 21v-6h6',
  locate: 'M12 2a10 10 0 1 0 .01 0M12 7a5 5 0 1 0 .01 0M12 12h.1',
  graph: 'M6 3v18M18 3v7c0 4-12 1-12 8M15 4h6M3 6h6',
  copy: 'M9 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM16 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 1 1.73',
} as const
const svgNS = 'http://www.w3.org/2000/svg'
type Icon = keyof typeof paths
type Label = Extract<MessageKey, `scm.${string}`>
const statuses = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'added', U: 'untracked', '!': 'conflict' }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const node = document.createElement(tag)
  node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}
function icon(symbol: Icon) {
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svgNS, 'path')
  path.setAttribute('d', paths[symbol])
  if (symbol === 'menu') path.setAttribute('stroke-width', '3.3')
  svg.append(path)
  return svg
}
function button(cls: string, title: string, click: (e: MouseEvent) => void) {
  const btn = el('button', cls)
  btn.type = 'button'
  btn.dataset.tooltip = title
  btn.setAttribute('aria-label', title)
  btn.onclick = click
  return btn
}
function tool(key: Label, symbol: Icon, click: (e: MouseEvent) => void, text?: string) {
  const btn = button('vsidian-scm-tool', t(key), click)
  btn.dataset.action = key.slice(4)
  btn.append(icon(symbol))
  if (text) btn.append(el('span','vsidian-scm-ellipsis',text))
  return btn
}
function action(key: Label, click: () => void) {
  const btn = button('vsidian-scm-action', t(key), click)
  btn.textContent = t(key)
  return btn
}
function fold(label: string, closed: boolean, click: () => void) {
  const btn = button('vsidian-scm-fold', label, click)
  btn.setAttribute('aria-expanded', String(!closed))
  btn.append(icon(closed ? 'arrow' : 'down'), el('span','vsidian-scm-ellipsis', label))
  return btn
}
function note(text: string) { return el('div', 'vsidian-scm-note', text) }

let commitMarkdown: InstanceType<typeof MarkdownIt> | undefined

/** 提交来自任意仓库，不套用笔记的 HTML、资源和链接解析。摘要在按钮内，只渲染行内格式。 */
function commitMessage(text: string, { host, referenceDefinitions }: { host?: CommitHost; referenceDefinitions?: string }) {
  const md = commitMarkdown ??= new MarkdownIt({ html: false, breaks: true })
  const env: Env = {}
  if (referenceDefinitions) md.parse(referenceDefinitions, env)
  const node = host ? el('div', 'vsidian-scm-body') : el('span', 'vsidian-scm-ellipsis')
  // 在惰性模板内先替换图片，避免展开历史就请求远程资源。
  const template = document.createElement('template')
  template.innerHTML = host ? md.render(text) : md.renderInline(text, env)
  for (const image of template.content.querySelectorAll('img')) image.replaceWith(image.alt)
  for (const link of template.content.querySelectorAll('a')) {
    const href = link.getAttribute('href') ?? ''
    if (!/^https?:\/\//i.test(href)) {
      if (host && href && href !== link.textContent) link.append(' (' + href + ')')
      link.replaceWith(...link.childNodes)
      continue
    }
    const parts = [link.textContent?.trim(), link.getAttribute('title')?.trim(), href]
    const tip = [...new Set(parts.filter(Boolean))].join(' · ')
    if (!host) {
      const label = el('span', 'vsidian-scm-link')
      label.dataset.tooltip = tip
      label.append(...link.childNodes)
      link.replaceWith(label)
      continue
    }
    link.removeAttribute('title')
    link.dataset.tooltip = tip
    link.onclick = event => {
      event.preventDefault()
      host.openWebLink(href)
    }
  }
  node.append(template.content)
  return node
}

function commitHash(hash: string, host: CommitHost) {
  const row = el('div', 'vsidian-scm-hash')
  const value = el('span', 'vsidian-scm-ellipsis', hash)
  value.dataset.tooltip = hash
  row.append(value, tool('scm.copyHash', 'copy', event => host.copyText(event.ctrlKey ? hash.slice(0, 8) : hash)))
  return row
}

function port(key: 'changes'|'graph') {
  const section = el('section','vsidian-scm-section vsidian-scm-' + key)
  const header = el('header','vsidian-scm-bar')
  const list = el('div','vsidian-scm-list')
  section.append(header, list)
  let release: (() => void) | undefined
  return {
    section, header, list,
    attach() { release ??= attachOverlayScrollbar(list, `scm.${key}`) },
    dispose() { release?.(); release = undefined },
  }
}
function rowIcon(path: string, paint?: Paint) {
  const image = el('img', 'vsidian-file-kind-icon')
  image.alt = ''
  image.dataset.filename = path
  paint?.(image, path)
  return image
}

/** 编辑框按仓库保留节点。刷新 Git 状态不替换正在组字的 textarea。 */
class RepositoryView {
  readonly element = el('section','vsidian-scm-repository')
  private readonly header = el('header','vsidian-scm-bar')
  private readonly form = el('div','vsidian-scm-form')
  private readonly input = el('textarea','vsidian-scm-message')
  private readonly placeholder = el('span', 'vsidian-scm-placeholder vsidian-scm-ellipsis')
  private readonly recovery = el('div','vsidian-scm-recovery')
  private readonly list = el('div','vsidian-scm-groups')
  private readonly commit = tool('scm.commit', 'commit', () => this.submit(), t('scm.commit'))
  private readonly options = tool('scm.commitMenu','down', () => this.send({ ...this.target, action: 'commitMenu' }))
  private info!: RepoInfo
  private stamp?: string
  private draft = ''
  private draftVersion = 0
  private composing = false
  private get target() { return { repo: this.info.id, revision: this.info.revision } }

  constructor(private readonly send: Send) {
    const split = el('div','vsidian-scm-submit')
    split.append(this.commit, this.options)
    this.input.rows = 1
    // Chromium 聚焦时会硬裁剪原生占位文字。用 :placeholder-shown 控制同格提示，不参与草稿测高。
    this.input.placeholder = ' '
    this.placeholder.setAttribute('aria-hidden', 'true')
    this.input.addEventListener('compositionstart', () => { this.composing = true })
    this.input.addEventListener('compositionend', () => { this.composing = false })
    this.input.addEventListener('input', () => {
      const text = this.input.value
      if (text === this.draft) return
      const base = this.draftVersion++
      this.send({ action: 'draft', repo: this.info.id, base, previous: this.draft, text })
      this.draft = text
      this.updateInput()
    })
    this.input.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing && !this.composing && e.keyCode !== 229) {
        e.preventDefault()
        if (!e.repeat) this.submit()
      }
    })
    this.form.append(this.input, this.placeholder, this.recovery, split)
    this.element.append(this.header, this.form, this.list)
  }
  private submit() {
    if (!this.commit.disabled && !this.composing) this.send({ action: 'commit', ...this.target, text: this.input.value })
  }
  private updateInput() {
    const blocked = this.info.busy || !!this.info.conflict || !!this.info.incomplete
    this.commit.disabled = blocked || !this.input.value.trim() || this.info.changes.some(row => row.group === 'merge')
    this.options.disabled = blocked
    this.fitInput()
  }
  fitInput() {
    if (this.form.hidden) return
    this.input.style.height = 'auto'
    if (this.input.value) this.input.style.height = Math.min(108, this.input.scrollHeight + 2) + 'px'
  }
  update(info: RepoInfo, paint?: Paint) {
    this.info = info
    this.element.dataset.repository = info.id
    this.element.setAttribute('aria-busy', String(info.busy))
    const closed = info.folded.includes('repo')
    this.form.hidden = this.list.hidden = closed
    if (!this.composing && info.draftVersion >= this.draftVersion) {
      this.draftVersion = info.draftVersion
      if (this.draft !== info.draft) this.draft = this.input.value = info.draft
    }
    const conflict = info.conflict
    this.recovery.hidden = !conflict
    if (conflict && conflict.token !== this.recovery.dataset.token) {
      this.recovery.dataset.token = conflict.token
      this.recovery.replaceChildren(note(t('scm.conflict')))
      conflict.texts.forEach((text, index) => {
        const keep = action('scm.keepDraft', () => this.send({ action: 'resolveDraft', repo: info.id, token: conflict.token, index }))
        this.recovery.append(el('div', 'vsidian-scm-draft', text || t('scm.blankDraft')), keep)
      })
    }
    this.updateInput()
    const stamp = JSON.stringify([info.revision, info.folded, info.busy, info.ahead, info.behind, info.incomplete])
    if (this.stamp === stamp) return
    this.stamp = stamp
    const branch = info.branch || t('scm.noBranch')
    this.placeholder.textContent = t('scm.message', { branch })
    this.input.setAttribute('aria-label', this.placeholder.textContent)
    const title = fold(info.name, closed, () => this.send({ action: 'fold', section: 'repo', repo: info.id }))
    title.dataset.tooltip = info.path
    title.insertBefore(icon('repo'), title.lastChild)
    const branchBtn = tool('scm.branch','git', () => this.send({ ...this.target, action: 'branch' }), branch)
    branchBtn.dataset.tooltip = branch + (info.upstream ? ' → ' + info.upstream : '')
    const remote = info.upstream ? 'sync' : 'publish'
    const sync = tool(`scm.${remote}`, info.upstream ? 'sync' : 'push',
      () => this.send({ ...this.target, action: remote }),
      [info.behind && info.behind + '↓', info.ahead && info.ahead + '↑'].filter(Boolean).join(' '))
    this.header.replaceChildren(title, branchBtn, sync, tool('scm.menu', 'menu', () => this.send({ ...this.target, action: 'menu' })))
    this.list.replaceChildren()
    if (closed) return
    if (info.incomplete) this.list.append(note(t('scm.incomplete')))
    else if (!info.changes.length) this.list.append(note(t('scm.clean')))
    for (const group of ['merge','index','work','untracked'] as const) {
      const rows = info.changes.filter(f => f.group === group)
      if (rows.length) this.group(group, rows, paint)
    }
    if (info.busy) for (const btn of this.element.querySelectorAll<HTMLButtonElement>('button:not(.vsidian-scm-fold)')) btn.disabled = true
  }

  private group(group: Group, rows: ChangeRow[], paint?: Paint) {
    const closed = this.info.folded.includes(group)
    const head = el('header','vsidian-scm-bar vsidian-scm-group')
    const toggle = fold(t(`scm.${group}`), closed, () => this.send({ action: 'fold', section: group, repo: this.info.id }))
    const selected = new Set<string>()
    let anchor = 0
    const buttons: HTMLButtonElement[] = []
    const actionButtons = (row?: ChangeRow) => {
      const box = el('span','vsidian-scm-actions')
      const apply = (name: 'stage' | 'unstage' | 'discard') => {
        const ids = row && !selected.has(row.id) ? [row.id] : selected.size ? [...selected] : rows.map(f => f.id)
        this.send({ ...this.target, action: name, ids })
      }
      if (row && row.status !== 'D') box.append(tool('scm.open','open', () =>
        this.send({ ...this.target, action: 'open', ids: [row.id] })))
      if (group === 'index') box.append(tool('scm.unstage','unstage', () => apply('unstage')))
      else if (group !== 'merge') {
        if (row ? !row.noTrash : rows.some(f => !f.noTrash)) box.append(tool('scm.discard','discard', () => apply('discard')))
        box.append(tool('scm.stage','stage', () => apply('stage')))
      }
      return box
    }
    const count = el('span','vsidian-scm-number',String(rows.length))
    head.append(toggle, actionButtons(), count)
    this.list.append(head)
    if (closed) return
    const select = (index: number, range: boolean) => {
      if (range) {
        selected.clear()
        for (let i = Math.min(index,anchor); i <= Math.max(index,anchor); i++) selected.add(rows[i].id)
      } else {
        const id = rows[index].id
        if (selected.has(id)) selected.delete(id)
        else selected.add(id)
        anchor = index
      }
      buttons.forEach((button,i) => button.setAttribute('aria-pressed', String(selected.has(rows[i].id))))
      count.textContent = (selected.size ? selected.size + '/' : '') + rows.length
    }
    rows.forEach((row, i) => {
      const wrap = el('div','vsidian-scm-change')
      const name = row.path.split('/').pop()!
      const detail = row.oldPath ? row.oldPath + ' → ' + row.path : row.path
      const btn = button('vsidian-file-entry vsidian-scm-file', detail, e => {
        if (e.shiftKey) { select(i, true); return }
        anchor = i
        this.send({ action: 'diff', ...this.target, ids: [row.id], beside: e.ctrlKey || e.metaKey })
      })
      btn.addEventListener('keydown', e => {
        if (e.key === ' ') { e.preventDefault(); if (!e.repeat) select(i, e.shiftKey) }
      })
      btn.dataset.git = group === 'index' && row.status === 'M' ? 'stagedModified' :
        group === 'index' && row.status === 'D' ? 'stagedDeleted' : statuses[row.status]
      btn.append(rowIcon(name,paint), el('span','vsidian-file-name',name),
        el('span','vsidian-file-detail',row.path.slice(0, -(name.length + 1))), el('span','vsidian-file-git',row.status))
      buttons.push(btn)
      wrap.append(btn, actionButtons(row))
      this.list.append(wrap)
    })
  }
}

function laneSvg(lane: ReturnType<typeof graphLanes>[number], current: boolean) {
  const svg = document.createElementNS(svgNS,'svg')
  svg.setAttribute('aria-hidden','true')
  const x = (slot: number) => 8 + slot * 12
  const color = (i: number) => 'var(--scm-lane-' + (i % 5) + ')'
  const width = x(Math.max(lane.column, ...lane.edges.flatMap(e => [e.from,e.to]))) + 8
  svg.setAttribute('viewBox', '0 0 ' + width + ' 24')
  svg.style.width = width + 'px'
  const line = (d: string, i: number) => {
    const path = document.createElementNS(svgNS, 'path')
    path.setAttribute('d', d)
    path.style.stroke = color(i)
    svg.append(path)
  }
  if (lane.connected) line('M' + x(lane.column) + ' 0V12', lane.column)
  for (const {from, to, color: i} of lane.edges) {
    const a = x(from), b = x(to)
    line('M' + a + (from === lane.column ? ' 12' : ' 0') + (a === b ? 'V24' : ' C' + a + ' 20 ' + b + ' 14 ' + b + ' 24'), i)
  }
  const dot = document.createElementNS(svgNS, 'circle')
  dot.setAttribute('cx',String(x(lane.column)))
  dot.setAttribute('cy','12')
  dot.setAttribute('r',current ? '5' : '3.5')
  dot.style.stroke = color(lane.column)
  dot.style.fill = current ? 'var(--vscode-sideBar-background, Canvas)' : color(lane.column)
  svg.append(dot)
  return svg
}

export class SourceControlView {
  readonly element = el('div','vsidian-scm')
  private readonly changes = port('changes')
  private readonly graph = port('graph')
  private readonly split = el('div','vsidian-file-resizer vsidian-file-resizer-height')
  private readonly badge = el('span','vsidian-scm-count')
  private readonly views = new Map<string,RepositoryView>()
  private readonly inputResize?: ResizeObserver
  private readonly tabs: HTMLButtonElement[] = []
  private readonly unsubscribe: () => void
  private paint?: Paint
  private state?: ScmSnapshot
  private graphStamp?: string
  private dragging = false
  private readonly cancelDrag: () => void
  private scrollFrame = 0

  constructor(header: HTMLElement, private readonly send: Send, private readonly host: CommitHost) {
    header.setAttribute('role','tablist')
    bindLocale(header, 'aria-label', 'scm.left')
    for (const page of ['files','git'] as const) {
      const btn = button('vsidian-scm-tab','',() => this.send({ action: page }))
      bindLocaleAttrs(btn, page === 'files' ? 'workspaceFiles.title' : 'scm.title')
      btn.dataset.page = page
      btn.setAttribute('role','tab')
      btn.append(icon(page))
      if (page === 'git') btn.append(this.badge)
      btn.onkeydown = e => {
        if (!['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return
        e.preventDefault()
        const target = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : Number(page === 'files')
        this.tabs[target].focus()
        this.tabs[target].click()
      }
      this.tabs.push(btn)
      header.append(btn)
    }
    this.badge.hidden = true
    this.element.hidden = true
    this.element.append(this.changes.section, this.split, this.graph.section)
    this.cancelDrag = this.bindSplit()
    // 侧栏拖宽和窄窗覆盖会改变草稿折行，无需等待下一次 Git 快照或输入事件。
    if (typeof ResizeObserver !== 'undefined') {
      let width = 0
      this.inputResize = new ResizeObserver(([entry]) => {
        if (width === entry.contentRect.width) return
        width = entry.contentRect.width
        if (width) for (const view of this.views.values()) view.fitInput()
      })
      this.inputResize.observe(this.changes.list)
    }
    this.unsubscribe = onLocaleChanged(() => {
      this.views.clear()
      this.changes.list.replaceChildren()
      this.graphStamp = undefined
      this.apply(this.state)
    })
    for (const list of [this.changes.list,this.graph.list]) list.onscroll = () => {
      if (this.scrollFrame || this.element.hidden) return
      this.scrollFrame = requestAnimationFrame(() => {
        this.scrollFrame = 0
        if (this.element.hidden) return
        const { list } = this.graph
        const graph = this.state?.graph
        const rect = list.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + 12, rect.top + 1)
        const row = hit?.closest<HTMLElement>('.vsidian-scm-commit-row') ??
          hit?.closest('.vsidian-scm-details')?.previousElementSibling
        const hash = row?.getAttribute('data-hash')
        const anchor = graph && row && hash && list.contains(row)
          ? { repo: graph.repo, hash, offset: Math.max(0, Math.round(rect.top - row.getBoundingClientRect().top)) }
          : undefined
        this.send({ action: 'scroll', anchor, top: Math.max(0,Math.round(this.changes.list.scrollTop)),
          bottom: Math.max(0,Math.round(list.scrollTop)) })
      })
    }
  }
  dispose() {
    this.cancelDrag()
    this.inputResize?.disconnect()
    this.unsubscribe()
    this.changes.dispose()
    this.graph.dispose()
    if (this.scrollFrame) cancelAnimationFrame(this.scrollFrame)
  }
  loadIcons(paint: Paint) {
    this.paint = paint
    for (const image of this.element.querySelectorAll<HTMLImageElement>('img[data-filename]')) paint(image, image.dataset.filename!)
  }
  private setSplit(value = 0) {
    const percent = value ? Math.max(12, Math.min(88, value)) : 58
    this.element.style.setProperty('--scm-top', percent + '%')
    this.split.setAttribute('aria-valuenow', String(percent))
  }
  private bindSplit() {
    const handle = this.split
    handle.tabIndex = 0
    handle.setAttribute('role','separator')
    handle.setAttribute('aria-orientation','horizontal')
    handle.setAttribute('aria-valuemin','12')
    handle.setAttribute('aria-valuemax','88')
    bindLocaleAttrs(handle, 'scm.split')
    const finish = (value: number) => {
      this.setSplit(value)
      this.send({ action: 'split', value })
    }
    const percent = () => Number(handle.getAttribute('aria-valuenow'))
    handle.onkeydown = event => {
      if (this.dragging) {
        if (event.key !== 'Escape') return
        this.cancelDrag()
      } else if (event.key === 'Enter') finish(0)
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        finish(Math.min(88, Math.max(12, percent() + (event.key === 'ArrowUp' ? -2 : 2))))
      } else return
      event.preventDefault()
    }
    handle.ondblclick = () => finish(0)
    return bindSplitDrag(handle, event => {
      if (this.element.hidden) return
      this.dragging = true
      const start = percent()
      const height = this.element.clientHeight
      return {
        move: e => this.setSplit(Math.max(1, Math.round(start + (e.clientY - event.clientY) * 100 / height))),
        finish: commit => {
          this.dragging = false
          if (commit && percent() !== start) finish(percent())
          else this.setSplit(start)
        },
      }
    })
  }

  apply(state?: ScmSnapshot) {
    const last = this.state
    this.state = state
    this.element.hidden = !state?.active
    this.tabs.forEach((tab,i) => {
      const selected = !!state?.active === (i === 1)
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
    })
    this.badge.hidden = !state?.count
    this.badge.textContent = String(state?.count ?? '')
    if (!state?.active) {
      this.cancelDrag()
      if (last?.active) {
        this.changes.dispose()
        this.graph.dispose()
        this.views.clear()
        this.changes.list.replaceChildren()
        this.graph.list.replaceChildren()
        this.graphStamp = undefined
      }
      return
    }
    this.changes.attach()
    this.graph.attach()
    if (!this.dragging) this.setSplit(state.split)
    const ready = state.status === 'ready'
    const topClosed = ready && state.folded.includes('changes')
    const bottomClosed = state.folded.includes('graph')
    this.changes.list.hidden = topClosed
    this.graph.section.hidden = !ready
    this.graph.list.hidden = bottomClosed
    this.split.hidden = topClosed || bottomClosed || !ready
    if (this.split.hidden) this.cancelDrag()
    this.element.classList.toggle('vsidian-scm-single',this.split.hidden)
    this.changes.header.replaceChildren(fold(t('scm.changes'), topClosed, () => this.send({ action:'fold', section:'changes' })),
      tool('scm.refreshAll','refresh', () => this.send({ action: 'refreshAll' })),
      tool('scm.native','open', () => this.send({ action:'native' })))
    if (!ready) {
      this.views.clear()
      const list = this.changes.list
      list.replaceChildren(note(t(`scm.${state.status}` as Label)))
      if (state.status === 'empty') list.append(action('scm.init', () => this.send({ action: 'init' })),
        action('scm.clone', () => this.send({ action: 'clone' })))
      if (state.status === 'unavailable') list.append(action('scm.enable', () => this.send({ action: 'enable' })))
      if (state.status === 'untrusted') list.append(action('scm.trust', () => this.send({ action: 'trust' })))
      return
    }
    if (!this.views.size) this.changes.list.replaceChildren()
    for (const [id,view] of this.views) if (!state.repos.some(repo => repo.id === id)) {
      view.element.remove()
      this.views.delete(id)
    }
    state.repos.forEach((repo, index) => {
      const view = this.views.get(repo.id) ?? new RepositoryView(this.send)
      this.views.set(repo.id,view)
      const before = this.changes.list.children[index]
      if (view.element !== before) this.changes.list.insertBefore(view.element,before ?? null)
      view.update(repo,this.paint)
    })
    const target = state.repos.find(r => r.id === state.graph?.repo)
    if (target && state.graph) this.renderGraph(target,state.graph)
    if (!last?.active || last.status !== 'ready' || last.folded.includes('changes') !== topClosed) {
      this.changes.list.scrollTop = state.scroll[0]
    }
    const restore = state.graph?.restore
    if (restore && !bottomClosed && (last?.graph?.restore?.token !== restore.token || last?.folded.includes('graph'))) {
      const list = this.graph.list
      const row = list.querySelector<HTMLElement>(`[data-hash="${CSS.escape(restore.hash)}"]`)
      if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top + restore.offset
    } else if (!last?.active || last.graph?.repo !== state.graph?.repo || last.graph?.branch !== state.graph?.branch ||
        !last.graph?.commits.length || last.folded.includes('graph') !== bottomClosed) this.graph.list.scrollTop = state.scroll[1]
  }

  private renderGraph(repo: RepoInfo, graph: GitGraph) {
    const stamp = JSON.stringify([graph, repo.revision, this.graph.list.hidden])
    if (this.graphStamp === stamp) return
    this.graphStamp = stamp
    const target = { repo: repo.id, revision: repo.revision }
    const { list, header } = this.graph
    header.dataset.repository = repo.id
    const toggle = fold(t('scm.graph'), !!list.hidden, () => this.send({ action:'fold', section:'graph' }))
    const pick = tool('scm.pickRepo','repo',() => this.send({ action:'pickRepo' }),repo.name)
    pick.setAttribute('aria-pressed', String(graph.pinned))
    pick.dataset.tooltip = repo.path + (graph.pinned ? '' : ' · ' + t('scm.auto'))
    const branch = tool('scm.pickBranch','git',() => this.send({ action:'pickBranch', ...target }),graph.branch ?? t('scm.auto'))
    branch.setAttribute('aria-pressed', String(!!graph.branch))
    const locate = tool('scm.locate','locate',() => this.send({ action:'locate', ...target }))
    header.replaceChildren(toggle,pick,branch,locate)
    for (const op of ['fetch','pull','push'] as const) header.append(tool(`scm.${op}`,op,() => this.send({ action:op,...target })))
    const top = list.scrollTop
    list.replaceChildren()
    const lanes = graphLanes(graph.commits)
    graph.commits.forEach((commit,i) => {
      const btn = button('vsidian-scm-commit-row',commit.summary + ' · ' + commit.hash, () =>
        this.send({ action:'details', ...target, hash:commit.hash }))
      btn.setAttribute('aria-expanded', String(graph.expanded === commit.hash))
      btn.dataset.hash = commit.hash
      if (commit.current) btn.setAttribute('aria-current','true')
      btn.append(laneSvg(lanes[i],commit.current))
      if (commit.direction) {
        const dir = el('span','vsidian-scm-direction', commit.direction === 'in' ? '↓' : '↑')
        dir.dataset.tooltip = t(`scm.${commit.direction}`)
        btn.append(dir)
      }
      btn.append(commitMessage(commit.summary, { referenceDefinitions: commit.referenceDefinitions }))
      if (commit.refs.length) btn.append(el('span','vsidian-scm-ref',commit.refs.join(' · ')))
      list.append(btn)
      if (graph.expanded !== commit.hash) return
      const d = graph.details
      if (!d) { list.append(note(t('scm.loading'))); return }
      const block = el('div','vsidian-scm-details')
      block.append(el('strong','',d.author), note(d.date), commitHash(commit.hash, this.host), commitMessage(d.message, { host: this.host }))
      if (d.shallow) block.append(note(t('scm.shallow')))
      else if (commit.parents.length > 1) block.append(note(t('scm.base',{ hash:commit.parents[0].slice(0,8) })))
      d.files.forEach((file,index) => {
        const row = button('vsidian-scm-history-file', file.path, e => this.send({ action:'historyDiff', ...target,
          hash:commit.hash, index, beside:e.ctrlKey || e.metaKey }))
        row.append(rowIcon(file.path.split('/').pop()!,this.paint),el('span','vsidian-scm-ellipsis',file.path),
          el('span','vsidian-file-git',file.status))
        block.append(row)
      })
      list.append(block)
    })
    if (graph.loading) list.append(note(t('scm.loading')))
    else if (graph.error) list.append(note(graph.error),action('scm.retry', () => this.send({ action:'retry', ...target })))
    else if (graph.more) list.append(action('scm.more', () => this.send({ action:'more', ...target })))
    else if (!graph.commits.length) list.append(note(t('scm.noHistory')))
    list.scrollTop = top
  }
}
