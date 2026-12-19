# Cusp 2.2.0 · 服务器部署

这套配置适合小团队邀请制使用。每个账号有独立的项目和模型设置。一次只运行一个 Web 实例和一个 TeX 服务。请使用专用域名的根路径，例如 `https://papers.example.org/`。下文把 `papers.example.org` 换成你的域名。

**已有 Cusp 2.1 或 Prism Web 2.0 站点请直接看第 2 节的升级步骤。** Cusp 沿用 `PRISM_*` 配置、默认 Compose 项目名 `prismweb`、镜像标签和数据卷。不要在同一台主机上用相同配置另建一套站点。

## 1　准备主机

建议使用一台有 2 核 CPU、4 GB 内存、至少 10 GB 空闲空间的 Linux 主机，并为稿件、日志和异地备份另留容量。安装 Docker Engine、Docker Compose 插件 v2.24 或更新版本、OpenSSL、unzip、curl 和常用的 POSIX 命令行工具。无需单独安装 Node 或 TeX。

将域名的 A 记录指向主机。仅在主机支持公网 IPv6 时配置 AAAA，并确认入口也监听 IPv6。保留 TCP 80 和 443 给 Caddy，确保防火墙和云安全组允许访问，限制主机管理端口。默认配置直接接收公网流量，未按 CDN 或前置反代配置。Caddy 需要网络连接来申请和续订证书，详见 [Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)。

**不要把 Windows 个人版的端口转发到公网。** 部署版不调用本机 Codex CLI，不挂载用户目录或 Docker 套接字。Compose 中只有网关发布端口，TeX 编译服务没有网络接口，通过 Unix 套接字接收任务。保留资源限制、只读文件系统和容器隔离设置。

## 2　安装或升级

从可信来源取得 `Cusp-2.2.0.zip` 与 `Cusp-SHA256.txt`，放到服务器同一目录。服务器只需校验源码包，Windows 桌面程序 `Cusp.exe` 不参与部署。确认该目录下没有同名的 `Cusp` 文件夹，校验成功后再解压。

```sh
grep -E ' [* ]Cusp-2\.2\.0\.zip$' Cusp-SHA256.txt | sha256sum -c - &&
  unzip -q Cusp-2.2.0.zip
```

### 首次安装

先确认 Docker 上没有同名站点、镜像或卷。新版从源码构建，前端已预编译。主机需要能访问 Docker 镜像仓库和 Debian 软件源。本次发布不附带新的 Linux 镜像包。

```sh
cd Cusp
sh setup.sh papers.example.org
```

初始化脚本只运行一次。它会创建 `.env`、`private/master_key`、`private/setup_token` 和空的 `private/ai.env`。不要公开、提交或覆盖这些文件。保留 `private` 目录的 0700 权限，两个只读密钥文件供容器内非特权用户读取。详见 [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)。现在就按 [备份指南](BACKUP.md) 单独保管配置。

首次启动时构建应用和编译器镜像。

```sh
docker compose up -d --build --wait --wait-timeout 300
```

如果空白的 Linux x86-64 主机上已有可信的旧版 `Prism-Web-linux-amd64.tar`，可以将上一条启动命令换成下列三条，复用旧版 TeX 与网关镜像。请先核对旧版校验清单，确认没有其他站点依赖同名标签。旧包中的 Web 镜像没有 Cusp 的界面，必须在新目录下重新构建 `web`。构建仍可能需要联网获取 Node 基础镜像。

```sh
docker image load --input ../Prism-Web-linux-amd64.tar &&
  docker compose build web &&
  docker compose up -d --no-build --wait --wait-timeout 300
```

### 从现有 Prism Web 2.0 站点升级

1. 在维护时段暂停成员写入，先在旧目录按[备份指南](BACKUP.md)分别保存加密数据归档、`.env` 和 `private/`。确认备份脚本成功，原服务恢复健康。保留旧程序和原始镜像以供回退，重新构建会更新本机镜像标签。**不要运行 `setup.sh` 或删除卷。**
2. 将新包解压到旧部署目录的同级文件夹 `Cusp`。核对原有的域名、自定义网关配置及 Compose 项目名。若原站使用自定义项目名，请在旧目录和新目录使用相同的 `COMPOSE_PROJECT_NAME`。若修改过 Compose 配置，请先合并这些修改。示例假设旧站使用随包配置且运行正常。
3. 从旧部署目录运行以下命令。脚本仅向未初始化的 Cusp 目录复制配置，确认新旧目录指向同一个运行中的 Web 容器后才重新构建。若检查失败，先核对目录、权限和项目名，不要为已有站点创建新密钥。

