$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$csc=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath .\Cusp.ico -PathType Leaf)){throw 'Missing Cusp.ico'}
& $csc /nologo /target:library /out:Cusp.Desktop.dll /platform:x64 /optimize+ /codepage:65001 /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:webview/Microsoft.Web.WebView2.Core.dll /r:webview/Microsoft.Web.WebView2.WinForms.dll Host.cs
if($LASTEXITCODE){throw 'host compiler'}
python package.py
if($LASTEXITCODE){throw 'bundle'}
& $csc /nologo /target:winexe /out:Cusp.exe /platform:x64 /optimize+ /codepage:65001 /win32icon:Cusp.ico /win32manifest:Cusp.manifest /r:System.IO.Compression.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /resource:bundle.zip,bundle.zip /resource:files.sha256,files.sha256 Launcher.cs
if($LASTEXITCODE){throw 'launcher compiler'}
Get-Item .\Cusp.exe | Select-Object Name,Length
