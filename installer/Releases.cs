// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Threading;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Borealis {
    static class Releases {
        public const string Page = "https://github.com/TsunamiFisher/codex-borealis/releases";
        const string Index = "https://api.github.com/repos/TsunamiFisher/codex-borealis/releases?per_page=50";
        const int MaxBytes = 32000000;
        const string N = @"(0|[1-9][0-9]{0,7})";
        static readonly Regex SemVer = new Regex(@"\A"+N+@"\."+N+@"\."+N+"(?:-(alpha|beta|rc)\\."+N+@")?\z");
        public static bool Valid(string value) { return value!=null && SemVer.IsMatch(value); }
        static int[] Parts(string version) {
            var m = SemVer.Match(version);
            if (!m.Success) throw new InvalidDataException("Invalid version.");
            return new[] { Int32.Parse(m.Groups[1].Value), Int32.Parse(m.Groups[2].Value), Int32.Parse(m.Groups[3].Value),
                Array.IndexOf(new[] {"alpha","beta","rc",""},m.Groups[4].Value),
                m.Groups[5].Success ? Int32.Parse(m.Groups[5].Value) : 0 };
        }
        public static int Compare(string a,string b) {
            return Parts(a).Zip(Parts(b),(x,y)=>x.CompareTo(y)).FirstOrDefault(c=>c!=0);
        }
        public sealed class Release {
            public string tag_name {get;set;}
            public bool draft {get;set;}
            public bool prerelease {get;set;}
            public Asset[] assets {get;set;}
        }
        public sealed class Asset {
            public string name {get;set;}
            public string browser_download_url {get;set;}
            public string digest {get;set;}
            public long size {get;set;}
        }
        public sealed class Offer {
            public string Version;
            public Asset File;
            public string Url { get { return Page + "/tag/v" + Version; } }
        }
        public static string SetupName(string version) { return "Codex-Borealis-"+version+"-Setup.exe"; }
        public static Offer Select(string json, string current) {
            if (!Valid(current)) throw new InvalidDataException();
            Offer best = null;
            var list = new JavaScriptSerializer().Deserialize<Release[]>(json);
            if (list == null || list.Length==0) throw new InvalidDataException("No releases.");
            bool seen=false;
            foreach (var r in list) {
                if (r==null || r.draft || r.tag_name==null || !r.tag_name.StartsWith("v",StringComparison.Ordinal)) continue;
                string v = r.tag_name.Substring(1);
                if (!Valid(v)) continue;
                seen=true;
                if (!current.Contains("-") && (r.prerelease || v.Contains("-"))) continue;
                if (Compare(v,current)<=0 || (best!=null && Compare(v,best.Version)<=0)) continue;
                best = new Offer { Version=v };
                var matches = (r.assets ?? new Asset[0]).Where(x=>x!=null && x.name==SetupName(v)).ToArray();
                if (matches.Length!=1) continue;
                var asset = matches[0];
                if (asset.browser_download_url == Page+"/download/v"+v+"/"+asset.name &&
                    Regex.IsMatch(asset.digest ?? "",@"\Asha256:[a-f0-9]{64}\z") && asset.size>0 && asset.size<=MaxBytes)
                    best.File=asset;
            }
            if (!seen) throw new InvalidDataException();
            return best;
        }
        internal static bool Allowed(Uri uri) {
            return uri!=null && uri.IsAbsoluteUri && uri.Scheme=="https" && uri.IsDefaultPort && uri.UserInfo.Length==0 &&
                new[]{"api.github.com","github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"}.Contains(uri.Host);
        }
        static async Task<byte[]> Read(string url,int limit,int seconds) {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            using (var cancel = new CancellationTokenSource(TimeSpan.FromSeconds(seconds)))
            using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect=false, UseCookies=false })) {
                client.DefaultRequestHeaders.UserAgent.ParseAdd("Codex-Borealis-Updater");
                var uri = new Uri(url);
                for (int i=0;i<5 && Allowed(uri);i++) {
                    using (var r = await client.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead,cancel.Token).ConfigureAwait(false)) {
                        if ((int)r.StatusCode>=300 && (int)r.StatusCode<400 && r.Headers.Location!=null) {
                            uri = new Uri(uri,r.Headers.Location); continue;
                        }
                        if (r.StatusCode!=HttpStatusCode.OK || r.Content.Headers.ContentLength > limit) throw new IOException("GitHub HTTP " + (int)r.StatusCode);
                        using (var stream = await r.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        using (var buffer = new MemoryStream())
                        using (cancel.Token.Register(stream.Dispose)) {
                            var bytes = new byte[32768]; int count;
                            while ((count=await stream.ReadAsync(bytes,0,bytes.Length,cancel.Token).ConfigureAwait(false))>0) {
                                if (buffer.Length+count>limit) throw new InvalidDataException();
                                buffer.Write(bytes,0,count);
                            }
                            return buffer.ToArray();
                        }
                    }
                }
            }
            throw new IOException("Unexpected GitHub redirect.");
        }
        public static async Task<Offer> Check(string current) {
            var bytes = await Read(Index,2000000,15).ConfigureAwait(false);
            return Select(System.Text.Encoding.UTF8.GetString(bytes),current);
        }
        internal static void Verify(Asset asset, Stream stream) {
            if (stream.Length!=asset.size || asset.size<=0 || asset.size>MaxBytes || "sha256:"+Package.Sha(stream)!=asset.digest)
                throw new InvalidDataException("SHA-256 mismatch. 校验未通过，已取消更新。");
        }
        public static async Task Download(Asset asset,string file) {
            var bytes = await Read(asset.browser_download_url,checked((int)asset.size),90).ConfigureAwait(false);
            SaveVerified(asset,file,bytes);
        }
        internal static void SaveVerified(Asset asset,string file,byte[] bytes) {
            using (var stream=new MemoryStream(bytes)) Verify(asset,stream);
            var tmp = file+"."+Guid.NewGuid().ToString("N")+".part";
            using (var output = new FileStream(tmp,FileMode.CreateNew)) {
                try { output.Write(bytes,0,bytes.Length); }
                catch { output.Dispose(); File.Delete(tmp); throw; }
            }
            try {
                using (var test=File.OpenRead(tmp)) Verify(asset,test);
                // Preserve the Internet zone so Windows can perform its normal checks.
                MarkInternet(tmp);
                File.Move(tmp,file);
            } finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }
        // .NET Framework path validation rejects alternate streams. Use the named-stream API
        // only for the new temporary download and fail closed on unsupported volumes.
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true, ExactSpelling=true)]
        static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security,
            uint creation, uint flags, IntPtr template);
        static void MarkInternet(string file) {
            const uint write=0x40000000, createNew=1;
            using (var handle=CreateFileW(file+":Zone.Identifier",write,0,IntPtr.Zero,createNew,0,IntPtr.Zero)) {
                if (handle.IsInvalid) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                using (var stream=new FileStream(handle,FileAccess.Write)) {
                    var bytes=System.Text.Encoding.ASCII.GetBytes("[ZoneTransfer]\r\nZoneId=3\r\n");
                    stream.Write(bytes,0,bytes.Length);
                }
            }
        }
#if TEST
        internal static bool HasInternetZone(string file) {
            using (var handle=CreateFileW(file+":Zone.Identifier",0x80000000,1,IntPtr.Zero,3,0,IntPtr.Zero))
            using (var stream=new FileStream(handle,FileAccess.Read))
            using (var reader=new StreamReader(stream)) return reader.ReadToEnd().Contains("ZoneId=3");
        }
#endif
    }
}
