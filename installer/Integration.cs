// SPDX-License-Identifier: GPL-3.0-only
#if TEST
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Web.Script.Serialization;

namespace Borealis {
    internal static partial class Tests {
        static string Fixture(string version, bool preview, string digest, bool draft=false) {
            string name=Releases.SetupName(version);
            return new JavaScriptSerializer().Serialize(new {
                tag_name="v"+version, draft=draft, prerelease=preview,
                assets = new[]{new {name=name, size=3, digest=digest,
                    browser_download_url=Releases.Page+"/download/v"+version+"/"+name}}
            });
        }
        static void Updates() {
            bool language=Wizard.Chinese;
            try {
                Wizard.Chinese=true;
                var diagnosticHost=new NodeHost{Desktop="private-app-path",Exe="private-node-path",Version="22.0.0"};
                Assert(Wizard.Diagnostic(diagnosticHost,"attached").Contains("已连接 Codex"),"Chinese connection check");
                Assert(Wizard.Diagnostic(diagnosticHost,"other-copy").Contains("Stop-Borealis.cmd"),"multiple-copy recovery guidance");
                Assert(Wizard.Diagnostic(new NodeHost(),null).Contains(Wizard.Missing),"local check without Node");
                Assert(Wizard.LoginNotice("codex_running_without_cdp\ninternal").Contains("系统托盘"),"Chinese sign-in recovery guidance");
                Assert(Wizard.LoginNotice(Wizard.Missing)==Wizard.Missing,"missing runtime guidance");
                Wizard.Chinese=false;
                Assert(!Wizard.Diagnostic(diagnosticHost,"private reply").Contains("private"),"diagnostic dialog omits paths and raw messages");
                Assert(Wizard.Diagnostic(diagnosticHost,"waiting").Contains("tray"),"English connection check");
                Assert(Wizard.LoginNotice("codex_running_without_cdp\ninternal").Contains("system tray"),"English sign-in recovery guidance");
                Assert(!Wizard.LoginNotice("private details").Contains("private"),"sign-in notices omit raw diagnostic data");
            } finally { Wizard.Chinese=language; }
            string digest="sha256:"+Package.Sha(new MemoryStream(new byte[]{1,2,3}));
            string alpha=Fixture("1.0.0-beta.11",true,digest);
            string json="["+Fixture("2.0.0",false,digest,true)+","+alpha+","+Fixture("0.9.0",false,digest)+"]";
            Assert(Releases.Select(json,"0.8.0").Version=="0.9.0","stable channel and draft exclusion");
            Assert(Releases.Select(json,"1.0.0-beta.2").Version=="1.0.0-beta.11","numeric prerelease order");
            Assert(Releases.Select(json,"1.0.0")==null,"no downgrade");
            Assert(Releases.Compare("1.0.0","1.0.0-rc.1")>0,"final beats prerelease");
            string stable="["+Fixture("1.0.0",false,digest)+","+alpha+"]";
            Assert(Releases.Select(stable,"0.8.0-rc.2").File.name=="Codex-Borealis-1.0.0-Setup.exe","preview users offered v1.0 installer");
            Assert(Releases.Select(stable,"1.0.0")==null,"no repeat update on v1.0");
            Assert(Releases.Select("["+alpha.Replace(digest,"")+"]","0.8.0-beta.1").File==null,"no automatic download without digest");
            Assert(Releases.Select("["+alpha.Replace("github.com","example.invalid")+"]","0.8.0-beta.1").File==null,"foreign repository blocked");
            Assert(Releases.Select("["+alpha.Replace("Setup.exe","Fake.exe")+"]","0.8.0-beta.1").File==null,"asset name validation");
            Assert(!Releases.Allowed(new Uri("http://github.com/")) && !Releases.Allowed(new Uri("https://github.com.invalid/")),"URL redirect allowlist");
            Fails(()=>Releases.Select("<html>failure</html>","1.0.0"),"bad release metadata");
            var asset=Releases.Select(json,"0.8.0").File;
            Releases.Verify(asset,new MemoryStream(new byte[]{1,2,3}));
            Assert(true,"verified payload");
            Fails(()=>Releases.Verify(asset,new MemoryStream(new byte[]{1,2,4})),"corrupted download");
            Fails(()=>Releases.Verify(asset,new MemoryStream(new byte[]{1,2})),"truncated download");
        }
        static void MarkAsEarlierVersion(LocalInstall site, string version) {
            var marker=Path.Combine(site.App,".borealis-install.json");
            var pkg=Path.Combine(site.App,"package.json");
            var json=new JavaScriptSerializer();
            var receipt=json.Deserialize<Receipt>(File.ReadAllText(marker));
            receipt.version=version;
            File.WriteAllText(pkg,File.ReadAllText(pkg).Replace(Build.Version,version));
            using (var input=File.OpenRead(pkg)) receipt.files["package.json"]=Package.Sha(input);
            File.WriteAllText(marker,json.Serialize(receipt));
        }
        static void Local(string[] args, string sandbox) {
            string pointer=Path.Combine(sandbox,"state","pointer.txt");
            var dest=new LocalInstall(Path.Combine(sandbox,"中文 路径",LocalInstall.Leaf),pointer);
            var links=new Shortcuts(Path.Combine(sandbox,"desk"),Path.Combine(sandbox,"programs"),Path.Combine(sandbox,"login"));
            string prefs=Path.Combine(sandbox,"prefs.json");
            File.WriteAllText(prefs,"{ \"example\": 42 }");
            var saved=Path.Combine(sandbox,"download.bin");
            var content=new byte[]{1,2,3};
            var asset=new Releases.Asset { size=3, digest="sha256:"+Package.Sha(new MemoryStream(content)) };
            Releases.SaveVerified(asset,saved,content);
            Assert(File.ReadAllBytes(saved).SequenceEqual(content),"verified update saved");
            Assert(Releases.HasInternetZone(saved),"Windows Internet zone retained after move");
            Fails(()=>Releases.SaveVerified(asset,saved,content),"no download overwrite");
            Assert(!Directory.EnumerateFiles(sandbox,"*.part").Any(),"no abandoned download");
            var prefsTime=File.GetLastWriteTimeUtc(prefs);
            var bin=NodeHost.Detect(new string[0],null,Environment.GetEnvironmentVariable("PATH"),null,null,null,sandbox);
            var absent=NodeHost.Detect(new string[0],null,null,null,null,null,sandbox);
            Assert(absent.Exe==null && absent.Desktop==null,"runtime missing, no implicit current-directory search");
            Assert(bin.Exe!=null,"PATH fallback");
            var invalid=Path.Combine(sandbox,"wrong-runtime.exe");
            File.WriteAllText(invalid,"not executable");
            var fallback=NodeHost.Detect(new string[0],invalid,Environment.GetEnvironmentVariable("PATH"),null,null,null,sandbox);
            Assert(fallback.Exe==bin.Exe,"invalid first candidate does not hide a working runtime");
            var app=Assembly.ReflectionOnlyLoad(File.ReadAllBytes(args[3]));
            byte[] bytes=File.ReadAllBytes(args[1]);
            using (var embedded=app.GetManifestResourceStream("payload.zip"))
                Assert(embedded!=null && Package.Sha(embedded)==Package.Sha(new MemoryStream(bytes)),"real setup embeds expected payload");
            Action<string> stop=(path)=>{ if (path!=dest.App) throw new Exception("Wrong stop target"); };
            Action verify=()=>{ if (bin.Cli(dest.App,"verify")!=Build.Version) throw new Exception("verify"); };
            Action<Action> deploy=check=>dest.Deploy(new MemoryStream(bytes),Build.Version,stop,check);
            foreach (var path in new[]{"src/../secret","bin/C:/out","C:/other","vendor/a\\..\\file","src/file:stream","src/LPT3.js","bin/CON","src/xx."})
                Fails(()=>Package.Resolve(dest.App,path),"reject "+path);
            Directory.CreateDirectory(dest.Root);
            var foreign=Path.Combine(dest.Root,"unrelated.txt");
            File.WriteAllText(foreign,"KEEP");
            Fails(()=>deploy(verify),"unmanaged path refusal");
            Assert(File.ReadAllText(foreign)=="KEEP","unrelated data intact");
            File.Delete(foreign);
            Fails(()=>deploy(()=>{throw new IOException("bad startup");}),"fresh startup failure");
            Assert(!dest.Exists && !File.Exists(pointer),"no partial installation");
            deploy(verify);
            Assert(dest.Check()==Build.Version && LocalInstall.Find(pointer)==dest.Root,"install and run verify in Unicode path");
            Assert(File.Exists(Path.Combine(dest.App,"Check-Borealis.cmd")),"offline connection check included");
            NodeHost.Run(dest.Target,"--verify",35000);
            Assert(true,"native launcher verifies installed UI");
            Assert(links.Apply(dest.Target,true,true,false).Count==0 && links.Owned(0,dest.Target) && links.Owned(1,dest.Target) && !links.Owned(2,dest.Target),"desktop and menu, login disabled");
            Assert(links.Apply(dest.Target,true,true,true).Count==0 && links.Owned(2,dest.Target),"login opt-in");
            string desktop=Path.Combine(sandbox,"desk","Codex Borealis.lnk");
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link=shell.CreateShortcut(desktop);
            link.Arguments="--user-customized";
            link.Save();
            System.Runtime.InteropServices.Marshal.FinalReleaseComObject(link);
            System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell);
            Assert(links.Apply(dest.Target,true,true,false).Count==1 && !links.Owned(1,dest.Target) && !links.Owned(2,dest.Target),"custom shortcut and login opt-out");
            var pkg=Path.Combine(dest.App,"package.json");
            const string prior="0.7.0-beta.2";
            MarkAsEarlierVersion(dest,prior);
            Assert(dest.Check()==prior,"old version fixture");
            Fails(()=>deploy(()=>{throw new IOException("simulated validation failure");}),"failed activation");
            Assert(dest.Check()==prior && !Directory.Exists(dest.Previous),"previous directory restored");
            Directory.Move(dest.App,dest.Previous);
            dest.Recover();
            Assert(dest.Check()==prior,"interrupted swap recovery");
            using (var busy=new FileStream(pkg,FileMode.Open,FileAccess.Read,FileShare.None)) {
                Fails(()=>deploy(verify),"in-use file blocks replacement");
            }
            Assert(dest.Check()==prior,"locked file preserved");
            deploy(verify);
            Assert(dest.Check()==Build.Version && !Directory.Exists(dest.Previous),"upgrade and cleanup");
            Fails(()=>dest.Deploy(new MemoryStream(bytes),"0.1.0",stop,verify),"managed downgrade refusal");
            string extra=Path.Combine(dest.App,"user.txt");
            File.WriteAllText(extra,"test");
            Fails(()=>dest.Uninstall(stop),"additional user file blocks uninstall");
            Assert(File.ReadAllText(extra)=="test" && File.Exists(dest.Target),"foreign and plugin files preserved");
            File.Delete(extra);
            var original=File.ReadAllBytes(pkg);
            File.AppendAllText(pkg," ");
            Fails(()=>deploy(verify),"modified user file blocks update");
            File.WriteAllBytes(pkg,original);
            var oldData=Environment.GetEnvironmentVariable("CODEX_BOREALIS_DATA_DIR");
            try {
                Environment.SetEnvironmentVariable("CODEX_BOREALIS_DATA_DIR",sandbox);
                dest.Uninstall(absent.StopForMaintenance);
            } finally { Environment.SetEnvironmentVariable("CODEX_BOREALIS_DATA_DIR",oldData); }
            Assert(!File.Exists(dest.Target),"uninstall after Codex and Node were removed");
            Assert(!Directory.Exists(dest.Root) && !File.Exists(pointer),"clean uninstall");
            Assert(links.Apply(dest.Target,false,false,false).Count==0 && File.Exists(desktop) &&
                !Directory.EnumerateFiles(Path.Combine(sandbox,"programs")).Any(),"remove only owned shortcuts");
            Assert(File.GetLastWriteTimeUtc(prefs)==prefsTime && File.ReadAllText(prefs)=="{ \"example\": 42 }","preferences unchanged");
            {
                string custom=Path.Combine(sandbox,"window");
                var testSite=new LocalInstall(Path.Combine(custom,LocalInstall.Leaf),Path.Combine(custom,"state","path.txt"));
                var menu=new Shortcuts(Path.Combine(custom,"Desktop"),Path.Combine(custom,"Programs"),Path.Combine(custom,"Startup"));
                bin.Desktop="test fixture";
                try {
                    Environment.SetEnvironmentVariable("CODEX_BOREALIS_DATA_DIR",sandbox);
                    new Wizard(true).ExerciseSetup(testSite,menu,bin,true);
                    Assert(testSite.Check()==Build.Version && menu.Owned(0,testSite.Target) &&
                        !menu.Owned(1,testSite.Target) && menu.Owned(2,testSite.Target),"fresh setup enables sign-in after language change");
                    MarkAsEarlierVersion(testSite,"0.8.0-beta.3");
                    new Wizard(true).ExerciseSetup(testSite,menu,bin,true);
                    Assert(testSite.Check()==Build.Version && menu.Owned(2,testSite.Target),"upgrade retains sign-in when enabled");
                    // Allow reading but not replacing the installed launcher, as if in use.
                    using (var running=new FileStream(testSite.Target,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                        new Wizard(true).ExerciseSetup(testSite,menu,bin,true,false);
                        Assert(testSite.Check()==Build.Version && !Directory.Exists(testSite.Previous),"changing shortcuts leaves a running installation in place");
                    }
                    Assert(!menu.Owned(2,testSite.Target),"unchecking sign-in removes the startup shortcut");
                    MarkAsEarlierVersion(testSite,"0.8.0-beta.3");
                    new Wizard(true).ExerciseSetup(testSite,menu,bin,false);
                    Assert(testSite.Check()==Build.Version && !menu.Owned(2,testSite.Target),"upgrade respects previous sign-in opt-out");
                    new Wizard(true).ExerciseSetup(testSite,menu,bin,false,true);
                    Assert(menu.Owned(2,testSite.Target),"sign-in can be re-enabled");
                    testSite.Uninstall(x=>{});
                    menu.Apply(testSite.Target,false,false,false);
                    Assert(!File.Exists(Path.Combine(custom,"Startup","Codex Borealis.lnk")),"uninstall removes sign-in shortcut");
                    new Wizard(true).ExerciseSetup(testSite,menu,bin,true,false);
                    Assert(!menu.Owned(2,testSite.Target),"fresh install also accepts manual launch");
                    testSite.Uninstall(x=>{});
                    menu.Apply(testSite.Target,false,false,false);
                } finally { Environment.SetEnvironmentVariable("CODEX_BOREALIS_DATA_DIR",oldData); }
            }
        }
        static partial void RunAll(string[] args) {
            Updates();
            var dir=Path.Combine(Path.GetFullPath(args[2]),"cb-"+Guid.NewGuid().ToString("N").Substring(0,14));
            if (Directory.Exists(dir)) throw new IOException();
            Directory.CreateDirectory(dir);
            try { Local(args,dir); }
            finally { ClearGenerated(dir); }
        }
        static void ClearGenerated(string dir) {
            Package.Ordinary(dir);
            foreach (var file in Directory.EnumerateFiles(dir)) { Package.Ordinary(file); File.Delete(file); }
            foreach (var sub in Directory.EnumerateDirectories(dir)) ClearGenerated(sub);
            Directory.Delete(dir,false);
        }
    }
}
#endif
