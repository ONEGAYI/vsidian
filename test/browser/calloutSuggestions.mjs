// #875：生产 Live 的原生输入、统一会话、正文取样与变更回执。
import assert from 'node:assert/strict'

export async function checkCalloutSuggestions({ page, panel, active, read, reset, messages, preview }) {
  const rows = panel.locator('[role=option]')
  const labels = panel.locator('.vsidian-suggestion-label')
  const key = chord => page.keyboard.press(chord)
  const type = text => page.keyboard.type(text)
  const release = async () => {
    await key('Escape')
    assert.equal(await panel.count(), 0)
    assert.equal(await page.locator('.vsidian-callout-menu-probe').count(), 0)
  }
  await reset('> ')
  await type('[!')
  assert.equal(await rows.count(), 13, '输入 > [! 立即列出全部规范类型')
  assert.equal(await active.count(), 0)
  assert.equal((await read()).head, 4)
  await release()
  await reset('> [!]')
  await key('ArrowLeft')
  assert.equal(await rows.count(), 13, '移入已有空槽')
  await release()
  assert.equal((await read()).text, '> [!]')
  await reset('> [!warning]- 标题\n> 正文', 6)
  await key('ArrowRight')
  assert.equal(await panel.count(), 0, '经过已有类型不触发')
  await key('Control+Space')
  assert.equal(await rows.count(), 13)
  assert.equal(await active.count(), 0)
  assert.equal(await panel.locator('[aria-current=true] .vsidian-suggestion-label').textContent(), 'warning')
  const marked = await panel.locator('[aria-current=true]').evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2))
  })
  assert.ok(marked, '主动唤起时已有类型滚入可见区域，但不是键盘高亮')
  await rows.filter({ hasText: 'tip' }).click()
  assert.equal((await read()).text, '> [!tip]- 标题\n> 正文')
  assert.equal((await read()).head, 8)
  assert.deepEqual(await page.evaluate(() => window.lastEdit().changes), [{ offset: 4, length: 7, text: 'tip' }],
    '已有右括号不是替换范围的一部分')
  assert.ok(await page.evaluate(() => document.activeElement.matches('.cm-content')))
  await key('Control+z')
  await page.waitForFunction(() => window.readEditor().text === '> [!warning]- 标题\n> 正文')

  await reset('- > > [!]- 标题\n  > > 正文', 8)
  await type('cau')
  assert.deepEqual(await labels.allTextContents(), ['warning'])
  assert.equal(await active.textContent(), 'warning')
  await key('Tab')
  assert.equal((await read()).text, '- > > [!warning]- 标题\n  > > 正文')
  assert.equal((await read()).head, 16)
  await reset('> [')
  await type('!')
  assert.equal(await rows.count(), 13, '未闭合时可触发')
  assert.equal((await read()).text, '> [!')
  await type('caU')
  await key('Enter')
  assert.equal((await read()).text, '> [!warning]')
  await reset('> [!]', 4)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: 'jing', selectionStart: 4, selectionEnd: 4 })
  assert.equal(await panel.count(), 0, '输入法组词期间不提示')
  await cdp.send('Input.insertText', { text: '警' })
  assert.equal(await active.textContent(), 'warning')
  assert.equal(await panel.locator('.vsidian-suggestion-subtitle').textContent(), messages['callout.type.warning'])
  await key('Enter')
  assert.equal((await read()).text, '> [!warning]')
  await reset('> [!waX]- 标题', 7)
  await key('Backspace')
  assert.equal(await active.textContent(), 'warning')
  await release()
  assert.equal((await read()).text, '> [!wa]- 标题')
  for (const prefix of ['> 字面 ', '> 前段\n>\n> ', '> [!note] 标题 ', '> \\', '    > ', '~~~\n> ']) {
    await reset(prefix)
    await type('[!')
    assert.equal(await panel.count(), 0, '不得误触发：' + prefix)
  }
  await reset('> [!')
  await type('novel-type')
  assert.equal(await rows.count(), 0)
  await release()
  assert.equal((await read()).text, '> [!novel-type')
  console.log('[PASS] Callout 触发、已有槽、嵌套、非目标、IME、确认与一次撤销')
  await reset('> [!]', 4)
  await key('Control+Space')
  await key('Enter')
  assert.notEqual((await read()).text, '> [!]', '空查询无高亮时 Enter 留给编辑器')
  assert.ok(!(await read()).text.includes('note'))
  await reset('> [!]', 4)
  await key('Control+Space')
  await key('Tab')
  assert.equal((await read()).text, '> [!]', '无高亮 Tab 不写入候选')
  assert.equal((await read()).head, 5, '交还编辑器后沿用原有 Tab 越过右括号')
  await reset('> [!]', 4)
  await key('Control+Space')
  await cdp.send('Input.imeSetComposition', { text: 'jing', selectionStart: 4, selectionEnd: 4 })
  assert.equal(await panel.count(), 0, '已有候选也不占用输入法按键')
  await cdp.send('Input.insertText', { text: '警' })
  await release()
  assert.equal((await read()).text, '> [!警]')

  // 真实主题令牌、用户样式及同名来源切换，当前高亮和滚动锚点仍属于同一会话。
  const theme = await page.addStyleTag({ content: `
    :root { --vscode-font-family: "Segoe UI", "Microsoft YaHei", sans-serif; }
    body.vscode-light {
      --vscode-editor-foreground: #31353c; --vscode-editor-background: #fff;
      --vscode-editorHoverWidget-background: #f8f8f8; --vscode-editorHoverWidget-foreground: #333;
      --vscode-editorHoverWidget-border: #d7d8da; --vscode-focusBorder: #006bb2;
      --vscode-list-focusBackground: #cde8ff; --vscode-list-hoverBackground: #e5e8ed;
    }
    body.vscode-dark {
      --vscode-editor-foreground: #eee; --vscode-editor-background: #1f1f1f;
      --vscode-editorHoverWidget-background: #252526; --vscode-editorHoverWidget-foreground: #ddd;
      --vscode-editorHoverWidget-border: #454545; --vscode-focusBorder: #0078d4;
      --vscode-list-focusBackground: #04395e; --vscode-list-hoverBackground: #2a2d2e;
    }
    body { background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); }
  ` })
  await page.setViewportSize({ width: 740, height: 560 })
  await page.mouse.move(670, 510)
  const sample = '# 发布前检查\n\n> [!warning] 确认同步范围\n> 导出前先检查公开笔记的附件和链接。\n\n> [!]'
  const at = sample.lastIndexOf('!')
  await reset(sample, at)
  await key('ArrowRight')
  assert.equal(await rows.count(), 13)
  const row = id => rows.filter({ has: page.locator('.vsidian-suggestion-label', { hasText: id }) })
  const icon = id => row(id).locator('.vsidian-callout-choice-tile > span')
  const style = target => target.evaluate(el => {
    const css = getComputedStyle(el)
    return { color: css.color, mask: css.maskImage || css.webkitMaskImage, width: el.getBoundingClientRect().width }
  })
  for (const mode of ['light', 'dark']) {
    await page.evaluate(mode => { document.body.className = 'vscode-' + mode }, mode)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const note = await style(icon('note'))
    assert.match(note.mask, /data:image\/svg\+xml/)
    assert.ok(note.width >= 16)
    const actual = await style(page.locator('.cm-content [data-callout=warning] .callout-icon').first())
    const candidate = await style(icon('warning'))
    assert.equal(candidate.color, actual.color, '颜色来自同一主题下的正文')
    assert.equal(candidate.mask, actual.mask, '默认图标和正文使用相同的遮罩')
    const probe = await row('note').evaluate(item => {
      const label = item.querySelector('.vsidian-suggestion-label').getBoundingClientRect()
      const subtitle = item.querySelector('.vsidian-suggestion-subtitle').getBoundingClientRect()
      return subtitle.top >= label.bottom && subtitle.height > 0
    })
    assert.ok(probe, '中文副标题在规范标识下方')
    await page.screenshot({ path: preview(mode), quality: 84 })
    if (mode === 'light') await key('ArrowDown')
  }

  const olderStyle = await page.addStyleTag({ content: '.vsidian-suggestion { max-height: 220px; }' })
  assert.equal(await panel.evaluate(el => getComputedStyle(el).maxHeight), '220px', '仍可通过标准浮层选择器覆盖高度')
  await olderStyle.evaluate(el => el.remove())
  const variants = [
    { id: 'review', addonId: 'a', aliases: ['rv'], color: '#df389e', icon: 'lucide-check', nameZh: '审阅' },
    { id: 'review', addonId: 'b', aliases: ['rv'], color: '#4895ce', icon: 'lucide-x' },
  ]
  const publish = (version, owner) => page.evaluate(snapshot => window.publishCallouts(snapshot), {
    version, sources: owner ? variants : [], selected: owner ? { review: owner } : {},
  })
  await publish(1, 'a')
  assert.equal(await rows.count(), 14)
  assert.equal(await active.textContent(), 'note')
  await key('ArrowUp')
  await release()
  await reset('> [!]', 4)
  await page.setViewportSize({ width: 220, height: 300 })
  await key('Control+Space')
  await key('ArrowUp')
  assert.equal(await active.textContent(), 'review')
  const lastVisible = await row('review').evaluate(el => {
    const r = el.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
      el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  })
  assert.ok(lastVisible, '窄窗口可滚到末项且可命中')
  assert.equal(await row('review').locator('.vsidian-suggestion-subtitle').textContent(), '审阅')
  assert.equal((await style(icon('review'))).color, 'rgb(223, 56, 158)')
  assert.equal(await icon('review').locator('svg path').count(), 1)
  await publish(2, 'b')
  assert.equal(await active.textContent(), 'review')
  assert.equal(await row('review').locator('.vsidian-suggestion-subtitle').count(), 0)
  assert.equal(await icon('review').locator('svg path').count(), 2)
  assert.equal((await style(icon('review'))).color, 'rgb(72, 149, 206)')
  const snippet = await page.addStyleTag({ content: '[data-callout="review"] { --callout-color: #1abc80; --callout-icon: lucide-check; }' })
  await page.waitForFunction(() => document.querySelectorAll('[aria-selected=true] .vsidian-callout-choice-tile svg path').length === 1)
  assert.equal((await style(icon('review'))).color, 'rgb(26, 188, 128)')
  await publish(3, null)
  assert.equal(await rows.count(), 13)
  assert.equal(await active.count(), 0)
  await release()
  assert.equal((await read()).text, '> [!]')
  await snippet.evaluate(el => el.remove())
  await page.setViewportSize({ width: 760, height: 480 })
  await theme.evaluate(el => el.remove())
  await page.evaluate(() => { document.body.className = '' })
  console.log('[PASS] 明暗主题、动态换源、别名、正文样式、末项滚动与释放')
}
