using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Abstractify")]
[assembly: AssemblyProduct("Abstractify")]

/// The app's icon: runs `abstract.exe start` beside it without a black window.
/// abstract.exe is a terminal program, and Windows opens a terminal for those.
static class Launcher
{
    [STAThread]
    static void Main(string[] args)
    {
        string exe = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "abstract.exe");
        // Without a \ at the end, which would escape the closing quote; a drive needs one (D:\.).
        string folder = args.Length > 0 ? args[0].TrimEnd('"', '\\') : "";
        if (folder.EndsWith(":")) folder += "\\.";
        if (folder != "") folder = " \"" + folder + "\"";
        try
        {
            var p = Process.Start(new ProcessStartInfo(exe, "start" + folder)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            });
            string said = "";
            p.ErrorDataReceived += (s, e) => { if (e.Data != null) said += e.Data + "\n"; };
            p.BeginErrorReadLine();
            // Stays with it, so that its messages have somewhere to go.
            p.WaitForExit();
            if (p.ExitCode != 0) Tell(said.Trim());
        }
        catch (Exception e)
        {
            Tell(e.Message);
        }
    }

    static void Tell(string what)
    {
        MessageBox.Show(what.Length > 0 ? what : "Abstractify stopped unexpectedly.", "Abstractify", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}
