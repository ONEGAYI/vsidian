// #140：真实键鼠验证 YAML 草稿、表格与降级源码的绘制及出站行为。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, loadFixtureScript } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = artifactPath(root, 'frontmatterTable/frontmatterTable.js')
await build({ entryPoints: [path.join(root, 'test/browser/frontmatterTableFixture.ts')],
  bundle: true, outfile: output, format: 'iife',
  loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })
const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  async function openPage() {
    const page = await browser.newPage({ viewport: { width: 640, height: 480 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent('<html><body><div id="app"></div></body></html>')
    await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
    await loadFixtureScript(page, output)
    await page.evaluate(() => window.fmTheme('light'))
    return { page, errors }
  }
  const editRequests = (page) => page.evaluate(() =>
    window.fmSent().filter((m) => m.kind === 'edit.request')
      .map(({ seq, baseVersion, changes }) => ({ seq, baseVersion, changes })))

  const draftText = (page) => page.evaluate(() => window.fmDraft()?.text)
  async function replaceDraft(page, text) {
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(text)
  }

  async function dragResize(page, popover, delta) {
    const handle = await popover.locator('.vsidian-fm-pop-resize').boundingBox()
    const x = handle.x + handle.width / 2
    const y = handle.y + handle.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + delta, { steps: 6 })
    await page.mouse.up()
  }

  async function assertYamlPaint(token, { text, fence }) {
    const page = token.page()
    await token.waitFor({ state: 'visible' })
    for (const [theme, color] of [['light', 'rgb(9, 134, 88)'], ['dark', 'rgb(181, 206, 168)']]) {
      await page.evaluate((kind) => window.fmTheme(kind), theme)
      const style = await token.evaluate((el, selector) => {
        const rect = el.getBoundingClientRect()
        const parent = el.closest('.vsidian-frontmatter-line, .vsidian-reading-frontmatter-text, .cm-line')
        const fences = selector && [...document.querySelectorAll(selector)]
          .filter((item) => item.getBoundingClientRect().width > 0)
          .map((item) => getComputedStyle(item).opacity)
        return {
          text: el.textContent,
          color: getComputedStyle(el).color,
          base: getComputedStyle(parent).color,
          opacity: getComputedStyle(parent).opacity,
          hit: el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
          fences,
        }
      }, fence)
      assert.ok(style.hit, 'YAML token 的实际绘制位置应命中')
      assert.equal(style.text, text)
      assert.equal(style.color, color, theme + ' 主题 YAML 数字色')
      assert.notEqual(style.color, style.base)
      assert.equal(style.opacity, '1', 'YAML 正文不降透明')
      if (fence) assert.deepEqual(style.fences, ['0.55', '0.55'], '仅首尾围栏淡化')
    }
    await page.evaluate(() => window.fmTheme('light'))
  }

  const FM_DOC = '---\ntitle: hello\ncount: 3\n---\n\n正文段落。\n'
  const ARRAY_DOC = '---\ntags:\n  - alpha\n  - beta\n---\n\n正文。\n'
  // 光标引导目标：闭合行之后（body 起点）
  const FM_BODY_START = FM_DOC.indexOf('---', 4) + 4

  // ---- live：成型只读卡片绘制层可见（格有面积、标题栏与修改按钮在场、
  //      格内编辑控件退役） ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    const rows = page.locator('.vsidian-fm-row')
    assert.equal(await rows.count(), 2, '两个键值行应成型为网格行')
    const value = page.locator('.vsidian-fm-row .vsidian-fm-value').first()
    const box = await value.boundingBox()
    assert.ok(box && box.width > 10 && box.height > 8, '值格应有可见面积（绘制层呈现）')
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y)
      return el ? el.closest('.vsidian-fm-table, .vsidian-fm-row, .cm-line')?.className ?? '' : ''
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    assert.ok(String(hit).includes('vsidian-fm'), '值格中心点应命中表格元素（非隐藏层）')
    // 标题栏 + 修改按钮可见（绘制层在场）
    const header = page.locator('.vsidian-fm-header')
    assert.equal(await header.count(), 1, '标题栏应在场')
    const title = header.locator('.vsidian-fm-header-title')
    assert.equal((await title.textContent()), '属性', '标题栏文字（i18n）')
    const editBtn = page.locator('button.vsidian-fm-edit')
    const editBox = await editBtn.boundingBox()
    assert.ok(editBox && editBox.width > 10 && editBox.height > 10, '修改按钮应有可见面积')
    // 格内编辑时代的控件全部退役
    assert.equal(await page.locator('.vsidian-fm-add-entry').count(), 0, '闭合行「添加属性」按钮应退役')
    assert.equal(await page.locator('.vsidian-fm-remove').count(), 0, '行内删除按钮应退役')
    assert.equal(await page.locator('.vsidian-fm-add-item').count(), 0, '行内加项按钮应退役')
    // 冒号分隔不占格位（display:none）
    const sepVisible = await page.locator('.vsidian-fm-sep').first().evaluate((el) =>
      getComputedStyle(el).display)
    assert.equal(sepVisible, 'none', '冒号分隔应在绘制层隐藏')
    // 卡片边框与键列观感（参考图：完整边框、键列常规字重）
    const keyStyle = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('.vsidian-fm-row > .vsidian-fm-key'))
      return { weight: cs.fontWeight, color: cs.color }
    })
    assert.equal(keyStyle.weight, '400', `键列应为常规字重: ${JSON.stringify(keyStyle)}`)
    // 观感二轮（参考图对齐）：行级 grid 撑满（不限宽——限宽曾使行级背景
    // /边框与头部行错位，右侧形成编辑器底色空洞与断边）、行区透明（撞色
    // 边界感 = 边框 + 标题栏微亮条）、头部行高紧凑（buffer 隐藏，约 1.2
    // 倍正文行高）、键名弱化 + 标量 T 图标
    const geom = await page.evaluate(() => {
      const lines = [...document.querySelectorAll('.cm-line.vsidian-fm-card-line')]
      const widths = lines.map((l) => l.getBoundingClientRect().width)
      const headerLine = document.querySelector('.cm-line.vsidian-fm-card-edge-top')
      const rowLine = document.querySelector('.cm-line.vsidian-fm-row')
      const key = document.querySelector('.vsidian-fm-row > .vsidian-fm-key')
      return {
        widthSpread: Math.max(...widths) - Math.min(...widths),
        cardBg: getComputedStyle(rowLine).backgroundColor,
        headerH: headerLine.getBoundingClientRect().height,
        rowH: rowLine.getBoundingClientRect().height,
        keyOpacity: getComputedStyle(key).opacity,
        keyIcon: getComputedStyle(key, '::before').content,
      }
    })
    assert.ok(geom.widthSpread < 2, `卡片各行行宽应一致（不限宽，防右侧空洞）: ${JSON.stringify(geom)}`)
    assert.equal(geom.cardBg, 'rgba(0, 0, 0, 0)', `行区应透明（不铺底色）: ${geom.cardBg}`)
    assert.ok(geom.headerH < geom.rowH * 2, `头部行高应紧凑（< 2 倍键值行高）: ${JSON.stringify(geom)}`)
    assert.equal(geom.keyOpacity, '0.7', `键名应弱化（参考图 key 浅）: ${geom.keyOpacity}`)
    assert.equal(geom.keyIcon, '"T"', `标量键名前应有 T 类型图标: ${geom.keyIcon}`)
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- live：数组宿主行列表形类型图标（观感二轮，参考图行首图标） ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), ARRAY_DOC)
    const icon = await page.evaluate(() => {
      const host = document.querySelector('.vsidian-fm-row.vsidian-fm-list-row > .vsidian-fm-key')
      return host ? getComputedStyle(host, '::before').content : null
    })
    assert.equal(icon, '"≡"', `数组宿主行键名应为列表形图标: ${icon}`)
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- live：光标进入头区不显源码且被弹到闭合行后（真实鼠标 + 方向键，
  //      零写回） ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    // 真实鼠标点击值格：光标被引导到 body 起点（不是值区间）
    await page.locator('.vsidian-fm-row .vsidian-fm-value').first().click()
    assert.equal(await page.evaluate(() => window.fmHead()), FM_BODY_START,
      '点击头区后光标应被弹到闭合行后（body 起点）')
    // 方向键向上尝试进头区：仍被弹回，文档字节不变
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    assert.equal(await page.evaluate(() => window.fmHead()), FM_BODY_START,
      '方向键进入头区应持续被弹回 body 起点')
    assert.equal(await page.evaluate(() => window.fmDoc()), FM_DOC, '光标引导零写回')
    assert.equal((await editRequests(page)).length, 0, '光标引导零 edit.request')
    // 卡片保持成型（不闪退源码）
    assert.equal(await page.locator('.vsidian-fm-row').count(), 2, '引导后卡片保持')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 上方浮层拖高、松手再改行数，不回跳；重载清除手调尺寸 ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    // 将实际按钮移到视口下部，给「翻到上方」留一个固定可复现的布局。
    await page.addStyleTag({ content: '#app .vsidian-fm-edit { transform: translateY(315px); }' })
    const edit = page.locator('button.vsidian-fm-edit')
    await edit.click()
    const popover = page.locator('.vsidian-fm-popover')
    const source = popover.locator('.vsidian-fm-pop-source')
    const initial = await popover.boundingBox()
    assert.ok(initial.y + initial.height < (await edit.boundingBox()).y, '浮层初次应翻到按钮上方')
    await dragResize(page, popover, 55)
    const released = await popover.boundingBox()
    assert.ok(released.height > initial.height + 45, '上方浮层仍可向下拖高')
    assert.ok(Math.abs(released.y - initial.y) < 2, '松手后保留拖动起点')
    await replaceDraft(page, 'title: local\ncount: 8\nflag: true\nmore: 11\nlast: prop')
    const afterInput = await popover.boundingBox()
    assert.ok(Math.abs(afterInput.y - released.y) < 2, '新增 YAML 行触发重排不应把浮层推向上方')
    assert.ok(Math.abs(afterInput.height - released.height) < 2, '增行后保留手调高度')
    await page.evaluate((at) => window.fmExternal(at, 5, 'external', 2), FM_DOC.indexOf('hello'))
    await popover.locator('.vsidian-fm-pop-reload').click()
    const reloaded = await popover.boundingBox()
    assert.equal(await draftText(page), 'title: external\ncount: 3')
    assert.ok(Math.abs(reloaded.height - initial.height) < 2, '重载恢复自然高度')
    assert.ok(Math.abs(reloaded.y - initial.y) < 2, '重载恢复按按钮定位')
    assert.equal(await source.evaluate((el) => el.style.getPropertyValue('--vsidian-fm-source-height')), '')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 上拖触及三行下限后，新增 YAML 行恢复自动撑高 ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    await page.locator('button.vsidian-fm-edit').click()
    const popover = page.locator('.vsidian-fm-popover')
    const source = popover.locator('.vsidian-fm-pop-source')
    const initial = (await source.boundingBox()).height
    await dragResize(page, popover, 75)
    assert.ok((await source.boundingBox()).height > initial + 60, '先设置手调高度')
    await dragResize(page, popover, -155)
    assert.ok(Math.abs((await source.boundingBox()).height - initial) < 2, '上拖回到自然三行高度')
    await replaceDraft(page, 'title: local\ncount: 8\nflag: true\nmore: 11\nlast: prop')
    assert.ok((await source.boundingBox()).height > initial + 25, '回到下限后，增行能自动撑高编辑器')
    assert.equal(await source.evaluate((el) => el.style.getPropertyValue('--vsidian-fm-source-height')), '')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- Live 源码浮层：键入、撤销、缩进、颜色、行号、锚点与拖拽 ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    const edit = page.locator('button.vsidian-fm-edit')
    await edit.click()
    const popover = page.locator('.vsidian-fm-popover')
    const source = popover.locator('.vsidian-fm-pop-source')
    const editor = source.locator('.cm-content')
    assert.ok(await editor.evaluate((el) => el === document.activeElement), '打开后焦点进入 YAML 草稿')
    assert.equal(await draftText(page), 'title: hello\ncount: 3')
    assert.deepEqual(await popover.locator('.cm-lineNumbers .cm-gutterElement:visible').allTextContents(), ['1', '2'])
    const anchor = await edit.boundingBox()
    const initial = await popover.boundingBox()
    assert.ok(anchor && initial && Math.abs(initial.y - anchor.y - anchor.height - 6) < 2, '浮层贴标题栏按钮')
    assert.equal(Math.round(initial.width), 480)
    await assertYamlPaint(source.locator('.tok-number'), { text: '3' })
    await page.addStyleTag({ content:
      '.vsidian-fm-pop-rows .vsidian-fm-pop-input { background-color: rgb(219, 229, 239); }' +
      '.vsidian-fm-pop-input:focus-within { outline-color: rgb(21, 87, 156); }' +
      '.vsidian-fm-pop-footer .vsidian-fm-pop-add { border: 1px solid rgb(12, 34, 56); }' })
    assert.equal(await editor.evaluate((el) => getComputedStyle(el.closest('.cm-editor')).backgroundColor),
      'rgb(219, 229, 239)', '旧浮层输入选择器应命中实际绘制面')
    assert.equal(await popover.locator('.vsidian-fm-pop-save').evaluate((el) => getComputedStyle(el).borderTopColor),
      'rgb(12, 34, 56)', '旧主按钮选择器应命中保存')
    const oldInput = popover.locator('.vsidian-fm-pop-input')
    const focus = await oldInput.evaluate((el) => {
      const style = getComputedStyle(el)
      return [el.matches(':focus-within'), style.outlineStyle, style.outlineWidth, style.outlineColor]
    })
    assert.deepEqual(focus, [true, 'solid', '1px', 'rgb(21, 87, 156)'],
      '旧输入焦点样式应画在实际具有焦点的编辑器上')
    const normal = await source.boundingBox()
    await dragResize(page, popover, 80)
    assert.ok((await source.boundingBox()).height >= normal.height + 70, '底边拖拽应提高编辑面')
    const resized = await popover.boundingBox()
    assert.ok(resized.y + resized.height <= 472, '拖拽后浮层保持视口内')

    await page.keyboard.press('Tab')
    assert.equal(await draftText(page), '  title: hello\ncount: 3')
    await page.keyboard.press('Shift+Tab')
    assert.equal(await draftText(page), 'title: hello\ncount: 3')
    await replaceDraft(page, 'title: changed\ncount: 3')
    await page.keyboard.press('ControlOrMeta+z')
    assert.equal(await draftText(page), 'title: hello\ncount: 3')
    await page.keyboard.press('ControlOrMeta+y')
    assert.equal(await draftText(page), 'title: changed\ncount: 3')
    await page.keyboard.press('ControlOrMeta+s')
    assert.equal(await page.evaluate(() => window.fmDoc()), FM_DOC, '保存动作之前只修改草稿')
    assert.deepEqual(await editRequests(page), [], '草稿与撤销不出站')
    assert.deepEqual(await page.evaluate(() => window.fmBubbledKeys()), [], '撤销、重做与保存键不落穿宿主')
    await page.keyboard.press('ControlOrMeta+Enter')
    assert.equal(await popover.count(), 0)
    assert.equal(await page.evaluate(() => window.fmDoc()), FM_DOC.replace('hello', 'changed'))
    assert.equal(await page.locator('.vsidian-fm-value').first().textContent(), 'changed')
    assert.equal((await editRequests(page)).length, 1, '一笔结构写回')
    assert.equal((await editRequests(page))[0].changes.length, 1)
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 错误定位；外点、Esc、二次点编辑及确认框的三条路径 ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    const edit = page.locator('button.vsidian-fm-edit')
    const popover = page.locator('.vsidian-fm-popover')
    const confirm = popover.getByRole('alertdialog')
    await edit.click()
    await page.addStyleTag({ content: '.vsidian-fm-pop-input.vsidian-fm-pop-invalid { border-color: rgb(181, 44, 63); }' })
    await replaceDraft(page, 'title: x\ntitle: duplicate')
    await page.keyboard.press('ControlOrMeta+Enter')
    const diagnostic = popover.locator('.vsidian-fm-pop-error')
    assert.ok(await diagnostic.isVisible(), '重复键错误应可见')
    assert.match(await diagnostic.textContent(), /第 2 行.*unique/i)
    const invalidInput = popover.locator('.vsidian-fm-pop-input.vsidian-fm-pop-invalid')
    const border = await invalidInput.evaluate((el) => {
      const style = getComputedStyle(el)
      return [style.borderTopStyle, style.borderTopWidth, style.borderTopColor]
    })
    assert.deepEqual(border, ['solid', '1px', 'rgb(181, 44, 63)'],
      '旧非法态片段可覆盖实际输入面上的错误描边')
    assert.equal(await page.evaluate(() => window.fmDraft()?.line), 2, '光标定位到报错行')
    assert.equal(await draftText(page), 'title: x\ntitle: duplicate')
    assert.deepEqual(await editRequests(page), [])
    await page.mouse.click(630, 470)
    assert.ok(await confirm.isVisible(), '点外部弹出三选确认')
    assert.equal(await confirm.getByRole('button').count(), 3)
    await confirm.getByRole('button', { name: '保存', exact: true }).click()
    assert.ok(!(await confirm.isVisible()) && await diagnostic.isVisible(), '确认保存校验失败回编辑面')
    await page.keyboard.press('Escape')
    assert.ok(await confirm.isVisible(), 'Esc 触发同一保护')
    await page.keyboard.press('Escape')
    assert.ok(!(await confirm.isVisible()), '确认框内 Esc 返回草稿')
    await edit.click()
    assert.ok(await confirm.isVisible(), '再点编辑按钮触发同一保护')
    await confirm.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal(await draftText(page), 'title: x\ntitle: duplicate', '取消确认保留草稿')
    await page.keyboard.press('Escape')
    await confirm.getByRole('button', { name: '放弃', exact: true }).click()
    assert.equal(await popover.count(), 0, '放弃关闭浮层')
    assert.equal(await page.evaluate(() => window.fmDoc()), FM_DOC)

    await edit.click()
    await replaceDraft(page, 'title: saved from confirmation')
    assert.ok(!(await diagnostic.isVisible()))
    await page.keyboard.press('Escape')
    for (const [name, key] of [['取消', 'ControlOrMeta+Enter'], ['放弃', 'ControlOrMeta+Alt+Enter'],
      ['取消', 'ControlOrMeta+Shift+Enter']]) {
      const target = confirm.getByRole('button', { name, exact: true })
      await target.focus()
      await page.keyboard.press(key)
      assert.ok(await confirm.isVisible(), name + ' 聚焦时组合键不得绕过确认')
      assert.ok(await target.evaluate((el) => el === document.activeElement))
      assert.equal(await page.evaluate(() => window.fmDoc()), FM_DOC, '确认期间正文不写回')
      assert.deepEqual(await editRequests(page), [])
    }
    await confirm.getByRole('button', { name: '保存', exact: true }).click()
    assert.equal(await popover.count(), 0)
    assert.equal(await page.locator('.vsidian-fm-value').textContent(), 'saved from confirmation')
    assert.equal((await editRequests(page)).length, 1)
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- Live：外层删除两击确认，强制关闭有改动的草稿 ----
  {
    const { page, errors } = await openPage()
    const text = '---\ntitle: before\n---\n正文'
    await page.evaluate((t) => window.initFmDoc(t, 'live'), text)
    const remove = page.locator('button.vsidian-fm-delete')
    const edit = page.locator('button.vsidian-fm-edit')
    assert.ok((await remove.boundingBox()).x < (await edit.boundingBox()).x, '删除在编辑按钮左侧')
    await edit.click()
    await replaceDraft(page, 'title: draft')
    const original = await remove.evaluate((el) => getComputedStyle(el).backgroundColor)
    await remove.click()
    assert.equal(await remove.textContent(), '确认删除')
    assert.notEqual(await remove.evaluate((el) => getComputedStyle(el).backgroundColor), original)
    assert.equal(await page.evaluate(() => window.fmDoc()), text, '首击不写回')
    assert.equal(await page.getByRole('alertdialog').count(), 0, '删除不进入草稿的三选提示')
    await remove.click()
    assert.equal(await page.evaluate(() => window.fmDoc()), '正文', '整段与分隔换行均移除')
    assert.equal(await page.locator('.vsidian-fm-popover').count(), 0)
    assert.equal(await remove.count(), 0)
    assert.equal((await editRequests(page)).length, 1)
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 8192 边界：假围栏无删除入口；真换行和 EOF 可以精确删除 ----
  const headAtLimit = '---\ntitle: before\n# ' + 'a'.repeat(8168) + '\n---'
  assert.equal(headAtLimit.length, 8192)
  {
    const { page, errors } = await openPage()
    const text = headAtLimit + 'suffix\nBody'
    await page.evaluate((t) => window.initFmDoc(t, 'live'), text)
    assert.equal(await page.locator('.vsidian-fm-header').count(), 0, '假围栏不应成型为属性卡')
    assert.equal(await page.locator('.vsidian-fm-delete').count(), 0, '假围栏不应发射删除按钮')
    assert.equal(await page.locator('.vsidian-fm-edit').count(), 0, '假围栏不应发射编辑按钮')

    const selection = { anchor: text.indexOf('before'), head: text.indexOf('before') + 'before'.length }
    await page.evaluate((range) => window.controller.getView().dispatch({ selection: range }), selection)
    const observed = await page.evaluate(() => {
      const { anchor, head } = window.controller.getView().state.selection.main
      return { anchor, head, text: window.fmDoc() }
    })
    assert.deepEqual(observed, { ...selection, text }, '普通正文保持原文及指定选区')
    assert.deepEqual(await editRequests(page), [], '识别和选区变化均不写回')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  for (const [tail, body] of [['\nBody', 'Body'], ['', '']]) {
    const { page, errors } = await openPage()
    const text = headAtLimit + tail
    await page.evaluate((t) => window.initFmDoc(t, 'live'), text)
    const remove = page.locator('button.vsidian-fm-delete')
    assert.ok(await page.locator('.vsidian-fm-header').isVisible(), '真实换行或 EOF 应正常绘制属性卡')
    await remove.click()
    assert.equal(await remove.textContent(), '确认删除')
    assert.equal(await page.evaluate(() => window.fmDoc()), text, '首击仅进入确认态')
    assert.deepEqual(await editRequests(page), [], '首击不写回')
    await remove.click()
    assert.equal(await page.evaluate(() => window.fmDoc()), body, '二击只删除头区和一个分隔换行')
    assert.equal(await remove.count(), 0)
    assert.deepEqual(await editRequests(page), [{
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: text.length - body.length, text: '' }],
    }], '只发送一次精确删除')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 清空仍成型，空属性卡可以再次写入 ----
  {
    const { page, errors } = await openPage()
    const original = '---\ncount: 3\n---\n正文'
    await page.evaluate((t) => window.initFmDoc(t, 'live'), original)
    const edit = page.locator('button.vsidian-fm-edit')
    await edit.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('ControlOrMeta+Enter')
    assert.equal(await page.evaluate(() => window.fmDoc()), '---\n---\n正文')
    assert.ok(await edit.isVisible(), '空属性卡仍可编辑')
    await edit.click()
    assert.equal(await draftText(page), '')
    await page.keyboard.type('count: 4')
    await page.locator('.vsidian-fm-pop-save').click()
    assert.equal(await page.evaluate(() => window.fmDoc()), original.replace('3', '4'))
    assert.equal(await page.locator('.vsidian-fm-value').textContent(), '4')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 行数自适应封顶、复杂 YAML 可保存，Live / 阅读共用色板 ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    await page.locator('button.vsidian-fm-edit').click()
    const source = page.locator('.vsidian-fm-pop-source')
    const small = (await source.boundingBox()).height
    const manyLines = Array.from({ length: 40 }, (_, i) => 'key' + i + ': ' + i).join('\n')
    await replaceDraft(page, manyLines)
    const grown = (await source.boundingBox()).height
    assert.ok(grown > small + 100 && grown < 330, '自动高度限在约 14 行')
    assert.ok(await source.locator('.cm-scroller').evaluate((el) => el.scrollHeight > el.clientHeight),
      '超限在编辑面内部滚动')
    await replaceDraft(page, 'outer:\n  inner: 12')
    await page.keyboard.press('ControlOrMeta+Enter')
    assert.equal(await page.locator('.vsidian-fm-degraded-hint').count(), 1)
    const live = page.locator('.vsidian-view-live .vsidian-frontmatter-line .tok-number')
    await assertYamlPaint(live, { text: '12', fence: '.vsidian-fm-fence-line' })

    await page.evaluate(() => window.fmReading())
    const pre = page.locator('.vsidian-view-reading .vsidian-reading-frontmatter-text')
    assert.equal(await pre.textContent(), '---\nouter:\n  inner: 12\n---')
    await assertYamlPaint(pre.locator('.tok-number'), { text: '12', fence: '.vsidian-fm-fence' })
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- 只读引用复用阅读块：悬停与嵌入展开后仍按 YAML 着色 ----
  {
    const { page, errors } = await openPage()
    const yaml = '---  \nouter:\n  inner: 12\n  html: "<i>&tag</i>"\n...  '
    await page.evaluate((text) => window.initFmReferences(text), yaml + '\n\n# 目标\n')
    const embed = '.vsidian-embed-card .vsidian-hover-fm'
    const hover = '.vsidian-hover-popup .vsidian-hover-fm'
    for (const scope of [embed, hover]) {
      if (scope === hover) await page.locator('a.vsidian-wikilink').first().hover()
      const section = page.locator(scope + ':visible')
      await section.locator(':scope > .vsidian-fm-header').hover()
      await section.locator('.vsidian-hover-fm-toggle').click()
      const pre = section.locator('pre.vsidian-reading-frontmatter-text')
      assert.equal(await pre.textContent(), yaml, '预览中 YAML 仍与原文逐字相同')
      assert.equal(await pre.locator('i').count(), 0, '预览中源码不会解释为 HTML')
      await assertYamlPaint(pre.locator('.tok-number'), { text: '12', fence: scope + ' .vsidian-fm-fence' })
    }
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- live：浮层打开期间外部改坏头区 → 浮层自动关闭；恢复后卡片回归 ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    await page.locator('button.vsidian-fm-edit').click()
    assert.equal(await page.evaluate(() => window.fmPopoverOpen()), true)
    // 外部变更改坏头区（模拟另一面板写入嵌套）→ 降级源码 + 浮层自动关
    await page.evaluate(() => window.fmExternal(4, 0, 'nested:\n  k: 1\n', 2))
    assert.equal(await page.locator('.vsidian-fm-row').count(), 0, '非法头区应降级（卡片消失）')
    assert.equal(await page.locator('.vsidian-fm-card-line').count(), 0, '降级后卡片行类消失')
    assert.equal(await page.evaluate(() => window.fmPopoverOpen()), false, '降级应自动关闭浮层')
    // 降级形态光标可入源码（可编辑）
    await page.locator('.cm-line').nth(2).click()
    const headInSource = await page.evaluate(() => window.fmHead())
    assert.ok(headInSource > 0 && headInSource < 40, '降级形态光标应可进入源码')
    await page.evaluate(() => window.fmExternal(4, 'nested:\n  k: 1\n'.length, '', 3))
    assert.equal(await page.locator('.vsidian-fm-row').count(), 2, '恢复合法后卡片回归')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- reading：同款表格只读呈现 + 标题栏（无按钮） ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'reading'), ARRAY_DOC)
    const rows = page.locator('.vsidian-reading-frontmatter .vsidian-fm-row')
    assert.equal(await rows.count(), 3, '阅读侧应有宿主行 + 两项行')
    assert.equal(await page.locator('.vsidian-reading-frontmatter .vsidian-fm-key').first()
      .textContent(), 'tags', '键列文本呈现')
    const itemTexts = await page.locator('.vsidian-reading-frontmatter .vsidian-fm-item-row .vsidian-fm-value')
      .allTextContents()
    assert.deepEqual(itemTexts, ['alpha', 'beta'], '项行文本呈现')
    const box = await rows.first().boundingBox()
    assert.ok(box && box.width > 50 && box.height > 8, '阅读侧行应有可见面积')
    // 标题栏在场（图标 + 标题），修改按钮不发射
    const header = page.locator('.vsidian-reading-frontmatter .vsidian-fm-header')
    assert.equal(await header.count(), 1, '阅读侧标题栏应在场')
    assert.equal(await header.locator('.vsidian-fm-header-title').textContent(), '属性',
      '阅读侧标题文字（i18n）')
    // live 视图此刻仅隐藏未卸载，按钮计数须限定阅读容器内
    assert.equal(await page.locator('.vsidian-reading-frontmatter button.vsidian-fm-edit').count(), 0,
      '阅读侧标题栏不发射修改按钮')
    assert.equal(await page.locator('.vsidian-reading-frontmatter button.vsidian-fm-delete').count(), 0)
    const readingKeyWeight = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.vsidian-reading-frontmatter .vsidian-fm-key')).fontWeight)
    assert.equal(readingKeyWeight, '400', '阅读侧键列应为常规字重')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- reading：复杂形态降级为转义源码块 ----
  {
    const { page, errors } = await openPage()
    const degraded = '---\ntitle: 元\nouter:\n  inner: 1\n---\n\n正文\n'
    await page.evaluate((t) => window.initFmDoc(t, 'reading'), degraded)
    assert.equal(await page.locator('.vsidian-reading-frontmatter .vsidian-fm-table').count(), 0,
      '复杂形态不产表格')
    assert.equal(await page.locator('.vsidian-reading-frontmatter-text').count(), 1,
      '降级为转义源码块')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- live：折叠与代码块同交互（chevron + 标题栏热区，真实鼠标，零写回） ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    // 展开态：chevron 在场且未收起；修改按钮在场
    const foldBtn = page.locator('button.vsidian-fm-fold')
    assert.equal(await foldBtn.count(), 1, '折叠 chevron 应在场')
    assert.equal(await foldBtn.getAttribute('aria-expanded'), 'true', '展开态 aria-expanded')
    // 点 chevron 折叠：行从绘制层消失、修改按钮让位、收起态行类与转向在场
    await foldBtn.click()
    assert.equal(await page.locator('.vsidian-fm-row').count(), 0, '折叠后键值行应消失')
    assert.equal(await page.locator('button.vsidian-fm-edit').count(), 0, '收起态不发射修改按钮')
    assert.equal(await page.locator('button.vsidian-fm-delete').count(), 0, '收起态不发射删除按钮')
    assert.equal(await page.locator('.vsidian-fm-card-folded').count(), 1, '首行应携带收起类')
    const collapsed = page.locator('button.vsidian-fm-fold')
    assert.equal(await collapsed.getAttribute('aria-expanded'), 'false', '收起态 aria-expanded')
    assert.ok(await collapsed.evaluate((el) =>
      el.classList.contains('vsidian-fm-fold-collapsed')), '收起态 chevron 应带转向修饰')
    // 标题栏仍可见且有面积（折叠的承载面）
    const headerBox = await page.locator('.vsidian-fm-header').boundingBox()
    assert.ok(headerBox && headerBox.height > 8, '收起态标题栏应可见')
    assert.equal(await page.evaluate(() => window.fmDoc()), FM_DOC, '折叠零写回')
    assert.equal((await editRequests(page)).length, 0, '折叠零 edit.request')
    // 标题栏空白热区（标题文字）点击展开：整条标题栏同为切换入口
    await page.locator('.vsidian-fm-header-title').click()
    assert.equal(await page.locator('.vsidian-fm-row').count(), 2, '热区点击应展开恢复键值行')
    assert.equal(await page.locator('.vsidian-fm-card-folded').count(), 0, '展开后收起类消失')
    assert.equal(await page.locator('button.vsidian-fm-edit').count(), 1, '展开后修改按钮回归')
    // 修改按钮点击只开浮层不折叠（按钮不冒泡触发热区）
    await page.locator('button.vsidian-fm-edit').click()
    assert.equal(await page.evaluate(() => window.fmPopoverOpen()), true, '修改按钮应开浮层')
    assert.equal(await page.locator('.vsidian-fm-row').count(), 2, '开浮层不得折叠卡片')
    // 浮层打开期间折叠：浮层自动关闭（编辑对象已随表格隐藏）
    await page.locator('button.vsidian-fm-fold').click()
    assert.equal(await page.evaluate(() => window.fmPopoverOpen()), false, '折叠应关闭浮层')
    assert.equal(await page.locator('.vsidian-fm-row').count(), 0, '折叠后行消失')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- reading：折叠（表格收起类 + 行隐藏）与热区展开（真实鼠标） ----
  {
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'reading'), ARRAY_DOC)
    const readingRows = page.locator('.vsidian-reading-frontmatter .vsidian-fm-row')
    assert.equal(await readingRows.count(), 3, '阅读侧折叠前行在场')
    const readingFold = page.locator('.vsidian-reading-frontmatter button.vsidian-fm-fold')
    assert.equal(await readingFold.count(), 1, '阅读侧折叠 chevron 应在场（挂载装饰）')
    await readingFold.click()
    const table = page.locator('.vsidian-reading-frontmatter .vsidian-fm-table')
    assert.ok(await table.evaluate((el) => el.classList.contains('vsidian-fm-folded')),
      '折叠后表格应携带收起类')
    assert.equal(await readingRows.count(), 3, '行元素保留（隐藏由 CSS 承担）')
    const rowDisplay = await readingRows.first().evaluate((el) => getComputedStyle(el).display)
    assert.equal(rowDisplay, 'none', '收起态行应在绘制层隐藏')
    // 表壳边框保留（收起态标题栏即卡片全部可见面）
    const tableBox = await table.boundingBox()
    assert.ok(tableBox && tableBox.height > 8, '收起态表壳应有可见面积')
    // 热区（标题文字）展开
    await page.locator('.vsidian-reading-frontmatter .vsidian-fm-header-title').click()
    assert.ok(!(await table.evaluate((el) => el.classList.contains('vsidian-fm-folded'))),
      '热区点击应展开')
    assert.equal(await readingRows.first().evaluate((el) => getComputedStyle(el).display),
      'grid', '展开后行恢复网格呈现')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

  // ---- #424 降级源码态轻提示：可见（浅色小字、与 --- 左对齐）、
  //      纯装饰（pointer-events 穿透、不可聚焦、点击落到编辑器）、
  //      成型态不发射 ----
  {
    const { page, errors } = await openPage()
    const DEGRADED_DOC = [
      '---', 'title: hello', 'perm:', '  bash: deny', '---', '', '正文段落。', '',
    ].join('\n')
    await page.evaluate((t) => window.initFmDoc(t, 'live'), DEGRADED_DOC)
    const hint = page.locator('.vsidian-fm-degraded-hint')
    assert.equal(await hint.count(), 1, '降级文档应发射一条轻提示')
    // 可见且非零面积（用户看到的东西，不是 DOM 存在性）
    const box = await hint.boundingBox()
    assert.ok(box && box.height > 5 && box.width > 10, `提示应有可见面积: ${JSON.stringify(box)}`)
    // 文案非空、穿透与不可选、小号字
    const style = await hint.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { text: el.textContent, pe: cs.pointerEvents, us: cs.userSelect, size: cs.fontSize }
    })
    assert.ok(style.text && style.text.length >= 4, `提示文案非空: ${style.text}`)
    assert.equal(style.pe, 'none', '鼠标穿透（pointer-events: none）')
    assert.equal(style.us, 'none', '不可选区（user-select: none）')
    assert.ok(parseFloat(style.size) <= 12, `浅色小字（≤12px 实际 ${style.size}）`)
    // 与首道 --- 分割线左对齐：同容器同 padding 起点（block widget 与
    // .cm-line 同级，取首行 `---` 的左缘对比）
    const firstFence = page.locator('.cm-content .cm-line').first()
    const [hintLeft, fenceLeft] = await Promise.all([
      hint.evaluate((el) => el.getBoundingClientRect().left),
      firstFence.evaluate((el) => el.getBoundingClientRect().left),
    ])
    assert.ok(Math.abs(hintLeft - fenceLeft) < 1,
      `提示与 --- 左对齐（提示 ${hintLeft} vs 围栏 ${fenceLeft}）`)
    // 点击穿透：点击提示中心，焦点/光标落到编辑器（提示不拦截）
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const focusClass = await page.evaluate(() =>
      document.activeElement ? document.activeElement.className : null)
    assert.ok(String(focusClass).includes('cm-content'), `点击穿透后焦点在编辑器: ${focusClass}`)
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }
  {
    // 成型态对照：不发射
    const { page, errors } = await openPage()
    await page.evaluate((t) => window.initFmDoc(t, 'live'), FM_DOC)
    assert.equal(await page.locator('.vsidian-fm-degraded-hint').count(), 0,
      '成型卡片态不发射降级提示')
    assert.deepEqual(errors, [], '页面不能有未捕获异常')
    await page.close()
  }

} finally {
  await browser.close()
}
console.log('frontmatterTable: 全部场景通过')
