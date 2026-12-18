# Cusp 2.1.0 · 备份与恢复

适用于用本目录 `compose.yaml` 部署的单实例站点。Windows 本机备份见[使用说明](GUIDE.md)。Cusp 沿用 Prism Web 2.0 的配置项和卷名。在部署目录中使用同一套 Docker Compose 项目名和环境变量执行命令。操作期间暂停自动部署和其他维护任务。请勿同时启动第二个写入同一数据卷的服务。

## 先保管配置与主密钥

首次部署后立即执行一次。更换域名、共享 API 密钥或其他配置后再保存一份。将示例中的 `/mnt/private-vault` 换成**已挂载、已解锁且只有管理员可读的加密介质**。先确认挂载成功，以免写到普通磁盘。将这份配置与数据归档分开保管。

```sh
(
  set -eu
  umask 077
  vault=/mnt/private-vault
  test -d "$vault"
  target="$vault/prism-config-$(date -u +%Y%m%dT%H%M%SZ)"
  mkdir -m 700 "$target"
  cp -p .env "$target/"
  cp -Rp private "$target/"
  cmp private/master_key "$target/private/master_key"
)
```

妥善卸载并锁定介质。配置包含域名、主密钥、初始化令牌和运营方 API 凭据。不要将其放入代码仓库、安装包、Web 目录或数据归档目录。请同时记录对应的软件版本和 Compose 项目名。**丢失原始主密钥后，无法解密归档和个人 API 密钥。** 恢复旧站点时请勿重新执行 `setup.sh`。

## 备份数据

通知用户先保存论文。以下命令会短暂停止正在运行的 `web` 服务，退出时尝试恢复之前的运行状态。服务原本停着时会保持停止。脚本只启动一次性维护容器，无需在镜像中安装其他工具。

```sh
sh backup.sh
docker compose ps
```

确认命令成功且原有服务恢复健康。输出为 `backups/<UTC 时间戳>/data.pwb`。只复制成功完成的 `.pwb` 文件到异地存储。建议每天备份、升级前加做一次，每月在隔离主机演练恢复。根据论文保密要求设置保留期限和访问权限。

归档含完整 `data` 卷，包括账户、论文、附件、历史版本、个人模型配置和安装标记。备份会检查 SQLite 完整性与外键，并用原站主密钥和随机数派生的独立密钥执行 AES-256-GCM 加密和认证。网关证书缓存与临时编译文件不在其中。新主机的 Caddy 可按配置重新申请证书。

## 恢复到空实例

1. 使用原版本的干净部署目录、原 Compose 项目名和一台空主机。源站保留原卷，不对外开放恢复站点。为临时的密文副本、压缩包和展开后的数据预留足够空间。
2. 从已解锁的加密介质复制匹配的配置。将示例路径换为真实路径，遇到已有配置就停止核对。

```sh
(
  set -eu
  umask 077
  src=/mnt/private-vault/prism-config-YYYYMMDDTHHMMSSZ
  test ! -e .env && test ! -L .env || exit 1
  test ! -e private && test ! -L private || exit 1
  mkdir -m 700 private
  cp -Rp "$src/private/." private/
  cp -p "$src/.env" .env
  chmod 700 private
  chmod 600 .env private/ai.env
  chmod 444 private/master_key private/setup_token
  cmp "$src/private/master_key" private/master_key
)
```

3. 确认私密目录权限、域名、共享凭据和原版本配置正确。在备份时所用版本的源码目录中准备镜像，并保持站点关闭。以下步骤需要访问镜像仓库和 Debian 软件源。离线演练时，请改为提前导入与备份版本匹配的 Web、TeX 和 Caddy 镜像。

```sh
docker compose config -q &&
  docker compose build web tex &&
  docker compose pull gateway &&
  sh restore.sh /mnt/backups/20261218T000000Z/data.pwb
```

恢复脚本拒绝运行中的 `web` 或非空 `data` 卷。它先检查归档格式与认证标签，然后在临时目录解压，核对安装标记、数据库表、完整性和外键。通过后才移入正式目录。旧登录会话、未使用的邀请和重置链接会失效。**恢复会回到备份时的密码和账号状态**，重新核对后续的停用账号及凭据撤销记录。

4. 收到恢复成功提示后再启动。演练时保持网络隔离，避免占用正式域名或使用真实 API 额度。

```sh
docker compose up -d --no-build --wait --wait-timeout 300
docker compose ps
```

用管理员账号重新登录，检查成员权限、论文、附件和版本记录。打开模型设置确认密钥状态，检查共享接口域名。选取测试稿编译 PDF，确认正确后再切换访问流量。

## 中断与失败

失败时保留原归档和源站数据，检查磁盘空间、镜像版本、配置和密钥是否匹配。请勿用 `docker compose down -v` 清空已有实例。若进程遭强制终止，先确认维护容器已结束，再移除空的 `backups/.maintenance` 锁目录，并检查 `web` 的运行状态。若恢复目标残留部分数据，保留现场并换用干净的空实例重试。
