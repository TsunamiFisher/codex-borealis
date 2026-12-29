// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using Forms = System.Windows.Forms;

namespace Borealis {
    sealed class Wizard {
        public readonly Window Window;
        internal static Stream Resource(string name) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(name); }
        internal static bool Chinese = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName=="zh";
        static string T(string zh, string en) { return Chinese ? zh : en; }
        internal static string Missing { get { return T("未检测到可用的 Node.js。请更新 Codex 或安装 Node.js 22 及以上版本。","No compatible runtime found. Update Codex or install Node.js 22 or later."); } }
        internal static string Diagnostic(NodeHost runtime, string state) {
            string hint;
            if (runtime.Exe==null) hint=Missing;
            else if (runtime.Desktop==null) hint=T("未找到 Codex 桌面端，请确认已安装。","Codex Desktop was not found. Check that it is installed.");
            else switch (state) {
                case "attached": hint=T("已连接 Codex。若主题隐藏，请按 Alt + Shift + B。","Connected to Codex. If the theme is hidden, press Alt + Shift + B."); break;
                case "other-copy": hint=T("另一份 Borealis 正在运行。请先在原目录运行 Stop-Borealis.cmd。","Another copy is running. Run Stop-Borealis.cmd in its original folder first."); break;
                case "stopped": hint=T("本机服务未运行。请打开 Borealis.exe。","Borealis is stopped. Open Borealis.exe."); break;
                case "stopping": hint=T("正在停止。请稍后重试。","Borealis is stopping. Try again shortly."); break;
                case "waiting": hint=T("正在等待 Codex 窗口。若一直未连接，请保存工作，从托盘退出 Codex，再打开 Borealis.exe。","Waiting for a Codex window. If this persists, save your work, quit Codex from the tray and open Borealis.exe."); break;
                default: hint=T("暂时无法确认连接，请稍后重试。","Connection status unavailable. Try again shortly."); break;
            }
            return "Codex Borealis v"+Build.Version+"\nCodex Desktop · "+(runtime.Desktop==null?T("未检测到","Not found"):T("已检测到","Detected"))+
                "\nNode.js · "+(runtime.Exe==null?T("未检测到","Not found"):runtime.Version)+"\n\n"+hint+
                T("\n\n仅在本机检查，未发送反馈。","\n\nLocal check only. No report was sent.");
        }
        internal static string LoginNotice(string reason) {
            if (reason==Missing) return Missing;
            if (reason!=null && reason.StartsWith("codex_running_without_cdp",StringComparison.Ordinal))
                return T("Borealis 未能连接到已打开的 Codex，当前窗口保持原样。\n\n请先保存工作，从系统托盘完全退出 Codex，再打开「Codex Borealis」快捷方式。",
                    "Borealis could not connect to the open Codex window. Your session was left open.\n\nSave your work, quit Codex from the system tray, then open the Codex Borealis shortcut.");
            return T("Borealis 未能在登录时启动。请打开「Codex Borealis」快捷方式重试并查看详情。",
                "Borealis could not start at sign-in. Open the Codex Borealis shortcut to retry and see details.");
        }
        readonly bool setup;
        NodeHost host;
        LocalInstall location;
        Shortcuts links;
        string installed;
        bool busy, ready, complete, removed, optionsOnly, closeWhenIdle;
        Releases.Offer offer;
        string saved;
        TControl C<TControl>(string name) where TControl: FrameworkElement { return (TControl)Window.FindName(name); }
        Button Btn(string name) { return C<Button>(name); }
        CheckBox Box(string name) { return C<CheckBox>(name); }
        TextBlock Label(string name) { return C<TextBlock>(name); }
        void Visible(string name,bool visible) { C<FrameworkElement>(name).Visibility=visible?Visibility.Visible:Visibility.Collapsed; }
        void Note(string text) { Label("Info").Text=text; }
        bool Confirm(string text) {
            return MessageBox.Show(Window,text,"Codex Borealis",MessageBoxButton.OKCancel,MessageBoxImage.Question,MessageBoxResult.Cancel)==MessageBoxResult.OK;
        }
        public Wizard(bool isSetup) {
            setup=isSetup;
            using (var xaml=Resource("Window.xaml")) Window=(Window)XamlReader.Load(xaml);
            Window.MaxHeight = SystemParameters.WorkArea.Height-12;
            Window.MaxWidth = SystemParameters.WorkArea.Width-12;
            Window.Closing += (s,e) => { if (busy) e.Cancel=true; };
            Btn("Language").Click += (s,e) => { Chinese=!Chinese; Draw(); };
            Btn("Dismiss").Click += (s,e) => Window.Close();
            Btn("Browse").Click += (s,e) => Choose();
            Btn("Primary").Click += async (s,e) => await Work(Primary);
            Btn("Remove").Click += async (s,e) => await Work(Uninstall);
            Btn("Updates").Click += async (s,e) => await Work(Updates);
            Draw();
        }

