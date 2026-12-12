// 使用公开 SDK；组件只能取得受控程序交回的命名产物。
import { defineAddonPage } from 'vsidian-addon-sdk'

defineAddonPage('vsidian-test-fixture.source-probe', sdk => {
  const execution = sdk.renderers.execution
  sdk.renderers.register({
    usesSource: true, rendererId: 'probe', label: 'V13', languages: ['v13'],
    modes: ['live', 'reading'], exportFormats: [],
    mount(container, code, { source, mode }) {
      async function draw() {
        const { status: query } = await execution.query(source, ['probe'])
        const result = await execution.run(source, {
          inputs: [{ name: 'input.csv', reference: code.trim() }],
          steps: [{ tool: 'probe', outputs: ['output.txt'] }],
        })
        const output = result.status === 'ok' ? new TextDecoder().decode(result.outputs[0].bytes) : ''
        const marker = document.createElement('span')
        marker.style.display = 'inline-block'
        marker.style.backgroundColor = output === '/work:/work:fresh' ? 'rgb(22, 76, 185)' :
          result.status === 'permission-required' ? 'rgb(223, 70, 9)' : 'rgb(143, 32, 100)'
        marker.textContent = output || result.status
        if (container.isConnected) container.replaceChildren(marker)
        await sdk.channel.request('trace', { mode, id: source.id, query, status: result.status, output,
          stderr: result.diagnostics?.[0]?.stderr })
      }
      void draw()
    },
  })
})
