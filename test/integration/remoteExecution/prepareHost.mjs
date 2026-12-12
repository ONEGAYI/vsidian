// 仅在测试副本中包一层 activate，准备与工具设置、授权确认同型的持久记录。
// 本体 bundle、页面和组件均无本测试专属入口；实际查询、运行与失效仍走生产路径。
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { homedir, hostname, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as vscode from 'vscode'
import { AddonToolSession, toolLocationStore } from '../../../src/host/addons/addonTools'
import { PermissionService, permissionStore } from '../../../src/host/permissionService'
import { RendererExecution } from '../../../src/host/rendererExecution'

const host = require('./out/extension.js')
export const deactivate = host.deactivate

export async function activate(context) {
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath
  const home = homedir()
  assert.equal(root, join(home, 'vault'))
  assert.equal(tmpdir(), join(home, 'tmp'))
  assert.equal(vscode.env.remoteName, 'ssh-remote')
  const { globalState } = context
  const identity = JSON.stringify([vscode.env.machineId, vscode.env.remoteName, hostname()])
  const ports = {
    identity, host: hostname(), remote: true,
    path: () => process.env.PATH,
    blockedRoots: () => [root, context.globalStorageUri.fsPath],
    ...toolLocationStore(context.globalStorageUri.fsPath, globalState),
  }
  // 模拟再次打开时已有机器配置；在组件首次检查工具前保存，不替它申请执行许可。
  const config = context.asAbsolutePath('configureTools.json')
  if (existsSync(config)) {
    const { id, names } = JSON.parse(await readFile(config, 'utf8'))
    const session = new AddonToolSession(id, ports, error => { throw error })
    for (const tool of names) {
      assert(session.manager.register(tool))
      const path = join(process.env.V13_BIN, tool)
      assert.equal((await session.run({ action: 'save', path, tool }, () => true)).state?.status, 'available')
    }
    session.dispose()
  }
  const api = await host.activate(context)
  const permissions = machine => new PermissionService(machine, permissionStore(globalState), () => root)
  const records = permissions(identity)
  const refresh = () => vscode.commands.executeCommand('onegayi.vsidian._test.permissions')
  async function identify({ addonId, note, tool, profile }, setup = false) {
    const source = resolve(root, note)
    assert(source.startsWith(root + '/') && vscode.extensions.getExtension(addonId))
    const tools = new AddonToolSession(addonId, ports, error => { throw error })
    assert(tools.manager.register(tool, profile))
    const path = join(process.env.V13_BIN, tool)
    let detected = false
    if (setup) {
      const reply = await tools.run({ action: 'detect', tool }, () => true)
      detected = reply.candidates?.some(candidate => candidate.path === path)
      const result = await tools.run({ action: 'save', path, tool }, () => true)
      assert.equal(result.state?.status, 'available')
    }
    const service = new RendererExecution(records, undefined, () => tools.program(tool), () => vscode.workspace.isTrusted)
    const check = await service.identify({ addonId, root, source, current: () => true }, tool)
    assert.equal(check.status, 'allowed')
    assert.equal(check.path, path)
    return { request: check.request, path, detected }
  }
  const actions = {
    async setup(spec) {
      const { request, path, detected } = await identify(spec, true)
      if (spec.local) {
        // 比复制一条 Windows 路径更严格：只有主机身份不同，来源、程序指纹均完全相同。
        assert.notEqual(spec.local, identity)
        assert(await permissions(spec.local).grant(request, 'program'))
      }
      return { platform: process.platform, remote: vscode.env.remoteName, root, temp: tmpdir(),
        tool: path, detected, records: await refresh() }
    },
    async grant(spec) {
      const { request } = await identify(spec)
      assert(await records.grant(request, 'program'))
      return refresh()
    },
    async revoke(spec) {
      const { request } = await identify(spec)
      assert(await records.revoke(records.find(request)))
      return refresh()
    },
    async inspect() {
      const calls = vscode.extensions.getExtension('vsidian-test-fixture.source-probe')?.exports?.calls
      const roots = (await readdir(tmpdir())).filter(name => name.startsWith('vsidian-run-'))
      const runs = await Promise.all(roots.map(async name => ({
        name, output: calls && await readFile(join(tmpdir(), name, 'work/output.txt'), 'utf8').catch(() => undefined),
      })))
      return { calls, runs }
    },
    async input(content) { await writeFile(join(root, 'remote.csv'), content) },
  }
  context.subscriptions.push(vscode.commands.registerCommand('v13.probe', (action, arg) => {
    assert(Object.hasOwn(actions, action))
    return actions[action](arg)
  }))
  return api
}
