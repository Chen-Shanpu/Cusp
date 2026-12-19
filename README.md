# Cusp

**一款支持本地写作与团队自托管的 LaTeX 编辑器。** 左边写源码，右边看 PDF。选中一段文字，按 `Ctrl+K` 请模型修改，逐条对照原文后再决定是否采纳。

[下载 Windows x64 版](https://github.com/Chen-Shanpu/Cusp/releases/latest/download/Cusp.exe) · [发行说明与校验文件](https://github.com/Chen-Shanpu/Cusp/releases/latest) · [使用手册](GUIDE.md) · [部署指南](DEPLOY.md) · [MIT 许可证](LICENSE)

![Cusp 夜航主题下的 LaTeX 源码、写作助手与 PDF 预览](docs/editor.png)

## 开始使用

| 使用场景 | 运行方式 |
| --- | --- |
| Windows 桌面 | 从 [Releases](https://github.com/Chen-Shanpu/Cusp/releases/latest) 下载 `Cusp.exe`，核对 SHA-256 后双击，首次打开时创建本机账号。程序内置 Node.js，尚未进行代码签名。 |
| 本地浏览器 | 使用 Node.js 22.20 或更新版本，在仓库根目录执行 `npm start`，打开 [127.0.0.1:43731](http://127.0.0.1:43731/)。前端已预构建。 |
| 自托管 Web | 按[部署指南](DEPLOY.md)在 Linux 上使用 Docker Compose 和独立域名部署。管理员通过一次性链接邀请成员，各账号单独保存项目。 |

桌面版和本地浏览器版使用电脑上的 TeX 环境。Windows 推荐安装 [MiKTeX](https://miktex.org/download)，中文论文优先选择 XeLaTeX。仅在本机编译可信项目，请勿把个人版端口公开到互联网。已有旧版数据时，先阅读[升级和备份说明](GUIDE.md)。

## 2.2 · 让助手查资料和检查稿件

选中研究主题，在编辑器底部打开 **工作流 → 一键调研**。Cusp 会同时检索论文和网页，合并重复结果，再让所选模型给出带来源编号的报告。点编号能追溯到摘要和原文。还可导出 Markdown，或将带 DOI 的论文批量加入 BibTeX 文献库。

![Cusp 的六项助手工作流](docs/workflows.png)

- **联网搜索、文献综述** 支持直接输入检索词。本机选择已登录的 Codex 可启用实时网页搜索。其他配置默认使用维基百科和维基数据，也可接入 Tavily。论文检索覆盖 Crossref、Europe PMC 和 DataCite 的 arXiv 记录。
- **引用体检、模拟审稿、编译修复** 可以定位引用错误、评估论证或使用实际编译诊断提出补丁。没有 AI 密钥也能检查引用和获取公开检索结果。
- 联网任务发送检索词，请先核对选区和标题。报告基于题录、摘要和搜索片段，引用前请核对原文。[操作与隐私说明](GUIDE.md#助手工作流)

工作流设计参考了 [PaperQA](https://github.com/Future-House/paper-qa) 的检索、收集证据与回答流程，以及 [Open Deep Research](https://github.com/langchain-ai/open_deep_research) 的模型与检索工具分离思路。Cusp 以 Node.js 实现这些步骤，桌面版无需另装 Python 或运行研究服务。

## 写作与校对

- **双向定位**　按 `Ctrl+Enter` 编译，按 `Ctrl+Shift+Enter` 在 PDF 中定位当前源码。双击 PDF 正文即可跳回源码。
- **参考文献**　按题名或 DOI 检索 Crossref，管理 BibTeX 条目并插入引用。检索词会发送给 Crossref。
- **版本与导出**　导入项目 ZIP，查看修改历史，恢复旧稿，导出 PDF 或项目源码。采纳模型修改前自动保存一份版本。
- **多模型助手**　在右上角头像 → **模型设置** 选择 OpenAI、DeepSeek、Claude、Gemini 或管理员配置的兼容接口。本机还支持已登录的 Codex CLI。无需配置 AI 即可写作、编译和导出。

向模型提问时，相关文稿、对话、编译日志或图片可能发送给所选服务。使用涉密材料前，请先核对数据处理要求。自托管版适合受邀的小团队，暂不支持多人同时编辑同一篇文稿。

## 四套主题

![同济 · 四平路、松间、夜航、赤陶](docs/themes.png)

在登录页右上角或编辑器左下角切换主题。工作台会记住这次选择，PDF 保留原稿颜色。「同济 · 四平路」以双塔图书馆和樱花大道为灵感，是独立创作的非官方主题。

## 本地开发

```sh
git clone https://github.com/Chen-Shanpu/Cusp.git
cd Cusp
npm ci
npm run build
npm test
npm start
```

前端使用 React、CodeMirror 和 PDF.js，服务端使用 Node.js 和 SQLite。常规测试可在本机运行，隔离编译器的集成测试需要先启动容器，见[部署指南](DEPLOY.md)。

| 目录 | 内容 |
| --- | --- |
| [src](src) · [server](server) | 编辑器、模型适配、身份验证、存储与编译 |
| [windows](windows/README.md) | Windows 窗口与单文件打包说明 |
| [art](art) · [sample](sample) | 主题插画源文件和示例论文 |
| [public](public) · [test](test) | 预构建资源与测试 |

站点维护请参阅[备份和恢复](BACKUP.md)。反馈问题时请使用可公开的最小示例，删除密钥、邀请链接和论文原文。

## 关于 Cusp

把 `cspu` 中的 `u` 移到 `c` 后，就得到了数学里的「尖点」Cusp。图标取自 `cspuuu` 的三个 `u`，侧转后叠成书页和字母 C。

Cusp 的原创代码和插画采用 [MIT 许可证](LICENSE)。随附的第三方代码、字体和编译组件保留各自的许可，详见 [THIRD_PARTY.txt](THIRD_PARTY.txt)、[PDF.js 资源](public)和 [Windows 构建说明](windows/README.md)。
