using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Drawing;

[assembly: AssemblyTitle("Cusp")]
[assembly: AssemblyDescription("Cusp · LaTeX 写作工作台")]
[assembly: AssemblyProduct("Cusp Desktop")]
[assembly: AssemblyVersion("2.2.0.0")]
[assembly: AssemblyFileVersion("2.2.0.0")]
[assembly: AssemblyInformationalVersion("2.2.0")]
internal static class Program {
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool SetDllDirectory(string folder);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window,int show);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int k, ref int v, int cb);
    static string Hex(byte[] bytes){return BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();}
    static string HashFile(string file){
        using(var f=File.OpenRead(file))
        using(var sha=SHA256.Create())return Hex(sha.ComputeHash(f));
    }
    static readonly Assembly self=Assembly.GetExecutingAssembly();
    static string Unpack(string home) {
        string list;
        using(var txt=new StreamReader(self.GetManifestResourceStream("files.sha256")))list=txt.ReadToEnd();
        string version;
        using(var sha=SHA256.Create())version=Hex(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(list))).Substring(0,20);
        string folder=Path.GetFullPath(Path.Combine(home,"runtime","2.2.0-"+version));
        Directory.CreateDirectory(folder);
        using(var res=self.GetManifestResourceStream("bundle.zip"))
        using(var z=new ZipArchive(res,ZipArchiveMode.Read)){
            foreach(string line in list.Split(new[]{'\n'},StringSplitOptions.RemoveEmptyEntries)){
                string path=line.Substring(66).TrimEnd('\r'), hash=line.Substring(0,64);
                string dest=Path.GetFullPath(Path.Combine(folder,path));
                if(!dest.StartsWith(folder+"\\",StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                if(File.Exists(dest) && HashFile(dest)==hash) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(dest));
                string temp=dest+"."+Guid.NewGuid().ToString("N")+".tmp";
                try {
                    using(var input=z.GetEntry(path).Open())
                    using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) input.CopyTo(output);
                    if(HashFile(temp)!=hash)throw new InvalidDataException("组件校验失败，请重新获取 Cusp.exe。");
                    if(File.Exists(dest))File.Replace(temp,dest,null);
                    else File.Move(temp,dest);
                }finally{ if(File.Exists(temp)) File.Delete(temp); }
            }
        }
        return folder;
    }
    static void Activate(string key) {
        foreach(Process p in Process.GetProcessesByName(Process.GetCurrentProcess().ProcessName)){
            try{
                using(p){
                    if(p.Id==Process.GetCurrentProcess().Id || p.SessionId!=Process.GetCurrentProcess().SessionId)continue;
                    if(!String.Equals(Application.ExecutablePath,p.MainModule.FileName,StringComparison.OrdinalIgnoreCase))continue;
                    var h=p.MainWindowHandle;
                    if(h==IntPtr.Zero)continue;
                    if(IsIconic(h))ShowWindowAsync(h,9);
                    SetForegroundWindow(h);
                    break;
                }
            }catch{}
        }
        try{using(var pulse=EventWaitHandle.OpenExisting(key))pulse.Set();}catch{}
    }
    [STAThread] static void Main(){
        SetDllDirectory("");
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string key=@"Local\Cusp.C806CD35.Desktop.v2";
        string home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PrismWeb");
        string custom=Environment.GetEnvironmentVariable("CUSP_DESKTOP_HOME") ?? Environment.GetEnvironmentVariable("PRISM_DESKTOP_HOME");
        if(!String.IsNullOrWhiteSpace(custom) && Path.IsPathRooted(custom))home=Path.GetFullPath(custom);
        using(var sha=SHA256.Create()) key+="."+Hex(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(home.ToUpperInvariant()))).Substring(0,16);
        bool first;
        using(var gate=new Mutex(true,key,out first)){
            if(!first){Activate(key+".show");return;}
            using(var pulse=new EventWaitHandle(false,EventResetMode.AutoReset,key+".show"))
            using(var win=new Form()){
                win.AutoScaleMode=AutoScaleMode.None;
                win.Text="Cusp";
                win.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                win.BackColor=Color.FromArgb(17,20,26);
                win.ForeColor=Color.FromArgb(227,233,245);
                win.MinimumSize=new Size(650,480);
                win.WindowState=FormWindowState.Maximized;
                win.StartPosition=FormStartPosition.CenterScreen;
                win.Size=new Size(1260,820);
                var startup=new TableLayoutPanel {ColumnCount=1,RowCount=3,Dock=DockStyle.Fill};
                startup.RowStyles.Add(new RowStyle(SizeType.Percent,50f));
                startup.RowStyles.Add(new RowStyle(SizeType.Absolute,108f));
                startup.RowStyles.Add(new RowStyle(SizeType.Percent,50f));
                startup.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f));
                startup.Controls.Add(new PictureBox {Image=new Icon(win.Icon,96,96).ToBitmap(), Dock=DockStyle.Fill, SizeMode=PictureBoxSizeMode.CenterImage},0,1);
                var msg=new Label {Text="正在启动 Cusp…",Font=new Font("Microsoft YaHei UI",11f),Dock=DockStyle.Fill,TextAlign=ContentAlignment.TopCenter,Padding=new Padding(0,10,0,0)};
                startup.Controls.Add(msg,0,2);
                win.Controls.Add(startup);
                using(var timer=new System.Windows.Forms.Timer{Interval=250}){
                    timer.Tick+=delegate{
                        if(!pulse.WaitOne(0))return;
                        if(win.WindowState==FormWindowState.Minimized)win.WindowState=FormWindowState.Normal;
                        win.Activate();
                    };
                    timer.Start();
                    win.Shown+=async delegate{
                        int yes=1;
                        try{DwmSetWindowAttribute(win.Handle,20,ref yes,4);}catch{}
                        try{
                            string folder=await Task.Run(()=>Unpack(home));
                            if(win.IsDisposed)return;
                            var host=Assembly.LoadFrom(Path.Combine(folder,"Cusp.Desktop.dll")).GetType("Cusp.Host",true);
                            await (Task)host.GetMethod("Run").Invoke(null,new object[]{win,folder,home,msg});
                        }catch(Exception ex){
                            if(win.IsDisposed)return;
                            MessageBox.Show(win,"Cusp 未能启动。\n\n"+ex.GetBaseException().Message,"Cusp",MessageBoxButtons.OK,MessageBoxIcon.Warning);
                            win.Close();
                        }
                    };
                    Application.Run(win);
                }
            }
        }
    }
}
