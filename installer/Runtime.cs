// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Borealis {
    sealed class NodeHost {
        public string Exe, Version, Source, Desktop;
        public static string Here { get { return AppDomain.CurrentDomain.BaseDirectory; } }
        public static string Full(string value) {
            if (String.IsNullOrWhiteSpace(value) || !Regex.IsMatch(value, @"^[A-Za-z]:[\\/]")) return null;
            try { return Path.GetFullPath(value); } catch { return null; }
        }
        internal static string Run(string exe, string args, int timeout) {
            var info = new ProcessStartInfo(exe, args) {
                UseShellExecute = false, CreateNoWindow = true,
                WorkingDirectory = Environment.SystemDirectory,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            using (var child = Process.Start(info)) {
                var output = child.StandardOutput.ReadToEndAsync();
                var errors = child.StandardError.ReadToEndAsync();
                if (!child.WaitForExit(timeout)) {
                    // Only this short-lived probe/CLI process is ours. Never signal Codex or a PID from disk.
                    try { child.Kill(); } catch { }
                    throw new TimeoutException("Borealis timed out. Please retry.");
                }
                if (!output.Wait(3000) || !errors.Wait(3000)) throw new TimeoutException();
                if (child.ExitCode != 0) throw new InvalidOperationException(errors.Result.Trim());
                return output.Result.Trim();
            }
        }

        static string[] Packages() {
            // Never scan WindowsApps or assume a particular version or drive.
            const string query = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " +
                "Get-AppxPackage -Name 'OpenAI.Codex*' | Where-Object { " +
                "($_.PublisherId -eq '2p2nqsd0c76g0' -and $_.Name -eq 'OpenAI.Codex') -or " +
                "($_.PublisherId -eq '3k8sg7r9htsxt' -and $_.Name -like 'OpenAI.CodexPrimaryRuntime*') } | " +
                "Sort-Object Version -Descending | ForEach-Object { $_.InstallLocation }";
            try {
                var ps = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
                return Run(ps, "-NoLogo -NoProfile -NonInteractive -Command \"" + query + "\"", 9000)
                    .Split(new[]{'\r','\n'}, StringSplitOptions.RemoveEmptyEntries);
            } catch { return new string[0]; }
        }
        internal static NodeHost Discover() {
            return Detect(Packages(), Environment.GetEnvironmentVariable("CODEX_BOREALIS_NODE"),
                Environment.GetEnvironmentVariable("PATH"), Environment.GetEnvironmentVariable("CODEX_DESKTOP_BIN"),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Here);
        }
        internal static NodeHost Detect(string[] packages, string custom, string path, string desktop,
                                         string programs, string local, string folder) {
            var result = new NodeHost();
            var nodes = new List<KeyValuePair<string,string>>();
            Action<string,string> add = (p,s) => nodes.Add(new KeyValuePair<string,string>(p,s));
            var apps = new List<string> { desktop };
            add(custom, "CODEX_BOREALIS_NODE");
            foreach (string location in packages.Where(p => Full(p) != null)) {
                add(Path.Combine(location, @"dependencies\node\bin\node.exe"), "Codex");
                add(Path.Combine(location, @"dependencies\node\node.exe"), "Codex");
                apps.Add(Path.Combine(location, @"app\ChatGPT.exe"));
                apps.Add(Path.Combine(location, @"app\Codex.exe"));
            }
            add(Path.Combine(folder, @"runtime\node.exe"), "Portable");
            if (Full(programs) != null) {
                add(Path.Combine(programs, @"nodejs\node.exe"), "Windows");
                apps.Add(Path.Combine(programs, @"Codex\Codex.exe"));
            }
            if (Full(local) != null) {
                add(Path.Combine(local, @"Programs\nodejs\node.exe"), "Windows");
                apps.Add(Path.Combine(local, @"Programs\Codex\Codex.exe"));
                apps.Add(Path.Combine(local, @"Programs\OpenAI Codex\Codex.exe"));
            }
            foreach (string dir in (path ?? "").Split(';')) {
                var absolute = Full(dir.Trim().Trim('"'));
                if (absolute != null) add(Path.Combine(absolute, "node.exe"), "PATH");
            }
            result.Desktop = apps.Select(Full).FirstOrDefault(File.Exists);
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in nodes) {
                var exe = Full(item.Key);
                if (exe == null || !File.Exists(exe) || !seen.Add(exe)) continue;
                try {
                    var version = Run(exe, "-e \"if(+process.versions.node.split('.')[0]<22||typeof WebSocket!=='function'||typeof fetch!=='function')process.exit(1);console.log(process.versions.node)\"", 4500);
                    if (!Regex.IsMatch(version, @"^\d+\.\d+\.\d+$") || Int32.Parse(version.Split('.')[0]) < 22) continue;
                    result.Exe = exe; result.Source = item.Value; result.Version = version;
                    break;
                } catch { /* An outdated or unusable candidate should not suppress other runtimes. */ }
            }
            return result;
        }
        public string Cli(string directory, string command) {
            if (Exe == null) throw new InvalidOperationException("Node.js 22+ is required. 需要可用的 Node.js 22+。");
            var file = Path.Combine(directory, @"bin\codex-borealis.mjs");
            if (!File.Exists(file)) throw new FileNotFoundException("Missing bin/codex-borealis.mjs");
            return Run(Exe, "\"" + file + "\" " + command, 65000);
        }
        public void StopForMaintenance(string directory) {
            if (Exe!=null) { Cli(directory,"maintenance-stop"); return; }
            // Codex may already have been uninstalled. A missing runtime alone must not trap the user.
            var data=Environment.GetEnvironmentVariable("CODEX_BOREALIS_DATA_DIR");
            if (String.IsNullOrEmpty(data)) data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex-borealis");
            var id=Package.Sha(new MemoryStream(Encoding.UTF8.GetBytes(data.ToLowerInvariant()))).Substring(0,24);
            using (var pipe=new NamedPipeClientStream(".","codex-borealis-"+id,PipeDirection.InOut)) {
                try { pipe.Connect(350); }
                catch (TimeoutException) { return; }
                throw new IOException("Stop Borealis before removing it. 请先关闭正在运行的 Borealis。");
            }
        }
    }
}
