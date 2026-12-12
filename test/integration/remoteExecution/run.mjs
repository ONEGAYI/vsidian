// #803 仅在独立工作树和本机 WSL Ubuntu 运行。与 T17 不同，不使用用户 SSH、Server 或扩展目录。
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer, createConnection } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { createSdkBridgePlugin } from '../../fixtures/addon-v02/sdk/sdkBridge.mjs'
import { createInterface } from 'node:readline'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildTestHostArgs, cleanupTestDirs, createPortableShardHost, runTestHost } from '../testHost.mjs'
import { ensureRemoteSshVsix, remoteSshProfileSettings, buildRemoteAuthority } from '../t17RemoteSsh.mjs'

assert.equal(process.platform, 'win32')
const root = fileURLToPath(new URL('../../../', import.meta.url))
process.chdir(root)
const folder = 'test/integration/remoteExecution'
const assets = resolve('out/test/v13')
const [, , flag, manifest] = process.argv
assert(!flag || flag === '--ssh-only' || (flag === '--case' && manifest), '参数：--ssh-only 或 --case <夹具.json>')
const custom = flag === '--case' && JSON.parse(readFileSync(manifest, 'utf8'))
const asset = key => resolve(dirname(manifest), custom[key])
const testsPath = custom ? asset('suite') : resolve(folder, 'suite.cjs')
assert(existsSync(testsPath))
const executable = process.env.VSIDIAN_TEST_VSCODE_PATH
assert(executable && existsSync(executable))
const commit = 'fdb98833154679dbaa7af67a5a29fe19e55c2b73'
assert.equal(JSON.parse(readFileSync(resolve(executable, '../resources/app/product.json'))).commit, commit)
for (const file of ['server.tar.gz', 'server.deb']) assert(existsSync(join(assets, file)), file)
const vsix = await ensureRemoteSshVsix({ cacheDir: assets })
const report = mkdtempSync(join(assets, 'run-'))
const portable = createPortableShardHost(report, 1)
const { portableDir: temp, userDataDir, extensionsDir } = portable
const key = join(temp, 'client')
const config = join(temp, 'config')
const hosts = join(temp, 'known_hosts')
const stage = join(temp, 'staging')
const alias = 'vsidian-' + temp.slice(-6).toLowerCase()
const run = (program, args) => execFileSync(program, args, { windowsHide: true, encoding: 'utf8', timeout: 30000 })
const slash = p => p.replaceAll('\\', '/')
const save = (p, data) => writeFileSync(p, JSON.stringify(data, null, 2))
const ssh = join(process.env.SystemRoot, 'System32/OpenSSH/ssh.exe')
const logs = message => console.log('[V13]', message)
logs(report)

function registration(id, version, path) {
  return { identifier: { id }, version, location: { $mid: 1, path: slash(path).replace(/^([A-Z]):/i, '/$1:'), scheme: 'file' },
    relativeLocation: slash(path).split('/').at(-1), metadata: { installedTimestamp: Date.now() } }
}

function copyFixture(from, to) {
  cpSync(from, to, { recursive: true, filter: path => {
    assert(!lstatSync(path).isSymbolicLink(), '扩展和工作区只能包含夹具文件：' + path)
    return true
  } })
}

