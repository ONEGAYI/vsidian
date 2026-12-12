// #351 T02 测试组件设置页源码（模拟组件作者用公开 SDK 在自身设置页
// 挂载内容并经 JSON 通道与宿主通信）。挂载行为：
// - mountRoot 渲染标题与按钮（按钮触发通道请求——交互路径留存给人工
//   验证；集成断言走装载即请求，不依赖跨进程点击）；
// - 装载即发 t02.settingsEcho（setup scope——停用后仍服务的通道），
//   回执结局经 t02.report 上报；
// - 资源子目录经 sdk.resourceUri 引用 logo.png（授权资源装载证据）。
// - #582 用公开 sdk.locale 渲染组件自有字典；下一帧经既有 t02.report
//   通道回报实际标题/计算色/可见性，真宿主断言不新增生产 DOM 探针。
import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

const ADDON_ID = 'vsidian-test-fixture.addon-t02'
const COPY = {
  en: { title: 'T02 test addon settings', echo: 'Echo', group: 'Options', flag: 'T02 flag' },
  'zh-cn': { title: 'T02 测试组件设置', echo: '回声', group: '选项', flag: 'T02 开关' },
}

defineAddonPage(ADDON_ID, (sdk: VsidianAddonPageSdk) => {
  const root = sdk.mountRoot()
  if (!root) {
    throw new Error('设置页 SDK 未提供挂载根')
  }
  root.className = 't02-settings-root'
  const locale = sdk.locale
  if (!locale) {
    throw new Error('设置页 SDK 未提供 locale 面')
  }
  const title = document.createElement('h3')
  title.className = 't02-title'
  root.append(title)

  // 授权资源引用（resourceUri 解析锚 = 登记的首个资源子目录）
  const logoSrc = sdk.resourceUri('logo.png')
  if (logoSrc) {
    // 先挂监听再设 src（V02 实证竞态：src 先设可能错过 load 事件）
    const logo = document.createElement('img')
    logo.alt = 'logo'
    const done = new Promise<boolean>((resolve) => {
      logo.addEventListener('load', () => resolve(true))
      logo.addEventListener('error', () => resolve(false))
    })
    logo.src = logoSrc
    root.append(logo)
    void done.then((loaded) =>
      sdk.channel.request('t02.report', { topic: 'settingsLogo', ok: true, logoLoaded: loaded }))
  }

  const ping = document.createElement('button')
  ping.type = 'button'
  ping.addEventListener('click', () => {
    void sdk.channel.request('t02.settingsEcho', { phase: 'click' })
  })
  root.append(ping)
  const ui = sdk.settingsControls
  if (!ui) throw new Error('设置页 SDK 未提供 settingsControls 面')
  const group = ui.expandable({ label: { zh: COPY['zh-cn'].group, en: COPY.en.group } })
  const flag = document.createElement('p')
  let resourceStatus: string | undefined
  let resourceUpdates = 0
  const pack = ui.resource({
    kind: 'package', resource: 'chart', source: 'custom', label: { zh: '图表运行包', en: 'Chart runtime' },
    onState: state => {
      resourceUpdates++
      resourceStatus = state.versions.find(v => v.resource === 'chart')?.status
    },
  })
  group.content.append(flag, pack.element)
  root.append(group.element)

  // 每次工厂调用独有身份，用于区分热更与意外重新装载（代次号本身不够）。
  const instanceId = `${sdk.addon.generation}:${Date.now()}:${Math.random()}`
  let disposed = false
  let changes = 0
  sdk.onDispose(() => { disposed = true })
  const renderLocale = (lang: string, phase: 'initial' | 'change'): void => {
    const copy = lang === 'zh-cn' ? COPY['zh-cn'] : COPY.en
    title.textContent = copy.title
    ping.textContent = copy.echo
    flag.textContent = copy.flag
    const changeCount = changes
    // 工厂可能先于详情挂载运行；仅在可见后上报，60 帧仍未挂载则回报
    // visible=false 供失败诊断，不把 jsdom/脱离文档的 DOM 当作绘制证据。
    const reportPaint = (framesLeft: number): void => {
      if (disposed || locale.get() !== lang) return
      const style = getComputedStyle(title)
      const rect = title.getBoundingClientRect()
      const visible = title.isConnected && style.display !== 'none' && style.visibility === 'visible' &&
        rect.width > 0 && rect.height > 0
      if (!visible && framesLeft > 0) {
        requestAnimationFrame(() => reportPaint(framesLeft - 1))
        return
      }
      void sdk.channel.request('t02.report', {
        topic: 'settingsLocale', locale: lang, phase, changeCount, instanceId,
        generation: sdk.addon.generation, titleText: title.textContent,
        titleColor: style.color, visible,
      })
    }
    requestAnimationFrame(() => reportPaint(60))
  }
  renderLocale(locale.get(), 'initial')
  locale.onChange((lang) => { changes += 1; renderLocale(lang, 'change') })

  // #792 模拟异步自绘。只把属于本组件的实际控件交给平台，并从控件本身读绘制结果。
  const settings = sdk.settingsContext
  const reportSources = async () => {
    for (const enabled of [true, false]) {
      const count = resourceUpdates
      const result = await sdk.channel.request('t02.customSource', enabled)
      if (!result.ok || result.result !== true) throw new Error('自定义下载源登记失败')
      for (let i = 0; i < 120 && resourceUpdates === count && !disposed; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
      if (disposed) return
      const rect = pack.element.getBoundingClientRect()
      await sdk.channel.request('t02.report', {
        topic: 'customSource', instanceId, phase: enabled ? 'added' : 'cleared',
        ok: resourceUpdates > count, resourceText: pack.element.innerText,
        visible: rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight,
      })
    }
  }
  // #801 仅测试夹具：经公开控件与宿主交互；探针按原生语义和可见文字点击，未安装时只验证零候选。
  const reportTools = async () => {
    const labels = locale.get() === 'zh-cn'
      ? ['配置', '自动识别', '保存', '取消', '重新检测']
      : ['Configure', 'Auto-detect', 'Save', 'Cancel', 'Check again']
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const wait = async (ready: () => boolean) => {
      for (let i = 0; !disposed && i < 240; i++) {
        await frame()
        if (ready()) return
      }
      throw new Error('等待工具控件超时')
    }
    const press = (parent: HTMLElement, index: number) => {
      const button = [...parent.querySelectorAll('button')].find(b => b.innerText === labels[index])
      if (!button) throw new Error('缺少工具动作：' + labels[index])
      button.click()
      return button
    }
    for (const tool of ['xelatex', 'xdvipdfmx', 'pdftocairo']) {
      let updates = 0
      const row = ui.resource({ kind: 'tool', tool, label: tool, onState: () => { updates++ } })
      group.content.append(row.element)
      await wait(() => updates > 0)
      row.element.scrollIntoView({ block: 'center' })
      press(row.element, 0)
      const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!
      const detect = press(dialog, 1)
      await wait(() => !detect.disabled)
      const bounds = detect.getBoundingClientRect()
      const style = getComputedStyle(detect)
      const visible = dialog.open && style.visibility === 'visible' && style.color !== 'rgba(0, 0, 0, 0)' &&
        bounds.height > 0 && bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight
      const candidates = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      const input = dialog.querySelector<HTMLInputElement>('input[type="text"]')!
      const initial = input.value
      if (candidates.length) candidates[0].click()
      const path = input.value
      const feedback = dialog.querySelector<HTMLElement>('[role="status"]')!.innerText
      const before = await sdk.channel.request('t02.toolStatus', { tool })
      press(dialog, path ? 2 : 3)
      await wait(() => !dialog.open)
      const count = updates
      press(row.element, 4)
      await wait(() => updates > count)
      const after = await sdk.channel.request('t02.toolStatus', { tool })
      await sdk.channel.request('t02.report', {
        topic: 'settingsTool', instanceId, tool, visible, initial, path, feedback,
        options: candidates.map(radio => radio.parentElement!.textContent),
        before: before.ok ? before.result : null, after: after.ok ? after.result : null,
      })
    }
  }
  settings?.onLocateTarget((target) => {
    if (target?.kind !== 'def' || target.key !== 't02.flag') return
    requestAnimationFrame(() => {
      if (disposed) return
      const ok = settings.revealTarget?.(target, flag)
      const rect = flag.getBoundingClientRect()
      const style = getComputedStyle(flag)
      void sdk.channel.request('t02.report', {
        topic: 'settingsNavigation', ok, instanceId,
        visible: group.element.open && rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight,
        outline: { style: style.outlineStyle, cssWidth: style.outlineWidth, color: style.outlineColor, dpr: devicePixelRatio },
      })
      const reportPack = (frames: number): void => {
        if (disposed) return
        if (!resourceStatus && frames > 0) return void requestAnimationFrame(() => reportPack(frames - 1))
        const box = pack.element.getBoundingClientRect()
        const cs = getComputedStyle(pack.element)
        void sdk.channel.request('t02.report', {
          topic: 'settingsResources', instanceId, locale: locale.get(),
          resourceStatus, resourceText: pack.element.innerText,
          visible: box.height > 0 && box.top >= 0 && box.bottom <= innerHeight &&
            cs.visibility === 'visible' && cs.color !== 'rgba(0, 0, 0, 0)',
        }).then(reportSources).then(reportTools).catch(error =>
          sdk.channel.request('t02.report', { topic: 'toolError', instanceId, detail: String(error) }))
      }
      requestAnimationFrame(() => reportPack(120))
    })
  })

  // 装载即发一次 setup scope 通道请求（回执结局经 t02.report 上报——
  // 宿主侧可数，断言「停用后设置通道仍服务」用同一 topic）
  void sdk.channel
    .request('t02.settingsEcho', { phase: 'mounted', generation: sdk.addon.generation })
    .then((outcome) =>
      sdk.channel.request('t02.report', {
        topic: 'settingsEcho',
        ok: outcome.ok,
        echoed: outcome.ok ? outcome.result : null,
      }))
    .catch(() => {
      // 释放等异常不上报
    })
})
