// #796 消费者只用公开页面 SDK，不接收笔记路径、授权记录或测试侧文件结果。
import { defineAddonPage } from 'vsidian-addon-sdk'

defineAddonPage('vsidian-test-fixture.source-probe', async sdk => {
  const refs = sdk.renderers.references
  const trace = data => sdk.channel.request('trace', data)
  const aliases = (await trace({ op: 'capability', available: !!refs })).result === 'aliases'
  const svgOf = async (op, code, context) => {
    if (!refs || !context?.source) throw Error('missing source')
    const { source, mode } = context
    const result = await refs.read(source, code)
    const svg = result.status === 'allowed' ? new TextDecoder().decode(result.bytes) : ''
    const name = svg.match(/([AB]-\d+)/)?.[0]
    const external = await refs.read(source, '../../outside.csv')
    const forged = await refs.read({ ...source }, code)
    const silent = await refs.request(source, '../../outside.csv', new MouseEvent('click'))
    await trace({ op, mode, language: context.language, name, status: result.status, external: external.status,
      forged: forged.status, silent: silent.status, id: source.id })
    return svg
  }

  const handle = sdk.renderers.register({
    usesSource: true,
    ...(aliases && { caseInsensitive: true, aliases: [] }),
    rendererId: 'reference', label: 'V04', languages: ['v00'], modes: ['live', 'reading'], exportFormats: ['svg'],
    mount(container, code, context) {
      if (!context.source || !refs) return
      refs.onDidInvalidate(context.source, async () => {
        const result = await refs.read(context.source, code)
        await trace({ op: 'invalidated', id: context.source.id, status: result.status })
      })
      void svgOf('mount', code, context).then(svg => {
        // 仅从夹具已知内容取文本标记；不把读回的任意 SVG 作为 HTML 注入。
        const marker = document.createElement('span')
        marker.style.display = 'inline-block'
        marker.style.color = 'white'
        marker.style.backgroundColor = svg.includes('B-93') ? 'rgb(22, 76, 185)' : 'rgb(223, 70, 9)'
        marker.textContent = svg.match(/[AB]-\d+/)?.[0] ?? 'failed'
        container.appendChild(marker)
      })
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
