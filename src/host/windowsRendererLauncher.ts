/** 只编译随扩展打包的常量。既不拼入用户数据，也不修改用户已有配置或安装 ACL。
 * 仅支持 64 位进程。由 Job 在创建时收容程序，禁止第二进程；宿主离线后管道 EOF 使
 * 启动器退出，系统随最后一个 Job 句柄回收进程。任一属性不可用都不降级运行。
 * https://learn.microsoft.com/windows/win32/secauthz/implementing-an-appcontainer */
export const windowsRendererLauncher = String.raw`
using System;
using System.IO;
using System.Threading;
using System.ComponentModel;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

class Launcher {
    [StructLayout(LayoutKind.Sequential)]
    struct Startup {
        public int size;
        public IntPtr reserved, desktop, title;
        public int x, y, width, height, columns, rows, fill, flags;
        public short show, reserved2;
        public IntPtr reserved3, input, output, error, attributes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo {
        public IntPtr process, thread;
        public int processId, threadId;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Limits {
        public long processTime, jobTime;
        public uint flags;
        public UIntPtr min, max;
        public uint count;
        public UIntPtr affinity;
        public uint priority, scheduling;
        public ulong reads, writes, other, readBytes, writeBytes, otherBytes;
        public UIntPtr processMemory, jobMemory, processPeak, jobPeak;
    }
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)]
    static extern int CreateAppContainerProfile(string name, string label, string description, IntPtr caps, int count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)]
    static extern int DeleteAppContainerProfile(string name);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)]
    static extern int GetAppContainerFolderPath(string sid, out IntPtr path);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr GetStdHandle(int kind);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr bytes);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr key, IntPtr data,
                                                IntPtr size, IntPtr prev, IntPtr used);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr CreateJobObject(IntPtr security, IntPtr name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CreateProcess(string path, System.Text.StringBuilder line, IntPtr sa, IntPtr ta,
        bool inherit, int flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo process);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr process, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateWindowStation(string name, uint flags, uint access, IntPtr security);
    [DllImport("user32.dll", SetLastError=true)]
    static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll", SetLastError=true)]
    static extern bool SetProcessWindowStation(IntPtr station);
    [DllImport("user32.dll", SetLastError=true)]
    static extern bool CloseWindowStation(IntPtr station);
    [DllImport("user32.dll", SetLastError=true)]
    static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access, ref Security security);
    [StructLayout(LayoutKind.Sequential)]
    struct Security {
        public int size;
        public IntPtr descriptor;
        public int inherit;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool GetUserObjectInformation(IntPtr handle, int index, System.Text.StringBuilder text, uint size, out uint needed);

    static void Check(bool ok, [System.Runtime.CompilerServices.CallerLineNumber] int line = 0) {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error(), "sandbox:" + line + ":" + Marshal.GetLastWin32Error());
    }
    static void Grant(string path, SecurityIdentifier sid, FileSystemRights rights) {
        var acl = Directory.GetAccessControl(path);
        acl.AddAccessRule(new FileSystemAccessRule(sid, rights,
          InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        Directory.SetAccessControl(path, acl);
    }
    static string Quote(string arg) {
        return "\"" + Regex.Replace(arg, "(\\\\*)(\"|$)", m =>
            m.Groups[1].Value + m.Groups[1].Value + (m.Groups[2].Value == "" ? "" : "\\\"")) + "\"";
    }
    static volatile bool stop;
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern uint QueryDosDevice(string name, System.Text.StringBuilder result, int length);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool DefineDosDevice(int flags, string name, string target);
    // Map only this run's installation copy, without a drive letter. Outside LocalSystem the alias is session-local.
    // https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-definedosdevicew
    static string Mapped(string name) {
        var target = new System.Text.StringBuilder(4096);
        if (QueryDosDevice(name, target, target.Capacity) != 0) return target.ToString();
        Check(Marshal.GetLastWin32Error() == 2);
        return null;
    }
    static string Alias(string executable) {
        if (!File.Exists("alias-request")) return executable;
        string name = File.ReadAllText("alias-request"), folder = Path.GetFullPath("runtime");
        if (WindowsIdentity.GetCurrent().IsSystem || !Regex.IsMatch(name, @"^VsidianRun[a-f0-9]{32}$") ||
            Mapped(name) != null || !executable.StartsWith(folder + @"\", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException();
        Check(DefineDosDevice(8, name, folder)); // NO_BROADCAST_SYSTEM
        try {
            File.WriteAllText("alias-owned", name);
        } catch {
            Check(DefineDosDevice(8|4|2, name, folder));
            throw;
        }
        if (Mapped(name) != @"\??\" + folder) throw new InvalidDataException();
        return @"\\.\" + name + executable.Substring(folder.Length);
    }
    static void RemoveAlias() {
        if (!File.Exists("alias-owned")) return;
        string name = File.ReadAllText("alias-owned"), folder = Path.GetFullPath("runtime");
        if (!Regex.IsMatch(name, @"^VsidianRun[a-f0-9]{32}$") || name != File.ReadAllText("alias-request"))
            throw new InvalidDataException();
        // EXACT_MATCH_ON_REMOVE protects other mappings with the same name.
        if (Mapped(name) == @"\??\" + folder) Check(DefineDosDevice(8|4|2, name, folder));
        if (Mapped(name) != null) throw new IOException("alias not removed");
        File.Delete("alias-owned");
    }
    static void Run(string[] args, IntPtr sid) {
        Grant("runtime", new SecurityIdentifier(sid), FileSystemRights.ReadAndExecute);
        Grant("work", new SecurityIdentifier(sid), FileSystemRights.Modify);

        IntPtr job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
        Check(job != IntPtr.Zero);
        var limits = new Limits { flags = 0x2000 | 0x8 | 0x200, count = 1,
            jobMemory = (UIntPtr)(512 * 1024 * 1024) }; // KILL_ON_JOB_CLOSE | ACTIVE_PROCESS | JOB_MEMORY
        Check(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
        IntPtr bytes = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 5, 0, ref bytes);
        var list = Marshal.AllocHGlobal(bytes);
        Check(InitializeProcThreadAttributeList(list, 5, 0, ref bytes));
        File.WriteAllBytes("stdin", new byte[0]);
        IntPtr station = IntPtr.Zero, desktop = IntPtr.Zero;
        try {
            IntPtr name = PrepareDesktop(sid, ref station, ref desktop);
            using (var input = File.OpenRead("stdin")) Start(args, list, job, sid, input, name);
        } finally {
            try { if (desktop != IntPtr.Zero) Check(CloseDesktop(desktop)); }
            finally { if (station != IntPtr.Zero) Check(CloseWindowStation(station)); }
        }
    }
    static void Start(string[] args, IntPtr list, IntPtr job, IntPtr sid, FileStream input, IntPtr desktopName) {
        var start = new Startup { size = Marshal.SizeOf(typeof(Startup)), attributes = list, flags = 0x100, desktop = desktopName,
            input = input.SafeFileHandle.DangerousGetHandle(), output = GetStdHandle(-11), error = GetStdHandle(-12) };
        foreach (var h in new [] { start.input, start.output, start.error }) Check(SetHandleInformation(h, 1, 1));
        // This single-use launcher owns the pointers and attribute buffers until process exit.
        Action<int,int,IntPtr[]> attr = (id, size, values) => {
            var buf = Marshal.AllocHGlobal(values.Length * 8);
            Marshal.Copy(values, 0, buf, values.Length);
            Check(UpdateProcThreadAttribute(list, 0, (IntPtr)(0x20000 | id),
                                            buf, (IntPtr)size, IntPtr.Zero, IntPtr.Zero));
        };
        attr(2, 24, new [] { start.input, start.output, start.error }); // HANDLE_LIST
        attr(9, 24, new [] { sid, IntPtr.Zero, IntPtr.Zero });          // SECURITY_CAPABILITIES
        attr(13, 8, new [] { job });                                    // JOB_LIST
        attr(14, 4, new [] { (IntPtr)1 });                              // CHILD_PROCESS_RESTRICTED
        attr(15, 4, new [] { (IntPtr)1 });                              // ALL_APPLICATION_PACKAGES_OPT_OUT
        args[0] = Alias(args[0]);
        var line = new System.Text.StringBuilder(String.Join(" ", Array.ConvertAll(args, Quote)));
        ProcessInfo child;
        var env = new System.Text.StringBuilder();
        foreach (var pair in File.ReadAllLines("paths")) env.Append(pair).Append((char)0);
        foreach (System.Collections.DictionaryEntry item in Environment.GetEnvironmentVariables())
            env.Append(item.Key).Append("=").Append(item.Value).Append((char)0);
        Check(CreateProcess(args[0], line, IntPtr.Zero, IntPtr.Zero, true, 0x00080408,
            Marshal.StringToHGlobalUni(env.ToString()), Path.GetFullPath("work"), ref start, out child));
        int ticks = 0;
        while (WaitForSingleObject(child.process, 50) != 0) {
            if (stop || ++ticks > 1300) {
                Check(TerminateJobObject(job, 2));
                Check(WaitForSingleObject(child.process, 5000) == 0);
                break;
            }
        }
        uint code;
        Check(GetExitCodeProcess(child.process, out code));
        File.WriteAllText("exit", code.ToString());
    }
    // USER32 connects before main. Never grant access to the editor desktop, even on a hidden station.
    // https://learn.microsoft.com/windows/win32/winstation/process-connection-to-a-window-station
    static IntPtr PrepareDesktop(IntPtr sid, ref IntPtr station, ref IntPtr desktop) {
        const uint readAttributes = 2, createDesktop = 8, createWindow = 2;
        IntPtr original = GetProcessWindowStation();
        Check(original != IntPtr.Zero);
        station = CreateWindowStation(null, 0, readAttributes | createDesktop, IntPtr.Zero);
        Check(station != IntPtr.Zero);
        var name = new System.Text.StringBuilder(512);
        uint needed;
        Check(GetUserObjectInformation(station, 2, name, 1024, out needed));
        if (name.Length == 0 || String.Equals(name.ToString(), "WinSta0", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("interactive station");
        string desktopName = "VsidianRenderer-" + Guid.NewGuid().ToString("N");
        // Protected DACL only on this fresh desktop. The LPAC gets DESKTOP_READOBJECTS | DESKTOP_WRITEOBJECTS,
        // not window creation, hooks, desktop switching or permissions on the station.
        var descriptor = new RawSecurityDescriptor("D:P(A;;GA;;;SY)(A;;GA;;;" +
            WindowsIdentity.GetCurrent().User.Value + ")(A;;0x81;;;" + new SecurityIdentifier(sid).Value + ")");
        byte[] sd = new byte[descriptor.BinaryLength];
        descriptor.GetBinaryForm(sd, 0);
        var sa = new Security { size = Marshal.SizeOf(typeof(Security)), descriptor = Marshal.AllocHGlobal(sd.Length) };
        Marshal.Copy(sd, 0, sa.descriptor, sd.Length);
        Check(SetProcessWindowStation(station));
        try {
            desktop = CreateDesktop(desktopName, IntPtr.Zero, IntPtr.Zero, 0, createWindow, ref sa);
            Check(desktop != IntPtr.Zero);
        } finally {
            Marshal.FreeHGlobal(sa.descriptor);
            Check(SetProcessWindowStation(original));
        }
        return Marshal.StringToHGlobalUni(name.ToString() + "\\" + desktopName);
    }
    static void Cleanup(string name) {
        string[] record = File.ReadAllLines("owned");
        if (record[0] != name || !Regex.IsMatch(name, @"^Vsidian\.Renderer\.[a-f0-9]{32}$")) throw new InvalidDataException();
        try { RemoveAlias(); }
        finally { Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(name)); }
        string key = @"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\" + record[1];
        if (Directory.Exists(record[2]) || Microsoft.Win32.Registry.CurrentUser.OpenSubKey(key) != null)
            throw new IOException("profile not removed");
        File.Delete("owned");
    }
    static int Main(string[] args) {
        try {
            string name = File.ReadAllText("profile");
            if (args.Length == 0) { Cleanup(name); return 0; }
            new Thread(() => {
                try { Console.OpenStandardInput().ReadByte(); } catch (IOException) {} finally { stop = true; }
            }) { IsBackground = true }.Start();
            IntPtr sid;
            // A name collision must fail before cleanup: only delete a profile created by this instance.
            Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name, name, name, IntPtr.Zero, 0, out sid));
            try {
                IntPtr path;
                string identity = new SecurityIdentifier(sid).Value;
                Marshal.ThrowExceptionForHR(GetAppContainerFolderPath(identity, out path));
                File.WriteAllLines("owned", new [] { name, identity, Marshal.PtrToStringUni(path) });
                if (!stop) Run(args, sid);
            } finally {
                if (File.Exists("owned")) Cleanup(name);
                else Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(name));
            }
            return 0;
        } catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
    }
}
`
