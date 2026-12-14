import MarkdownIt from 'markdown-it'
import { t, currentLocaleLang, onLocaleChanged } from '../shared/i18n'
import type { MessageKey } from '../shared/locales/en'
import { COMMIT_MARKDOWN_OPTIONS, graphLanes, type ChangeRow, type CommitPreviewReply, type GitGraph, type GraphCommit, type Group, type HistoryFile, type RepoInfo, type ScmAction, type ScmSnapshot } from '../shared/sourceControl'
import { planHoverPopupPlacement } from './hoverPopupGeometry'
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
  cloud: 'M6 19a5 5 0 0 1-1-9.9A7 7 0 0 1 18.6 10a4.5 4.5 0 0 1-.1 9H6Z',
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
  author: 'M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8M4 21v-1a8 6 0 0 1 16 0v1',
  revision: 'M2 12h5m10 0h5M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10',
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
function commitMessage(text: string, { host, referenceDefinitions }: { host?: CommitHost; referenceDefinitions?: GraphCommit['referenceDefinitions'] }) {
  const md = commitMarkdown ??= new MarkdownIt(COMMIT_MARKDOWN_OPTIONS)
  const node = host ? el('div', 'vsidian-scm-body') : el('span', 'vsidian-scm-ellipsis')
  // 在惰性模板内先替换图片，避免展开历史就请求远程资源。
  const template = document.createElement('template')
  template.innerHTML = host ? md.render(text) : md.renderInline(text, { references: referenceDefinitions })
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

function commitHash(hash: string, host: CommitHost, github?: string) {
  const row = el('div', 'vsidian-scm-hash')
  const value = el('span', 'vsidian-scm-ellipsis', hash)
  value.dataset.tooltip = hash
  row.append(icon('revision'), value, tool('scm.copyHash', 'copy', event => host.copyText(event.ctrlKey ? hash.slice(0, 8) : hash)))
  if (github) {
    const link = el('a', 'vsidian-scm-github', t('scm.openGitHub'))
    link.href = github
    link.dataset.tooltip = github
    link.append(icon('open'))
    link.onclick = event => { event.preventDefault(); host.openWebLink(github) }
    row.append(link)
  }
  return row
}

function commitTime(date: string) {
  const time = Date.parse(date)
  if (!Number.isFinite(time)) return date
  const locale = currentLocaleLang() || undefined
  const seconds = (time - Date.now()) / 1000
  const [unit, scale] = Math.abs(seconds) < 3600 ? ['minute', 60] as const :
    Math.abs(seconds) < 86400 ? ['hour', 3600] as const : ['day', 86400] as const
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(seconds / scale), unit)
  const absolute = new Date(time).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  return relative + ' (' + absolute + ')'
}

/** 浮层只属于发起悬停的面板。跨越栏边时保留短暂移入窗口，迟到的回复不能重新打开它。 */
class CommitHover {
  private readonly card = el('div', 'vsidian-scm-preview')
  private anchor?: HTMLButtonElement
  private request = 0
  private showTimer?: number
  private hideTimer?: number

  constructor(private readonly host: CommitHost, private readonly load: (hash: string, reqId: number) => void) {
    this.card.tabIndex = -1
    this.card.id = 'vsidian-scm-preview'
    this.card.setAttribute('role', 'group')
    this.card.onmouseenter = this.retain
    this.card.addEventListener('focusin', this.retain)
    this.card.onmouseleave = this.leave
    this.card.addEventListener('focusout', this.leave)
  }

  bind(row: HTMLButtonElement) {
    row.onmouseenter = () => this.enter(row)
    row.onmouseleave = this.leave
    row.onfocus = () => { if (row.matches(':focus-visible')) this.enter(row) }
    row.onblur = this.leave
  }

  private enter(row: HTMLButtonElement) {
    // 从上一行直接移入时，也要撤销它的关闭计时，否则会取消新行的读取。
    this.retain()
    if (row === this.anchor) return
    this.showTimer = window.setTimeout(() => {
      this.close()
      if (!row.isConnected || !row.dataset.hash) return
      this.anchor = row
      document.addEventListener('pointerdown', this.outside, true)
      window.addEventListener('resize', this.close)
      window.addEventListener('blur', this.close)
      this.load(row.dataset.hash, ++this.request)
    }, 320)
  }

