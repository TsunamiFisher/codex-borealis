// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;

namespace Borealis {
    sealed class Shortcuts {
        readonly string[] paths;
        public Shortcuts(string desktop, string programs, string startup) {
            paths = new[] { Path.Combine(programs,"Codex Borealis.lnk"), Path.Combine(desktop,"Codex Borealis.lnk"),
                Path.Combine(startup,"Codex Borealis.lnk"), Path.Combine(programs,"Borealis - Updates.lnk"),
                Path.Combine(programs,"Borealis - Stop.lnk") };
        }
        static readonly string[] Arguments = {"--launch","--launch","--login","--updates","--stop"};
        const string Description = "Codex Borealis | TsunamiFisher/codex-borealis";
        public static Shortcuts Current() {
            return new Shortcuts(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Environment.GetFolderPath(Environment.SpecialFolder.Startup));
        }
        public bool Owned(int i, string target) {
            var file = paths[i];
            if (!File.Exists(file) || (File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) return false;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            try {
                dynamic link = shell.CreateShortcut(file);
                try {
                    return String.Equals((string)link.TargetPath,target,StringComparison.OrdinalIgnoreCase)
                        && (string)link.Arguments==Arguments[i] && (string)link.Description==Description;
                } finally { Marshal.FinalReleaseComObject(link); }
            } finally { Marshal.FinalReleaseComObject(shell); }
        }
        // A foreign link is never overwritten. Multiple accounts can use independent installations.
        public List<string> Apply(string target, bool menu, bool desktop, bool login) {
            var skipped = new List<string>();
            var choices = new[] { menu, desktop, login, menu, menu };
            for (int i=0;i<paths.Length;i++) {
                var file = paths[i];
                string tmp = null;
                try {
                    if (!Path.IsPathRooted(file)) throw new IOException();
                    if (File.Exists(file)) {
                        if (!Owned(i,target)) { if (choices[i]) skipped.Add(file); continue; }
                        if (!choices[i]) File.Delete(file);
                    } else if (choices[i]) {
                        var folder = Path.GetDirectoryName(file);
                        Directory.CreateDirectory(folder);
                        tmp = Path.Combine(folder,"Borealis-"+Guid.NewGuid().ToString("N")+".lnk");
                        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                        try {
                            dynamic link = shell.CreateShortcut(tmp);
                            try {
                                link.TargetPath = target; link.Arguments = Arguments[i];
                                link.WorkingDirectory = Environment.SystemDirectory;
                                link.Description = Description; link.IconLocation = target+",0";
                                link.Save();
                            } finally { Marshal.FinalReleaseComObject(link); }
                        } finally { Marshal.FinalReleaseComObject(shell); }
                        File.Move(tmp,file);
                    }
                } catch { skipped.Add(file); }
                finally { if (tmp!=null && File.Exists(tmp)) try { File.Delete(tmp); } catch {} }
            }
            return skipped;
        }
    }

    sealed class LocalInstall {
        public const string Leaf = "Codex Borealis";
        public readonly string Root, App, Target, Previous;
        readonly string pointer;
        public static string Pointer { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CodexBorealis","managed-path.txt"); } }
        public static string DefaultRoot { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs",Leaf); } }
        public LocalInstall(string root,string pointerPath) {
            Root = NodeHost.Full(root);
            if (Root==null || !String.Equals(Path.GetFileName(Root),Leaf,StringComparison.OrdinalIgnoreCase) || Root.Length>130)
                throw new IOException("Choose a shorter local installation path. 请选择较短的本机安装路径。");
            Package.Ordinary(Root);
            pointer = pointerPath;
            App = Path.Combine(Root,"current"); Target = Path.Combine(App,"Borealis.exe");
            Previous = Path.Combine(Root,".previous");
        }
        public static string Find(string pointer) {
            Package.Ordinary(pointer);
            if (!File.Exists(pointer)) return null;
            if (new FileInfo(pointer).Length > 1024) throw new IOException("Invalid install location.");
            var root = File.ReadAllText(pointer);
            return Directory.Exists(root) ? root : null;
        }
        public bool Exists { get { return Directory.Exists(App); } }
        void Remember() {
            Package.Ordinary(pointer);
            var parent = Path.GetDirectoryName(pointer);
            Directory.CreateDirectory(parent);
            var tmp = Path.Combine(parent,Guid.NewGuid().ToString("N")+".tmp");
            try {
                File.WriteAllText(tmp,Root);
                if (File.Exists(pointer)) File.Replace(tmp,pointer,null); else File.Move(tmp,pointer);
            } finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }
        public void Recover() {
            Package.Ordinary(Root);
            if (Directory.Exists(Previous) && !Exists) {
                Package.Inspect(Previous);
                Directory.Move(Previous,App);
            }
        }
        public string Check() {
            Package.Ordinary(Root);
            if (!Exists) {
                if (Directory.Exists(Root) && Directory.EnumerateFileSystemEntries(Root).Any())
                    throw new IOException("Directory already in use. 目录非空，请选择其他位置。");
                return null;
            }
            return Package.Inspect(App).version;
        }
        public void Deploy(Stream payload, string version, Action<string> stop, Action validate) {
            Recover();
            string prior = Check();
            if (prior!=null && Releases.Compare(version,prior)<0) throw new InvalidOperationException("Downgrade blocked. 已阻止降级。");
            if (Directory.Exists(Previous)) {
                // Left over from a completed swap. Never clean it until both receipts pass.
                Package.Inspect(App);
                Package.Remove(Previous);
            }
            Directory.CreateDirectory(Root);
            var stage = Path.Combine(Root,".stage-"+Guid.NewGuid().ToString("N"));
            Package.Stage(payload,stage,version);
            try {
                if (prior!=null) {
                    stop(App);
                    Package.Inspect(App);
                    Directory.Move(App,Previous);
                }
                try {
                    Directory.Move(stage,App);
                    try {
                        Package.Inspect(App);
                        validate();
                        Remember();
                    } catch {
                        Directory.Move(App,stage);
                        throw;
                    }
                } catch {
                    if (prior!=null && !Exists) Directory.Move(Previous,App);
                    throw;
                }
            } finally {
                if (Directory.Exists(stage)) Package.Remove(stage);
            }
            if (prior!=null) Package.Remove(Previous);
        }
        public void Uninstall(Action<string> stop) {
            Recover();
            if (Check()==null) throw new InvalidOperationException();
            stop(App);
            if (Directory.Exists(Previous)) Package.Remove(Previous);
            Package.Remove(App);
            if (!Directory.EnumerateFileSystemEntries(Root).Any()) Directory.Delete(Root,false);
            Package.Ordinary(pointer);
            if (File.Exists(pointer) && String.Equals(File.ReadAllText(pointer),Root,StringComparison.OrdinalIgnoreCase)) {
                File.Delete(pointer);
                var parent = Path.GetDirectoryName(pointer);
                if (!Directory.EnumerateFileSystemEntries(parent).Any()) Directory.Delete(parent,false);
            }
        }
    }
}
