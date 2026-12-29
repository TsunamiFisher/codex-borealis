// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Borealis {
    // Only an embedded, locally built payload is ever extracted. A downloaded ZIP is not an input.
    sealed class Receipt {
        public string product, version;
        public Dictionary<string,string> files;
    }
    static class Package {
        public const string Product = "TsunamiFisher/codex-borealis:win-1";
        const string Marker = ".borealis-install.json";
        static readonly string[] Essential = { "Borealis.exe", "bin/codex-borealis.mjs", "src/host/config.mjs",
            "src/host/control.mjs", "package.json", "LICENSE", "NOTICE", "Start-Borealis.cmd", "Stop-Borealis.cmd" };
        static readonly string[] Roots = { "bin/", "src/", "vendor/", "installer/" };
        static readonly string[] Optional = { "OFL-GoogleSansFlex.txt", "LICENSE-Three.txt", "LICENSE-ContextViewer.txt", "CHANGELOG.md", "Check-Borealis.cmd" };

        public static string Sha(Stream file) {
            using (var hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(file)).Replace("-", "").ToLowerInvariant();
        }
        static string Digest(string path) { using (var file = File.OpenRead(path)) return Sha(file); }
        public static void Ordinary(string path) {
            for (var item = new DirectoryInfo(Path.GetFullPath(path)); item != null; item = item.Parent) {
                try {
                    if ((File.GetAttributes(item.FullName) & FileAttributes.ReparsePoint) != 0)
                        throw new IOException("Linked locations are not supported. 不支持链接目录或文件。");
                } catch (FileNotFoundException) { } catch (DirectoryNotFoundException) { }
            }
        }
        internal static string Resolve(string dir, string relative) {
            if (String.IsNullOrEmpty(relative) || relative.Length > 180 ||
                !(Essential.Contains(relative) || Optional.Contains(relative) ||
                  Roots.Any(r => relative.StartsWith(r, StringComparison.Ordinal))) ||
                relative.Split('/').Any(x => !Regex.IsMatch(x, @"\A[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\z") ||
                  x.EndsWith(".") || Regex.IsMatch(x, @"^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)",RegexOptions.IgnoreCase)))
                throw new InvalidDataException("Invalid package entry.");
            var root = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
            var file = Path.GetFullPath(Path.Combine(root,relative));
            if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
            Ordinary(file);
            return file;
        }

        public static void Stage(Stream zip, string stage, string expectedVersion) {
            Ordinary(stage);
            if (Directory.Exists(stage) || File.Exists(stage)) throw new IOException("Staging directory exists.");
            Directory.CreateDirectory(stage);
            var record = new Receipt { product=Product, version=expectedVersion, files = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase) };
            try {
                using (var archive = new ZipArchive(zip, ZipArchiveMode.Read, true)) {
                    long total = 0;
                    foreach (var entry in archive.Entries) {
                        string name = entry.FullName, target = Resolve(stage, name);
                        if (record.files.Count >= 1024 || entry.Length > 16000000 || (total+=entry.Length)>48000000 ||
                            record.files.ContainsKey(name) || ((entry.ExternalAttributes >> 16) & 0xf000)==0xa000 ||
                            (entry.ExternalAttributes & (int)FileAttributes.ReparsePoint)!=0) throw new InvalidDataException();
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        using (var input = entry.Open())
                        using (var output = new FileStream(target,FileMode.CreateNew)) {
                            var buffer = new byte[32768]; int count;
                            while ((count = input.Read(buffer,0,buffer.Length))!=0) {
                                if (output.Length + count > entry.Length) throw new InvalidDataException();
                                output.Write(buffer,0,count);
                            }
                            if (output.Length!=entry.Length) throw new InvalidDataException();
                        }
                        record.files.Add(name, Digest(target));
                    }
                }
                using (var output = new StreamWriter(new FileStream(Path.Combine(stage,Marker),FileMode.CreateNew)))
                    output.Write(new JavaScriptSerializer().Serialize(record));
                Inspect(stage);
            } catch {
                // Only this newly allocated, random staging location. Never traverse a reparse point.
                DiscardStage(stage);
                throw;
            }
        }
        static List<string> Walk(string dir) {
            Ordinary(dir);
            var entries = new List<string>();
            foreach (var file in Directory.EnumerateFileSystemEntries(dir)) {
                Ordinary(file);
                if (Directory.Exists(file)) entries.AddRange(Walk(file));
                entries.Add(file);
            }
            return entries;
        }
        static void DiscardStage(string dir) {
            foreach (var f in Walk(dir)) {
                if (Directory.Exists(f)) Directory.Delete(f,false); else File.Delete(f);
            }
            Directory.Delete(dir,false);
        }
        public static Receipt Inspect(string dir) {
            string marker = Path.Combine(dir,Marker);
            Ordinary(marker);
            if (!File.Exists(marker) || new FileInfo(marker).Length > 200000) throw new IOException("Unmanaged directory. 该目录并非安装器创建。");
            var json = new JavaScriptSerializer();
            var receipt = json.Deserialize<Receipt>(File.ReadAllText(marker));
            if (receipt == null || receipt.files == null || receipt.product != Product || !Releases.Valid(receipt.version) ||
                !Essential.All(receipt.files.ContainsKey)) throw new InvalidDataException("Invalid Borealis install record.");
            var expected = new HashSet<string>(StringComparer.OrdinalIgnoreCase){marker};
            foreach (var entry in receipt.files) {
                var file = Resolve(dir, entry.Key);
                if (!expected.Add(file) || !File.Exists(file) || Digest(file)!=entry.Value)
                    throw new IOException("File changed or missing. 文件已更改或缺失，保留原目录。 " + entry.Key);
                for (var p=Path.GetDirectoryName(file); !String.Equals(p,dir,StringComparison.OrdinalIgnoreCase); p=Path.GetDirectoryName(p)) {
                    if (p==null) throw new InvalidDataException();
                    expected.Add(p);
                }
            }
            if (!expected.SetEquals(Walk(dir))) throw new IOException("Extra files found. 检测到额外文件，已保留。");
            var pkg = json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(dir,"package.json")));
            if ((string)pkg["name"]!="codex-borealis" || (string)pkg["version"]!=receipt.version)
                throw new InvalidDataException("Package version mismatch.");
            return receipt;
        }
        public static void Remove(string dir) {
            var receipt = Inspect(dir);
            var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var name in receipt.files.Keys) {
                var file = Resolve(dir,name);
                File.Delete(file);
                for (var p=Path.GetDirectoryName(file); !String.Equals(p,dir,StringComparison.OrdinalIgnoreCase); p=Path.GetDirectoryName(p)) folders.Add(p);
            }
            foreach (var p in folders.OrderByDescending(f=>f.Length)) Directory.Delete(p,false);
            File.Delete(Path.Combine(dir,Marker));
            Directory.Delete(dir,false);
        }
    }
}