  onScroll(list: HTMLElement) {
    this.close()
    // Tab 引起的自动滚动发生在 focus 之后；滚轮移行也不一定有新的鼠标移动事件。
    const focus = document.activeElement
    if (focus instanceof HTMLButtonElement && list.contains(focus) && focus.matches('[data-hash]:focus-visible')) {
      const box = focus.getBoundingClientRect()
      const port = list.getBoundingClientRect()
      if (box.bottom > port.top && box.top < port.bottom) return this.enter(focus)
    }
    const hovered = list.querySelector<HTMLButtonElement>('.vsidian-scm-commit-row:hover')
    if (hovered) this.enter(hovered)
  }

  private retain = () => {
    clearTimeout(this.showTimer)
    this.showTimer = undefined
    clearTimeout(this.hideTimer)
  }

  private leave = () => {
    this.retain()
    if (!this.card.isConnected) { this.close(); return }
    this.hideTimer = window.setTimeout(() => {
      if (!this.card.matches(':hover, :focus-visible, :has(:focus-visible)') && !this.anchor?.matches(':hover, :focus-visible')) this.close()
    }, 200)
  }

  private outside = (event: PointerEvent) => {
    if (event.target instanceof Node && !this.card.contains(event.target) && !this.anchor?.contains(event.target)) this.close()
  }

  onToggle(row: HTMLButtonElement) {
    // 右侧放不下时，浮层可能恰好占住下一行；点击优先露出文件，包括仍在等待的预览。
    if (this.anchor !== row || !this.card.isConnected ||
        this.card.getBoundingClientRect().left < row.getBoundingClientRect().right) this.close()
  }

  close = () => {
    this.retain()
    this.anchor?.removeAttribute('aria-describedby')
    this.anchor = undefined
    this.card.remove()
    document.removeEventListener('pointerdown', this.outside, true)
    window.removeEventListener('resize', this.close)
    window.removeEventListener('blur', this.close)
  }

  handleKey(event: KeyboardEvent) {
    const inside = event.target instanceof Node && this.card.contains(event.target)
    if ((this.anchor || this.showTimer) && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (inside) this.anchor?.focus({ preventScroll: true })
      this.close()
      return true
    }
    if (this.card.isConnected && event.target === this.anchor && event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      this.card.focus({ preventScroll: true })
      return true
    }
    return inside
  }

  show({ reqId, hash, preview }: CommitPreviewReply, graph?: GitGraph) {
    const row = this.anchor
    if (!row?.isConnected || reqId !== this.request || row.dataset.hash !== hash) return
    const commit = graph?.commits.find(c => c.hash === hash)
    if (!commit) return
    const card = this.card
    card.replaceChildren()
    if (preview) {
      const meta = el('div', 'vsidian-scm-meta')
      meta.append(icon('author'), el('strong', '', preview.author), el('time', '', commitTime(preview.date)))
      card.append(meta, commitMessage(preview.message, { host: this.host }))
      const { stats } = preview
      if (stats) {
        const changes = el('div', 'vsidian-scm-stats')
        changes.append(el('span', '', t('scm.filesChanged', { count: stats.files })),
          el('span', 'vsidian-scm-insertions', '+ ' + t('scm.insertions', { count: stats.insertions })),
          el('span', 'vsidian-scm-deletions', '− ' + t('scm.deletions', { count: stats.deletions })))
        card.append(changes)
      }
    } else card.append(note(t('scm.previewFailed')))
    if (commit.refs.length) {
      const refs = el('div', 'vsidian-scm-refs')
      for (const ref of commit.refs) {
        const badge = el('span', 'vsidian-scm-ref')
        badge.append(icon('git'), ref)
        refs.append(badge)
      }
      card.append(refs)
    }
    card.append(commitHash(hash, this.host, preview?.github))
    row.setAttribute('aria-describedby', card.id)
    card.setAttribute('aria-label', commit.summary)
    // 直挂应用根，避免提交列表的裁切与侧栏容器查询产生的定位上下文。
    const sidebar = row.closest('.vsidian-file-sidebar')!
    const rightOf = sidebar.getBoundingClientRect().right
    const space = innerWidth - rightOf - 16
    const width = Math.min(560, space >= 320 ? space : innerWidth - 16)
    card.style.width = width + 'px'
    card.style.maxHeight = ''
    sidebar.closest('#app')!.append(card)
    card.scrollTop = 0
    const placement = planHoverPopupPlacement({
      anchor: row.getBoundingClientRect(), rightOf, viewport: { width: innerWidth, height: innerHeight },
      size: { width, height: Math.min(card.offsetHeight, 560) },
    })
    card.style.left = placement.left + 'px'
    card.style.top = placement.top + 'px'
    card.style.maxHeight = placement.height + 'px'
  }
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
function fileButton(kind: 'file' | 'history-file', file: HistoryFile, paint: Paint | undefined, click: (e: MouseEvent) => void) {
  const name = file.path.split('/').pop()!
  const path = file.oldPath ? file.oldPath + ' → ' + file.path : file.path
  const btn = button('vsidian-file-entry vsidian-scm-' + kind, path, click)
  btn.dataset.git = statuses[file.status]
  btn.append(rowIcon(name, paint), el('span', 'vsidian-file-name', name),
    el('span', 'vsidian-file-detail', file.path.slice(0, -(name.length + 1))), el('span', 'vsidian-file-git', file.status))
  return btn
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
      const btn = fileButton('file', row, paint, e => {
        if (e.shiftKey) { select(i, true); return }
        anchor = i
        this.send({ action: 'diff', ...this.target, ids: [row.id], beside: e.ctrlKey || e.metaKey })
      })
      btn.addEventListener('keydown', e => {
        if (e.key === ' ') { e.preventDefault(); if (!e.repeat) select(i, e.shiftKey) }
      })
      if (group === 'index' && row.status === 'M') btn.dataset.git = 'stagedModified'
      if (group === 'index' && row.status === 'D') btn.dataset.git = 'stagedDeleted'
      buttons.push(btn)
      wrap.append(btn, actionButtons(row))
      this.list.append(wrap)
    })
  }
}