async function prepare() {
  const extension = 'ms-vscode-remote.remote-ssh'
  const sshDir = join(extensionsDir, extension + '-0.106.1')
  mkdirSync(sshDir, { recursive: true })
  run('tar.exe', ['-xf', vsix, '-C', sshDir, '--strip-components', '1', 'extension/*'])
  save(join(extensionsDir, 'extensions.json'), [registration(extension, '0.106.1', sshDir)])
  const extensions = join(stage, 'extensions')
  const host = join(extensions, 'onegayi.vsidian')
  mkdirSync(host, { recursive: true })
  for (const p of ['package.json', 'package.nls.json', 'package.nls.zh-cn.json', 'media', 'out/webview',
    'out/extension.js', 'out/markdownExportEngine.cjs', 'out/onig.wasm']) {
    cpSync(p, join(host, p), { recursive: true, filter: path => !path.endsWith('.map') })
  }
  save(join(host, 'package.json'), { ...JSON.parse(readFileSync('package.json')), main: './prepareHost.cjs' })
  await build({ entryPoints: [join(folder, 'prepareHost.mjs')], bundle: true, format: 'cjs',
    platform: 'node', target: 'node18', outfile: join(host, 'prepareHost.cjs'), external: ['vscode', './out/extension.js'] })
  if (custom) {
    const { publisher, name } = JSON.parse(readFileSync(join(asset('extension'), 'package.json'), 'utf8'))
    const id = publisher + '.' + name
    assert(/^[\w-]+\.[\w-]+$/.test(id) && id.toLowerCase() !== 'onegayi.vsidian')
    if (custom.configureTools) {
      assert(Array.isArray(custom.configureTools) && custom.configureTools.every(t => typeof t === 'string' && /^[\w-]+$/.test(t)))
      save(join(host, 'configureTools.json'), { id, names: custom.configureTools })
    }
    copyFixture(asset('extension'), join(extensions, id))
    copyFixture(asset('vault'), join(stage, 'vault'))
    copyFixture(asset('tools'), join(stage, 'tools.tar.gz'))
    save(join(stage, 'tool-dir.json'), custom.bin ?? 'bin')
  } else {
    const fixture = join(extensions, 'vsidian-test-fixture.source-probe')
    mkdirSync(fixture)
    for (const file of ['package.json', 'extension.cjs']) cpSync(join(folder, '../renderSourceProbe', file), join(fixture, file))
    await build({ entryPoints: [join(folder, 'editor.mjs')], bundle: true, format: 'iife', target: 'chrome114',
      plugins: [createSdkBridgePlugin()], outfile: join(fixture, 'dist/editor.js') })
  }
  run('ssh-keygen.exe', ['-q', '-t', 'ed25519', '-f', key, '-N', ''])
}

