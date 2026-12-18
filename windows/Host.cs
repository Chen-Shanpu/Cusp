using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Cusp {
 public sealed class Host {
    string Port, Origin;
    readonly Form window;
    readonly string root,home;
    Process app;
    WebView2 view;
    bool closing,checking,loaded;
    int saving;
    Host(Form f,string folder,string data){window=f; root=folder; home=data;}
    public static Task Run(Form f,string folder,string data,Label message){
        return new Host(f,folder,data).Open(message);
    }

    static string ChoosePort(){
        foreach(int number in new[]{43732,43734}){
            var probe=new TcpListener(IPAddress.Loopback,number);
            try{
                probe.ExclusiveAddressUse=true;
                probe.Start();
                return number.ToString(System.Globalization.CultureInfo.InvariantCulture);
            }catch(SocketException){}finally{probe.Stop();}
        }
        throw new InvalidOperationException("本机端口 43732 和 43734 均不可用，请稍后再试。");
    }
    async Task StartService(){
        Port=ChoosePort();
        Origin="http://127.0.0.1:"+Port;
        var si=new ProcessStartInfo(Path.Combine(root,"node.exe"),"desktop.mjs");
        si.WorkingDirectory=root;
        si.UseShellExecute=false;
        si.CreateNoWindow=true;
        si.RedirectStandardInput=si.RedirectStandardOutput=si.RedirectStandardError=true;
        si.StandardErrorEncoding=si.StandardOutputEncoding=Encoding.UTF8;
        var env=si.EnvironmentVariables;
        foreach(string k in new[]{"NODE_OPTIONS","NODE_PATH","NODE_REPL_EXTERNAL_MODULE","PRISM_MASTER_KEY","PRISM_MASTER_KEY_FILE","PRISM_ORIGIN","PRISM_SETUP_TOKEN","PRISM_SETUP_TOKEN_FILE","PRISM_TEX_JOB"})env.Remove(k);
        env["NODE_ENV"]="development";
        env["PRISM_MODE"]="local";
        env["PRISM_PORT"]=Port;
        env["PRISM_DATA"]=Path.Combine(home,"data");
        env["PATH"]=env["PATH"]+";"+Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Programs\MiKTeX\miktex\bin\x64")+";"+Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"MiKTeX\miktex\bin\x64");
        var ready=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var proc=app=new Process{StartInfo=si,EnableRaisingEvents=true};
        string failure="请确认本机端口 "+Port+" 可用，并检查个人数据目录的访问权限。";
        proc.ErrorDataReceived+=(s,e)=>{
            if(e.Data==null)return;
            if(e.Data.Contains("Installation mode or key changed"))failure="本机主密钥与数据不匹配。请先恢复原始数据目录和 master.key。";
            if(e.Data.Contains("PRISM_CUSTOM_"))failure="兼容模型配置无效，请检查 PRISM_CUSTOM_BASE_URL 与 PRISM_CUSTOM_MODEL。";
        };
        proc.OutputDataReceived+=(s,e)=>{
            // Only navigate after our own child process confirms its listen callback.
            if(e.Data=="Cusp Web  "+Origin || e.Data=="Prism Web  "+Origin || e.Data=="Cusp  "+Origin)
                ready.TrySetResult(true);
        };
        proc.Exited+=(s,e)=>{
            if(ready.TrySetResult(false))return;
            try { window.BeginInvoke((Action)delegate{
                if(closing||window.IsDisposed)return;
                MessageBox.Show(window,"本机服务已停止。请先复制尚未保存的文字或导出项目，再重新启动 Cusp。","Cusp",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            }); }catch(InvalidOperationException){}
        };
        proc.Start();
        proc.BeginOutputReadLine();proc.BeginErrorReadLine();
        if(await Task.WhenAny(ready.Task,Task.Delay(30000))!=ready.Task || !await ready.Task)
            throw new InvalidOperationException(failure);
    }
    void Stop(){
        closing=true;
        var proc=app;app=null;
        if(proc==null)return;
        try{
            proc.StandardInput.Close();
            if(!proc.WaitForExit(3500))proc.Kill();
        }catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}finally{proc.Dispose();}
    }
    async Task Open(Label message){
        window.FormClosed+=delegate{Stop();};
        await StartService();
        if(window.IsDisposed)return;
        message.Text="正在打开写作工作台…";
        try{
            CoreWebView2Environment.SetLoaderDllFolderPath(root);
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(home,"desktop-profile"));
            if(window.IsDisposed)return;
            view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=window.BackColor,AllowExternalDrop=false};
            window.Controls.Add(view);
            await view.EnsureCoreWebView2Async(env);
            if(window.IsDisposed)return;
        }catch(WebView2RuntimeNotFoundException){
            if(window.IsDisposed)return;
            message.Text="这台电脑缺少 Microsoft Edge WebView2 运行时。\n已在默认浏览器打开 Cusp，请在写作时保留此窗口。";
            window.WindowState=FormWindowState.Normal;
            window.Size=new Size(720,500);
            Process.Start(new ProcessStartInfo(Origin+"/"){UseShellExecute=true});
            window.FormClosing+=delegate(object s,FormClosingEventArgs e){
               if(e.CloseReason==CloseReason.UserClosing)e.Cancel=MessageBox.Show(window,"关闭窗口将停止本机服务。已保存浏览器中的文稿吗？","Cusp",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes;
            };
            return;
        }
        var core=view.CoreWebView2;
        core.Settings.AreBrowserAcceleratorKeysEnabled=false;
        core.Settings.AreDevToolsEnabled=false;
        core.Settings.AreHostObjectsAllowed=false;
        core.Settings.IsWebMessageEnabled=true;
        core.WebMessageReceived+=ChromeChanged;
        core.Settings.IsStatusBarEnabled=false;
        core.Settings.IsSwipeNavigationEnabled=false;
        core.Settings.IsPasswordAutosaveEnabled=false;
        core.Settings.IsGeneralAutofillEnabled=false;
        core.NavigationStarting+=(s,e)=>{
            if(!e.Uri.StartsWith(Origin+"/",StringComparison.Ordinal))e.Cancel=true;
        };
        core.NewWindowRequested+=(s,e)=>{
            e.Handled=true;
            Uri uri;
            if(e.IsUserInitiated && Uri.TryCreate(e.Uri,UriKind.Absolute,out uri) &&
               (uri.Scheme=="https" || uri.Scheme=="http")){
                try{Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});} catch{}
            }
        };
        core.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;};
        core.DownloadStarting+=Download;
        core.DocumentTitleChanged+=delegate{
            if(!window.IsDisposed)window.Text=String.IsNullOrWhiteSpace(core.DocumentTitle)?"Cusp":core.DocumentTitle;
        };
        core.NavigationCompleted+=async (s,e)=>{
            if(window.IsDisposed)return;
            if(e.IsSuccess){
                loaded=true;
                view.BringToFront();
                view.Focus();
                if(core.Source.StartsWith(Origin+"/",StringComparison.Ordinal)){
                    try{await core.ExecuteScriptAsync(WATCH_CHROME);}catch(InvalidOperationException){}catch(COMException){}
                }
            }else if(!loaded){
                message.Text="工作台未能打开，请重启 Cusp。";
            }
        };
        window.FormClosing+=OnClosing;
        core.Navigate(Origin+"/");
    }
    // Event-only channel: the page cannot call host methods or obtain any native handle.
    const string WATCH_CHROME=@"(()=>{
        const root=document.documentElement;
        const send=()=>window.chrome.webview.postMessage('cusp:chrome:'+root.dataset.mode+':'+(root.dataset.chrome||''));
        const watch=new MutationObserver(send);
        watch.observe(root,{attributes:true,attributeFilter:['data-mode','data-chrome']});
        const title=document.querySelector('title');
        if(title)watch.observe(title,{subtree:true,childList:true,characterData:true});
        send();
    })()";
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int key,ref int value,int bytes);
    void ChromeChanged(object sender,CoreWebView2WebMessageReceivedEventArgs e){
        if(closing||window.IsDisposed||!e.Source.StartsWith(Origin+"/",StringComparison.Ordinal))return;
        string data;
        try{data=e.TryGetWebMessageAsString();}catch(ArgumentException){return;}catch(COMException){return;}
        if(String.IsNullOrEmpty(data)||data.Length>26)return;
        var match=Regex.Match(data,@"\Acusp:chrome:(dark|light):(#[0-9A-Fa-f]{6})?\z");
        if(!match.Success)return;
        int dark=match.Groups[1].Value=="dark"?1:0;
        int caption=-1,text=-1;
        if(match.Groups[2].Success && !SystemInformation.HighContrast){
            var color=ColorTranslator.FromHtml(match.Groups[2].Value);
            caption=ColorTranslator.ToWin32(color);
            text=ColorTranslator.ToWin32(color.R*299+color.G*587+color.B*114>143000 ?
                Color.FromArgb(25,30,38) : Color.FromArgb(244,246,249));
        }
        try{
            // Older Windows editions ignore unsupported caption attributes.
            DwmSetWindowAttribute(window.Handle,20,ref dark,4);
            DwmSetWindowAttribute(window.Handle,35,ref caption,4);
            DwmSetWindowAttribute(window.Handle,36,ref text,4);
        }catch(DllNotFoundException){}catch(EntryPointNotFoundException){}
    }
    void Download(object sender,CoreWebView2DownloadStartingEventArgs e){
        var hold=e.GetDeferral();
        saving++;
        window.BeginInvoke((Action)delegate{
            bool accepted=false;
            try{
                using(var dlg=new SaveFileDialog()){
                    dlg.FileName=Path.GetFileName(e.ResultFilePath);
                    dlg.Title="导出文件";
                    dlg.OverwritePrompt=true;
                    dlg.RestoreDirectory=true;
                    dlg.Filter="所有文件 (*.*)|*.*";
                    if(dlg.ShowDialog(window)==DialogResult.OK){
                        e.ResultFilePath=dlg.FileName;
                        var op=e.DownloadOperation;
                        op.StateChanged+=delegate{
                            if(op.State==CoreWebView2DownloadState.InProgress)return;
                            saving=Math.Max(0,saving-1);
                            if(op.State==CoreWebView2DownloadState.Interrupted && !window.IsDisposed)
                                window.BeginInvoke((Action)delegate{MessageBox.Show(window,"文件导出未完成，请重试。","Cusp");});
                        };
                        accepted=true;
                    }
                }
            }catch{accepted=false;}
            finally{
                if(!accepted){saving--;e.Cancel=true;}
                e.Handled=true;hold.Complete();
            }
        });
    }
    async void OnClosing(object sender,FormClosingEventArgs e){
        if(closing||!loaded||e.CloseReason==CloseReason.WindowsShutDown)return;
        e.Cancel=true;
        if(checking)return;
        checking=true;
        try{
            if(saving>0){
                MessageBox.Show(window,"请等文件导出完成再关闭窗口。","Cusp");return;
            }
            bool safe=false;
            try{
                for(int i=0;i<22;i++){
                    var task=view.CoreWebView2.ExecuteScriptAsync("(()=>{const e=new Event('beforeunload',{cancelable:true}); return window.dispatchEvent(e) && !document.querySelector('.saved.red')})()");
                    if(await Task.WhenAny(task,Task.Delay(1200))!=task)break;
                    if(await task=="true"){safe=true;break;}
                    await Task.Delay(125);
                }
            }catch{}
            if(!safe&&MessageBox.Show(window,"仍有修改未确认保存。直接关闭可能丢失修改。确定退出吗？","Cusp",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
            closing=true;
            window.BeginInvoke((Action)window.Close);
        }finally{checking=false;}
    }
 }
}
