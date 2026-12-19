# Cusp 2.2.0 · Windows 桌面版

使用成品时双击 `Cusp.exe` 即可。首次启动会把内置组件校验并解压到当前用户的应用数据目录。无需管理员权限。应用内置 Node.js，桌面窗口使用系统安装的 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。缺少运行时时，程序会用默认浏览器打开工作台，此时请保留启动窗口。

## 沿用已有账号和项目

- 数据保留在 `%LOCALAPPDATA%\PrismWeb\data`，桌面浏览器配置保留在同级的 `desktop-profile`。从旧版迁移时，先保存并退出旧窗口，备份整个 `data` 目录，包括 `master.key`，再打开 Cusp。
- 程序只在本机回环地址监听，默认端口 43732，被占用时改用 43734。端口变化时，包含主题在内的浏览器本地偏好可能独立保存。不建议两个版本同时编辑同一项目。
- 同一数据目录下重复双击会唤回已有窗口。临时测试时可设置 `CUSP_DESKTOP_HOME` 为独立的绝对路径，也兼容 `PRISM_DESKTOP_HOME`。
- 本机编译使用已安装的 MiKTeX。使用本机 Codex 前需完成 Codex CLI 登录。其他模型可通过工作台的模型设置配置。

## 从源码构建

以下路径均相对于本文件所在的 `windows` 目录。需要 Windows x64、.NET Framework 4.8 或更高版本及 Python 3。构建输入包括本目录的 `Cusp.ico`、源文件、清单和上一级目录的 `server`、`sample`、`public` 与 `THIRD_PARTY.txt`。若修改过前端，请先在上一级目录运行 `npm ci` 和 `npm run build`。

### 官方依赖

若未附带以下组件，从 [Node.js v22.24.0](https://nodejs.org/dist/v22.24.0/) 获取 `node-v22.24.0-win-x64.zip`。从 [NuGet](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) 获取 Microsoft.Web.WebView2 1.0.2903.40，将下载的 nupkg 按 ZIP 格式解压。复制下表文件，保留原始字节和换行符。

| 原始文件 | 放置位置 |
| --- | --- |
| Node.js 压缩包中的 node.exe 和 LICENSE | `node/node.exe` 和 `node/LICENSE` |
| `lib/net462/Microsoft.Web.WebView2.Core.dll` | `webview/Microsoft.Web.WebView2.Core.dll` |
| `lib/net462/Microsoft.Web.WebView2.WinForms.dll` | `webview/Microsoft.Web.WebView2.WinForms.dll` |
| `runtimes/win-x64/native/WebView2Loader.dll` | `webview/WebView2Loader.dll` |
| WebView2 根目录下的 LICENSE.txt 和 NOTICE.txt | `webview/WebView2-LICENSE.txt` 和 `webview/WebView2-NOTICE.txt` |

### 编译与验证

在此目录的 PowerShell 中执行下列命令。

```powershell
.\make.ps1
Get-FileHash -Algorithm SHA256 -LiteralPath .\Cusp.exe
```

构建脚本会检查固定版本依赖及许可文本的 SHA-256，编译桌面宿主，将 Web 应用、依赖和第三方声明合并进一个 Windows x64 可执行文件。升级依赖时应从官方来源重新核验签名和哈希，更新 `package.py` 中的清单并复测。构建过程不包含应用代码签名。请勿把测试目录、用户数据库、私钥或调试配置打进发行包。

若本机已安装 Python Playwright、WebView2、MiKTeX 并登录 Codex CLI，可额外执行 `python -u testexe.py`。测试在单独的 `qa-*` 目录运行，使用临时账号，检查登录、独立窗口、引用体检、PDF、保存和重启。测试前设置环境变量 `CUSP_TEST_RESEARCH=1` 还会用公开 arXiv 编号实测检索、Codex 生成和 BibTeX 导入，消耗模型额度。支持读取 Windows 标题栏颜色的系统会额外检查颜色联动。测试截图与数据保存在该测试目录下。

## 窗口主题与许可

页面的 `<html>` 使用 `data-mode="light"` 或 `data-mode="dark"` 设置明暗，使用 `data-chrome="#RRGGBB"` 指定标题栏颜色。宿主仅接收当前本机站点发来的规定格式配色消息，未向网页开放本机对象。Windows 不支持单独指定标题栏颜色时，由系统决定显示效果。

发行包内保留 Node.js 的 `Node-LICENSE.txt`、WebView2 的 `WebView2-LICENSE.txt` 和 `WebView2-NOTICE.txt`，以及 Web 依赖声明 `THIRD_PARTY.txt`。首次运行后可在 `%LOCALAPPDATA%\PrismWeb\runtime\2.2.0-*` 查看。分发时请一并保留相应声明。
