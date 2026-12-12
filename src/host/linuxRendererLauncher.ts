import { basename, join } from 'node:path'

/** bwrap 隔离挂载、PID、网络和用户名字空间。只向本次副本开放写入；系统库只读。
 * 限制进程数阻止创建子进程，另用 Landlock 限制原进程重新 exec 的目标。
 * https://docs.kernel.org/userspace-api/landlock.html */
const enter = String.raw`
import ctypes, json, os, resource, struct, sys
def checked(n):
    if n < 0:
        raise OSError(ctypes.get_errno(), "isolation unavailable")
    return n
try:
    libc = ctypes.CDLL(None, use_errno=True)
    if os.getuid() == 0 or checked(libc.syscall(444, 0, 0, 1)) < 3:
        raise OSError("requires Landlock ABI 3 and a non-root user")
    # LANDLOCK_ACCESS_FS_EXECUTE: only the selected ELF and the dynamic loader.
    rules = checked(libc.syscall(444, struct.pack("Q", 1), 8, 0))
    for path in (sys.argv[1], "/lib64/ld-linux-x86-64.so.2"):
        fd = os.open(path, os.O_PATH)
        checked(libc.syscall(445, rules, 1, struct.pack("Qi", 1, fd), 0))
        os.close(fd)
    checked(libc.prctl(38, 1, 0, 0, 0)) # PR_SET_NO_NEW_PRIVS
    checked(libc.syscall(446, rules, 0))
    os.close(rules)
    for key, n in ((resource.RLIMIT_NPROC, 0), (resource.RLIMIT_FSIZE, 16000000),
                   (resource.RLIMIT_AS, 512 * 1024 * 1024), (resource.RLIMIT_NOFILE, 128),
                   (resource.RLIMIT_CORE, 0)):
        resource.setrlimit(key, (n, n))
    os.execve(sys.argv[1], [sys.argv[1], *sys.argv[3:]], {**os.environ, **json.loads(sys.argv[2])})
except Exception as error:
    print("sandbox:", error, file=sys.stderr)
    sys.exit(1)
`

export function linuxLaunch(root: string, executable: string, args: readonly string[], paths: Record<string, string>) {
  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.getuid?.()) throw Error()
  return {
    command: '/usr/bin/bwrap',
    env: {},
    args: [
      '--unshare-all', '--unshare-user', '--disable-userns', '--die-with-parent', '--new-session', '--cap-drop', 'ALL',
      '--ro-bind', '/usr/lib', '/usr/lib', '--ro-bind', '/lib64', '/lib64', '--symlink', 'usr/lib', '/lib',
      '--ro-bind', '/usr/bin/python3', '/usr/bin/python3', '--dev', '/dev',
      '--ro-bind', join(root, 'runtime'), '/runtime', '--bind', join(root, 'work'), '/work',
      '--remount-ro', '/', '--chdir', '/work', '--clearenv', '--setenv', 'HOME', '/work',
      '--setenv', 'TMPDIR', '/work', '--setenv', 'LANG', 'C.UTF-8',
      '--', '/usr/bin/python3', '-I', '-S', '-c', enter, '/runtime/bin/host/' + basename(executable), JSON.stringify(paths), ...args,
    ],
  }
}
