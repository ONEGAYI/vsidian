import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifactPath, build, chromium, loadFixtureScript } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { zhCnMessages: zhCn } = await buildZhLocaleIsland(root)
const manageLabel = (name) => zhCn['workspaceFiles.manage'].replace('{name}', name)
const output = artifactPath(root, 'workspaceFiles/main.js')
await build({ entryPoints: [path.join(root, 'test/browser/workspaceFilesFixture.ts')],
  bundle: true, outfile: output, format: 'iife', loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })

const createActions = ['createFile', 'createFolder']
const folderActions = [...createActions, 'exportMarkdown']
const fileActions = ['rename', 'trash']
const rootMove = { scope: 'file://', directory: '/root' }
const folderMove = { ...rootMove, directory: '/root/资料' }
const folder = { id: 'folder', name: '资料', level: 1, kind: 'folder', expanded: false, actions: [...folderActions, ...fileActions], move: folderMove }
const file = { id: 'current', name: '随记.md', level: 1, kind: 'file', current: true, actions: fileActions, previewKind: 'markdown', move: rootMove }
const child = { id: 'child', name: '参考文献.md', level: 2, kind: 'file', actions: fileActions, previewKind: 'markdown', move: folderMove }
const entries = [{ id: 'root', name: '笔记工作区', level: 0, kind: 'root', expanded: true, actions: createActions, move: rootMove }, folder, file]
const tabs = [{ id: 'tab-current', name: '随记.md', current: true },
  { id: 'tab-other', name: '草稿.md', detail: '论文', current: false, previewKind: 'markdown' }]

async function paintedPixels(page, png) {
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    return [...ctx.getImageData(0, 0, bitmap.width, bitmap.height).data]
  }, [...png])
}

async function assertUnframedIcons(region) {
  const styles = await region.locator('img.vsidian-file-kind-icon:visible').evaluateAll(images => images.map(img => {
    const s = getComputedStyle(img)
    return [s.backgroundColor, s.borderWidth, s.borderRadius, s.boxShadow]
  }))
  assert.ok(styles.length > 0, '应有可见的文件类型图标')
  for (const style of styles) {
    assert.deepEqual(style, ['rgba(0, 0, 0, 0)', '0px', '0px', 'none'], '文件和目录图标不应套用图片相框')
  }
}

async function assertToggleIcon(toggle, side, open) {
  const icon = await toggle.evaluate(button => {
    const frame = button.querySelector('[class$="-icon-frame"]')
    const bar = button.querySelector('[class$="-icon-bar"]')
    const fill = button.querySelector('[class$="-icon-fill"]')
    const lineStyle = getComputedStyle(bar)
    const fillStyle = getComputedStyle(fill)
    const box = el => {
      const { x, y, width, height } = el.getBBox()
      return { x, y, width, height }
    }
    return {
      foreground: getComputedStyle(button).color,
      background: getComputedStyle(document.body).backgroundColor,
      frameStroke: getComputedStyle(frame).strokeWidth,
      frame: box(frame),
      bar: {
        x1: bar.x1.baseVal.value, x2: bar.x2.baseVal.value, width: lineStyle.strokeWidth,
        visible: lineStyle.display !== 'none' && bar.getBoundingClientRect().height > 0,
      },
      fill: box(fill),
      fillVisible: fillStyle.display !== 'none' && fill.getBoundingClientRect().width > 0,
      fillColor: fillStyle.fill,
    }
  })
  const x = side === 'left' ? 5 : 11
  assert.equal(icon.frameStroke, '1.5px')
  assert.deepEqual(icon.bar, { x1: x, x2: x, width: '1.5px', visible: !open })
  assert.equal(icon.fillVisible, open)
  assert.equal(icon.fillColor, open ? icon.foreground : 'none')
  if (!open) return

  // 外框内缘 x=2.5..13.5、y=3.5..12.5；填色块向内缩 1px 勾出外框边线，左栏 x=3.5..7、右栏 x=9..12.5。
  const { fill, frame, foreground, background } = icon
  assert.equal(fill.width, 3.5)
  assert.equal(fill.height, 7)
  assert.equal(fill.y - frame.y, 1.75)
  assert.equal((frame.y + frame.height) - (fill.y + fill.height), 1.75)
  if (side === 'left') {
    assert.equal(fill.x - frame.x, 1.75)
    assert.equal(fill.x + fill.width, 7)
  } else {
    assert.equal((frame.x + frame.width) - (fill.x + fill.width), 1.75)
    assert.equal(fill.x, 9)
  }

  // 解码实绘 PNG：验证实心块、留空区及色块与外框间的勾边分隔；右栏按 x=8 镜像取样。
  await toggle.page().mouse.move(660, 240)
  const png = await toggle.locator('svg').screenshot({
    path: path.join(path.dirname(output), `files-toggle-${side}.png`), scale: 'css',
  })
  const pixels = await paintedPixels(toggle.page(), png)
  assert.equal(pixels.length, 16 * 16 * 4)
  assert.notEqual(foreground, background)
  const rgbAt = (px, py) => {
    const offset = (py * 16 + px) * 4
    return `rgb(${pixels.slice(offset, offset + 3).join(', ')})`
  }
  for (let y = 5; y <= 10; y++) {
    for (const col of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const px = side === 'left' ? col : 15 - col
      assert.equal(rgbAt(px, y), col <= 6 ? foreground : background, `${side} 栏图标像素 (${px}, ${y})`)
    }
    // 色块与外框之间留有 1px 背景边线，紧邻外框内缘的两列不能粘成纯前景色。
    for (const gapCol of [2, 3]) {
      const px = side === 'left' ? gapCol : 15 - gapCol
      assert.notEqual(rgbAt(px, y), foreground, `${side} 栏图标外框与色块间应保留勾边 (${px}, ${y})`)
    }
  }
  for (const col of [4, 5, 6]) {
    const px = side === 'left' ? col : 15 - col
    for (const gapRow of [3, 4, 11, 12]) {
      assert.notEqual(rgbAt(px, gapRow), foreground, `${side} 栏图标上下外框与色块间应保留勾边 (${px}, ${gapRow})`)
    }
  }
  console.log(`[PASS] ${side} 栏展开：x=${fill.x}..${fill.x + fill.width}（内缩 1px 勾边）；实心 ${foreground}，留空 ${background}`)
}