        void Light(string which, bool ok, string caption) {
            C<System.Windows.Shapes.Ellipse>(which+"Light").Fill=host==null ? Brushes.Tan : new SolidColorBrush(ok ? Color.FromRgb(41,148,113) : Color.FromRgb(203,114,45));
            Label(which+"Status").Text=host==null ? T("正在检测…","Checking…") : caption;
        }
        void Draw() {
            Label("Eyebrow").Text = setup ? T("Windows 安装助手","WINDOWS SETUP") : T("版本更新","SOFTWARE UPDATES");
            Label("Version").Text="v"+Build.Version+"    /    Windows 10 · 11";
            Btn("Language").Content=Chinese?"EN":"中文";
            Btn("Browse").Content=T("更改","Change");
            Btn("Browse").IsEnabled=installed==null;
            Btn("Dismiss").Content=T("关闭","Close");
            Btn("Remove").Content=T("卸载","Uninstall");
            Btn("Updates").Content=offer==null ? T("检查更新","Check for updates") : T("发布说明","Release notes");
            Btn("Updates").Visibility=(setup || offer!=null) ? Visibility.Visible : Visibility.Collapsed;
            Label("LocationLabel").Text=T("安装位置","Install location");
            Label("PathLabel").Text=location!=null ? location.Root : LocalInstall.DefaultRoot;
            Label("PathLabel").ToolTip=Label("PathLabel").Text;
            Box("Menu").Content=T("开始菜单","Start menu");
            Box("Desktop").Content=T("桌面快捷方式","Desktop shortcut");
            Box("Login").Content=T("登录时启动 Codex 和 Borealis","Start Codex and Borealis at sign-in");
            Box("Login").ToolTip=T("登录 Windows 时自动打开 Codex 并启用 Borealis。取消勾选可改为手动启动。","Open Codex with Borealis when you sign in to Windows. Uncheck for manual launch.");
            bool ok=host!=null && host.Exe!=null;
            bool found=host!=null && host.Desktop!=null;
            Light("Desktop",found,found ? T("已安装","Detected") : T("未检测到，请先安装","Not detected"));
            Light("Runtime",ok, ok ? (host.Source=="Codex"?T("复用 Codex 内置版本","Included with Codex"):host.Source)+"  ·  "+ host.Version : T("需要版本 22 或更高","Requires 22 or newer"));
            bool choose=setup && !complete && !removed && offer==null;
            Visible("EnvironmentPanel",choose);
            Visible("Options",choose);
            Visible("Remove",choose && installed!=null);
            Visible("Primary",!removed && !optionsOnly);
            Btn("Primary").IsEnabled=!setup || offer!=null || complete || ready;
            if (offer!=null) {
                Label("StateTitle").Text=T("新版本可用  ·  ","Update available  ·  ")+"v"+offer.Version;
                Btn("Primary").Content=saved!=null ? T("打开安装器","Open installer") : offer.File==null ? T("查看发布页","View release") : T("下载并校验","Download & verify");
                Note(saved!=null ? T("SHA-256 校验通过。打开安装器后，请确认更新位置。","SHA-256 verified. Confirm the location in the new installer.") :
                    offer.File==null ? T("未找到附有 SHA-256 的安装器。请在 GitHub 查看发布说明。","No installer with a SHA-256 digest. See the GitHub release.") :
                    T("确认后从 GitHub 下载安装器并校验 SHA-256。不会自动运行。","Download from GitHub and verify SHA-256. Nothing runs automatically."));
            } else if (!setup) {
                Label("StateTitle").Text=T("更新 Codex Borealis","Update Codex Borealis");
                Note(T("只在点击检查时访问 GitHub。测试版同时检查正式版和新版测试包。","Only contacts GitHub on request. Preview builds also check for newer previews."));
                Btn("Primary").Content=T("检查更新","Check for updates");
            } else if (optionsOnly) {
                Label("StateTitle").Text=T("设置已保存","Options saved");
                Note(T("已更新快捷方式和登录启动选项。正在运行的 Borealis 不受影响。","Shortcut and sign-in options updated. Any running Borealis session was left open."));
            } else if (removed || complete) {
                Label("StateTitle").Text=removed ? T("已卸载 Borealis","Borealis removed") : T("安装完成","Borealis is ready");
                Note(removed ? T("已保留主题偏好。Codex 及其他插件未更改。","Your preferences were kept. Codex and other plugins were left alone.") :
                    T("如 Codex 已普通启动，请先从托盘完全退出。已有 Prism 连接时，可直接启动。","If you opened Codex normally, quit it from the tray first. An active Prism connection can be reused."));
                Btn("Primary").Content=T("启动 Borealis","Launch Borealis");
            } else {
                Label("StateTitle").Text=installed!=null ? T("管理已安装版本  ·  ","Manage installation  ·  ")+"v"+installed :
                    T("准备安装","Set up Borealis");
                bool older=installed!=null && Releases.Compare(Build.Version,installed)<0;
                Btn("Primary").Content=!ready || !ok || !found ? T("重新检测","Check again") :
                    installed==null ? T("安装 Borealis","Install Borealis") : older ? T("需要新版安装器","Newer setup needed") :
                    installed==Build.Version ? T("应用设置","Apply options") : T("更新 Borealis","Update Borealis");
                Btn("Primary").IsEnabled=!older;
                Note(host==null ? T("正在检测本机环境…","Checking your system…") : !ok ? Missing :
                    !found ? T("请先安装 Codex 桌面端，再重新检测。","Install Codex Desktop and check again.") :
                    older ? T("当前版本较新，已阻止降级。","A newer version is installed. Downgrade blocked.") :
                    installed==Build.Version ? T("仅更改快捷方式和登录启动选项，不会中断当前会话。","Change shortcuts and sign-in options without interrupting your session.") :
                    installed!=null ? T("更新时会停止此副本的插件。偏好设置会保留。","Updating stops this copy of the plugin and keeps your settings.") :
                    T("仅为当前用户安装。无需管理员权限，不修改 Codex 程序文件。","Installs for this user only. No admin rights or changes to Codex files."));
            }
        }
        void Choose() {
            using (var dialog = new Forms.FolderBrowserDialog()) {
                dialog.Description=T("选择父目录，安装器会新建 Codex Borealis 子目录。","Choose a parent folder. Setup will create a Codex Borealis subfolder.");
                if (dialog.ShowDialog()!=Forms.DialogResult.OK) return;
                try {
                    var root=Path.Combine(dialog.SelectedPath,LocalInstall.Leaf);
                    var next=new LocalInstall(root,LocalInstall.Pointer);
                    if (next.Check()!=null) throw new IOException(T("此位置已有安装。","Installation already present."));
                    location=next; Draw();
                } catch (Exception e) { Note(e.Message); }
            }
        }
        async Task Work(Func<Task> action) {
            if (busy) return;
            busy=true;
            C<FrameworkElement>("Surface").IsEnabled=false;
            C<ProgressBar>("Busy").Visibility=Visibility.Visible;
            C<ProgressBar>("Busy").IsIndeterminate=true;
            try { await action(); }
            catch (Exception e) {
                string error=e.Message;
                if (error.Length>225) error=error.Substring(0,222)+"…";
                Note(T("操作未完成。","Could not complete. ")+error);
            } finally {
                C<FrameworkElement>("Surface").IsEnabled=true;
                C<ProgressBar>("Busy").IsIndeterminate=false;
                C<ProgressBar>("Busy").Visibility=Visibility.Hidden;
                busy=false; if (closeWhenIdle) Window.Close();
            }
        }
        internal async Task Initialize() {
            if (!setup) return;
            ready=false;
            var root=LocalInstall.Find(LocalInstall.Pointer) ?? LocalInstall.DefaultRoot;
            location=new LocalInstall(root,LocalInstall.Pointer);
            links=Shortcuts.Current();
            installed=null;
            host=await Task.Run(()=>NodeHost.Discover());
            try {
                location.Recover();
                installed=location.Check();
            } catch { Draw(); throw; }
            RestoreOptions();
            ready=true; Draw();
        }
        void RestoreOptions() {
            // The XAML defaults apply only to a new install. Preserve opt-outs on upgrades.
            if (installed==null) return;
            Box("Menu").IsChecked=links.Owned(0,location.Target);
            Box("Desktop").IsChecked=links.Owned(1,location.Target);
            Box("Login").IsChecked=links.Owned(2,location.Target);
        }
        public void Show() {
            if (setup) Window.ContentRendered+=async (s,e)=>{ if (host==null) await Work(Initialize); };
            Window.ShowDialog();
        }
        void Stop(string dir) { host.StopForMaintenance(dir); }
        void ShowWarnings(int n) {
            if (n!=0) Note(T("有 "+n+" 个快捷方式未处理。请检查权限或同名文件。","Skipped "+n+" shortcut(s). Check permissions and existing names."));
        }
        async Task Primary() {
            if (offer!=null) { await Fetch(); return; }
            if (!setup) { await Updates(); return; }
            if (!ready || host.Exe==null || host.Desktop==null) { await Initialize(); return; }
            if (complete) {
                Note(T("正在连接 Codex…","Connecting to Codex…"));
                await Task.Run(()=>host.Cli(location.App,"launch"));
                closeWhenIdle=true;
                return;
            }
            bool sameVersion=installed==Build.Version;
            if (sameVersion) {
                // Verify the receipt again before changing shortcuts, without stopping the live host.
                Note(T("正在校验安装并保存设置…","Checking installation and saving options…"));
                if (await Task.Run(()=>location.Check())!=Build.Version)
                    throw new IOException(T("安装版本已改变，请重新打开安装器。","Installation changed. Reopen setup."));
            } else {
                Note(T("正在校验文件并安装…","Checking files and installing…"));
                using (var stream=Resource("payload.zip")) {
                    await Task.Run(()=>location.Deploy(stream,Build.Version,Stop,()=>{
                        if (host.Cli(location.App,"verify")!=Build.Version) throw new InvalidDataException("Startup check failed.");
                    }));
                }
            }
            int missed=links.Apply(location.Target,Box("Menu").IsChecked==true,Box("Desktop").IsChecked==true,Box("Login").IsChecked==true).Count;
            optionsOnly=sameVersion; complete=true; installed=Build.Version; Draw(); ShowWarnings(missed);
        }
        async Task Uninstall() {
            if (!Confirm(T("卸载此副本和它创建的快捷方式？会保留你的偏好设置。","Remove this copy and its own shortcuts? Your preferences will be kept.")+"\n\n"+location.Root)) return;
            Note(T("正在卸载…","Uninstalling…"));
            await Task.Run(()=>location.Uninstall(Stop));
            int missed=links.Apply(location.Target,false,false,false).Count;
            removed=true; installed=null; Draw(); ShowWarnings(missed);
        }
        static void Open(string destination) {
            Process.Start(new ProcessStartInfo(destination) { UseShellExecute=true });
        }
        async Task Updates() {
            if (offer!=null) { Open(offer.Url); return; }
            Note(T("正在检查 GitHub 发布版本…","Checking GitHub releases…"));
            try {
                var current=installed!=null && Releases.Compare(installed,Build.Version)>0 ? installed : Build.Version;
                offer=await Releases.Check(current);
                if (offer==null) {
                    Note(T("未发现高于 v"+current+" 的可用版本。","No newer release found for v"+current+".")); return;
                }
                Draw();
            } catch {
                if (Confirm(T("检查未完成。要在浏览器中打开 GitHub 发布页吗？","Could not check for updates. Open GitHub releases in your browser?"))) Open(Releases.Page);
                Draw();
            }
        }
        async Task Fetch() {
            if (offer.File==null) { Open(offer.Url); return; }
            if (saved!=null) {
                using (var input=new FileStream(saved,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                    Releases.Verify(offer.File,input);
                    Open(saved);
                }
                closeWhenIdle=true;
                return;
            }
            var picker=new Microsoft.Win32.SaveFileDialog { FileName=offer.File.name,Filter="Windows (*.exe)|*.exe", DefaultExt=".exe" };
            if (picker.ShowDialog(Window)!=true) return;
            if (File.Exists(picker.FileName) || !picker.FileName.EndsWith(".exe",StringComparison.OrdinalIgnoreCase)) {
                Note(T("请使用一个未被占用的 .exe 文件名。","Choose an unused .exe file name."));return;
            }
            Note(T("正在下载并校验…","Downloading and verifying…"));
            await Releases.Download(offer.File,picker.FileName);
            saved=picker.FileName; Draw();
        }
#if TEST
        public void Preview(NodeHost runtime, string root) {
            location=new LocalInstall(root,LocalInstall.Pointer);
            host=runtime; ready=true; Draw();
        }
        internal void ExerciseSetup(LocalInstall target, Shortcuts shortcuts, NodeHost runtime, bool expectedLogin, bool? chooseLogin=null) {
            host=runtime; ready=true; location=target; links=shortcuts;
            installed=location.Check();
            RestoreOptions();
            Draw();
            string error=null;
            Window.ShowInTaskbar=false;
            Window.WindowStartupLocation=WindowStartupLocation.Manual;
            Window.Left=-16000; Window.Top=-16000;
            Window.ContentRendered+=async (s,e)=>{
                try {
                    if (!Btn("Primary").IsEnabled || Box("Login").IsChecked!=expectedLogin) throw new Exception("initial options");
                    if (chooseLogin.HasValue) Box("Login").IsChecked=chooseLogin.Value;
                    Btn("Language").RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                    if (Box("Login").IsChecked!=(chooseLogin ?? expectedLogin)) throw new Exception("language reset login choice");
                    Box("Desktop").IsChecked=false;
                    await Work(Primary);
                    if (!complete) error=Label("Info").Text;
                } catch(Exception ex) { error=ex.ToString(); }
                finally { Window.Close(); }
            };
            Window.ShowDialog();
            if (error!=null || !complete) throw new Exception("Wizard: "+error);
        }
#endif
    }