type Lane = ReturnType<typeof graphLanes>[number]
const laneX = (slot: number) => 8 + slot * 12
const laneColor = (color: Lane['color']) =>
  'var(--scm-lane-' + (typeof color === 'number' ? (color - 1) % 5 + 1 : color) + ')'
const laneWidth = (lane: Lane) => laneX(Math.max(lane.column, ...lane.edges.flatMap(e => [e.from, e.to]))) + 8
function laneSvg(lane: Lane, commit: GraphCommit) {
  const svg = document.createElementNS(svgNS,'svg')
  svg.setAttribute('aria-hidden','true')
  const width = laneWidth(lane)
  svg.setAttribute('viewBox', '0 0 ' + width + ' 24')
  svg.style.width = width + 'px'
  if (commit.direction) svg.dataset.tooltip = t(`scm.${commit.direction}`)
  const line = (d: string, color: Lane['color']) => {
    const path = document.createElementNS(svgNS, 'path')
    path.setAttribute('d', d)
    path.style.stroke = laneColor(color)
    svg.append(path)
  }
  const x = laneX(lane.column)
  const merge = commit.parents.length > 1
  const ring = commit.current || merge
  const gap = ring ? 6.5 : 5.5
  if (lane.connected) line(`M${x} 0V${12 - gap}`, lane.color)
  for (const {from, to, color} of lane.edges) {
    const a = laneX(from), b = laneX(to)
    if (a === b) line(`M${a} ${from === lane.column ? 12 + gap : 0}V24`, color)
    else line(`M${a + Math.sign(b - a) * gap} 14 Q${b} 16 ${b} 22V24`, color)
  }
  const dot = (radius: number, hollow: boolean) => {
    const circle = document.createElementNS(svgNS, 'circle')
    circle.setAttribute('cx', String(x))
    circle.setAttribute('cy', '12')
    circle.setAttribute('r', String(radius))
    circle.style.stroke = laneColor(lane.color)
    circle.style.fill = hollow ? 'none' : laneColor(lane.color)
    svg.append(circle)
  }
  dot(ring ? 4.5 : 3.5, ring)
  if (merge && !commit.current) dot(1.5, false)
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
  private lanes: Lane[] = []
  private expandedStamp?: string
  private readonly hover: CommitHover
  private dragging = false
  private readonly cancelDrag: () => void
  private scrollFrame = 0

  constructor(header: HTMLElement, private readonly send: Send, host: CommitHost) {
    this.hover = new CommitHover(host, (hash, reqId) => {
      const repo = this.state?.repos.find(r => r.id === this.state?.graph?.repo)
      if (repo) this.send({ action: 'preview', repo: repo.id, revision: repo.revision, hash, reqId })
    })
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
      if (list === this.graph.list) this.hover.onScroll(list)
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
    this.hover.close()
    this.cancelDrag()
    this.inputResize?.disconnect()
    this.unsubscribe()
    this.changes.dispose()
    this.graph.dispose()
    if (this.scrollFrame) cancelAnimationFrame(this.scrollFrame)
  }
  handleKey(event: KeyboardEvent) { return this.hover.handleKey(event) }
  showPreview(message: CommitPreviewReply) { this.hover.show(message, this.state?.graph) }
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
      this.hover.close()
      this.cancelDrag()
      if (last?.active) {
        this.changes.dispose()
        this.graph.dispose()
        this.views.clear()
        this.changes.list.replaceChildren()
        this.graph.list.replaceChildren()
        this.lanes = []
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
    if (!ready || bottomClosed || !state.graph || last?.folded.includes('changes') !== topClosed) this.hover.close()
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
    // 加载文件时只改展开区，保留悬停锚点、键盘焦点和滚动位置。
    const { expanded, details, ...page } = graph
    const stamp = JSON.stringify([page, repo.revision, this.graph.list.hidden])
    const filesStamp = JSON.stringify([expanded, details])
    if (this.graphStamp !== stamp) {
      this.hover.close()
      this.renderPage(repo, graph)
    } else if (this.expandedStamp === filesStamp) return
    this.graphStamp = stamp
    this.expandedStamp = filesStamp
    const { list } = this.graph
    list.querySelector('.vsidian-scm-commit-row[aria-expanded=true]')?.setAttribute('aria-expanded', 'false')
    list.querySelector('.vsidian-scm-details')?.remove()
    if (!expanded) return
    const row = list.querySelector<HTMLButtonElement>(`[data-hash="${CSS.escape(expanded)}"]`)
    const index = graph.commits.findIndex(c => c.hash === expanded)
    if (!row || index < 0) return
    row.setAttribute('aria-expanded', 'true')
    const commit = graph.commits[index]
    const lane = this.lanes[index]
    const block = el('div', 'vsidian-scm-details')
    for (const [column, color] of lane.continuations.entries()) {
      if (color === undefined) continue
      const line = el('span', 'vsidian-scm-continuation')
      line.style.left = laneX(column) + 'px'
      line.style.background = laneColor(color)
      block.append(line)
    }
    block.style.paddingLeft = laneWidth(lane) + 'px'
    row.after(block)
    if (!details) { block.append(note(t('scm.loading'))); return }
    if (details.shallow) { block.append(note(t('scm.shallow'))); return }
    if (commit.parents.length > 1) block.append(note(t('scm.base', { hash: commit.parents[0].slice(0,8) })))
    if (!details.files.length) block.append(note(t('scm.clean')))
    details.files.forEach((file, index) => {
      const btn = fileButton('history-file', file, this.paint, e => this.send({ action: 'historyDiff',
        repo: repo.id, revision: repo.revision, hash: expanded, index, beside: e.ctrlKey || e.metaKey }))
      block.append(btn)
    })
  }

  private renderPage(repo: RepoInfo, graph: GitGraph) {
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
    this.lanes = graphLanes(graph.commits, graph.upstreamHash, graph.nextCommit)
    graph.commits.forEach((commit,i) => {
      const direction = commit.direction ? t(`scm.${commit.direction}`) : ''
      const label = [direction, commit.summary, commit.hash].filter(Boolean).join(' · ')
      const btn = button('vsidian-scm-commit-row', label, () => {
        this.hover.onToggle(btn)
        this.send({ action:'details', ...target, hash:commit.hash })
      })
      delete btn.dataset.tooltip
      btn.setAttribute('aria-expanded', 'false')
      this.hover.bind(btn)
      btn.dataset.hash = commit.hash
      if (commit.current) btn.setAttribute('aria-current','true')
      btn.append(laneSvg(this.lanes[i], commit))
      if (commit.direction && commit.direction !== graph.commits[i - 1]?.direction) {
        const dir = el('span','vsidian-scm-direction', commit.direction === 'in' ? '↓' : '↑')
        dir.dataset.tooltip = direction
        btn.append(dir)
      }
      btn.append(commitMessage(commit.summary, { referenceDefinitions: commit.referenceDefinitions }))
      if (commit.refs.length) {
        const badge = el('span', 'vsidian-scm-ref')
        if (!commit.current && commit.hash === graph.upstreamHash && repo.upstream) {
          badge.classList.add('vsidian-scm-upstream')
          badge.append(icon('cloud'), el('span', 'vsidian-scm-ellipsis', repo.upstream))
        } else badge.textContent = commit.refs.join(' · ')
        badge.dataset.tooltip = commit.refs.join(' · ')
        btn.append(badge)
      }
      list.append(btn)
    })
    if (graph.loading) list.append(note(t('scm.loading')))
    else if (graph.error) list.append(note(graph.error),action('scm.retry', () => this.send({ action:'retry', ...target })))
    else if (graph.more) list.append(action('scm.more', () => this.send({ action:'more', ...target })))
    else if (!graph.commits.length) list.append(note(t('scm.noHistory')))
    list.scrollTop = top
  }
}
