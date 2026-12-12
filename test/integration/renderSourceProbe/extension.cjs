// 只将页面回调实参回传给本轮测试，不向页面提供文件读取能力。
const vscode = require('vscode')

exports.activate = async context => {
  const host = await vscode.extensions.getExtension('onegayi.vsidian').activate()
  const calls = []
  const control = {}
  const handle = host.registerAddon({ id: context.extension.id }, {
    setup({ tools }) {
      if (process.env.V04_REFERENCES === '1') tools?.register('probe', { args: [] })
    },
    enable(runtime) {
      runtime.pages.registerEditor({ entry: 'dist/editor.js' })
      runtime.channel.handle('trace', payload => {
        calls.push(payload)
        return payload.op === 'capability' && process.env.V10_ALIASES === '1' ? 'aliases' : true
      })
      // 测试按绘制结果推进，每次只交付一份配置；不把平台内部端口暴露给组件。
      runtime.channel.handle('nextAliases', () => new Promise(resolve => {
        control.update = aliases => {
          delete control.update
          resolve(aliases)
        }
      }))
    },
  })
  if (!handle.ok) throw new Error(handle.reason)
  context.subscriptions.push(handle)
  return { calls, control }
}
