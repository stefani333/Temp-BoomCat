# 生产部署说明（单机同源）

目标：`https://bomb.sscats.com` 一台云服务器承载静态前端、MidwayJS + Socket.IO、PostgreSQL。
本目录只包含可复现的配置模板与脚本，不包含任何密钥。

## 1. 目录约定

| 路径 | 用途 |
| --- | --- |
| `/opt/bombcat/app` | 仓库源码与构建产物（root 所有，服务账号只读） |
| `/etc/bombcat/env` | 生产环境变量，权限 600，不入库 |
| `/var/log/bombcat` | 服务日志，服务账号可写 |
| `/var/backups/bombcat` | 数据库备份，权限 700 |
| `/etc/nginx/sites-available/bomb.sscats.com` | Nginx 站点 |
| `/etc/systemd/system/bombcat-server.service` | 服务单元 |

## 2. 首次部署

```bash
# 1) 系统依赖
apt-get update && apt-get install -y postgresql postgresql-contrib nginx certbot python3-certbot-nginx rsync
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm i -g pnpm@11

# 2) 目录与服务账号
mkdir -p /opt/bombcat/app /var/log/bombcat /var/backups/bombcat
useradd -r -s /usr/sbin/nologin -d /opt/bombcat bombcat || true
chown -R bombcat:bombcat /var/log/bombcat

# 3) 同步源码（在仓库根目录执行）
rsync -az --delete --exclude node_modules --exclude dist --exclude .git ./ root@<服务器>:/opt/bombcat/app/

# 4) 安装与构建
ssh root@<服务器> 'cd /opt/bombcat/app && pnpm install --frozen-lockfile && pnpm -r build'
chown -R root:root /opt/bombcat/app && chmod -R a+rX /opt/bombcat/app
```

数据库与密钥：

```bash
sudo -u postgres psql -c "CREATE ROLE bombcat_app LOGIN PASSWORD '<强密码>';"
sudo -u postgres createdb -O bombcat_app bombcat_prod
install -d -m 700 /etc/bombcat
cp deploy/env.production.example /etc/bombcat/env   # 填入真实值后
chmod 600 /etc/bombcat/env
```

迁移、systemd、Nginx：

```bash
cd /opt/bombcat/app/apps/game-server
set -a; . /etc/bombcat/env; set +a
BOMBCAT_MIGRATION_CONFIRM=1 pnpm exec typeorm migration:run -d dist/db/data-source.cli.js

cp deploy/systemd/bombcat-server.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now bombcat-server

cp deploy/nginx/bomb.sscats.com.conf /etc/nginx/sites-available/
ln -sf /etc/nginx/sites-available/bomb.sscats.com /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d bomb.sscats.com --redirect
```

## 3. 日常发布

```bash
rsync -az --delete --exclude node_modules --exclude dist --exclude .git ./ root@<服务器>:/opt/bombcat/app/
ssh root@<服务器> 'cd /opt/bombcat/app && pnpm install --frozen-lockfile && pnpm -r build && chmod -R a+rX /opt/bombcat/app && systemctl restart bombcat-server'
```

发布后检查：

```bash
curl -fsS https://bomb.sscats.com/healthz
curl -fsS https://bomb.sscats.com/readyz
```

## 4. 回滚

本目录未做多版本目录，回滚方式为重新同步上一版本源码并重启：

```bash
git checkout <上一版本提交>          # 本地
rsync ...                            # 同步
pnpm -r build && systemctl restart bombcat-server
```

若本次包含迁移且不兼容，先从 `/var/backups/bombcat` 恢复数据库再回滚代码。

## 5. 备份与恢复

- 定时：`/etc/cron.d/bombcat-backup` 每日 03:00 执行 `deploy/scripts/backup-db.sh`。
- 保留：14 天，位于 `/var/backups/bombcat`，并记录 SHA-256。
- 恢复：

```bash
systemctl stop bombcat-server
sudo -u postgres createdb bombcat_prod_restore
sudo -u postgres pg_restore -d bombcat_prod_restore /var/backups/bombcat/<dump>
# 校验后切换 BOMBCAT_DB_NAME 或重命名数据库
systemctl start bombcat-server
curl -fsS http://127.0.0.1:7001/readyz
```

## 6. 约束

1. 只运行一个 game-server 实例；Socket.IO 广播、限流与定时任务均为进程内。
2. 7001 与 5432 只监听本机，公网只开放 80/443。
3. 生产密钥只存在于 `/etc/bombcat/env` 或密钥管理系统，不入库、不写日志。
4. 演示入口 `/preview`、`/design` 当前仍在生产包内，是否关闭待产品确认。