```sh
(
  set -eu
  umask 077
  old_web=$(docker compose ps -q web)
  test -n "$old_web"
  test -f ../Cusp/compose.yaml
  test ! -e ../Cusp/.env
  test ! -L ../Cusp/.env
  test ! -e ../Cusp/private
  test ! -L ../Cusp/private
  cp -p .env ../Cusp/
  cp -Rp private ../Cusp/
  cmp private/master_key ../Cusp/private/master_key
  cd ../Cusp
  docker compose config -q
  test "$(docker compose ps -q web)" = "$old_web"
  docker compose build web
  docker compose up -d --no-build --force-recreate --wait --wait-timeout 300
)
```

4. 成功后切换到新版目录 `cd ../Cusp`，用原账号登录，核对项目、附件和模型设置。在登录页右上角或编辑器左下角切换主题，再刷新并检查主题是否保留。若升级后意外显示创建管理员账号页，立即停止新服务，检查 Compose 项目名、数据卷和原有密钥，切勿重新注册。

### 确认启动成功

```sh
docker compose ps
curl -fsS https://papers.example.org/ready
```

预期 web 和 tex 为 healthy，网关运行中，HTTPS 返回 `{"ok":true}`。首次证书签发可能需要一些时间。就绪检查涵盖服务与编译器通信，不能证明 AI 额度可用。若失败，先检查 DNS、系统时间、端口占用和防火墙，再查看 `docker compose logs --tail=80 gateway web tex`。请勿忽略证书错误或把完整日志公开。

## 3　管理员和成员

1. 在不会录屏或记录终端输出的私密控制台执行 `cat private/setup_token`。在浏览器确认域名和 HTTPS 证书，填写初始化令牌、管理员邮箱及 15 至 128 字符的独立密码。没有默认账号或密码。建号后令牌无法再注册管理员。保留挂载文件供服务重启使用。
2. 在右上角头像 → **成员与邀请** 生成邀请链接，通过可信渠道单独交给收件人。每条链接限用一次，48 小时有效。成员可在未登录的浏览器中打开，自行设置邮箱和密码。邮箱仅作登录名，站点没有邮件发送或邮箱验证服务。
3. 成员忘记密码时先核实身份，再生成 30 分钟有效的单次重置链接。停用成员会撤销其现有会话。管理员忘记密码时，在服务器私密控制台执行下面的命令。将输出的 `#reset=…` 紧接在 `https://papers.example.org/` 后，在新的浏览器窗口中打开。切勿把完整链接贴到聊天或工单中。

```sh
docker compose exec -T web node server/auth.mjs recover /data
```

## 4　配置 AI

默认不提供共享额度。用户可在 **头像 → 模型设置** 填写自己的服务商 API 密钥和可访问的模型 ID。先点 **测试连接**，成功后保存，再使用无敏感内容的文稿验证改写。模型调用和连接测试都可能计费。站点不用 AI 也能正常登录、编辑和编译。

如果需要共享额度，在主机上编辑 `private/ai.env`，每行一个 `变量名=值`。只写要启用的项。不要将真实凭据放进命令历史、前端代码或 Dockerfile。能管理 Docker 的人员可以读取环境变量，请限制管理权限并在服务商侧设置预算、限额和告警。

| 服务 | 共享密钥变量 | 指定默认模型的变量 |
| --- | --- | --- |
| OpenAI | `PRISM_OPENAI_API_KEY` | `PRISM_OPENAI_MODEL` |
| DeepSeek | `PRISM_DEEPSEEK_API_KEY` | `PRISM_DEEPSEEK_MODEL` |
| Claude | `PRISM_ANTHROPIC_API_KEY` | `PRISM_ANTHROPIC_MODEL` |
| Gemini | `PRISM_GEMINI_API_KEY` | `PRISM_GEMINI_MODEL` |
| 兼容接口 | `PRISM_CUSTOM_API_KEY` | `PRISM_CUSTOM_MODEL` |