    static class Program {
        [STAThread]
        public static int Main(string[] args) {
            try {
                bool setup;
                using (var zip=Wizard.Resource("payload.zip")) setup=zip!=null;
                string command=args.Length==0 ? (setup?"--setup":"--launch") : args[0];
                if (args.Length>1) return 2;
                if (command=="--setup" && setup || command=="--updates") {
                    bool created;
                    using (var mutex=new Mutex(true,setup ? @"Local\CodexBorealisInstaller" : @"Local\CodexBorealisUpdates", out created)) {
                        if (!created) return 2;
                        new Wizard(setup).Show();
                    }
                    return 0;
                }
                if (setup || (command!="--launch" && command!="--login" && command!="--stop" && command!="--verify" && command!="--diagnose")) return 2;
                var host=NodeHost.Discover();
                if (command=="--diagnose") {
                    string state=null;
                    if (host.Exe!=null) try { state=host.Cli(NodeHost.Here,"diagnose"); } catch { }
                    MessageBox.Show(Wizard.Diagnostic(host,state),"Codex Borealis",MessageBoxButton.OK,MessageBoxImage.Information);
                    return 0;
                }
                if (host.Exe==null) throw new IOException(Wizard.Missing);
                if (command=="--verify") return host.Cli(NodeHost.Here,"verify")==Build.Version ? 0 : 1;
                host.Cli(NodeHost.Here,command=="--stop"?"maintenance-stop":command=="--login"?"login":"launch");
                return 0;
            } catch (Exception e) {
                if (Array.IndexOf(args,"--verify")<0) {
                    string message=Array.IndexOf(args,"--diagnose")>=0 ? Wizard.Diagnostic(new NodeHost(),null) :
                        Array.IndexOf(args,"--login")>=0 ? Wizard.LoginNotice(e.Message) : e.Message;
                    MessageBox.Show(message,"Codex Borealis",MessageBoxButton.OK,MessageBoxImage.Information);
                }
                return 1;
            }
        }
    }
}
