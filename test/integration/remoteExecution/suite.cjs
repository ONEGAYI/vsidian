const vscode = require('vscode')
const { writeFileSync, existsSync, readFileSync } = require('node:fs')
const { hostname } = require('node:os')
const { setTimeout: delay } = require('node:timers/promises')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const log = (...args) => console.log('[V13]', ...args)
const report = {}
const dir = process.env.V13_DIR
const call = (action, arg) => vscode.commands.executeCommand('v13.probe', action, arg)
const command = (action, ...args) => vscode.commands.executeCommand('onegayi.vsidian._test.' + action, ...args)
const addonId = 'vsidian-test-fixture.source-probe'
const spec = { addonId, note: 'A.md', tool: 'probe', profile: { args: [] } }
async function wait(label, check, ms = 15000) {
  let value
  for (const end = Date.now() + ms; Date.now() < end; await delay(150)) {
    value = await check()
    if (value) {
      report[label] = value
      log(label, JSON.stringify(value))
      return value
    }
  }
  throw Error('timeout: ' + label)
}
exports.run = async () => {
  try {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri
    log('workspace', vscode.env.remoteName, folder?.scheme, folder?.path)
    assert.equal(vscode.env.remoteName, 'ssh-remote')
    assert.equal(folder.scheme, 'vscode-remote')
    assert.equal(process.platform, 'win32')
    const uri = vscode.Uri.joinPath(folder, 'A.md')
    await wait('host', async () => (await vscode.commands.getCommands(true)).includes('v13.probe'))
    report.host = await call('setup', { ...spec, local: JSON.stringify([vscode.env.machineId, null, hostname()]) })
    log('host', JSON.stringify(report.host))
    assert.equal(report.host.remote, 'ssh-remote')
    assert.equal(report.host.platform, 'linux')
    assert.equal(report.host.detected, true)
    assert.equal(report.host.tool, process.env.V13_BIN + '/probe')
    assert.deepEqual(report.host.records, [])
    await command('resetLastMode')
    const open = () => vscode.commands.executeCommand('vscode.openWith', uri, 'onegayi.vsidian.editor', { preview: false })
    await open()
    const remoteUri = vscode.Uri.file(report.host.root + '/A.md').toString()
    const paint = async (name, color, mode) => wait(name, async () => {
      const v = await command('requestViewState', remoteUri)
      if (!v || v.viewMode !== mode) return
      const markers = v.paint?.renderers?.containers.filter(m => m.language === 'v13' && m.width)
      report.lastPaint = { mode: v.viewMode, markers }
      if (!color) return !markers?.length && v.paint?.code?.visible &&
        v.paint.code.labels.some(label => label.toLowerCase() === 'v13') && { fallback: true }
      return markers?.find(m => m.color === color && m.state === 'rendered' && m.mode === mode)
    }, name === 'reconnected' ? 80000 : 15000)
    const waiting = 'rgb(223, 70, 9)'
    const approved = 'rgb(22, 76, 185)'
    const mode = name => command('postToPanel', remoteUri, { kind: 'view.mode.set', mode: name })
    const running = async (name, next) => {
      await call('input', 'hold-' + name)
      if (next === 'reading') await mode(next)
      else {
        // 退出阅读会复用先前的 Live 挂载；重开才能确定开启本轮运行。
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
        await command('resetLastMode')
        await open()
      }
      return wait(name, async () => (await call('inspect')).runs.find(r => r.output === '/work:/work:hold-' + name))
    }
    const cleaned = name => wait(name, async () => (await call('inspect')).runs.length === 0, 5000)
    await paint('localOnly', waiting, 'live')
    assert.equal((await call('inspect')).calls.at(-1).status, 'permission-required')
    assert.equal((await call('grant', spec)).length, 1)
    await paint('granted', approved, 'live')
    await running('revoke', 'reading')
    assert.deepEqual(await call('revoke', spec), [])
    await cleaned('revoked')
    await paint('afterRevoke', waiting, 'reading')
    await call('input', 'fresh')
    await call('grant', spec)
    await paint('grantedAgain', approved, 'reading')
    const started = await running('disable', 'live')
    // 只切标签，不断网；同一进程必须能活过一个完整的连接检查窗口。
    const other = vscode.Uri.joinPath(folder, 'remote.csv')
    await vscode.commands.executeCommand('vscode.open', other, { preview: false })
    assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), other.toString())
    await delay(9000)
    assert((await call('inspect')).runs.some(run => run.name === started.name))
    report.retainedWhenHidden = true
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
    await command('addonSetEnabled', { addonId, enabled: false })
    await cleaned('disabled')
    await paint('fallback', null, 'live')
    await call('input', 'fresh')
    await command('addonSetEnabled', { addonId, enabled: true })
    await paint('enabled', approved, 'live')
    await running('disconnect', 'reading')
    await call('input', 'fresh')
    const beforeCut = (await call('inspect')).calls.length
    writeFileSync(join(dir, 'cut'), '')
    const offline = join(dir, 'offline.json')
    await wait('offline', () => existsSync(offline), 18000)
    const evidence = JSON.parse(readFileSync(offline))
    assert(evidence.count > 0)
    assert.deepEqual(evidence.runs, [])
    await paint('reconnected', approved, 'reading')
    await wait('newReading', async () => {
      const events = (await call('inspect')).calls.slice(beforeCut).filter(c => c.mode === 'reading')
      const stale = events.find(c => c.status === 'expired')
      return stale && events.find(c => c.id !== stale.id && c.output === '/work:/work:fresh')
    })
    const { calls, runs } = await call('inspect')
    report.calls = calls
    assert.deepEqual(runs, [])
    assert(!calls.some(c => c.output?.includes('hold-')))
    writeFileSync(join(dir, 'result.json'), JSON.stringify(report, null, 2))
  } catch (error) {
    log('failed', String(error), JSON.stringify(report.lastPaint))
    try {
      report.fail = await call('inspect')
      log('snapshot', JSON.stringify(report.fail))
    } catch {}
    writeFileSync(join(dir, 'failed.json'), JSON.stringify(report, null, 2))
    throw error
  }
}
