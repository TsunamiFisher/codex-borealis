// SPDX-License-Identifier: GPL-3.0-only
#if TEST
using System;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Controls;
using System.Linq;
using System.Text;

namespace Borealis {
    internal static partial class Tests {
        static int passed;
        static void Assert(bool condition, string name) {
            if (!condition) throw new Exception("FAIL " + name);
            Console.WriteLine("OK " + name); passed++;
        }
        static void Fails(Action test, string name) {
            try { test(); } catch (Exception) { Assert(true,name); return; }
            throw new Exception("Expected failure: "+name);
        }
        static RenderTargetBitmap Render(FrameworkElement elem, double width, double height, double scale) {
            elem.Measure(new Size(width,height));
            elem.Arrange(new Rect(0,0,width,height));
            elem.UpdateLayout();
            var bmp=new RenderTargetBitmap((int)Math.Ceiling(width*scale),(int)Math.Ceiling(height*scale),96*scale,96*scale,PixelFormats.Pbgra32);
            bmp.Render(elem); return bmp;
        }
        static void Preview(string file,bool chinese, bool installer) {
            Wizard.Chinese=chinese;
            var w=new Wizard(installer);
            w.Preview(new NodeHost{Desktop="fake", Source="Codex",Exe="fake",Version="24.22.3"},@"D:\Apps\Codex Borealis");
            var root=(FrameworkElement)w.Window.FindName("Surface");
            root.Measure(new Size(620,Double.PositiveInfinity));
            var img=Render(root,620,Math.Ceiling(root.DesiredSize.Height),1.5);
            var png=new PngBitmapEncoder();
            png.Frames.Add(BitmapFrame.Create(img));
            using (var stream=File.Create(file)) png.Save(stream);
            w.Window.Close();
        }
        static void Icon(string path) {
            var w=new Wizard(true);
            var orb=(FrameworkElement)w.Window.FindName("OrbArt");
            var brush = new VisualBrush(orb);
            var graphic = new System.Windows.Shapes.Rectangle { Fill=brush, Width=100,Height=100 };
            Render(orb,100,100,1);
            var sizes=new[]{16,24,32,48,64,128,256};
            var files=sizes.Select(n=>{
                var png=new PngBitmapEncoder();
                png.Frames.Add(BitmapFrame.Create(Render(graphic,100,100,n/100.0)));
                using (var stream=new MemoryStream()) { png.Save(stream); return stream.ToArray(); }
            }).ToArray();
            using (var writer=new BinaryWriter(File.Create(path))) {
                writer.Write((short)0); writer.Write((short)1); writer.Write((short)sizes.Length);
                int pos=6+16*sizes.Length;
                for(int i=0;i<sizes.Length;i++){
                    writer.Write((byte)sizes[i]);writer.Write((byte)sizes[i]);writer.Write((short)0);
                    writer.Write((short)1);writer.Write((short)32);writer.Write(files[i].Length);writer.Write(pos);
                    pos+=files[i].Length;
                }
                foreach (var bytes in files) writer.Write(bytes);
            }
            w.Window.Close();
        }
        [STAThread]
        static int Main(string[] args) {
            Console.OutputEncoding=new UTF8Encoding(false);
            try {
                if (args[0]=="art") {
                    Icon(Path.Combine(args[1],"Borealis.ico"));
                    Preview(Path.Combine(args[1],"setup-zh.png"),true,true);
                    Preview(Path.Combine(args[1],"setup-en.png"),false,true);
                    Preview(Path.Combine(args[1],"update-zh.png"),true,false);
                    return 0;
                }
                if (args[0]=="probe") {
                    Environment.SetEnvironmentVariable("CODEX_BOREALIS_NODE",null);
                    Environment.SetEnvironmentVariable("CODEX_DESKTOP_BIN",null);
                    Environment.SetEnvironmentVariable("PATH",Environment.SystemDirectory);
                    var runtime=NodeHost.Discover();
                    Console.WriteLine("Runtime: "+runtime.Source+" "+runtime.Version);
                    Assert(runtime.Source=="Codex" && runtime.Exe!=null,"official runtime without PATH, override or Prism");
                    Assert(runtime.Desktop!=null,"desktop detected independently");
                    Assert(runtime.Cli(args[1],"verify")==Build.Version,"compiled UI using discovered runtime");
                    return 0;
                }
                if (args[0]=="check") {
                    var offer=Releases.Check(Build.Version).GetAwaiter().GetResult();
                    Console.WriteLine(offer==null?"No newer version":offer.Version);
                    return 0;
                }
                RunAll(args);
                Console.WriteLine("Passed "+passed);
                return 0;
            } catch (Exception e) { Console.Error.WriteLine(e); return 1; }
        }
        static partial void RunAll(string[] args);
    }
}
#endif
