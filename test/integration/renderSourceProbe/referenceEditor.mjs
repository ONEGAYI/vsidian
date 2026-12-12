// #796 消费者只用公开页面 SDK，不接收笔记路径、授权记录或测试侧文件结果。
import { defineAddonPage } from 'vsidian-addon-sdk'

defineAddonPage('vsidian-test-fixture.source-probe', async sdk => {
  const refs = sdk.renderers.references
  const execution = sdk.renderers.execution
  const trace = data => sdk.channel.request('trace', data)
  const capability = await trace({ op: 'capability', available: !!refs, watch: typeof refs?.watch === 'function' })
  const aliases = capability.result === 'aliases'
  const svgOf = async (op, code, context) => {
    if (!refs || !context?.source) throw Error('missing source')
    const { source, mode } = context
    const partition = await refs.cachePartition?.(source)
    const result = await refs.read(source, code)
    const svg = result.status === 'allowed' ? new TextDecoder().decode(result.bytes) : ''
    const name = svg.match(/([AB]-\d+)/)?.[0]
    const external = await refs.read(source, '../../outside.csv')
    const forged = await refs.read({ ...source }, code)
    const silent = await refs.request(source, '../../outside.csv', new MouseEvent('click'))
    const checked = await execution.query(source, ['probe'])
    const simulated = await execution.run(source, { inputs: [], steps: [{ tool: 'probe', outputs: [] }] },
      { event: new MouseEvent('click') })
    await trace({ op, mode, language: context.language, name, partition, status: result.status, external: external.status,
      forged: forged.status, silent: silent.status, checked: checked.status, simulated: simulated.status, id: source.id })
    return svg
  }

  const handle = sdk.renderers.register({
    usesSource: true,
    ...(aliases && { caseInsensitive: true, aliases: [] }),
    rendererId: 'reference', label: 'V04', languages: ['v00'], modes: ['live', 'reading'], exportFormats: ['svg'],
    mount(container, code, context) {
      if (!context.source || !refs) return
      const { source, mode } = context
      // 直接数入口；失效的旧挂载可能在异步读回之前就退场。
      void trace({ op: 'mountStart', id: source.id, mode, code, language: context.language })
      let revision = 0
      let watch
      refs.onDidInvalidate(context.source, async () => {
        ++revision
        watch?.dispose()
        const result = await refs.read(context.source, code)
        await trace({ op: 'invalidated', id: context.source.id, status: result.status })
      })
      const draw = async op => {
        const current = ++revision
        const svg = await svgOf(op, code, context)
        if (current !== revision) return
        const name = svg.match(/[AB]-\d+/)?.[0]
        if (!name) {
          container.textContent = code
          return
        }
        watch ??= refs.watch?.(source, code, ({ kind, visible }) => {
          ++revision
          void trace({ op: 'dependency', id: source.id, mode, kind, visible })
          container.textContent = code
          if (visible && kind === 'changed') void draw('redraw')
        })
        // 仅从夹具已知内容取文本标记；不把读回的任意 SVG 作为 HTML 注入。
        const marker = document.createElement('span')
        marker.style.display = 'inline-block'
        marker.style.color = 'white'
        marker.style.backgroundColor = name === 'B-93' ? 'rgb(22, 76, 185)' :
          name === 'A-61' ? 'rgb(223, 70, 9)' : name === 'B-94' ? 'rgb(47, 148, 75)' : 'rgb(140, 54, 170)'
        marker.textContent = name
        container.replaceChildren(marker)
      }
      void draw('mount')
    },
    release(_container, context) {
      if (aliases) void trace({ op: 'release', language: context.language, id: context.source?.id })
    },
    async exportSvg(code, _language, context) {
      const svg = await svgOf('exportSvg', code, context)
      if (!svg.includes('A-61') && !svg.includes('B-93')) throw Error('no approved fixture')
      return svg
    },
  })
  if (!aliases) return
  sdk.renderers.register({
    rendererId: 'legacy', label: 'Exact', languages: ['V00'], modes: ['live', 'reading'], exportFormats: [],
    mount(container, _code, context) {
      const marker = document.createElement('span')
      marker.style.backgroundColor = 'rgb(216, 170, 20)'
      marker.textContent = context.language
      container.appendChild(marker)
    },
  })
  async function followAliases() {
    for (;;) {
      const reply = await sdk.channel.request('nextAliases', null, { timeoutMs: 60000 })
      if (!reply.ok || reply.result === null) return
      const accepted = handle.updateAliases?.(reply.result)
      await trace({ op: 'aliases', accepted })
    }
  }
  void followAliases()
})
