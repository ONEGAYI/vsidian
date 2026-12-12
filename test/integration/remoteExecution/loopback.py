"""#803 在 WSL 里为真实 Remote SSH 提供一次性测试机。只接收本轮新建公钥。"""
import json
import os
from pathlib import Path
import pwd
import re
import selectors
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time


def run(*args):
    subprocess.run(args, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)


def emit(**event):
    print(json.dumps(event), flush=True)


def listen_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def launch(root, client, assets, stage, commit):
    account = pwd.getpwuid(os.getuid())
    home = Path(account.pw_dir)
    if not os.getuid() or not re.fullmatch(r"/home/[\w.-]+", str(home)):
        raise ValueError("requires an ordinary WSL user")
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("unexpected server version")
    port = listen_port()
    # sshd、客户端会话和 Server 只见测试 HOME，连 shell 的启动文件也与真实用户隔开。
    tree = root / "home"
    tree.mkdir(mode=0o700)
    for name in ("tmp", "runtime", "tools"):
        (tree / name).mkdir(mode=0o700)
    (tree / "authorized").write_bytes(client.read_bytes())
    run("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", tree / "host")
    run("dpkg-deb", "-x", assets / "server.deb", tree / "ssh")
    server = tree / ".vscode-server"
    binary = server / "bin" / commit
    binary.mkdir(parents=True)
    run("tar", "xzf", assets / "server.tar.gz", "--strip-components=1", "-C", binary)
    shutil.copytree(stage / "extensions", server / "extensions")
    if (stage / "tool-dir.json").exists():
        # Unix 工具树按 tar 转交，保留执行位和多调用名的相对软链接。
        directory = json.loads((stage / "tool-dir.json").read_text())
        if not re.fullmatch(r"[\w-]+(?:/[\w.-]+)*", directory) or ".." in Path(directory).parts:
            raise ValueError("expected a relative tool directory")
        with tarfile.open(stage / "tools.tar.gz", "r:gz") as archive:
            archive.extractall(tree / "tools", filter="data")
        if not (tree / "tools" / directory).is_dir():
            raise ValueError("missing tool directory")
        shutil.copytree(stage / "vault", tree / "vault")
    else:
        directory = "bin"
        (tree / "tools/bin").mkdir()
        run("gcc", Path(__file__).with_name("probe.c"), "-o", tree / "tools/bin/probe")
        (tree / "vault").mkdir()
        (tree / "vault/A.md").write_text("# SSH\n\n~~~v13\n./remote.csv\n~~~\n")
        (tree / "vault/remote.csv").write_text("fresh")
    bin_dir = home / "tools" / directory
    (tree / "sshd.conf").write_text(f"""Port {port}
ListenAddress 127.0.0.1
PidFile {home}/sshd.pid
HostKey {home}/host
AllowUsers {account.pw_name}
AuthorizedKeysFile {home}/authorized
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PermitUserEnvironment no
PermitUserRC no
PermitTTY no
UsePAM no
AllowTcpForwarding local
PermitOpen 127.0.0.1:*
AllowStreamLocalForwarding no
X11Forwarding no
AllowAgentForwarding no
SetEnv VSIDIAN_TEST_HOOKS=1 V04_REFERENCES=1 TMPDIR={home}/tmp XDG_RUNTIME_DIR={home}/runtime V13_BIN={bin_dir} PATH=/usr/bin:/bin:{bin_dir}
""")
    command = ["bwrap", "--unshare-user", "--unshare-pid", "--die-with-parent", "--clearenv",
               "--ro-bind", "/usr", "/usr", "--ro-bind", "/etc", "/etc", "--dev", "/dev", "--proc", "/proc",
               "--tmpfs", "/run", "--tmpfs", "/tmp", "--bind", tree, home, "--chdir", home,
               "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
               "--setenv", "PATH", "/usr/bin:/bin", "--", home / "ssh/usr/sbin/sshd", "-De", "-f", home / "sshd.conf"]
    daemon = subprocess.Popen(command, stdin=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if daemon.poll() is not None:
                raise RuntimeError("sshd unavailable")
            if (tree / "sshd.pid").is_file():
                break
            time.sleep(.05)
        else:
            raise RuntimeError("sshd not ready")
        key = " ".join((tree / "host.pub").read_text().split()[:2])
        emit(port=port, hostKey=key, user=account.pw_name, home=str(home), bin=str(bin_dir))
        # 上层异常退出关闭 stdin；另有超时兜底。进程域独立，绝不按全局进程名清理。
        reader = selectors.DefaultSelector()
        reader.register(sys.stdin, selectors.EVENT_READ)
        deadline = time.monotonic() + 240
        while time.monotonic() < deadline and daemon.poll() is None:
            if reader.select(.2):
                line = sys.stdin.readline().strip()
                if line != "inspect":
                    return
                emit(runs=[p.name for p in (tree / "tmp").glob("vsidian-run-*")])
        raise RuntimeError("loopback daemon stopped or timed out")
    finally:
        daemon.kill()
        daemon.wait()
        with socket.socket() as check:
            check.settimeout(1)
            if check.connect_ex(("127.0.0.1", port)) == 0:
                raise RuntimeError("test port is still open")


if __name__ == "__main__":
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="vsidian-v13-", dir="/tmp") as directory:
        root = Path(directory)
        emit(root=directory)
        try:
            launch(root, *(Path(p).resolve() for p in sys.argv[1:4]), sys.argv[4])
        finally:
            emit(remaining=[p.name for p in (root / "home/tmp").glob("vsidian-run-*")])
    emit(removed=not root.exists())
