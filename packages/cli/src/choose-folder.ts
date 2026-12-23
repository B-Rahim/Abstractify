import { spawn } from 'node:child_process';

export type Chosen = { ok: true; folder: string | null } | { ok: false; error: string };

/** Asks for a folder with the system's own window; `folder: null` when the user cancels. */
export type ChooseFolder = (start: string) => Promise<Chosen>;

/**
 * Windows' folder window (the one with the address bar), through its COM
 * interface: .NET's own is the old tree. A browser can't open it and tell the
 * page the path, so the program does. The hidden topmost owner keeps it from
 * opening behind the browser.
 */
const WINDOWS = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FolderWindow {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class Dialog {}
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint n, IntPtr types); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i);
    void Advise(IntPtr events, out uint cookie); void Unadvise(uint cookie);
    void SetOptions(uint o); void GetOptions(out uint o);
    void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i); void GetFolder(out IShellItem i); void GetCurrentSelection(out IShellItem i);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string s); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string s);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetResult(out IShellItem i);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr c, ref Guid h, ref Guid r, out IntPtr p); void GetParent(out IShellItem i);
    void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr c, ref Guid r, out IShellItem i);
  public static string Ask(IntPtr owner, string start) {
    var d = (IFileDialog)new Dialog();
    uint o; d.GetOptions(out o);
    d.SetOptions(o | 0x20 | 0x40);
    d.SetTitle("Choose a folder");
    try {
      var id = typeof(IShellItem).GUID; IShellItem s;
      SHCreateItemFromParsingName(start, IntPtr.Zero, ref id, out s);
      d.SetFolder(s);
    } catch (Exception) {}
    int hr = d.Show(owner);
    if (hr == unchecked((int)0x800704C7)) return null;
    Marshal.ThrowExceptionForHR(hr);
    IShellItem r; d.GetResult(out r);
    string path; r.GetDisplayName(0x80058000, out path);
    return path;
  }
}
'@
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = 'None'
$owner.StartPosition = 'CenterScreen'
$owner.Size = New-Object System.Drawing.Size 1, 1
$owner.Opacity = 0
$owner.Show()
$owner.Activate()
$path = [FolderWindow]::Ask($owner.Handle, $env:ABSTRACTIFY_START)
$owner.Close()
if ($path) { [Console]::Out.Write($path) }
`;

/** The command that asks, and the exit code that means "cancelled". */
function commands(start: string, platform: NodeJS.Platform): { cmd: string; args: string[]; cancelled?: number }[] {
  if (platform === 'win32') return [{ cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-STA', '-Command', '-'] }];
  if (platform === 'darwin') return [{ cmd: 'osascript', args: ['-e', 'POSIX path of (choose folder with prompt "Choose a folder")'], cancelled: 1 }];
  return [
    { cmd: 'zenity', args: ['--file-selection', '--directory', '--title=Choose a folder', `--filename=${start.replace(/\/?$/, '/')}`], cancelled: 1 },
    { cmd: 'kdialog', args: ['--getexistingdirectory', start], cancelled: 1 },
  ];
}

export const chooseFolder: ChooseFolder = async (start) => {
  for (const c of commands(start, process.platform)) {
    const r = await run(c.cmd, c.args, start);
    if (r === 'missing') continue;
    const folder = r.out.replace(/\r?\n$/, '');
    if (r.code === 0) return { ok: true, folder: folder || null };
    if (r.code === c.cancelled) return { ok: true, folder: null };
    break;
  }
  return { ok: false, error: 'The folder window could not be opened. Type the folder instead.' };
};

function run(cmd: string, args: string[], start: string): Promise<{ code: number | null; out: string } | 'missing'> {
  return new Promise((done) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: { ...process.env, ABSTRACTIFY_START: start } });
    const out: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.on('error', () => done('missing'));
    child.on('close', (code) => done({ code, out: Buffer.concat(out).toString('utf8') }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(process.platform === 'win32' ? WINDOWS_LINE : '');
  });
}

/** PowerShell reads its commands from stdin line by line: the script goes as one, so nothing is quoted or put in a file. */
const WINDOWS_LINE = `& ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(WINDOWS).toString('base64')}'))))\n`;