共享密钥只能调用指定默认模型。个人密钥优先使用。下方是额外启用一个 OpenAI 兼容服务的示例，替换地址和模型 ID 后再使用。用户可以自行填密钥，也可由管理员配置共享密钥。

```dotenv
PRISM_CUSTOM_BASE_URL=https://gateway.example.org/v1
PRISM_CUSTOM_MODEL=your-model-id
```

程序会追加 `/chat/completions`。网关需要支持 Bearer 鉴权、JSON 对象响应和非流式 Chat Completions。地址须为可信的 HTTPS 服务，不能含凭据、查询参数或片段。普通成员不能修改服务器的目标地址。变更网关后需要重新确认设置。服务商能力和模型 ID 可能随时间变化，可参考 [OpenAI](https://developers.openai.com/api/docs/guides/structured-outputs)、[DeepSeek](https://api-docs.deepseek.com/guides/json_mode)、[Claude](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) 和 [Gemini](https://aistudio.google.com/api-reference/generate-content/generate-content) 的接口说明。

如需为团队启用通用网页搜索，可在 `private/ai.env` 添加 `PRISM_TAVILY_API_KEY`。密钥由站点共享，可能产生费用。未配置时网页检索范围为维基百科和维基数据。服务端不会调用成员电脑上的 Codex。论文和网页检索需要 Web 容器能出站访问 `api.crossref.org`、`www.ebi.ac.uk`、`api.datacite.org`、`api.wikimedia.org`、`www.wikidata.org` 和可选的 `api.tavily.com`。TeX 容器仍保持断网。

更改配置后通知成员先保存，再执行以下命令，并重新验证连接。

```sh
chmod 600 private/ai.env
docker compose config -q
docker compose up -d --no-build --force-recreate --wait --wait-timeout 300 web
curl -fsS https://papers.example.org/ready
```

个人密钥经加密保存，运行时会在服务器解密。数据库中的论文和对话可由主机管理员读取，请采用磁盘加密、最小权限和异地备份。AI 可能收到文稿、历史消息、日志或图片，检索关键词会发往相应的学术索引或搜索服务。向团队说明数据去向、保留期限和费用规则，再邀请成员。详见 [使用说明](GUIDE.md)。

## 5　上线验收与维护

- 用两个浏览器会话验证邀请限用一次、项目隔离、退出、停用和密码重置。用中文测试稿改一个字后手动编译，检查 PDF 和引用，导出 ZIP 再导入。
- 对每个拟开放的服务，用实际有权限的密钥测试连接、短文本改写、采纳与恢复。需要图片时另测视觉能力。确认预算告警和异常处理后再开放共享额度。
- 运行 `sh backup.sh`，将加密归档复制到异地，在独立空实例上演练恢复。配置、原主密钥与数据归档分开存放。详见 [备份和恢复](BACKUP.md)。
- 每账号默认约 1 GiB 项目存储，单次编译源文件总量上限 40 MiB，PDF 上限 32 MiB。编译服务一次处理一个任务。大稿件和密集并发请先压测。持续监控磁盘、证书、容器重启次数、编译超时和模型账单。
- 升级前保留原版 ZIP、镜像、配置和最新数据归档。遇到问题可用 `docker compose down` 停服务并保留卷。**不要使用 `down -v`**。数据库格式有变动时，在干净实例用旧版和升级前备份恢复，核对无误后再切换域名。恢复至备份时间点会丢失此后的修改。
- 定期更新宿主机、容器和依赖。面向不受信任的公众开放前，还需按实际环境评审 TeX 隔离、容量、滥用防护和数据处理流程。

## 6　复测

在目标环境分别验证注册、邀请、会话撤销、密码重置、项目恢复及中英文编译。外部模型适配的自动测试使用模拟响应。公网域名、正式证书、各服务商实际额度及目标主机负载均需在部署环境验收。

在源码目录使用 Node.js 22.20 和 npm 运行常规测试。容器测试默认跳过，在测试站点的 tex 服务正常运行时用下方最后一条命令单独执行。请勿在有人编译的正式站点进行这项测试。

```sh
npm ci
npm test
docker compose run --rm -T --no-deps --volume "$PWD/test:/opt/prism/test:ro" -e PRISM_TEST_TEX=1 web node --test --test-name-pattern="isolated service" test/compiler.test.mjs
```