async function session() {
  const sockets = new Set()
  let target
  let paused = false
  let cut, offline
  const proxy = createServer(async socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    while (paused && !socket.destroyed) await delay(100)
    if (socket.destroyed) return
    const server = createConnection(target, '127.0.0.1')
    socket.on('close', () => server.destroy())
    server.on('error', () => socket.destroy())
    socket.pipe(server).pipe(socket)
  })
  const child = spawn('wsl.exe', ['-d', 'Ubuntu', '--exec', '/usr/bin/python3', '-I', '-u', folder + '/loopback.py',
    slash(relative(root, key + '.pub')), 'out/test/v13', slash(relative(root, stage)), commit],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  child.stderr.on('data', chunk => {
    for (const line of chunk.toString().split('\n')) if (line && !/publickey/.test(line)) logs(line)
  })
  const exit = once(child, 'close')
  child.stdin.on('error', error => logs('WSL stdin: ' + error.code))
  const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const read = async () => {
    const { done, value } = await reader.next()
    assert(!done, 'WSL session unavailable')
    return JSON.parse(value)
  }
  try {
    const { root } = await read()
    logs(root)
    const { port: remotePort, hostKey, user, home, bin } = await read()
    assert(Number.isInteger(remotePort))
    target = remotePort
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    const { port } = proxy.address()
    assert.match(user, /^[a-z0-9_-]+$/i)
    assert.match(hostKey, /^ssh-ed25519 [A-Za-z0-9+/=]+$/)
    writeFileSync(hosts, '[127.0.0.1]:' + port + ' ' + hostKey + '\n')
    writeFileSync(config, [
      'Host ' + alias, 'HostName 127.0.0.1', 'Port ' + port, 'User ' + user,
      'BatchMode yes', 'IdentitiesOnly yes', 'IdentityAgent none', 'IdentityFile "' + slash(key) + '"',
      'GlobalKnownHostsFile none', 'StrictHostKeyChecking yes', 'UserKnownHostsFile "' + slash(hosts) + '"',
      'UpdateHostKeys no', 'ForwardAgent no', 'ForwardX11 no', 'ConnectTimeout 5', '',
    ].join('\n'))
    const check = await promisify(execFile)(ssh, ['-F', config, '-T', alias, 'echo "$HOME $TMPDIR $VSIDIAN_TEST_HOOKS $V13_BIN"'],
      { windowsHide: true, timeout: 15000 })
    assert.equal(check.stdout.trim(), [home, home + '/tmp', 1, bin].join(' '))
    logs('isolated SSH reachable')
    if (flag === '--ssh-only') return
    const settings = join(userDataDir, 'User')
    mkdirSync(settings, { recursive: true })
    save(join(settings, 'settings.json'), {
      ...remoteSshProfileSettings({ host: alias, platform: 'linux' }),
      'remote.SSH.configFile': config, 'remote.SSH.path': ssh,
      'remote.SSH.serverInstallPath': { [alias]: home }, 'remote.SSH.useExecServer': false,
      'remote.SSH.useLocalServer': false, 'remote.SSH.enableAgentForwarding': false, 'remote.SSH.enableX11Forwarding': false,
      'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'telemetry.telemetryLevel': 'off',
      'update.mode': 'none', 'extensions.ignoreRecommendations': true,
    })
    const extensionPath = join(temp, 'anchor')
    mkdirSync(extensionPath)
    save(join(extensionPath, 'package.json'), { publisher: 'vsidian-test-fixture', name: 'anchor',
      version: '0.0.1', extensionKind: ['ui'], engines: { vscode: '^1.82.3' } })
    const args = buildTestHostArgs({ workspaceDir: '--folder-uri=vscode-remote://' + buildRemoteAuthority(alias) + home + '/vault',
      testsPath, extensionPath, extensionsDir, userDataDir })
    const output = { write: chunk => {
      for (const line of chunk.toString().split('\n')) if (line.includes('[V13]') || line.includes('[testHost]') || line.includes('独立桌面')) console.log(line)
    } }
    const disconnect = async () => {
      const count = sockets.size
      logs('SSH sockets cut=' + count)
      paused = true
      for (const s of sockets) s.destroy()
      await delay(9500)
      child.stdin.write('inspect\n')
      const evidence = await read()
      logs('offline ' + JSON.stringify(evidence))
      save(join(report, 'offline.json'), { count, ...evidence })
    }
    cut = setInterval(() => {
      if (!existsSync(join(report, 'cut'))) return
      clearInterval(cut)
      offline = disconnect().catch(error => logs('offline check failed: ' + error.message)).finally(() => { paused = false })
    }, 100)
    // Remote SSH 经集成终端投递启动脚本，默认留在系统临时目录；必须和 profile 一起回收。
    const scratch = join(temp, 'tmp')
    mkdirSync(scratch)
    const code = await runTestHost({ executable, args, mode: 'desktop', timeoutMs: 130000,
      stdout: output, stderr: output, reportPath: join(temp, 'host.log'),
      env: { ...portable.env, TEMP: scratch, TMP: scratch, V13_DIR: report, V13_BIN: bin } })
    logs('desktop EXIT=' + code + ' ' + alias + ' isolated scripts=' +
      readdirSync(scratch).filter(file => file.includes(alias)).length)
    assert.equal(code, 0)
    assert(existsSync(join(report, 'result.json')))
  } finally {
    clearInterval(cut)
    proxy.close()
    for (const s of sockets) s.destroy()
    await offline
    child.stdin.end('stop\n')
    const cleanup = {}
    for await (const line of { [Symbol.asyncIterator]: () => reader }) {
      const { removed, remaining } = JSON.parse(line)
      if (remaining) cleanup.remaining = remaining
      if (removed) cleanup.removed = removed
    }
    const [code] = await exit
    logs('WSL EXIT=' + code + ' ' + JSON.stringify(cleanup))
    assert.equal(code, 0)
    assert.deepEqual(cleanup, { remaining: [], removed: true })
  }
}

try {
  await prepare()
  await session()
} finally {
  assert.deepEqual(cleanupTestDirs([temp], report), [])
  logs('profile removed')
}
