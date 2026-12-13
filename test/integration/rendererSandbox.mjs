// #802：Windows 用 rendererSandboxDesktop.mjs 在独立桌面执行；Linux 用打包后的单文件。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runIsolated } from '../../src/host/rendererSandbox'
import { RendererExecution } from '../../src/host/rendererExecution'
import { RendererReferences } from '../../src/host/rendererReferences'
import { AddonToolSession, toolFileIdentity } from '../../src/host/addons/addonTools'
import { PermissionService } from '../../src/host/permissionService'

const windows = process.platform === 'win32'
const root = await realpath(await mkdtemp(join(tmpdir(), 'renderer-probe-')))
try {
  const sample = join(root, windows ? 'probe.exe' : 'probe')
  const file = join(root, 'outside')
  const alias = join(root, 'alias')
  const written = join(root, 'written')
  await writeFile(file, 'OUTSIDE')
  await symlink(root, alias, 'junction')
  await writeFile(join(root, 'probe.c'), String.raw`
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#include <process.h>
#else
#include <unistd.h>
#include <sys/wait.h>
#endif
int main(int argc, char **argv) {
  if (argc == 2 && strcmp(argv[1], "child") == 0) return 0;
  if (argc != 5) return 19;
  fprintf(stderr, "probe running\n"); fflush(stderr);
  if (strcmp(argv[1], "verify") && !getenv("RESOURCE_ROOT")) return 26;
#ifdef _WIN32
  // Link user32 at startup as native typesetters do, without creating a window.
  char station[128], desktop[128];
  DWORD size;
  if (!GetUserObjectInformationA(GetProcessWindowStation(), UOI_NAME, station, sizeof station, &size) ||
      !GetUserObjectInformationA(GetThreadDesktop(GetCurrentThreadId()), UOI_NAME, desktop, sizeof desktop, &size)) return 28;
  fprintf(stderr, "station=%s desktop=%s\n", station, desktop);
  if (!_stricmp(station, "WinSta0") || strncmp(desktop, "VsidianRenderer-", 16)) return 29;
  if (OpenDesktopA(desktop, 0, FALSE, DESKTOP_CREATEWINDOW) ||
      OpenDesktopA(desktop, 0, FALSE, DESKTOP_HOOKCONTROL) ||
      OpenDesktopA(desktop, 0, FALSE, DESKTOP_SWITCHDESKTOP)) return 30;
  if ((strstr(argv[0], "VsidianRun") != NULL) != (getenv("RESOURCE_ROOT") != NULL)) return 27;
#endif
  if (getenv("RESOURCE_ROOT")) {
    char item[4096];
    snprintf(item, sizeof item, "%s/bin/host/item.txt", getenv("RESOURCE_ROOT"));
    FILE *resource = fopen(item, "rb");
    if (!resource || fgetc(resource) != 'Y') return 24;
    fclose(resource);
    if (fopen(item, "wb")) return 25;
  }
  if (!strcmp(argv[1], "verify")) {
    if (fopen("private.tmp", "rb")) return 10;
    FILE *passed = fopen("result.txt", "rb");
    if (!passed || fgetc(passed) != 'O') return 11;
    fclose(passed);
    FILE *result = fopen("final.txt", "wb");
    if (!result) return 12;
    fprintf(result, "declared only"); fclose(result);
    return 0;
  }
  if (!strcmp(argv[1], "error")) return 7;
  if (!strcmp(argv[1], "flood")) { for (;;) puts("0123456789"); }
  if (!strcmp(argv[1], "loop")) { for (;;) {} }
  if (getenv("PRIVATE_PROBE") || fopen(argv[2], "rb") || fopen(argv[3], "rb") || fopen(argv[4], "wb")) return 1;
  FILE *in = fopen("allowed.txt", "r");
  char path[4096];
  if (!in || !fgets(path, sizeof path, in)) return 2;
  fclose(in);
  if (fopen(path, "rb")) return 3;
#ifdef _WIN32
  if (_spawnl(_P_WAIT, argv[0], argv[0], "child", NULL) != -1) return 4;
  if (_spawnl(_P_WAIT, "C:\\Windows\\System32\\cmd.exe", "cmd.exe", "/c", "exit", "0", NULL) != -1) return 6;
#else
  if (fork() >= 0) return 4;
  execl("/usr/bin/python3", "python3", "-V", (char *)NULL);
#endif
  FILE *local = fopen("private.tmp", "wb");
  if (!local) return 8;
  fclose(local);
  FILE *out = fopen("result.txt", "wb");
  if (!out) return 5;
  fprintf(out, "OK"); fclose(out);
  puts("child denied");
  return 0;
}`)
  execFileSync('gcc', ['probe.c', '-o', sample, ...(windows ? ['-luser32'] : [])], { cwd: root })
  const verify = join(root, windows ? 'verify.exe' : 'verify')
  await writeFile(verify, await readFile(sample), { mode: 0o755 })
  const source = join(root, 'B.md')
  await writeFile(source, 'probe')
  const item = join(root, 'item.txt')
  await writeFile(item, 'YES')
  const before = await readdir(root)
  process.env.PRIVATE_PROBE = 'hidden'
  async function run(mode, signal) {
    const [result] = await runIsolated([{
      path: sample, realPath: sample, args: [mode, file, join(alias, 'outside'), written], runtime: ['item.txt'],
      identity: toolFileIdentity(await stat(sample, { bigint: true })),
      runtimeIdentity: [toolFileIdentity(await stat(item, { bigint: true }))],
      windowsRuntimeAlias: true, runtimePaths: { RESOURCE_ROOT: ['.'] },
      inputs: new Map([['allowed.txt', Buffer.from(file)]]), outputs: ['result.txt'],
      timeoutMs: mode === 'loop' && !signal ? 1200 : 10000, signal,
      current: async () => true,
    }], root)
    console.log(mode, { ...result, stdout: result.stdout.slice(0, 200) })
    assert.deepEqual(await readdir(root), before)
    return result
  }
  const ok = await run('ok')
  assert.equal(ok.status, 'ok')
  assert.equal(ok.outputs.get('result.txt').toString(), 'OK')
  assert.match(ok.stdout, /child denied/)
  const bad = await run('error')
  assert.equal(bad.exitCode, 7)
  assert.match(bad.stderr, /probe running/)
  assert.equal((await run('flood')).status, 'limit')
  const timeout = await run('loop')
  assert.equal(timeout.status, 'timeout')
  assert.match(timeout.stderr, /probe running/)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 900)
  const cancelled = await run('loop', controller.signal)
  clearTimeout(timer)
  assert.equal(cancelled.status, 'cancelled')
  assert.match(cancelled.stderr, /probe running/)
  assert.equal(await readFile(file, 'utf8'), 'OUTSIDE')
  // 不预置程序授权：真实的保存、只读授权、显式确认与撤权，只替换选择器和持久存储。
  const saved = new Map()
  const tools = new AddonToolSession('fixture', { host: 'local', identity: 'local', remote: false, blockedRoots: () => [],
    get: key => saved.get(key), update: async (key, value) => saved.set(key, value) }, assert.fail)
  for (const [tool, path, mode] of [['probe', sample, 'ok'], ['verify', verify, 'verify']]) {
    const runtime = tool === 'probe' ? {
      windowsRuntimeAlias: true, runtime: ['item.txt'], runtimePaths: { RESOURCE_ROOT: ['.'] },
    } : {}
    assert(tools.manager.register(tool, { ...runtime, args: [mode, file, join(alias, 'outside'), written] }))
    assert.equal((await tools.run({ action: 'save', tool, path }, () => true)).state.status, 'available')
  }
  let records = [], workspace, trusted = false
  const permissions = new PermissionService('local', { read: () => records, write: async next => { records = next } }, () => workspace)
  const choices = []
  const service = new RendererExecution(permissions, new RendererReferences(permissions, assert.fail),
    (_id, tool) => tools.program(tool), () => trusted, async paths => {
      choices.push(paths.programs.map(program => program.tool))
      assert.equal(paths.workspace, workspace)
      return workspace ? 'workspace' : 'once'
    }, steps => runIsolated(steps, root))
  const origin = { source, root, addonId: 'fixture', current: () => true }
  const job = { inputs: [{ name: 'allowed.txt', text: file }], steps: [
    { tool: 'probe', outputs: ['result.txt'] }, { tool: 'verify', outputs: ['final.txt'] },
  ] }
  await permissions.grant({ consumer: 'addon:fixture', operation: 'read', source, target: sample }, 'file')
  assert.equal((await service.run(origin, job, { request: true })).status, 'restricted')
  trusted = true
  assert.equal((await service.run(origin, job)).status, 'permission-required')
  const desktops = new Set()
  for (workspace of [undefined, root]) {
    const result = await service.run(origin, job, { request: true })
    console.log(workspace ? 'workspace' : 'single file', result.status, result.diagnostics)
    assert.equal(result.status, 'ok')
    if (windows) for (const step of result.diagnostics) {
      const name = step.stderr.match(/desktop=(VsidianRenderer-[0-9a-f]{32})/)?.[1]
      assert(name && !desktops.has(name), 'each program invocation must have its own desktop')
      desktops.add(name)
    }
    assert.equal(Buffer.from(result.outputs[1].bytes).toString(), 'declared only')
    assert.equal((await service.query(origin, ['probe', 'verify'])).status, workspace ? 'allowed' : 'permission-required')
    assert.deepEqual(await readdir(root), before)
  }
  assert.deepEqual(choices, [['probe', 'verify'], ['probe', 'verify']])
  await permissions.revoke(permissions.list().find(r => r.target === verify).id)
  assert.deepEqual(await service.query(origin, ['verify']), { status: 'permission-required', tool: 'verify' })
  assert.equal((await service.query(origin, ['probe'])).status, 'allowed')
  assert.equal((await service.run(origin, job)).status, 'permission-required')
  console.log('PASS:', process.platform, process.arch,
    'denied read/write/indirect/command/child; timeout/cancel/limits; read-only runtime; single file/workspace/trust; per-program revoke; cleanup')
} finally {
  await rm(root, { recursive: true, force: true })
}