const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 780 }, reducedMotion: 'reduce' })
  await page.setContent(`<style>
    body { --vscode-font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
      --vscode-editor-background: #1e1e1e; --vscode-editor-foreground: #dedede;
      --vscode-sideBar-background: #242424; --vscode-sideBar-foreground: #ddd;
      --vscode-panel-border: #393939; --vscode-list-activeSelectionBackground: #264f78;
      --vscode-list-activeSelectionForeground: #fff; --vscode-list-hoverBackground: #303030;
      --vscode-list-dropBackground: #314963;
      --vscode-focusBorder: #007fd4; --vscode-descriptionForeground: #a5a5a5;
      --vscode-editorHoverWidget-background: #282828; --vscode-textLink-foreground: #4daafc;
      --vscode-gitDecoration-addedResourceForeground: #81c68a;
      --vscode-menu-background: #2e3033; --vscode-errorForeground: #f48771;
      --vscode-charts-orange: #e49933; --vscode-gitDecoration-modifiedResourceForeground:#e1c064;
      --vscode-gitDecoration-untrackedResourceForeground:#73c991; }
    </style><div id="app"></div>`)
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await page.route('https://local-resource.example/note.png', route =>
    route.fulfill({ contentType: 'image/png', path: path.join(root, 'media', 'vsidian-icon.png') }))
  await loadFixtureScript(page, output)
  const send = (message) => page.evaluate((value) => window.filesReceive(value), message)
  const layout = (width = 280, openedHeight = null) => send({ kind: 'workspaceFiles.layout', layout: { width, openedHeight } })
  const state = (open, customEntries = entries, customTabs = tabs) => send({
    kind: 'workspaceFiles.snapshot', open, loading: false, canCreate: open,
    entries: open ? customEntries : [], tabs: open ? customTabs : [],
  })
  const lastMessage = () => page.evaluate(() => window.messages.filter(m => m.kind.startsWith('workspaceFiles.')).at(-1))
  const waitMessage = message => page.waitForFunction(expected => {
    const last = window.messages.filter(m => m.kind.startsWith('workspaceFiles.')).at(-1)
    return JSON.stringify(last) === JSON.stringify(expected)
  }, message, { timeout: 2000 })
  const left = page.locator('.vsidian-file-sidebar')
  const leftToggle = page.locator('.vsidian-file-sidebar-toggle')
  const rightToggle = page.locator('.vsidian-sidebar-toggle')
  const main = page.locator('.vsidian-main')

  assert.equal(await leftToggle.count(), 1, '主顶栏左端必须有左侧栏开关')
  assert.equal(await leftToggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await leftToggle.getAttribute('aria-label'), zhCn['workspaceFiles.expand'])
  assert.equal(await left.locator('button:visible').count(), 0, '收起的栏不能露出新建按钮')
  assert.equal((await main.boundingBox()).x, 0)
  await assertToggleIcon(leftToggle, 'left', false)
  await assertToggleIcon(rightToggle, 'right', false)
  assert.ok((await leftToggle.boundingBox()).x < (await page.locator('.vsidian-settings-toggle').boundingBox()).x)

  await leftToggle.click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.toggle' })
  await state(true)
  const workspace = left.locator('.vsidian-file-workspace')
  const editors = left.locator('.vsidian-file-opened')
  const header = workspace.locator('.vsidian-file-section-actions')
  const tabActions = editors.locator('.vsidian-file-section-actions')
  const opacity = el => el.evaluate(node => Number(getComputedStyle(node).opacity), undefined, { timeout: 1500 })
  assert.equal(zhCn['workspaceFiles.opened'], '打开的编辑器')
  assert.equal(await left.locator('.vsidian-file-sidebar-header [role=tab]').count(), 2)
  assert.equal(await left.getByRole('tab', { name: '文件' }).getAttribute('aria-selected'), 'true')
  await left.getByRole('tab', { name: '源代码管理' }).click()
  await waitMessage({ kind: 'workspaceFiles.scm', action: 'git' })
  const repo = { id: 'a', name: '毕业论文', path: '/notes/毕业论文', branch: 'master', upstream: 'origin/master',
    ahead: 1, behind: 0, draft: '', draftVersion: 0, busy: false, revision: 'r', folded: [], changes: [
      { id: 's', group: 'index', path: '研究/绪论.md', status: 'M' },
      { id: 'w', group: 'work', path: '研究/绪论.md', status: 'M' },
      { id: 'u', group: 'work', path: '摘要.md', status: 'U' },
    ] }
  const hash = '8e59d8e8af831aa93c6a38fda3975b5db33160c1'
  const history = ['合并 `delta` [章节][ref]', '补充实验数据', '修正摘要', '整理参考文献', '添加图表', '初始化笔记库'].map((summary, i) => ({
    hash: i === 0 ? hash : String(i), parents: [['1','2'],['3'],['4'],['4'],['5'],[]][i], summary,
    refs: i === 0 ? ['master'] : [], current: i === 0, direction: i === 0 ? 'out' : undefined,
  }))
  history[0].referenceDefinitions = { REF: { href: 'https://example.org/chapters', title: '当前章节' } }
  const gitState = { active: true, count: 2, status: 'ready', repos: [repo, { ...repo, id: 'b', name: 'CirFix', changes: [], folded: ['repo'] }],
    graph: { repo: 'a', pinned: false, commits: history, more: false }, folded: [], scroll: [0, 0] }
  const showGit = () => send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false, entries: [], tabs: [], scm: gitState })
  await showGit()
  const scm = left.locator('.vsidian-scm')
  assert.equal(await workspace.isVisible(), false)
  assert.equal(await left.locator('.vsidian-scm-count').innerText(), '2')
  assert.equal(await scm.locator('.vsidian-scm-file').count(), 3)
  await assertUnframedIcons(scm)
  assert.equal(await scm.locator('.vsidian-scm-commit-row > svg > circle:first-of-type').count(), history.length)
  assert.deepEqual(await scm.locator('.vsidian-scm-commit-row .vsidian-scm-link').allTextContents(), ['章节'],
    '未展开的摘要也能解析提交正文里的引用定义')
  const palette = await page.addStyleTag({ content: `body {
    --vscode-scmGraph-historyItemRefColor: #58a6ff; --vscode-scmGraph-historyItemRemoteRefColor: #b180d7;
    --vscode-scmGraph-foreground1: #ffb000; --vscode-scmGraph-foreground2: #dc267f;
  }` })
  const series = [
    ['整理实验记录', ['1']], ['合并实验脚本', ['5', '2']], ['统一术语', ['3']], ['重构主脚本', ['4']],
    ['建立脚本组', ['5']], ['合并采样修复', ['8','6']], ['校验采样窗口', ['7']], ['补充方法说明', ['8']], ['初始化', []],
  ].map(([summary, parents], i) => ({
    summary, parents, hash: String(i), direction: i < 5 ? 'out' : undefined, current: i === 0,
    refs: i === 0 ? ['master'] : i === 5 ? ['origin/HEAD', 'origin/master'] : [],
  }))
  const showSeries = expanded => send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false,
    entries: [], tabs: [], scm: { ...gitState, repos: [{ ...repo, ahead: 5 }],
      graph: { ...gitState.graph, commits: series, upstreamHash: '5', expanded } } })
  await showSeries()
  const rows = scm.locator('.vsidian-scm-commit-row')
  await scm.locator('.vsidian-scm-graph .vsidian-scm-list').screenshot({
    path: artifactPath(root, 'workspaceFiles/scm-upstream.jpg'), quality: 88 })
  const colors = await rows.evaluateAll(nodes => nodes.map(row => getComputedStyle(row.querySelector('circle')).stroke))
  const local = 'rgb(88, 166, 255)', yellow = 'rgb(255, 176, 0)', remote = 'rgb(177, 128, 215)', pink = 'rgb(220, 38, 127)'
  assert.deepEqual(colors, [local, local, yellow, yellow, yellow, remote, pink, pink, remote])
  assert.deepEqual(await rows.nth(3).locator(':scope > svg path').evaluateAll(paths => paths
    .filter(p => p.getBoundingClientRect().height === 24).map(p => getComputedStyle(p).stroke)),
    [local], '本地支线旁的主线保留到断口前')
  const upstreamBadge = rows.nth(5).locator('.vsidian-scm-ref')
  assert.equal(await upstreamBadge.innerText(), 'origin/master')
  assert.equal(await upstreamBadge.evaluate(el => getComputedStyle(el).backgroundColor), remote)
  for (const [i, y] of [[4, 21], [5, 2]]) {
    const rail = rows.nth(i).locator(':scope > svg')
    const pixels = await paintedPixels(page, await rail.screenshot({ scale: 'css' }))
    const width = pixels.length / 4 / 24
    const line = pixels.slice(y * width * 4, (y + 1) * width * 4)
    assert.ok(line.every((v, x) => v === line[x % 4]), '未推送末行和上游首行之间不应有连线')
  }
  await showSeries('4')
  assert.equal(await scm.locator('.vsidian-scm-continuation').count(), 0, '展开未推送末行不能复接上游')
  await showSeries('5')
  assert.deepEqual(await scm.locator('.vsidian-scm-continuation').evaluateAll(lines =>
    lines.map(line => getComputedStyle(line).backgroundColor)), [remote, pink], '展开合并行沿用实际的远程色和新支线色')
  // 支线从上游的旧提交分出，先占第二列；上游的第一父链汇入时保留列，接续远程色。
  const joining = [
    ['合并本地章节', ['2', '1']], ['补充引用', ['3']], ['整理目录', ['3']], ['初稿', ['4']], ['初始化', []],
  ].map(([summary, parents], i) => ({
    hash: String(i), summary, parents, current: i === 0, direction: i < 2 ? 'out' : undefined,
    refs: i === 0 ? ['master'] : i === 2 ? ['origin/master'] : [],
  }))
  for (const more of [true, false]) {
    await send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false, entries: [], tabs: [],
      scm: { ...gitState, repos: [{ ...repo, ahead: 2 }], graph: { ...gitState.graph,
        commits: more ? joining.slice(0, 3) : joining, upstreamHash: '2', more, expanded: '2',
        nextCommit: more ? { hash: '3', current: false } : undefined } } })
    const joiningLine = scm.locator('.vsidian-scm-continuation')
    assert.deepEqual(await joiningLine.evaluateAll(lines => lines.map(line => getComputedStyle(line).backgroundColor)),
      [remote], '上游展开续线不能继承先到达共同祖先列的支线色')
    if (!more) {
      assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(row => getComputedStyle(row.querySelector('circle')).stroke)),
        [local, yellow, remote, remote, remote], '共同祖先及更早的历史应保留远程色')
      assert.ok(await joiningLine.evaluate(line => {
        const r = line.getBoundingClientRect()
        const path = line.parentElement.nextElementSibling.querySelector('svg path')
        return r.left + r.width / 2 === path.getBoundingClientRect().left &&
          getComputedStyle(line).backgroundColor === getComputedStyle(path).stroke
      }), '展开续线与共同祖先入线同列同色')
    }
  }
  // 远程分支合并后，本地 HEAD 在第二列。页尾展开时也必须按下一行入线取色。
  const incoming = [
    ['远程合并', ['a', 'b']], ['支线更新', ['head']], ['主线更新', ['head']], ['本地版本', []],
  ].map(([summary, parents], i) => ({
    hash: ['remote', 'b', 'a', 'head'][i], summary, parents, current: i === 3,
    refs: i === 0 ? ['origin/master'] : i === 3 ? ['master'] : [], direction: i < 3 ? 'in' : undefined,
  }))
  for (const more of [true, false]) {
    await send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false, entries: [], tabs: [],
      scm: { ...gitState, repos: [{ ...repo, ahead: 0, behind: 3 }], graph: { ...gitState.graph,
        commits: more ? incoming.slice(0, 3) : incoming, upstreamHash: 'remote', more, expanded: 'a',
        nextCommit: more ? { hash: 'head', current: true } : undefined } } })
    const lines = scm.locator('.vsidian-scm-continuation')
    assert.deepEqual(await lines.evaluateAll(nodes => nodes.map(line => getComputedStyle(line).backgroundColor)),
      [local], '传入合并汇入本地 HEAD 时，展开区只保留本地色续线，翻页前后相同')
    if (!more) {
      assert.ok(await lines.evaluate(line => {
        const next = line.parentElement.nextElementSibling.querySelector('svg path')
        const r = line.getBoundingClientRect(), edge = next.getBoundingClientRect()
        return r.bottom === edge.top && r.left + r.width / 2 === edge.left &&
          getComputedStyle(line).backgroundColor === getComputedStyle(next).stroke
      }), '续线应与本地 HEAD 的实际入线同列、同色、首尾相接')
    }
  }
  await palette.evaluate(el => el.remove())
  await showGit()
  await scm.locator('[data-action=pickRepo]').click()
  assert.equal((await lastMessage()).action, 'pickRepo')
  await scm.locator('.vsidian-scm-file').nth(1).click({ modifiers: ['Control'] })
  assert.deepEqual((await lastMessage()).ids, ['w'])
  assert.equal((await lastMessage()).beside, true)
  const input = scm.locator('textarea:visible').first()
  const messageHint = scm.locator('.vsidian-scm-placeholder').first()
  await send({ kind: 'workspaceFiles.layout', layout: { width: 200, openedHeight: null } })
  const checkEmptyMessage = async () => {
    assert.deepEqual(await input.evaluate(el => {
      return {
        height: el.offsetHeight, horizontalBar: el.offsetHeight - el.clientHeight > 2,
        verticalBar: el.offsetWidth - el.clientWidth > 2,
      }
    }), { height: 28, horizontalBar: false, verticalBar: false }, '窄栏中的空提交框不能出现横向或纵向滚动条')
    const fullLabel = zhCn['scm.message'].replace('{branch}', 'master')
    assert.equal(await input.getAttribute('aria-label'), fullLabel)
    assert.equal(await messageHint.textContent(), fullLabel)
    assert.ok(await messageHint.evaluate(el => {
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && el.scrollWidth > el.clientWidth && style.textOverflow === 'ellipsis' &&
        style.whiteSpace === 'nowrap' && style.overflowX === 'hidden' &&
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el.previousElementSibling
    }), '提示文字单行省略，点击仍命中输入框')
    // 只截提示的文字区域，不把边框或底下的输入框当作文字可见的证据。
    const pixels = await paintedPixels(page, await messageHint.screenshot({ scale: 'css' }))
    const reds = pixels.filter((_, i) => i % 4 === 0)
    assert.ok(Math.max(...reds) - Math.min(...reds) > 40, '空提交框内应有清晰可见的提示文字')
  }
  await left.screenshot({ path: artifactPath(root, 'workspaceFiles/scm-placeholder.jpg'), quality: 90 })
  await checkEmptyMessage()
  await input.focus()
  await checkEmptyMessage()
  await send({ kind: 'workspaceFiles.layout', layout: { width: 280, openedHeight: null } })
  await input.fill('docs: 更新实验分析')
  assert.ok(await messageHint.isHidden())
  await showGit()
  assert.equal(await input.inputValue(), 'docs: 更新实验分析', '旧快照不得清掉刚输入的草稿')
  repo.draft = 'docs: 更新实验分析'
  repo.draftVersion = 1
  await showGit()
  assert.equal(await input.evaluate(el => el === document.activeElement), true)
  await input.press('Control+Enter')
  assert.equal((await lastMessage()).action, 'commit')
  assert.equal((await lastMessage()).repo, 'a')
  const gitHandle = scm.locator('[role=separator]')
  const gripPos = await gitHandle.boundingBox()
  const splitCount = () => page.evaluate(() => window.messages.filter(m => m.action === 'split').length)
  const initialSplits = await splitCount()
  await page.mouse.move(gripPos.x + 20, gripPos.y + 3)
  await page.mouse.down()
  await page.mouse.move(gripPos.x + 20, gripPos.y + 38)
  await page.mouse.down({button:'right'})
  await page.mouse.up({button:'right'})
  await page.mouse.up()
  assert.equal(await splitCount(),initialSplits,'Git 分隔条混按必须取消，不提交尺寸')
  assert.equal((await gitHandle.boundingBox()).y,gripPos.y)
  repo.conflict = { token: 'test-version', texts: ['另一份内容',repo.draft] }
  await showGit()
  assert.equal(await input.inputValue(), repo.draft)
  assert.ok(await scm.locator('[data-action=commit]').first().isDisabled())
  await left.screenshot({ path: artifactPath(root, 'workspaceFiles/scm-recovery.jpg'), quality: 82 })
  await scm.locator('.vsidian-scm-recovery button').nth(1).click()
  assert.equal((await lastMessage()).action,'resolveDraft')
  delete repo.conflict
  await showGit()
  await scm.locator('[data-action=pickBranch]').focus()
  await page.keyboard.press('Enter')
  assert.equal((await lastMessage()).action, 'pickBranch')
  await page.mouse.move(400, 200)
  await left.screenshot({ path: artifactPath(root, 'workspaceFiles/scm.jpg'), quality: 80 })
  await scm.locator('.vsidian-scm-file').nth(1).press('Space')
  await scm.locator('.vsidian-scm-file').nth(2).click({ modifiers: ['Shift'] })
  await scm.locator('.vsidian-scm-change').nth(2).hover()
  await scm.locator('.vsidian-scm-change').nth(2).locator('[data-action=stage]').click()
  assert.deepEqual((await lastMessage()).ids, ['w', 'u'])
  await scm.locator('[role=separator]').press('ArrowDown')
  assert.equal((await lastMessage()).action, 'split')
  const summary = scm.locator('.vsidian-scm-commit-row').first()
  const block = page.locator('.vsidian-scm-preview')
  const preview = {
    author: 'ONEGAYI', date: '2026-12-13T19:12:16+08:00',
    stats: { files: 2, insertions: 259, deletions: 246 }, github: 'https://github.com/owner/notes/commit/' + hash,
    message: history[0].summary + '\n\n## 事件追踪\n\n- **合并**两条分支\n- 对比 `pulse` 和 `delta`\n\n' +
      '> [ref]:\n> https://example.org/chapters "当前章节"\n>\n> 保留原始数据\n\n' +
      '[ref]: https://example.org/archive "归档"\n\n[实验**记录**](https://example.org/log "脉冲追踪")\n\n```ts\nconst delta = 1\n```',
  }
  const details = { shallow: false, files: [{ path: '数据/实验记录.md', status: 'M' }, { path: '正文.md', status: 'A' }] }
  const previewCount = () => page.evaluate(() => window.messages.filter(m => m.action === 'preview').length)
  const hoverCommit = async row => {
    const count = await previewCount()
    await row.hover()
    await page.waitForFunction(n => window.messages.filter(m => m.action === 'preview').length > n, count, { timeout: 2000 })
    return page.evaluate(() => window.messages.filter(m => m.action === 'preview').at(-1))
  }
  const reply = (request, data = preview) => send({ kind: 'workspaceFiles.commitPreview', reqId: request.reqId,
    hash: request.hash, preview: data })
  const original = await summary.boundingBox()
  const other = scm.locator('.vsidian-scm-commit-row').nth(1)
  await reply(await hoverCommit(other), { ...preview, message: '另一条提交' })
  const request = await hoverCommit(summary)
  assert.equal(request.hash, hash)
  await reply(request)
  assert.equal(await summary.getAttribute('aria-expanded'), 'false')
  assert.equal(await scm.locator('.vsidian-scm-history-file').count(), 0)
  assert.deepEqual(await summary.boundingBox(), original, '悬停不改变图表布局')
  assert.ok((await block.boundingBox()).x >= (await left.boundingBox()).width, '宽窗浮层在左栏外')
  assert.match(await block.innerText(), /ONEGAYI[\s\S]*2 个文件[\s\S]*259[\s\S]*246[\s\S]*master/)
  await summary.click()
  assert.equal((await lastMessage()).action, 'details')
  // 先完成从提交行到浮层的真实移入。重绘列表会触发行离场，不能把多次
  // Playwright 往返塞进产品的 200ms 关闭窗口。快照后仍要验证可悬停与命中。
  await block.evaluate(el => {
    el.addEventListener('mouseenter', event => {
      window.previewEntered = event.isTrusted && el.contains(document.elementFromPoint(event.clientX, event.clientY))
    }, { once: true })
  })
  await block.hover()
  assert.equal(await page.evaluate(() => window.previewEntered), true, '真实鼠标从提交行进入预览并命中卡片')
  const expandedGraph = { ...gitState, graph: { ...gitState.graph, expanded: hash, details } }
  const showDetails = () => send({ kind: 'workspaceFiles.snapshot', open: true, loading: false,
    canCreate: false, entries: [], tabs: [], scm: expandedGraph })
  await showDetails()
  const files = scm.locator('.vsidian-scm-history-file')
  assert.deepEqual(await files.locator('.vsidian-file-name').allTextContents(), ['实验记录.md', '正文.md'])
  assert.equal(await summary.getAttribute('aria-expanded'), 'true')
  assert.equal(await scm.locator('.vsidian-scm-body, [data-action=copyHash]').count(), 0, '只展开更改，不挤入提交消息')
  assert.ok(await files.first().evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + 45, r.y + 12))
  }), '首个历史文件可直接命中')
  await block.hover()
  assert.deepEqual(await block.locator('li code').allTextContents(), ['pulse', 'delta'], '提交正文渲染列表与行内代码')
  assert.deepEqual(await scm.locator('.vsidian-scm-commit-row code').allTextContents(), ['delta'])
  assert.equal(await block.locator('h2').innerText(), '事件追踪')
  assert.equal(await block.locator('li strong').innerText(), '合并')
  assert.equal(await block.locator('li').first().evaluate(el => getComputedStyle(el).listStyleType), 'disc', '不能沿用文件树的无标记列表')
  assert.equal(await block.locator('blockquote').innerText(), '保留原始数据')
  assert.match(await block.locator('pre code').innerText(), /const delta = 1/)
  const hashText = block.getByText(hash, { exact: true })
  const copyHash = block.locator('[data-action=copyHash]')
  const assertHashRow = async (narrow = false) => {
    assert.ok(await hashText.evaluate((el, narrow) => {
      const style = getComputedStyle(el)
      return (!narrow || el.scrollWidth > el.clientWidth) && style.whiteSpace === 'nowrap' &&
        style.textOverflow === 'ellipsis' && style.overflowX === 'hidden'
    }, narrow), '哈希必须单行显示，窄窗省略且保留原文')
    const label = await hashText.boundingBox()
    const btn = await copyHash.boundingBox()
    assert.ok(btn.x >= label.x + label.width - 1 && Math.abs(btn.y + btn.height / 2 - label.y - label.height / 2) < 1)
    assert.ok(await copyHash.evaluate(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }), '窄栏中按钮在哈希右侧且可命中')
  }
  await assertHashRow()
  await page.screenshot({ path: artifactPath(root, 'workspaceFiles/scm-details.jpg'), quality: 82,
    clip: { x: 0, y: 270, width: 915, height: 510 } })
  const hoverTip = async (target, text) => {
    await target.hover()
    await page.waitForFunction(value => document.querySelector('.vsidian-tooltip--shown .vsidian-tooltip-text')?.textContent === value,
      text, { timeout: 2500 })
  }
  // 只在悬停场景装配真实提示，避免键盘焦点提示覆盖其他场景的下一行。
  await page.evaluate(() => { window.disposeTips = window.installTooltipCard() })
  await hoverTip(hashText, hash)
  assert.match(zhCn['scm.copyHash'], /点击.*完整.*Ctrl.*点击.*8 位/)
  await hoverTip(copyHash, zhCn['scm.copyHash'])
  await copyHash.click()
  await copyHash.click({ modifiers: ['Control'] })
  const webLink = block.getByRole('link', { name: '实验记录' })
  assert.equal(await summary.locator('a').count(), 0, '摘要内不能嵌套可点击的链接')
  const chapterTip = '章节 · 当前章节 · https://example.org/chapters'
  assert.deepEqual(await block.locator('.vsidian-scm-body a').evaluateAll(links => links.map(link => link.dataset.tooltip)),
    [chapterTip, '实验记录 · 脉冲追踪 · https://example.org/log'])
  await hoverTip(summary.getByText('章节', { exact: true }), chapterTip)
  await hoverTip(block.getByRole('link', { name: '章节' }), chapterTip)
  await hoverTip(webLink, '实验记录 · 脉冲追踪 · https://example.org/log')
  assert.equal(await page.evaluate(() => window.messages.some(m => m.kind === 'link.activate')), false)
  await page.screenshot({ path: artifactPath(root, 'workspaceFiles/scm-link.jpg'), quality: 88,
    clip: { x: 0, y: 260, width: 915, height: 520 } })
  await page.evaluate(() => window.disposeTips())
  assert.deepEqual(await page.evaluate(() => window.messages.filter(m => m.kind === 'clipboard.write').map(m => m.text)),
    [hash, hash.slice(0, 8)], '点击复制完整哈希，Ctrl+点击只复制前 8 位')
  assert.equal(await block.locator('[title]').count(), 0)
  await block.getByRole('link', { name: '章节' }).click()
  assert.equal(await page.evaluate(() => window.messages.filter(m => m.kind === 'link.activate').at(-1)?.href), 'https://example.org/chapters')
  await webLink.click()
  assert.equal(await page.evaluate(() => window.messages.filter(m => m.kind === 'link.activate').at(-1)?.href), 'https://example.org/log')
  await block.getByText('在 GitHub 上打开').click()
  assert.equal(await page.evaluate(() => window.messages.filter(m => m.kind === 'link.activate').at(-1)?.href), preview.github)
  await page.keyboard.press('Escape')
  assert.ok(await block.isHidden())
  await reply(await hoverCommit(summary))
  assert.ok(await block.isVisible())
  const otherRequest = await hoverCommit(other)
  await reply(otherRequest, { ...preview, message: '另一条提交' })
  await reply(request)
  assert.equal(await block.locator('.vsidian-scm-body').innerText(), '另一条提交', '旧回包不能覆盖当前悬停行')
  assert.equal(await summary.getAttribute('aria-expanded'), 'true')
  await files.first().click({ modifiers: ['Control'] })
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.scm', action: 'historyDiff', repo: 'a',
    revision: 'r', hash, index: 0, beside: true })
  await block.waitFor({ state: 'hidden', timeout: 1500 })
  await summary.click()
  assert.equal((await lastMessage()).action, 'details')
  await showGit()
  assert.equal(await files.count(), 0)
  assert.equal(await summary.getAttribute('aria-expanded'), 'false')
  await page.mouse.move(1100, 500)
  await block.waitFor({ state: 'hidden', timeout: 1500 })
  const countBeforeFocus = await previewCount()
  await page.keyboard.press('Tab')
  await page.waitForFunction(n => window.messages.filter(m => m.action === 'preview').length > n, countBeforeFocus, { timeout: 2000 })
  await reply(await lastMessage())
  await page.keyboard.press('Tab')
  assert.ok(await block.evaluate(el => el === document.activeElement), '从提交行按 Tab 可进入浮层')
  await page.keyboard.press('Escape')
  assert.ok(await other.evaluate(el => el === document.activeElement), '关闭浮层后焦点回到当前提交')
  const continuation = async () => {
    await send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false, entries: [], tabs: [],
      scm: { ...expandedGraph, graph: { ...expandedGraph.graph, expanded: '3' } } })
    const lines = await scm.locator('.vsidian-scm-continuation').evaluateAll(nodes => nodes.map(line => {
      const r = line.getBoundingClientRect()
      const block = line.parentElement
      const next = block.nextElementSibling.querySelector('circle')
      const dot = next.getBoundingClientRect()
      return {
        connected: r.top === block.previousElementSibling.getBoundingClientRect().bottom &&
          r.bottom === block.nextElementSibling.getBoundingClientRect().top && r.left + r.width / 2 === dot.left + dot.width / 2,
        color: getComputedStyle(line).backgroundColor, next: getComputedStyle(next).stroke,
      }
    }))
    assert.deepEqual(lines, [{ connected: true, color: 'rgb(228, 153, 51)', next: 'rgb(228, 153, 51)' }],
      '分支汇合后，展开区同一目标列仅保留一条与下一行连续同色的线')
    await showGit()
  }
  const theme = await page.addStyleTag({content: `body {
    --vscode-sideBar-background: #f9f9fb; --vscode-editor-background: #fff; --vscode-sideBar-foreground: #222;
    --vscode-editor-foreground: #222; --vscode-editorHoverWidget-background: #f9f9fb; --vscode-textLink-foreground: #0067c0;
    --vscode-gitDecoration-addedResourceForeground:#14733b; --vscode-gitDecoration-deletedResourceForeground:#bf2020;
    --vscode-focusBorder: #0067c0; --vscode-descriptionForeground:#565656; --vscode-panel-border:#e3e3e3;
    --vscode-list-hoverBackground:#e3e4e6; --vscode-charts-orange:#d67900;
    --vscode-gitDecoration-modifiedResourceForeground:#756e00; --vscode-gitDecoration-untrackedResourceForeground:#14733b; }` })
  await send({ kind: 'workspaceFiles.layout', layout: { width: 334, openedHeight: null } })
  const moreRows = ['CONTRACT.md','ISSUES.md','README.md','glitch-ledger.md'].map((name,i) =>
    ({ id:'f'+i, path:'研究/原始资料/'+name, status:'M', group:'work' }))
  repo.changes.push(...moreRows)
  repo.revision = 'updated'
  gitState.count += moreRows.length
  await showGit()
  await scm.locator('.vsidian-scm-change').nth(2).hover()
  await left.screenshot({ path: artifactPath(root, 'workspaceFiles/scm-light.jpg'), quality: 82 })
  await send({ kind: 'workspaceFiles.layout', layout: { width: 200, openedHeight: null } })
  for (const name of ['pickRepo','pickBranch','locate','fetch','pull','push']) {
    assert.ok(await scm.locator('[data-action=' + name + ']').evaluate(btn => {
      const r = btn.getBoundingClientRect()
      return btn.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }), '最窄栏图表工具可用：' + name)
  }
  const longMessage = 'docs: ' + '更新实验分析'.repeat(6) + '\n\n' + 'delta'.repeat(30)
  await input.fill(longMessage)
  assert.equal(await input.inputValue(), longMessage)
  assert.ok(await input.evaluate(el => el.offsetHeight === 108 && el.scrollHeight > el.clientHeight &&
    el.scrollWidth <= el.clientWidth && getComputedStyle(el).overflowY === 'auto'), '长草稿折行并可以纵向滚动')
  await input.fill('')
  await checkEmptyMessage()
  await page.setViewportSize({ width: 440, height: 740 })
  const showGraphOnly = graph => send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false,
    entries: [], tabs: [], scm: { ...gitState, folded: ['changes'], graph } })
  await showGraphOnly(gitState.graph)
  await reply(await hoverCommit(summary))
  assert.ok(await block.isVisible())
  await summary.click()
  await showGraphOnly(expandedGraph.graph)
  assert.ok(await files.first().evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }), '窄窗浮层不遮住刚展开的更改')
  await files.first().click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.scm', action: 'historyDiff', repo: 'a',
    revision: 'updated', hash, index: 0, beside: false })
  await showGraphOnly(gitState.graph)
  const pending = await hoverCommit(summary)
  await summary.click()
  await showGraphOnly(expandedGraph.graph)
  await reply(pending)
  assert.ok(await block.isHidden(), '窄窗点击后，迟到的预览不能重新覆盖文件列表')
  await page.mouse.move(380, 520)
  await page.setViewportSize({ width: 330, height: 620 })
  await showDetails()
  await reply(await hoverCommit(summary), { ...preview, message: preview.message + '\n\n' + '- 逐项检查每一条记录。\n'.repeat(24) })
  await block.hover()
  await block.locator('[data-action=copyHash]').scrollIntoViewIfNeeded()
  await assertHashRow(true)
  assert.equal(await block.evaluate(el => getComputedStyle(el).color), 'rgb(34, 34, 34)')
  assert.ok(await block.evaluate(el => {
    const r = el.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.scrollTop > 0
  }), '窄屏浮层留在视口内，长消息可以滚到末尾')
  await page.screenshot({ path: artifactPath(root, 'workspaceFiles/scm-details-narrow.jpg'), quality: 82 })
  await page.keyboard.press('Escape')
  const imageRequests = []
  await page.route('https://example.org/a.png', route => {
    imageRequests.push(route.request().url())
    return route.fulfill({ status: 404 })
  })
  preview.message = '<img src=x onerror=alert(1)>\n\n![示意图](https://example.org/a.png)\n\n' +
    '[命令](command:bad) [文件](file:///test) [迁移说明](docs/migration.md)\n\n```\n' + 'x'.repeat(150) + '\n```'
  await reply(await hoverCommit(summary))
  const messageBody = block.locator('.vsidian-scm-body')
  assert.equal(await messageBody.locator('img, a, [onerror]').count(), 0, '提交消息不加载图片、执行 HTML 或激活非网页链接')
  assert.match(await messageBody.innerText(), /<img src=x onerror=alert\(1\)>/)
  assert.match(await messageBody.innerText(), /示意图/)
  assert.ok((await messageBody.innerText()).includes('docs/migration.md'), '不能打开本地链接时仍保留目标路径')
  assert.ok(await block.evaluate(el => el.scrollWidth <= el.clientWidth), '200px 宽度下长代码不撑出详情')
  await page.setViewportSize({ width: 1440, height: 780 })
  await block.waitFor({ state: 'hidden', timeout: 1500 })
  console.log('[PASS] Git 悬停预览与展开更改独立，Markdown、窄屏滚动、过期响应与全长/短哈希复制')
  await theme.evaluate(style => style.remove())
  await send({ kind: 'workspaceFiles.layout', layout: { width: 280, openedHeight: null } })
  await continuation()
  gitState.graph.commits = Array.from({ length:120 }, (_,i) => ({
    hash: String(i), parents: i === 119 ? [] : [String(i+1)], current:i === 96, refs:[], summary:'修改 ' + i,
  }))
  gitState.graph.restore = { token:'next-page', hash:'96',offset:4 }
  await showGit()
  const activeRevision = scm.locator('.vsidian-scm-commit-row[aria-current=true]')
  assert.ok(await activeRevision.evaluate(row => {
    const r = row.getBoundingClientRect()
    return row.contains(document.elementFromPoint(r.left + 20,r.top + 12))
  }), '用提交号恢复大于一页的历史，而不是滚到首屏')
  await scm.locator('.vsidian-scm-graph .vsidian-scm-list').evaluate(list => { list.scrollTop = 90 * 24 + 5 })
  await page.waitForFunction(() => window.messages.some(m => m.action === 'scroll' && m.anchor?.hash === '90' && m.anchor.offset === 5),
    undefined, { timeout: 1500 })
  const graphList = scm.locator('.vsidian-scm-graph .vsidian-scm-list')
  const lastVisibleHash = await graphList.evaluate(list => {
    const bottom = list.getBoundingClientRect().bottom
    return [...list.querySelectorAll('[data-hash]')].filter(row => row.getBoundingClientRect().bottom <= bottom).at(-1).dataset.hash
  })
  const beforeTabScroll = await graphList.evaluate(list => list.scrollTop)
  await graphList.locator('[data-hash="' + lastVisibleHash + '"]').focus()
  await page.keyboard.press('Tab')
  const nextHash = String(Number(lastVisibleHash) + 1)
  await page.waitForFunction(hash => document.activeElement.dataset.hash === hash &&
    window.messages.some(m => m.action === 'preview' && m.hash === hash), nextHash, { timeout: 1800 })
  assert.ok(await graphList.evaluate(list => list.scrollTop) > beforeTabScroll, 'Tab 自动滚动后仍可预览新行')
  await page.keyboard.press('Escape')
  await input.focus()
  const mouseRow = graphList.locator('[data-hash="96"]')
  const at = await mouseRow.boundingBox()
  await reply(await hoverCommit(mouseRow))
  await page.mouse.wheel(0, 72)
  await page.waitForFunction(({ x, y }) => {
    const hash = document.elementFromPoint(x, y)?.closest('[data-hash]')?.dataset.hash
    return hash && hash !== '96' && window.messages.filter(m => m.action === 'preview').at(-1)?.hash === hash
  }, { x: at.x + at.width / 2, y: at.y + at.height / 2 }, { timeout: 2000 })
  assert.ok(await block.isHidden(), '滚轮跨行后，旧卡消失、指针不动也能请求新提交')
  assert.deepEqual(imageRequests, [], '替换图片前也不能加载提交中的远程资源')
  // 变更列表、图表都溢出时，滑块的中心必须交给滚条而非整个侧栏的拖宽手柄。
  repo.changes.push(...Array.from({ length: 16 }, (_, i) => ({ id: 'scroll-' + i, path: i + '.md', status: 'M', group: 'work' })))
  repo.revision = 'overflow'
  await showGit()
  for (const section of ['changes', 'graph']) {
    const region = scm.locator('.vsidian-scm-' + section)
    await region.locator(':scope > header').hover()
    const grip = region.locator('.vsidian-overlay-scrollbar > span')
    await grip.waitFor({ state: 'visible', timeout: 2000 })
    const list = region.locator('.vsidian-scm-list')
    const before = await list.evaluate(el => el.scrollTop)
    const box = await grip.boundingBox({ timeout: 2000 })
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 10, y + (before > 0 ? -20 : 20), { steps: 3 })
    await page.mouse.up()
    assert.notEqual(await list.evaluate(el => el.scrollTop), before, section + ' 滑块中央应可拖动')
    assert.equal((await left.boundingBox()).width, 280, '拖滚条不得改变侧栏宽度')
  }
  const wrapDraft = 'feat: 统一事件主体裁决并补齐稳态核对说明'
  const measureDraft = async width => {
    await send({ kind: 'workspaceFiles.layout', layout: { width, openedHeight: null } })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return input.evaluate(el => [el.offsetHeight, el.scrollHeight <= el.clientHeight])
  }
  await send({ kind: 'workspaceFiles.layout', layout: { width: 480, openedHeight: null } })
  await input.fill(wrapDraft)
  const narrow = await measureDraft(200)
  const wide = await measureDraft(480)
  assert.ok(narrow[0] > 28 && narrow[1], '拖窄后短草稿应自动增高，无需滚动即可看全')
  assert.deepEqual(wide, [28, true], '拖宽后短草稿恢复单行')
  assert.equal(await input.inputValue(), wrapDraft)
  await send({ kind: 'workspaceFiles.layout', layout: { width: 280, openedHeight: null } })
  console.log('[PASS] 左栏双页签、Git 提交框、分组多选、图表连线与窄栏工具')
  await left.getByRole('tab', { name: '文件' }).click()
  await waitMessage({ kind: 'workspaceFiles.scm', action: 'files' })
  await state(true)
  assert.equal(await left.locator('.vsidian-file-section').count(), 2)
  await page.mouse.move(550, 200)
  assert.equal(await opacity(header), 0)
  assert.equal(await opacity(tabActions), 0)
  const editorsTitle = editors.getByRole('button', { name: zhCn['workspaceFiles.opened'], exact: true })
  await editorsTitle.hover()
  assert.equal(await opacity(tabActions), 1)
  assert.equal(await opacity(header), 0)
  for (const action of ['new', 'save', 'close']) {
    await tabActions.getByRole('button', { name: zhCn['workspaceFiles.editors.' + action] }).click()
    assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.editorAction', action, id: tabs[0].id })
  }
  await editorsTitle.click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.fold', section: 'opened', collapsed: true })
  await send({ kind: 'workspaceFiles.snapshot', open: true, canCreate: true, loading: false, entries, tabs,
    folded: { opened: true, workspace: false } })
  assert.equal(await editorsTitle.getAttribute('aria-expanded'), 'false')
  assert.equal(await editors.locator('ul').isVisible(), false)
  assert.equal(await workspace.locator('.vsidian-file-sidebar-scroll').isVisible(), true)
  await editorsTitle.press('Enter')
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.fold', section: 'opened', collapsed: false })
  const foldedRoot = [{ ...entries[0], expanded: false }]
  await state(true, foldedRoot)
  assert.equal(await workspace.locator('.vsidian-file-sidebar-scroll').isVisible(), false)
  assert.equal(await editors.locator('ul').isVisible(), true)
  await page.screenshot({ path: path.join(path.dirname(output), 'files-folded.jpg'), quality: 85,
    clip: { x: 0, y: 0, width: 280, height: 780 } })
  const lastTab = await editors.locator('.vsidian-file-row').last().boundingBox()
  assert.equal((await workspace.boundingBox()).y, lastTab.y + lastTab.height, '工作区收起后，标题应紧跟最后一个打开的文件')
  await layout(280, 200)
  assert.equal((await workspace.boundingBox()).y, lastTab.y + lastTab.height, '折叠时不为记忆的列表高度留白')
  await state(true)
  assert.equal((await editors.locator('ul').boundingBox()).height, 200, '重新展开工作区后恢复列表高度')
  await layout()
  await workspace.getByRole('button', { name: '笔记工作区', exact: true }).hover()
  assert.equal(await opacity(header), 1)
  assert.equal(await opacity(tabActions), 0)
  const refresh = header.getByRole('button', { name: zhCn['workspaceFiles.refresh'] })
  const collapseAll = header.getByRole('button', { name: zhCn['workspaceFiles.collapseAll'] })
  assert.deepEqual(await header.getByRole('button').evaluateAll(buttons => buttons.map(el => el.getAttribute('aria-label'))),
    [zhCn['workspaceFiles.createFile'], zhCn['workspaceFiles.createFolder'], zhCn['workspaceFiles.refresh'], zhCn['workspaceFiles.collapseAll']], '栏头按钮顺序应与参考图一致')
  for (const button of [refresh, collapseAll]) {
    assert.equal(await button.evaluate(el => {
      const svg = el.querySelector('svg')
      const r = svg.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return r.width === 16 && el.contains(hit) && getComputedStyle(svg).stroke !== 'none'
    }), true, '两个动作复用可命中的 16px 栏头图标槽')
  }
  assert.equal(await leftToggle.getAttribute('aria-label'), zhCn['workspaceFiles.collapse'])
  await assertToggleIcon(leftToggle, 'left', true)
  await assertToggleIcon(rightToggle, 'right', false)
  assert.equal(await left.getByText(zhCn['workspaceFiles.title'], { exact: true }).count(), 0, '文件总标题由页签替代')
  assert.equal(await left.getByRole('tab', { name: zhCn['workspaceFiles.title'], exact: true }).isVisible(), true)
  assert.equal(await left.getByText(zhCn['workspaceFiles.opened'], { exact: true }).isVisible(), true)
  const tree = left.locator('.vsidian-file-tree')
  const current = tree.getByRole('button', { name: '随记.md', exact: true })
  assert.equal(await current.getAttribute('aria-current'), 'page')
  assert.equal(await current.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(38, 79, 120)')
  assert.equal(await current.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }), true, '当前文件行必须实际可见且能命中')
  const initialWidth = (await main.boundingBox()).width
  assert.ok(Math.abs((await main.boundingBox()).x - 280) < 1, '主区随左栏实际让位')
  assert.equal((await left.locator('.vsidian-file-sidebar-header').boundingBox()).height,
    (await page.locator('.vsidian-toolbar').boundingBox()).height)

  const dir = tree.getByRole('button', { name: '资料', exact: true })
  const changed = [
    { ...entries[0], git: 'conflict' }, { ...folder, git: 'modified' }, { ...file, git: 'modified' },
    ...['样本.schema.json', '图.excalidraw.md', '研究.canvas', '索引.base', '参考资料.pdf', '原始照片.JPG', '未知.xyzzy']
      .map((name, index) => ({ ...file, name, id: 'sample-' + index, current: false, git: index === 0 ? 'untracked' : undefined })),
  ]
  await state(true, changed, [{ ...tabs[0], git: 'modified' }, { ...tabs[1], git: 'modified' }])
  await page.waitForFunction(() => {
    const icons = [...document.querySelectorAll('.vsidian-file-tree img.vsidian-file-kind-icon')]
    return icons.length === 9 && icons.every(img => img.complete && img.naturalWidth > 0)
  }, undefined, { timeout: 3000 })
  const iconIds = () => tree.locator('img.vsidian-file-kind-icon').evaluateAll(images => images.map(img => {
    const box = img.getBoundingClientRect()
    return box.width === 16 && box.height === 16 && !img.draggable ? img.dataset.icon : null
  }))
  const glyphs = await iconIds()
  assert.equal(new Set(glyphs).size, 9)
  assert.deepEqual(glyphs.slice(1), ['_f_markdown', '_f_json', '_f_excalidraw', '_f_graphviz', '_f_database', '_f_pdf', '_f_image', '_file'])
  // 通用图片片段应装饰正文图，但不能给选中行或普通行的图标加框。
  const noteImage = main.locator('.cm-content .vsidian-image[data-vsidian-img-state="loaded"] > img')
  await noteImage.waitFor({ state: 'visible', timeout: 3000 })
  const addImageFrame = selector => page.addStyleTag({ content: `
    ${selector} {
      background: white !important;
      border: 1px solid #0001 !important;
      border-radius: 4px !important;
      box-shadow: 0 2px 4px #0005 !important;
    }
  ` })
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.move(480, 500)
  for (const light of [false, true]) {
    const color = light ? 'rgb(117, 110, 0)' : 'rgb(225, 192, 100)'
    await page.evaluate(({ light, color }) => {
      const s = document.body.style
      s.setProperty('--vscode-gitDecoration-modifiedResourceForeground', color)
      s.setProperty('--vscode-gitDecoration-untrackedResourceForeground', light ? '#14733b' : '#73c991')
      s.setProperty('--vscode-sideBar-background', light ? '#f9f9fb' : '#242424')
      s.setProperty('--vscode-sideBar-foreground', light ? '#222' : '#ddd')
      s.setProperty('--vscode-descriptionForeground', light ? '#565656' : '#aaa')
      s.setProperty('--vscode-panel-border', light ? '#e3e3e3' : '#393939')
    }, { light, color })
    const title = workspace.locator('.vsidian-file-root')
    assert.equal(await title.locator('.vsidian-file-name').evaluate(el => getComputedStyle(el).color),
      await workspace.evaluate(el => getComputedStyle(el).color), '仓库总标题不跟随后代的 Git 颜色')
    assert.equal(await title.locator('.vsidian-file-git').count(), 0)
    assert.equal(await title.getAttribute('aria-description'), null)
    assert.equal(await dir.locator('.vsidian-file-name').evaluate(el => getComputedStyle(el).color), color)
    assert.equal(await current.locator('.vsidian-file-name').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)')
    assert.deepEqual(await tree.locator('.vsidian-file-git').allTextContents(), ['●', 'M', 'U'])
    assert.deepEqual(await left.locator('.vsidian-file-opened .vsidian-file-git').allTextContents(), ['M', 'M'])
    assert.ok(await left.locator('.vsidian-file-git').evaluateAll(items => items.every(el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.right <= el.parentElement.getBoundingClientRect().right &&
        el.closest('.vsidian-file-row').getBoundingClientRect().right - r.right <= 10 &&
        el.parentElement.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })))
    for (const selector of ['img', '#app img']) {
      const frameStyle = await addImageFrame(selector)
      assert.deepEqual(await noteImage.evaluate(img => {
        const s = getComputedStyle(img)
        return [s.backgroundColor, s.borderWidth, s.borderRadius, s.boxShadow !== 'none']
      }), ['rgb(255, 255, 255)', '1px', '4px', true], `${selector} 仍应为正文图片加框`)
      await assertUnframedIcons(editors)
      await assertUnframedIcons(tree)
      if (selector === '#app img') {
        await page.screenshot({ path: path.join(path.dirname(output), 'file-icons-' + (light ? 'light' : 'dark') + '.jpg'),
          quality: 88, clip: { x: 0, y: 0, width: 280, height: 440 } })
      }
      await frameStyle.evaluate(el => el.remove())
    }
  }
  await current.hover()
  assert.ok(await current.evaluate(el => {
    const badge = el.querySelector('.vsidian-file-git').getBoundingClientRect()
    const action = el.parentElement.querySelector('.vsidian-file-action')
    const box = action.getBoundingClientRect()
    return badge.right <= box.left && action.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  }), '悬停时管理按钮不挡住状态')
  await page.evaluate(() => {
    for (const name of [...document.body.style]) {
      if (name.startsWith('--vscode-')) document.body.style.removeProperty(name)
    }
  })
  const moreStates = ['ignored', 'added', 'renamed', 'deleted', 'stagedDeleted', 'conflict', 'stagedModified']
  await state(true, [entries[0], ...moreStates.map((git, i) => ({ ...changed[i + 3], git }))])
  assert.deepEqual(await tree.locator('.vsidian-file-git').allTextContents(), ['A', 'R', 'D', 'D', '!', 'M'])
  assert.equal(await tree.locator('[data-git="ignored"]').getAttribute('aria-description'), zhCn['workspaceFiles.git.ignored'])
  await state(true, entries)
  assert.equal(await left.locator('.vsidian-file-git').count(), 0, '切换回文件时释放隐藏的 Git 列表')
  await dir.focus()
  await page.keyboard.press('Enter')
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.activate', id: 'folder' })
  await state(true, [entries[0], { ...folder, expanded: true }, child, file])
  assert.equal(await dir.getAttribute('aria-expanded'), 'true')
  assert.notEqual((await iconIds())[0], glyphs[0], '原地切换文件夹图标')
  assert.equal(await dir.evaluate(el => el === document.activeElement), true, '刷新不得打断键盘导航')
  await tree.getByRole('button', { name: '参考文献.md', exact: true }).click()
  await waitMessage({ kind: 'workspaceFiles.activate', id: 'child', mode: 'preview' })
  await left.getByRole('button', { name: /^草稿\.md/ }).click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.activate', id: 'tab-other' })
  await workspace.hover()
  await left.getByRole('button', { name: zhCn['workspaceFiles.createFile'], exact: true }).click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.create', entry: 'file' })
  await current.hover()
  await tree.getByRole('button', { name: manageLabel('随记.md'), exact: true }).click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.manage', id: 'current' })

  const clickAt = await current.boundingBox()
  const menuX = Math.round(clickAt.x + 34), menuY = Math.round(clickAt.y + clickAt.height / 2)
  await page.mouse.click(menuX, menuY, { button: 'right' })
  const fileMenu = page.getByRole('menu', { name: manageLabel('随记.md') })
  await fileMenu.waitFor({ state: 'visible', timeout: 1500 })
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.manage', id: 'current' }, '右键只开菜单，不激活文件')
  assert.deepEqual(await fileMenu.getByRole('menuitem').allTextContents(), [zhCn['workspaceFiles.openFile'], zhCn['workspaceFiles.rename'], zhCn['workspaceFiles.trash']])
  assert.deepEqual(await fileMenu.evaluate(menu => {
    const box = menu.getBoundingClientRect()
    const item = menu.querySelector('[data-vsidian-command="activate"]')
    const first = item.getBoundingClientRect()
    const hit = item.contains(document.elementFromPoint(first.x + first.width / 2, first.y + first.height / 2))
    return { x: box.x, y: box.y, hit, radius: getComputedStyle(menu).borderRadius, bg: getComputedStyle(menu).backgroundColor,
      danger: getComputedStyle(menu.querySelector('[data-vsidian-command="trash"]')).color }
  }), { x: menuX, y: menuY, hit: true, radius: '5px', bg: 'rgb(46, 48, 51)', danger: 'rgb(244, 135, 113)' })
  await page.screenshot({ path: path.join(path.dirname(output), 'files-context-menu.png'),
    clip: { x: 0, y: 0, width: 850, height: 390 } })
  await page.keyboard.press('ArrowDown')
  assert.equal(await fileMenu.getByRole('menuitem', { name: zhCn['workspaceFiles.openFile'] }).evaluate(el => el === document.activeElement), true)
  await page.keyboard.press('Escape')
  assert.equal(await fileMenu.count(), 0)
  assert.equal(await current.evaluate(el => el === document.activeElement), true, 'Esc 把焦点还给触发文件')
  await send({ kind: 'keybindings.changed', overrides: { workspaceFilesToggle: ['shift+f10'] } })
  await page.keyboard.press('Shift+F10')
  await fileMenu.getByRole('menuitem', { name: zhCn['workspaceFiles.rename'] }).click({ timeout: 1500 })
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.action', id: 'current', action: 'rename' })
  assert.equal(await fileMenu.count(), 0)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Shift+F10')
  assert.equal(await page.evaluate(() => window.messages.some(m => m.kind === 'keybindings.execute' && m.id === 'workspaceFilesToggle')), true,
    '正文仍执行用户为 Shift+F10 绑定的操作')
  await send({ kind: 'keybindings.changed', overrides: {} })

  await dir.click({ button: 'right' })
  const dirMenu = page.getByRole('menu', { name: manageLabel('资料'), exact: true })
  assert.deepEqual(await dirMenu.getByRole('menuitem').allTextContents(), [
    zhCn['workspaceFiles.collapseFolder'],
    zhCn['workspaceFiles.createFile'],
    zhCn['workspaceFiles.createFolder'],
    zhCn['workspaceFiles.exportMarkdown'],
    zhCn['workspaceFiles.rename'],
    zhCn['workspaceFiles.trash'],
  ])
  await dirMenu.getByRole('menuitem', { name: zhCn['workspaceFiles.collapseFolder'] }).click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.activate', id: 'folder', expanded: false })
  await dir.click({ button: 'right' })
  await dirMenu.getByRole('menuitem', { name: zhCn['workspaceFiles.createFolder'] }).click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.action', id: 'folder', action: 'createFolder' })
  await dir.click({ button: 'right' })
  const exportItem = dirMenu.getByRole('menuitem', { name: zhCn['workspaceFiles.exportMarkdown'] })
  assert.equal(await exportItem.evaluate(el => {
    const box = el.getBoundingClientRect()
    return box.height > 0 && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  }), true, '目录导出项在绘制层可点击')
  await exportItem.click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.action', id: 'folder', action: 'exportMarkdown' })
  await workspace.getByRole('button', { name: '笔记工作区', exact: true }).click({ button: 'right' })
  const rootMenu = page.getByRole('menu', { name: manageLabel('笔记工作区') })
  assert.deepEqual(await rootMenu.getByRole('menuitem').allTextContents(), [
    zhCn['workspaceFiles.collapseFolder'],
    zhCn['workspaceFiles.createFile'],
    zhCn['workspaceFiles.createFolder'],
  ])
  await page.mouse.click(600, 160)
  assert.equal(await rootMenu.count(), 0, '外点关闭菜单')

  const withChild = [entries[0], { ...folder, expanded: true }, child, file]
  await current.click({ button: 'right' })
  await state(true, withChild)
  assert.equal(await fileMenu.isVisible(), true, '未变化的条目刷新保留菜单')
  await state(true, [...withChild.slice(0, -1), { ...file, actions: ['rename'] }])
  assert.equal(await fileMenu.count(), 0, '过期操作快照关闭菜单')
  await current.click({ button: 'right' })
  assert.deepEqual(await fileMenu.getByRole('menuitem').allTextContents(), [zhCn['workspaceFiles.openFile'], zhCn['workspaceFiles.rename']], '不支持回收站时无该项')
  await state(true, withChild.slice(0, -1))
  assert.equal(await fileMenu.count(), 0, '目标删除后没有可执行菜单')
  await state(true, withChild)
  console.log('[PASS] 文件树右键菜单：定位与主题绘制、键盘还焦、权限和目标变化')

  await rightToggle.click()
  const outline = page.locator('.vsidian-outline-panel')
  const rightRail = page.locator('.vsidian-sidebar-panel > .vsidian-overlay-scrollbar:not([hidden])')
  await rightRail.waitFor({ state: 'visible', timeout: 2000 })
  assert.equal(await outline.evaluate(el => el.offsetWidth - el.clientWidth), 0)
  // 展开后开关随正文左移，点击时的指针可能已落在右栏顶端。先建立正文悬停基线。
  const editorRow = main.locator(':scope > .vsidian-editor-row')
  await editorRow.hover()
  assert.equal(await opacity(main.locator('.vsidian-minimap-scrollbar')), 1, '指针已进入正文')
  assert.equal(await opacity(rightRail), 0, '指针在正文时右栏滚条隐藏')
  await outline.hover()
  assert.equal(await opacity(rightRail), 1)
  await page.locator('.vsidian-sidebar .vsidian-sidebar-toolbar').hover()
  assert.equal(await opacity(rightRail), 1, '从大纲移入同一右栏的标题工具条不隐藏滚条')
  assert.equal(await opacity(header), 0, '右栏标题不带亮左栏')
  assert.equal(await opacity(main.locator('.vsidian-minimap-scrollbar')), 0, '右栏标题不带亮正文滚条')
  await editorRow.hover()
  assert.equal(await opacity(rightRail), 0, '进入正文才隐藏右栏滚条')
  await outline.hover()
  await rightRail.focus()
  await page.keyboard.press('End')
  assert.ok(await outline.evaluate(el => el.scrollTop > 0))
  await page.keyboard.press('Home')
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.move(600, 200)
  assert.equal(await opacity(rightRail), 0)
  await send({ kind: 'view.mode.set', mode: 'reading' })
  await page.locator('.vsidian-reading-block').first().waitFor({ state: 'visible' })
  assert.ok((await main.boundingBox()).width < initialWidth, '两栏应能同时打开')
  await assertToggleIcon(rightToggle, 'right', true)
  assert.equal(await current.isVisible(), true, '阅读模式同样能用左栏')
  await current.click({ button: 'right' })
  assert.equal(await fileMenu.isVisible(), true, '阅读模式只接管左侧文件树本身的右键')
  await page.keyboard.press('Escape')
  await page.mouse.move(660, 240)
  await page.screenshot({ path: path.join(path.dirname(output), 'files-sidebar.png'),
    clip: { x: 0, y: 0, width: 1440, height: 420 } })
  await header.screenshot({ path: path.join(path.dirname(output), 'files-sidebar-actions.png') })
  await workspace.hover()
  await refresh.click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.refresh' })
  await state(true, [entries[0], { ...folder, expanded: true }, { ...child, name: '更新后的文件.md' }, file])
  const refreshedFile = tree.getByRole('button', { name: '更新后的文件.md', exact: true })
  assert.equal(await refreshedFile.isVisible(), true)
  await collapseAll.click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.collapseAll' })
  await state(true)
  assert.equal(await dir.getAttribute('aria-expanded'), 'false')
  assert.equal(await refreshedFile.count(), 0)
  assert.equal(await left.getByRole('button', { name: /^草稿\.md/ }).isVisible(), true)

  await page.setViewportSize({ width: 540, height: 230 })
  assert.ok(await left.getByRole('tab', { name: zhCn['workspaceFiles.title'], exact: true }).isVisible())
  await current.click({ button: 'right', position: { x: 110, y: 12 }, timeout: 3000 })
  assert.equal(await fileMenu.evaluate(menu => {
    const box = menu.getBoundingClientRect()
    const action = menu.querySelector('[data-vsidian-command="activate"]')
    const hit = document.elementFromPoint(box.x + 16, action.getBoundingClientRect().y + 12)
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && action.contains(hit)
  }), true, '窄窗口边缘菜单仍可实际命中')
  await leftToggle.click()
  assert.deepEqual(await lastMessage(), { kind: 'workspaceFiles.toggle' })
  await state(false)
  assert.equal(await fileMenu.count(), 0, '收起左栏后不留过期菜单')
  assert.equal(await leftToggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await rightToggle.getAttribute('aria-expanded'), 'true', '关左栏不关右栏')
  await assertToggleIcon(leftToggle, 'left', false)

  await page.setViewportSize({ width: 1440, height: 780 })
  const longTree = [entries[0], ...Array.from({ length: 60 }, (_, i) => ({ ...child, level: 1,
    id: `note-${i}`, name: `笔记 ${i}.md` }))]
  longTree.splice(35, 0, file)
  // 固定外壳到开合动画中间态；首份数据到达时内层行宽不能随动画挤扁。
  await left.evaluate(el => { el.style.width = '18px' })
  await state(true, longTree)
  assert.ok((await left.locator('.vsidian-file-sidebar-header').boundingBox()).width > 270)
  await left.evaluate(el => { el.style.removeProperty('width') })
  const landed = () => current.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })
  assert.equal(await landed(), true, '长文件树打开时应滚到当前文件')
  await state(true, longTree, [...tabs, { id: 'tab-third', name: '参考.md' }])
  assert.equal(await landed(), true, '已打开分组增高不能遮住当前文件')
  assert.equal(await left.getByText(zhCn['workspaceFiles.opened'], { exact: true }).isVisible(), true, '文件树滚动不带走已打开分组')
  await page.evaluate(() => document.body.style.setProperty('--vscode-list-activeSelectionBackground', '#bfdcff'))
  assert.equal(await current.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(191, 220, 255)')

  await send({ kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false, entries, tabs })
  assert.equal(await header.getByRole('button', { name: zhCn['workspaceFiles.createFile'], exact: true }).isDisabled(), true)
  assert.equal(await refresh.isEnabled(), true, '只读工作区仍可以刷新文件树')
  assert.equal(await collapseAll.isEnabled(), true, '只读工作区仍可以折叠文件夹')
  await state(true, [], [])
  assert.equal(await left.getByText(zhCn['workspaceFiles.noFolder']).isVisible(), true)
  assert.equal(await refresh.isDisabled(), true)
  assert.equal(await collapseAll.isDisabled(), true)
  console.log('[PASS] 镜像开关、双模式布局、绘制选中态与文件操作入口')

  await send({ kind: 'view.mode.set', mode: 'live' })
  const expanded = [entries[0], { ...folder, expanded: true }, child, file]
  const withUntitled = [...tabs, { id: 'untitled', name: '无标题-1' }]
  await state(true, expanded, withUntitled)
  await page.evaluate(() => document.body.style.removeProperty('--vscode-list-activeSelectionBackground'))
  const target = tree.getByRole('button', { name: '参考文献.md', exact: true })
  const popup = page.locator('.vsidian-hover-popup')
  const requests = () => page.evaluate(() => window.messages.filter(m => m.kind === 'hover.request'))
  const previews = await page.evaluate(() => window.messages.length)
  await page.mouse.move(650, 60)
  await target.hover({ position: { x: 60, y: 12 } })
  await page.waitForTimeout(450)
  assert.equal((await requests()).length, 0, '普通悬停只保留原有提示')
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
  await target.focus()
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menu', { name: manageLabel('参考文献.md') }).waitFor({ state: 'visible', timeout: 1500 })
  await page.keyboard.press('Escape')
  await page.keyboard.down(modifier)
  await popup.waitFor({ state: 'visible', timeout: 2500 }).catch(async error => {
    throw new Error(`文件树未打开预览；读请求 ${JSON.stringify(await requests())}`, { cause: error })
  })
  await page.keyboard.up(modifier)
  const respond = async (id, fsPath, title) => {
    const request = (await requests()).at(-1)
    assert.equal(request.workspaceFileId, id)
    assert.equal(request.linkHref ?? request.directTarget, undefined, '按宿主条目 ID 定位，不传路径')
    const text = `# ${title}\n\n- [ ] 只读待办\n\n${Array.from({length: 18}, (_, i) => `第 ${i + 1} 段内容。`).join('\n\n')}`
    await send({ kind: 'hover.result', reqId: request.reqId, instanceId: request.instanceId, ok: true,
      target: { fsPath, relPath: fsPath.split('/').at(-1) }, version: 7, text,
      range: { start: 0, end: text.length }, scope: { kind: 'full' } })
    await popup.getByText(title, { exact: true }).waitFor({ state: 'visible', timeout: 2500 })
  }
  await respond('child', '/notes/资料/参考文献.md', '文件树预览正文')
  const cardBox = await popup.boundingBox()
  const sidebarBox = await left.boundingBox()
  assert.ok(cardBox.x >= sidebarBox.x + sidebarBox.width, '宽窗口下浮窗不能挡住相邻文件行')
  assert.equal(await popup.getByRole('checkbox').first().isDisabled(), true, '即便父正文为 Live，任务也不可写')
  assert.equal(await popup.locator('.cm-editor').count(), 0, '条目浮窗不能挂载可编辑正文')
  assert.equal(await popup.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 20))
  }), true, '卡片必须实际可命中')
  await page.screenshot({ path: path.join(path.dirname(output), 'files-hover-preview.png') })
  await popup.hover()
  await page.mouse.wheel(0, 140)
  await page.waitForTimeout(450)
  assert.equal(await popup.isVisible(), true, '松开 Ctrl、移入浮窗滚动后仍可阅读')
  const anchor = await target.elementHandle()
  await state(true, [entries[0], { ...folder, expanded: true }, { ...child, current: true }, { ...file, current: false }], withUntitled)
  assert.equal(await anchor.evaluate(el => el.isConnected), true)
  assert.equal(await popup.isVisible(), true, '刷新保留同一文件的锚点与内容')
  assert.equal((await requests()).length, 1)
  const inserted = Array.from({ length: 32 }, (_, i) => ({ ...file, id: `before-${i}`, name: `新增文件 ${i}.md`, current: false }))
  await state(true, [entries[0], { ...folder, expanded: true }, ...inserted, { ...child, current: true }], withUntitled)
  assert.ok(await tree.evaluate(el => el.parentElement.scrollTop > 0), '快照改变了树的滚动位置')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await popup.isVisible(), true, '刷新对齐可见的同一条目时，程序滚动也不能关闭卡片')
  await state(true, expanded, withUntitled)
  await state(true, [entries[0], { ...folder, expanded: true }, child, ...inserted, file], withUntitled)
  assert.equal(await anchor.evaluate(el => {
    const scroller = el.closest('.vsidian-file-sidebar-scroll')
    return el.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top
  }), true, '刷新为当前文件滚动，但非当前预览锚点仍在树中')
  await page.waitForTimeout(400)
  assert.equal(await popup.isVisible(), true, '锚点因快照调整而滚出视口时保留卡片')
  await state(true, entries, withUntitled)
  await popup.waitFor({ state: 'detached', timeout: 2500 })
  await page.mouse.move(650, 60)

  await page.keyboard.down(modifier)
  const manageCurrent = tree.getByRole('button', { name: manageLabel('随记.md'), exact: true })
  for (const noPreview of [dir, manageCurrent, left.getByRole('button', { name: '无标题-1', exact: true })]) {
    // 隐藏的按钮不拦截文件名；从行尾进入，显示后再悬停实际按钮。
    if (noPreview === manageCurrent) {
      const rect = await current.boundingBox()
      await page.mouse.move(rect.x + rect.width - 11, rect.y + rect.height / 2)
    }
    await noPreview.hover()
    await page.waitForTimeout(370)
    assert.equal((await requests()).length, 1, '目录、管理按钮和未命名标签不触发预览')
  }
  await left.getByRole('button', { name: /^草稿\.md/ }).hover()
  await popup.waitFor({ state: 'visible', timeout: 2500 })
  await page.keyboard.up(modifier)
  await respond('tab-other', '/outside/草稿.md', '已打开标签预览正文')
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'detached', timeout: 2500 })
  assert.deepEqual(await page.evaluate(start => window.messages.slice(start).filter(m =>
    m.kind === 'workspaceFiles.activate' || m.kind === 'refEdit.bind' || m.kind === 'edit.request'), previews), [])
  console.log('[PASS] 两类条目 Ctrl 悬停复用只读卡片，刷新保留、折叠与 Esc 关闭')

  const picture = { id: 'picture', name: '原图 #.png', kind: 'file', level: 1, previewKind: 'image', actions: [] }
  const display = 'https://local-resource.example/preview.png?v=1'
  const replacementColor = [24, 160, 95, 255]
  const replacement = await page.evaluate(([red, green, blue]) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 8
    const context = canvas.getContext('2d')
    context.fillStyle = `rgb(${red},${green},${blue})`
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  }, replacementColor)
  await page.route('https://local-resource.example/preview.png*', route => {
    const contentType = 'image/png'
    return route.request().url() === display
      ? route.fulfill({ contentType, path: path.join(root, 'media', 'vsidian-icon.png') })
      : route.fulfill({ contentType, body: Buffer.from(replacement, 'base64') })
  })
  await state(true, [...entries, picture], withUntitled)
  await page.keyboard.down(modifier)
  await tree.getByRole('button', { name: picture.name, exact: true }).hover({ position: { x: 60, y: 12 } })
  await popup.waitFor({ state: 'visible', timeout: 2500 })
  await page.keyboard.up(modifier)
  const { reqId, instanceId, workspaceFileId } = (await requests()).at(-1)
  assert.equal(workspaceFileId, picture.id)
  await send({ kind: 'hover.result', reqId, instanceId, ok: true, contentKind: 'image', imageSrc: display,
    target: { fsPath: '/notes/原图 #.png', relPath: picture.name }, text: '', version: 1,
    range: { start: 0, end: 0 }, scope: { kind: 'plain' } })
  await popup.locator('img[data-vsidian-img-state="loaded"]').waitFor({ state: 'visible', timeout: 2500 })
  await popup.locator('.vsidian-graphic-frame').hover({ position: { x: 30, y: 30 }, timeout: 2500 })
  await popup.locator('.vsidian-graphic-chrome-popup').click({ timeout: 2500 })
  const openedImage = page.locator('.vsidian-diagram-media img')
  await openedImage.evaluate(img => img.decode(), undefined, { timeout: 2000 })
  assert.ok(await openedImage.evaluate(img => img.naturalWidth > 8))
  await page.locator('.vsidian-diagram-refresh').click()
  await page.waitForFunction(src => {
    const img = document.querySelector('.vsidian-diagram-media img')
    return img?.currentSrc && img.currentSrc !== src
  }, display, { timeout: 2000 })
  await openedImage.evaluate(img => img.decode(), undefined, { timeout: 2000 })
  assert.equal(await openedImage.evaluate(img => img.naturalWidth), 8)
  await page.waitForFunction(() => {
    const overlay = document.querySelector('.vsidian-diagram-overlay')
    return overlay && getComputedStyle(overlay).opacity === '1'
  }, undefined, { timeout: 2000 })
  const pictureBox = await openedImage.boundingBox()
  const pixel = await page.screenshot({ clip: {
    x: Math.floor(pictureBox.x + pictureBox.width / 2), y: Math.floor(pictureBox.y + pictureBox.height / 2), width: 1, height: 1,
  } })
  const paintedColor = await page.evaluate(async base64 => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    return [...ctx.getImageData(0, 0, 1, 1).data]
  }, pixel.toString('base64'))
  assert.deepEqual(paintedColor, replacementColor, '刷新后实际绘制新 PNG，而不只改变 URL 或图片尺寸')
  const exportOriginal = page.locator('.vsidian-diagram-export-image')
  assert.equal(await exportOriginal.isEnabled(), true, '本地图片的显示别名不能禁用另存')
  await exportOriginal.click()
  const exportRequest = await page.evaluate(() => window.messages.find(m => m.kind === 'image.export'))
  assert.equal(exportRequest.workspaceFileId, picture.id)
  assert.equal(exportRequest.fileName, picture.name)
  await page.keyboard.press('Escape')
  console.log('[PASS] 侧栏本地图复用放大与另存，并以条目身份发起导出')

  const center = async locator => {
    const box = await locator.boundingBox({ timeout: 2000 })
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const widthHandle = left.getByRole('separator', { name: zhCn['workspaceFiles.resizeWidth'] })
  const heightHandle = left.getByRole('separator', { name: zhCn['workspaceFiles.resizeOpened'] })
  const opened = left.getByRole('list', { name: zhCn['workspaceFiles.opened'], exact: true })
  // 在 CI 的窄字形下也必须超过 280px 栏宽，避免把文字自然宽度当作行末留白。
  const longName = 'glitch-boundary-map-review-notes-for-all-experiment-branches.md'
  const longTab = { id: 'long-tab', name: longName }
  const nested = [entries[0], { ...folder, expanded: true, name: 'Glitch 剧本设计' },
    { ...folder, id: 'playbooks', expanded: true, name: 'playbooks', level: 2 },
    { ...folder, id: 'design', expanded: true, name: 'design-agent', level: 3 },
    { ...file, name: longName, level: 4 }, { ...child, name: 'glitch-prune-eval.md', level: 4 }]
  const manyTabs = [...tabs, longTab, ...Array.from({ length: 22 }, (_, i) => ({ id: `tab-${i}`, name: `临时笔记 ${i}.md` }))]
  const longFile = tree.getByRole('button', { name: longName, exact: true })
  const longEditor = opened.getByRole('button', { name: longName, exact: true })
  await page.mouse.move(640, 220)
  await page.evaluate(() => document.activeElement?.blur())
  const checkNameSpace = async (button, maxGap) => {
    const metrics = await button.evaluate(el => {
      const name = el.querySelector('.vsidian-file-name')
      const end = el.closest('.vsidian-file-sidebar').getBoundingClientRect().right
      const rect = name.getBoundingClientRect()
      return { gap: end - rect.right, clipped: name.scrollWidth > name.clientWidth,
        hit: el.contains(document.elementFromPoint(rect.right - 2, rect.y + rect.height / 2)) }
    })
    assert.ok(metrics.clipped && metrics.hit && metrics.gap <= maxGap,
      '长文件名应使用隐藏按钮腾出的宽度，末端可点击：' + JSON.stringify(metrics))
  }
  await layout(200)
  await state(true, nested, [longTab])
  await page.waitForFunction(() => !document.querySelector('.vsidian-file-section .vsidian-overlay-scrollbar:not([hidden])'))
  for (const row of [longFile, longEditor]) await checkNameSpace(row, 10)
  await state(true, [...nested, ...inserted], manyTabs)
  await layout()
  const treeScroller = tree.locator('..')
  const rails = left.locator('.vsidian-overlay-scrollbar')
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-file-sidebar .vsidian-overlay-scrollbar:not([hidden])').length === 2)
  const treeRail = workspace.locator('.vsidian-overlay-scrollbar')
  for (const row of [longFile, longEditor]) await checkNameSpace(row, 16)
  for (const rail of [treeRail, editors.locator('.vsidian-overlay-scrollbar')]) {
    const bar = await rail.boundingBox()
    const edge = await widthHandle.boundingBox()
    assert.ok(bar.width === 9 && Math.abs(bar.x + bar.width - edge.x) < 1 && edge.width >= 3 &&
      (await left.boundingBox()).width - bar.x - bar.width <= 4, '滚条紧邻拖宽边，不得重合或留空')
  }
  for (const scroller of [opened, treeScroller]) assert.equal(await scroller.evaluate(el => el.offsetWidth - el.clientWidth), 0)
  assert.deepEqual(await rails.evaluateAll(nodes => nodes.map(el => getComputedStyle(el).opacity)), ['0', '0'])
  await editorsTitle.hover()
  assert.equal(await opacity(editors.locator('.vsidian-overlay-scrollbar')), 1)
  assert.equal(await opacity(tabActions), 1)
  assert.equal(await opacity(header), 0)
  await page.screenshot({ path: path.join(path.dirname(output), 'files-editors.jpg'), quality: 86,
    clip: { x: 0, y: 0, width: 280, height: 460 } })
  await treeScroller.hover()
  assert.equal(await opacity(treeRail), 1)
  assert.equal(await opacity(editors.locator('.vsidian-overlay-scrollbar')), 0)
  await longFile.hover()
  const manageLong = tree.getByRole('button', { name: manageLabel(longName), exact: true })
  await manageLong.focus()
  await page.mouse.move(640, 220)
  assert.ok(await manageLong.evaluate(action => {
    const r = action.getBoundingClientRect()
    const name = action.parentElement.querySelector('.vsidian-file-name').getBoundingClientRect()
    return name.right <= r.left && getComputedStyle(action).opacity === '1' &&
      action.contains(document.elementFromPoint(r.right - 1, r.top + r.height / 2))
  }), '键盘聚焦时行尾操作不盖住文字，右边缘仍可点击')
  await page.evaluate(() => document.activeElement.blur())
  await workspace.locator('.vsidian-file-section-header').hover()
  await checkNameSpace(longFile, 16)
  await page.screenshot({ path: artifactPath(root, 'workspaceFiles/files-compact.jpg'), quality: 90,
    clip: { x: 0, y: Math.floor((await workspace.boundingBox()).y), width: 280, height: 154 } })
  const thumb = treeRail.locator('span')
  const grip = await center(thumb)
  await page.mouse.move(grip.x, grip.y)
  await page.mouse.down()
  await page.mouse.move(600, grip.y + 45, { steps: 5 })
  assert.equal(await opacity(treeRail), 1)
  await page.mouse.up()
  assert.ok(await treeScroller.evaluate(el => el.scrollTop > 0))
  await treeScroller.evaluate(el => { el.scrollTop = 0 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // Playwright 往返可能比反向后的短过渡还慢。每次指针跨过边界时在页面内
  // 读取真实 CSS 过渡；前两次固定在各自中点，下一次必须接住该透明度。
  const reversal = await workspace.evaluateHandle(region => {
    const rail = region.querySelector('.vsidian-overlay-scrollbar')
    const samples = []
    const sample = () => {
      const transition = rail.getAnimations().find(a => a.transitionProperty === 'opacity')
      if (!transition) {
        samples.push(null)
        return
      }
      const frames = transition.effect.getKeyframes()
      if (samples.length < 2) {
        transition.pause()
        transition.currentTime = transition.effect.getComputedTiming().duration / 2
      }
      samples.push({ from: Number(frames[0].opacity), to: Number(frames.at(-1).opacity),
        opacity: Number(getComputedStyle(rail).opacity) })
      if (samples.length === 3) region.removeEventListener('pointerenter', sample)
    }
    region.addEventListener('pointerenter', sample)
    region.addEventListener('pointerleave', sample, { once: true })
    return samples
  })
  await treeScroller.hover()
  await page.mouse.move(600, 200)
  await treeScroller.hover()
  const samples = await reversal.jsonValue()
  await reversal.dispose()
  const [enter, leave, back] = samples
  assert.deepEqual(samples.map(item => item?.to), [1, 0, 1], JSON.stringify(samples))
  assert.equal(enter.from, 0)
  assert.ok(enter.opacity > 0 && enter.opacity < 1, JSON.stringify(samples))
  assert.ok(leave.opacity > 0 && leave.opacity < enter.opacity, JSON.stringify(samples))
  assert.ok(Math.abs(leave.from - enter.opacity) < 0.001, '退出从当前透明度反向，不跳变')
  assert.ok(Math.abs(back.from - leave.opacity) < 0.001, '重新进入从渐隐中点继续')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-file-workspace .vsidian-overlay-scrollbar')).opacity === '1')
  await page.screenshot({ path: path.join(path.dirname(output), 'files-sections.jpg'), quality: 86,
    clip: { x: 0, y: 0, width: 280, height: 460 } })
  await page.mouse.move(600, 200)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-file-workspace .vsidian-overlay-scrollbar')).opacity === '0')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const oldHeight = (await opened.boundingBox()).height
  const widthAt = await center(widthHandle)
  await page.mouse.move(widthAt.x, widthAt.y)
  assert.deepEqual(await widthHandle.evaluate(el => {
    const r = el.getBoundingClientRect()
    return [el === document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      getComputedStyle(el).cursor, getComputedStyle(el, '::before').backgroundColor]
  }), [true, 'col-resize', 'rgb(0, 127, 212)'])
  await page.mouse.down()
  await page.mouse.move(widthAt.x + 88, widthAt.y, { steps: 5 })
  assert.ok(Math.abs((await left.boundingBox()).width - 368) < 1, '拖动时正文立即让位')
  await page.mouse.up()
  await waitMessage({ kind: 'workspaceFiles.resize', dimension: 'width', value: 368 })
  assert.equal((await opened.boundingBox()).height, oldHeight)

  const treeHeight = (await treeScroller.boundingBox()).height
  const heightAt = await center(heightHandle)
  await page.mouse.move(heightAt.x, heightAt.y)
  assert.equal(await heightHandle.evaluate(el => getComputedStyle(el).cursor), 'row-resize')
  await page.mouse.down()
  await page.mouse.move(heightAt.x, heightAt.y + 60, { steps: 5 })
  assert.equal((await opened.boundingBox()).height, oldHeight + 60)
  assert.equal((await treeScroller.boundingBox()).height, treeHeight - 60)
  await page.mouse.up()
  await waitMessage({ kind: 'workspaceFiles.resize', dimension: 'openedHeight', value: oldHeight + 60 })
  await opened.evaluate(el => { el.scrollTop = 60 })
  assert.equal(await opened.evaluate(el => el.scrollTop), 60)
  assert.equal(await treeScroller.evaluate(el => el.scrollTop), 0, '两个列表仍独立滚动')
  await page.screenshot({ path: path.join(path.dirname(output), 'files-resized.png') })

  const resizeCount = () => page.evaluate(() => window.messages.filter(message => message.kind === 'workspaceFiles.resize').length)
  for (const { handle, pane, dimension, dx, dy, first } of [
    { handle: widthHandle, pane: left, dimension: 'width', dx: 35, dy: 0, first: 'left' },
    { handle: heightHandle, pane: opened, dimension: 'height', dx: 0, dy: 35, first: 'right' },
  ]) {
    const before = (await pane.boundingBox())[dimension]
    const sent = await resizeCount()
    const { x, y } = await center(handle)
    await page.mouse.move(x, y)
    await page.mouse.down({ button: 'left' })
    await page.mouse.move(x + dx, y + dy)
    assert.equal((await pane.boundingBox())[dimension], before + 35, '左键仍可实时调整')
    await page.mouse.down({ button: 'right' })
    assert.equal((await pane.boundingBox())[dimension], before, '拖动中按下右键，立即恢复拖动前尺寸')
    await page.mouse.up({ button: first })
    await page.mouse.move(x + dx * 2, y + dy * 2)
    await page.mouse.up({ button: first === 'left' ? 'right' : 'left' })
    assert.equal(await resizeCount(), sent, '混按后两种松键顺序都不能提交尺寸')
    assert.equal((await pane.boundingBox())[dimension], before)
  }

  await heightHandle.focus()
  await page.keyboard.press('ArrowUp')
  await waitMessage({ kind: 'workspaceFiles.resize', dimension: 'openedHeight', value: oldHeight + 52 })
  const start = await center(heightHandle)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x, start.y + 35)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.equal((await opened.boundingBox()).height, oldHeight + 52, 'Esc 回到拖动前且不提交')
  await widthHandle.dblclick()
  await waitMessage({ kind: 'workspaceFiles.resize', dimension: 'width', value: 280 })
  await heightHandle.dblclick()
  await waitMessage({ kind: 'workspaceFiles.resize', dimension: 'openedHeight', value: null })
  assert.equal((await opened.boundingBox()).height, oldHeight)
  await page.setViewportSize({ width: 760, height: 360 })
  await layout(720, 480)
  assert.equal((await left.boundingBox()).width, 356, '两栏同开时，拖宽不能挤走正文和右栏')
  assert.ok((await main.boundingBox()).width >= 224)
  assert.ok((await treeScroller.boundingBox()).height >= 96, '较矮窗口为文件树留出位置')
  await page.setViewportSize({ width: 360, height: 380 })
  assert.equal((await left.boundingBox()).width, 306, '窄窗覆盖层的宽度上限随视口调整')
  await state(true, foldedRoot, manyTabs)
  assert.ok(await opened.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight > 0), '矮窗中长列表仍可滚动')
  await workspace.getByRole('button', { name: '笔记工作区', exact: true }).click()
  await waitMessage({ kind: 'workspaceFiles.activate', id: entries[0].id })
  await page.setViewportSize({ width: 1440, height: 780 })
  assert.equal((await left.boundingBox()).width, 720, '窗口变大后恢复实际记忆的宽度')
  await layout()
  await state(true, entries, [])
  assert.equal(await heightHandle.isVisible(), false, '没有已打开文件时，不留不能调整的分隔条')
  console.log('[PASS] 两个分隔条命中、拖动、键盘、取消和恢复默认；列表各自滚动')

  const foreign = { ...entries[0], id: 'foreign', name: '另一个文件系统', move: { scope: 'file://another-server', directory: 'remote-root' } }
  const nestedRoot = { ...entries[0], id: 'nested-root', name: '资料（另一工作区根）', move: folderMove }
  await state(true, [entries[0], { ...folder, expanded: true }, child, file, foreign, nestedRoot])
  const rootRow = workspace.getByRole('button', { name: '笔记工作区', exact: true })
  const foreignRow = tree.getByRole('button', { name: foreign.name, exact: true })
  const nestedRootRow = tree.getByRole('button', { name: nestedRoot.name, exact: true })
  assert.ok(await nestedRootRow.locator('.vsidian-file-kind-icon').isVisible(), '多根工作区保留独立根目录图标')
  const childRow = tree.getByRole('button', { name: child.name, exact: true })
  const moveRequests = () => page.evaluate(() => window.messages.filter(m => m.kind === 'workspaceFiles.move'))
  const drag = async (source, destination) => {
    const from = await center(source), to = await center(destination)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 12, from.y, { steps: 4 })
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await page.mouse.move(to.x + 1, to.y)
  }
  await drag(current, dir)
  await dir.evaluate(el => el.scrollIntoView({ block: 'nearest' }))
  await page.waitForFunction(() => {
    const target = document.querySelector('.vsidian-file-tree .vsidian-file-entry.vsidian-file-drop-target')
    return target && getComputedStyle(target).backgroundColor === 'rgb(49, 73, 99)'
  }, undefined, { timeout: 2000 })
  assert.equal(await dir.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(49, 73, 99)')
  await page.screenshot({ path: path.join(path.dirname(output), 'files-drag-move.png'),
    clip: { x: 0, y: 0, width: 860, height: 410 } })
  await page.mouse.up()
  await waitMessage({ kind: 'workspaceFiles.move', id: file.id, directoryId: folder.id })
  assert.equal(await tree.locator('.vsidian-file-drop-target').count(), 0)
  await drag(childRow, rootRow)
  await page.mouse.up()
  await waitMessage({ kind: 'workspaceFiles.move', id: child.id, directoryId: entries[0].id })
  for (const dest of [current, dir, foreignRow, nestedRootRow]) {
    await drag(childRow, dest)
    assert.equal(await tree.locator('.vsidian-file-drop-target').count(), 0)
    await page.mouse.up()
  }
  await drag(current, dir)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  const outsideDrag = await page.evaluateHandle(() => new DataTransfer())
  await dir.dispatchEvent('dragover', { dataTransfer: outsideDrag })
  await dir.dispatchEvent('drop', { dataTransfer: outsideDrag })
  assert.equal((await moveRequests()).length, 2, '不移动到原目录、文件，或响应外部拖放与取消手势')
  assert.equal(await tree.locator('.vsidian-file-drop-target').count(), 0)
  console.log('[PASS] 鼠标拖文件到子目录或根；落点着色，取消和无效目标不提交')

  const archive = { ...folder, id: 'archive', name: '归档', move: { ...rootMove, directory: '/root/归档' } }
  const sub = { ...folder, id: 'sub', name: '子级', level: 2, move: { ...rootMove, directory: '/root/资料/子级' } }
  await state(true, [entries[0], { ...folder, expanded: true }, sub, archive])
  for (const dest of [rootRow, tree.getByRole('button', { name: '子级', exact: true })]) {
    await drag(dir, dest)
    assert.equal(await tree.locator('.vsidian-file-drop-target').count(), 0)
    await page.mouse.up()
  }
  assert.equal((await moveRequests()).length, 2)
  await drag(dir, tree.getByRole('button', { name: '归档', exact: true }))
  await page.mouse.up()
  await waitMessage({ kind: 'workspaceFiles.move', id: folder.id, directoryId: archive.id })

  await state(true, entries, [tabs[0], { ...tabs[1], isPreview: true }])
  const previewTab = opened.getByRole('button', { name: /^草稿\.md/ })
  const closeTab = opened.getByRole('button', { name: zhCn['workspaceFiles.closeTab'].replace('{name}', '草稿.md'), exact: true })
  await page.mouse.move(650, 55)
  assert.equal(await previewTab.locator('.vsidian-file-name').evaluate(el => getComputedStyle(el).fontStyle), 'italic')
  assert.equal(await opened.getByText('随记.md').evaluate(el => getComputedStyle(el).fontStyle), 'normal')
  assert.equal(await closeTab.evaluate(el => getComputedStyle(el).opacity), '0')
  await previewTab.hover()
  assert.equal(await closeTab.evaluate(el => {
    const r = el.getBoundingClientRect(), row = el.parentElement.getBoundingClientRect()
    return getComputedStyle(el).opacity === '1' && row.right - r.right <= 2 &&
      el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }), true, '只在悬停行展示可命中的右对齐关闭按钮')
  await page.screenshot({ path: path.join(path.dirname(output), 'files-open-editors.png'),
    clip: { x: 0, y: 0, width: 720, height: 260 } })
  const beforeClose = await page.evaluate(() => window.messages.length)
  await previewTab.click({ button: 'middle' })
  await waitMessage({ kind: 'workspaceFiles.closeTab', id: 'tab-other' })
  await closeTab.click()
  assert.deepEqual(await page.evaluate(start => window.messages.slice(start).filter(m => m.kind.startsWith('workspaceFiles.')), beforeClose), [
    { kind: 'workspaceFiles.closeTab', id: 'tab-other' }, { kind: 'workspaceFiles.closeTab', id: 'tab-other' },
  ])
  await previewTab.dblclick({ delay: 70 })
  await waitMessage({ kind: 'workspaceFiles.activate', id: 'tab-other', mode: 'keep' })
  await state(true, [entries[0], { ...folder, expanded: true }, child, file])
  const beforeCurrent = await page.evaluate(() => window.messages.length)
  await current.dblclick()
  assert.deepEqual(await page.evaluate(start => window.messages.slice(start).filter(m => m.kind === 'workspaceFiles.activate'), beforeCurrent), [
    { kind: 'workspaceFiles.activate', id: file.id, mode: 'keep' },
  ], '当前文件首击不走查盘，避免忙碌守卫吞掉紧随其后的保留')
  const beforeDoubleClick = await page.evaluate(() => window.messages.length)
  const doubleAt = await center(childRow)
  await page.mouse.click(doubleAt.x, doubleAt.y)
  await page.waitForTimeout(425) // 本机系统识别的双击间隔；此时临时打开会让原行随 webview 换出。
  assert.equal(await page.evaluate(start => window.messages.slice(start).filter(m => m.kind === 'workspaceFiles.activate').length, beforeDoubleClick), 0)
  await page.mouse.down({ clickCount: 2 })
  await page.mouse.up({ clickCount: 2 })
  await waitMessage({ kind: 'workspaceFiles.activate', id: child.id, mode: 'keep' })
  await dir.click()
  assert.deepEqual(await page.evaluate(start => window.messages.slice(start).filter(m => m.kind === 'workspaceFiles.activate'), beforeDoubleClick), [
    { kind: 'workspaceFiles.activate', id: child.id, mode: 'keep' },
    { kind: 'workspaceFiles.activate', id: folder.id },
  ], '双击只发一次保留请求，不先打开临时标签再切面板')
  await send({ kind: 'keybindings.changed', overrides: { sidebarToggle: ['enter'] } })
  await childRow.focus()
  await page.keyboard.press('Enter')
  await waitMessage({ kind: 'workspaceFiles.activate', id: child.id, mode: 'keep' })
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => window.messages.some(m => m.kind === 'keybindings.execute' && m.id === 'sidebarToggle')), true,
    '树内 Enter 保留文件，正文仍执行用户绑定')
  console.log('[PASS] 临时标签斜体、右对齐关闭按钮、中键关闭和双击保留')
} finally {
  await browser.close()
}
