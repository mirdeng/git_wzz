# 云匣 CloudBox —— 部署手册（一步一步照着敲）

> 目标：把云匣跑在你**自己的服务器**上，用 `https://你的域名` 访问。
> 全程大约 20 分钟，其中大部分时间在等 Docker 构建和证书签发。
>
> 命令默认用 `root` 执行。如果你用普通用户登录，请给需要权限的命令加 `sudo`。

---

## 0. 动手前，先确认这 6 件事

| 项目 | 要求 | 怎么确认 |
| --- | --- | --- |
| **服务器系统** | Ubuntu 20.04+ / Debian 11+（推荐 Ubuntu 22.04） | `cat /etc/os-release` |
| **配置** | 1 核 1G 能跑；多人用建议 2 核 2G 起 | `nproc`、`free -h` |
| **磁盘** | ≥ 用户数 × 10GB × 1.3，最好独立数据盘 | `df -h` |
| **域名** | A 记录指向服务器 IP | `dig +short pan.example.com` 要能看到你的 IP |
| **备案** | **国内机房：域名必须已备案**，否则 80/443 会被运营商拦 | 没备案就只能用国外/香港机器，或先只在内网测试 |
| **端口** | 安全组放行 22、80、443；**不要**放行 3000 | 云厂商控制台「安全组 / 防火墙」 |

> ⚠️ 3000 端口只在服务器本机对外开放给 Nginx，绝不直接暴露公网，否则等于绕过 HTTPS 和反向代理。

---

## 1. 把代码放到服务器上

### 1.1 登录服务器

```bash
ssh root@你的服务器IP
```

### 1.2 放到 `/opt/cloudbox`

**有 Git 仓库的话（推荐，以后升级方便）：**

```bash
mkdir -p /opt && cd /opt
git clone <你的仓库地址> cloudbox
cd cloudbox
```

**没有仓库，从你本地 Windows 传上去：**

在你本地项目目录（`C:\Users\75675\WorkBuddy\2026-12-08-14-39-26`）打开 PowerShell：

```powershell
# 打包，排除依赖和本地测试数据
tar --exclude=node_modules --exclude=data --exclude=dist --exclude=.workbuddy -czf cloudbox.tar.gz -C . .
scp cloudbox.tar.gz root@你的服务器IP:/opt/
```

回到服务器：

```bash
mkdir -p /opt/cloudbox
tar -xzf /opt/cloudbox.tar.gz -C /opt/cloudbox
cd /opt/cloudbox && ls
```

✅ **检查点**：`ls` 能看到 `package.json`、`server/`、`client/`、`deploy/`、`Dockerfile`。

> 千万别把本地的 `data/` 目录一起传上去——那是你本机的测试数据，会覆盖线上数据。要迁移数据请走第 9 节。

---

## 2. 选一条部署路线

| | 方式 A：Docker（推荐） | 方式 B：裸机 + systemd |
| --- | --- | --- |
| 装的东西 | 一个 Docker | Node 22 + 编译工具 |
| 升级 | `git pull` + 一条命令重建 | 拉代码 + 重装依赖 + 重启 |
| 隔离性 | 好，不污染系统 | 一般 |
| 适合 | **绝大多数人** | 机器资源紧张、不想装 Docker |

下面两节**只做其中一个**，做完都跳到第 4 节（Nginx）。

---

## 3-A. 方式 A：Docker Compose

### A1. 安装 Docker

```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker compose version
```

✅ **检查点**：最后一条要输出 `Docker Compose version v2.x`。
如果 `docker compose` 提示找不到命令，说明装的是老版本，改用 `docker-compose`（或按官方文档补装 compose 插件）。

> 国内机器拉镜像慢/超时，先配加速器再继续：
> ```bash
> mkdir -p /etc/docker
> cat > /etc/docker/daemon.json <<'EOF'
> { "registry-mirrors": ["https://docker.1ms.run", "https://dockerproxy.com"] }
> EOF
> systemctl restart docker
> ```

### A2. 写配置文件

```bash
cd /opt/cloudbox
cp .env.example .env
nano .env
```

**只改这 4 行，其余保持默认：**

```env
# 你的域名，必须带 https，末尾不要斜杠
PUBLIC_URL=https://pan.example.com

# 生产环境必须 false！否则任何人调接口就能拿到别人手机号的验证码
ALLOW_DEV_OTP=false

# 短信：先填 console 跑通，再把手机号登录接上真实短信（见第 6 节）
SMS_DRIVER=console

# 数据目录，Docker 方式保持 ./data（会挂载到容器的 /app/data）
DATA_DIR=./data
```

存盘：`Ctrl+O` → 回车 → `Ctrl+X`。

> `MAX_FILE_BYTES`（3GiB）和 `USER_QUOTA_BYTES`（10GiB）默认就是你要的值，不用动。

### A3. 构建并启动

```bash
cd /opt/cloudbox
docker compose up -d --build
```

首次构建要 2–5 分钟（要编译 better-sqlite3）。看日志：

```bash
docker compose logs -f --tail=50
```

✅ **检查点**，日志里要出现：

```
云匣 CloudBox 已启动 → http://localhost:3000
  数据目录: /app/data
  单文件上限: 3.0 GB
  每人配额: 10.0 GB
  前端产物: 已构建，直接访问根路径
```

按 `Ctrl+C` 退出日志（不会停容器）。

### A4. 本机验证（此时还没配 Nginx）

```bash
curl http://127.0.0.1:3000/api/health
docker compose ps
```

✅ 应该返回 `{"ok":true,...}`，且状态是 `running (healthy)`。

---

## 3-B. 方式 B：裸机 + systemd

### B1. 安装 Node 22

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs build-essential python3
node -v && npm -v
```

✅ **检查点**：`node -v` 是 `v22.x`（≥ 20 即可）。

### B2. 装依赖并构建前端

```bash
cd /opt/cloudbox
npm ci
npm run build
```

✅ **检查点**：`ls dist/index.html` 存在。构建报错多半是 Node 版本太低。

### B3. 建数据目录并授权

```bash
mkdir -p /var/lib/cloudbox
useradd -r -s /usr/sbin/nologin www-data 2>/dev/null || true
chown -R www-data:www-data /var/lib/cloudbox
chown -R www-data:www-data /opt/cloudbox
```

### B4. 写配置文件

```bash
cd /opt/cloudbox
cp .env.example .env
nano .env
```

和 A2 一样改 4 行，但 **`DATA_DIR` 要写成绝对路径**，和 systemd 里的保持一致：

```env
PUBLIC_URL=https://pan.example.com
ALLOW_DEV_OTP=false
SMS_DRIVER=console
DATA_DIR=/var/lib/cloudbox
```

### B5. 注册为系统服务

```bash
cp /opt/cloudbox/deploy/cloudbox.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now cloudbox
systemctl status cloudbox --no-pager
```

✅ **检查点**：状态是 `active (running)`。看不到日志就：

```bash
journalctl -u cloudbox -n 50 --no-pager
```

---

## 4. Nginx 反向代理 + HTTPS（两条路线都要做）

### 4.1 装 Nginx 和证书工具

```bash
apt-get install -y nginx certbot python3-certbot-nginx
systemctl enable --now nginx
```

### 4.2 先放一个临时 80 配置，把域名打通

证书签发需要 80 端口能被外网访问到。先验证这一步：

```bash
cat > /etc/nginx/conf.d/cloudbox.conf <<'EOF'
server {
    listen 80;
    server_name pan.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF

nginx -t && systemctl reload nginx
```

把 `pan.example.com` 换成你的域名（**两处**都要换，注意别漏）。

✅ **检查点**：在你自己电脑上访问 `http://pan.example.com`，能看到登录页。
看不到就查这三样：

```bash
dig +short pan.example.com     # 没装 dig 先 apt-get install -y dnsutils
ss -lntp | grep -E ':80|:443'  # Nginx 在听吗
curl -I http://127.0.0.1:3000  # 后端活着吗
```

再加上：云厂商安全组是否放行 80/443、域名是否已备案。

### 4.3 签 HTTPS 证书

> 这里用 `certonly`：**只申请证书，不改你的配置**。这样下一步可以把项目模板整份放进去，
> 大文件相关的三个参数一个都不会漏。（用 `certbot --nginx` 会生成自己的配置，还得手工补参数。）

```bash
certbot certonly --nginx -d pan.example.com --agree-tos -m 你的邮箱@example.com --no-eff-email
```

看到 `Congratulations! Your certificate and chain have been saved at ...` 就成了。
证书在 `/etc/letsencrypt/live/pan.example.com/`。

### 4.4 放上项目完整配置（关键一步）

现在证书有了，可以把带完整参数的配置换上去：

```bash
cp /opt/cloudbox/deploy/nginx.conf.example /etc/nginx/conf.d/cloudbox.conf
sed -i 's/pan\.example\.com/你的域名/g' /etc/nginx/conf.d/cloudbox.conf
```

打开确认域名和证书路径都对（模板里的 `pan.example.com` 应该已全部被替换成你的域名）：

```bash
nano /etc/nginx/conf.d/cloudbox.conf
nginx -t
```

✅ **检查点**：`nginx -t` 输出 `syntax is ok` + `test is successful`。

```bash
systemctl reload nginx
```

抓紧确认这三个参数在文件里（丢了任何一个，3GB 文件就传不完）：

```bash
grep -E '^[^#]*client_max_body_size|^[^#]*proxy_request_buffering|^[^#]*proxy_read_timeout' /etc/nginx/conf.d/cloudbox.conf
```

应输出：

```
    client_max_body_size 0;
        proxy_request_buffering off;
        proxy_read_timeout    3600s;
```

> **如果 `nginx -t` 报 `unknown directive "http2"`**：你的 nginx 太老。示例已用兼容写法
> `listen 443 ssl http2;`，正常不会报错；如果仍报错，把它改成 `listen 443 ssl;` 即可（只是少了 HTTP/2，不影响功能）。

### 4.5 确认证书会自动续期

```bash
systemctl list-timers | grep certbot
```

应该能看到 `certbot.timer`。再加一个续期后自动 reload nginx 的钩子：

```bash
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
```

这样以后证书到期前会自动续，不用管。

---

## 5. 上线自检（30 秒）

```bash
cd /opt/cloudbox
bash deploy/check.sh https://pan.example.com
```

它会逐项检查：后端健康、前端页面、公开接口、**Nginx 有没有拦住大请求体**、HTTPS、安全响应头。

期望输出：

```
结果：通过 7 项，失败 0 项
🎉 可以上线了
```

### 然后手工过一遍这 5 个动作

1. 注册一个账号 → 能进「我的文件」
2. 拖一个 **300MB 左右**的文件上传 → 进度条走完、列表出现、大小对得上
3. 把它切成「开源」→ 退出登录 → 打开开源广场 → 能下载
4. 上传一个「私密」文件 → 复制 `/p/<id>` 链接 → **无痕窗口**打开 → 应该是 404
5. 手机相机扫登录页的二维码 → 手机上确认 → 电脑自动登录

> 第 5 步是最容易翻车的：**必须是 https 域名**，`PUBLIC_URL` 也必须写对。手机打开 `https://你的域名/qr/xxx` 应该看到「确认登录」页面。

---

## 6. 把短信接上（手机号验证才是真的）

### 6.1 先跑通流程（当前默认，`console` 模式）

验证码会打在日志里，前端也会直接显示，方便你先测通流程。

```bash
# Docker
docker compose logs -f cloudbox | grep 短信验证码
# 裸机
journalctl -u cloudbox -f | grep 短信验证码
```

### 6.2 接真实短信（二选一）

**A. 腾讯云短信**（国内最省事，已内置签名逻辑）

```bash
nano /opt/cloudbox/.env
```

```env
SMS_DRIVER=tencent
TENCENT_SMS_SECRET_ID=AKIDxxxxxxxx
TENCENT_SMS_SECRET_KEY=xxxxxxxx
TENCENT_SMS_SDK_APP_ID=1400xxxxxx
TENCENT_SMS_SIGN_NAME=你的签名
TENCENT_SMS_TEMPLATE_ID=1234567
TENCENT_SMS_REGION=ap-guangzhou
ALLOW_DEV_OTP=false
```

模板正文需要两个变量：`您的验证码为 {1}，{2} 分钟内有效。`

**B. 接自己的短信网关**（阿里云/华为云/容联都能用）

```env
SMS_DRIVER=webhook
SMS_WEBHOOK_URL=https://你的网关/sms
SMS_WEBHOOK_TOKEN=your-token
ALLOW_DEV_OTP=false
```

云匣会 POST：`{"phone":"13800138000","code":"483920","purpose":"login","ttlSeconds":300}`，你的网关转发给任意短信服务商即可。

改完重启：

```bash
docker compose up -d --force-recreate   # Docker：.env 改了要重建容器才生效
systemctl restart cloudbox              # 裸机
```

> ⚠️ `ALLOW_DEV_OTP=false` 是**安全红线**。开着它，任何人都能调接口拿到任意手机号的验证码，等于没有验证。

---

## 7. 账号与配额管理

### 7.1 第一个账号

直接在页面注册就是普通用户（默认 10GB）。云匣没有「管理员」概念——所有用户对等，管理靠服务器命令。

### 7.2 给某个用户扩容

**Docker：**

```bash
cd /opt/cloudbox
docker compose exec cloudbox node -e "
const D=require('better-sqlite3');
const db=new D('/app/data/cloudbox.db');
db.prepare('UPDATE users SET quota_bytes=? WHERE email=?').run(50*1024**3,'someone@example.com');
console.table(db.prepare('SELECT email, quota_bytes/1024/1024/1024 AS GB, (SELECT COALESCE(SUM(size),0) FROM files WHERE owner_id=users.id)/1024/1024/1024 AS used FROM users').all());
"
```

**裸机：**

```bash
apt-get install -y sqlite3
sqlite3 /var/lib/cloudbox/cloudbox.db \
  "UPDATE users SET quota_bytes=53687091200 WHERE email='someone@example.com';"
```

> 改完后用户刷新页面即可看到新配额。

### 7.3 看谁占了最多空间

**裸机：**

```bash
sqlite3 /var/lib/cloudbox/cloudbox.db "
SELECT u.email, ROUND(SUM(f.size)/1024.0/1024/1024,1) AS MB, COUNT(*) AS files
FROM files f JOIN users u ON u.id=f.owner_id
GROUP BY u.id ORDER BY MB DESC;"
```

**Docker：** 把路径换成容器内的 `/app/data/cloudbox.db`，用 `exec` 跑（镜像里没有 sqlite3 命令）：

```bash
docker compose exec cloudbox node -e "
const D=require('better-sqlite3');const db=new D('/app/data/cloudbox.db');
console.table(db.prepare('SELECT u.email, ROUND(SUM(f.size)/1024.0/1024/1024,1) AS MB, COUNT(*) AS files FROM files f JOIN users u ON u.id=f.owner_id GROUP BY u.id ORDER BY MB DESC').all());"
```

---

## 8. 备份（重要，别跳过）

数据全在 `data/` 一个目录里：`cloudbox.db`（账号+文件元数据）、`files/`（文件本体）、`tmp/`（上传中分片，可不备）。

### 8.1 最稳的冷备份

```bash
cd /opt/cloudbox
mkdir -p /backup
docker compose stop                     # 裸机用：systemctl stop cloudbox
tar -czf /backup/cloudbox-$(date +%F).tar.gz data/
docker compose start
```

### 8.2 不停机热备份（每天自动）

```bash
apt-get install -y sqlite3 rsync
mkdir -p /backup
cat > /usr/local/bin/cloudbox-backup.sh <<'EOF'
#!/bin/bash
set -e
D=/opt/cloudbox/data
OUT=/backup/cloudbox-$(date +%F)
mkdir -p "$OUT"
# SQLite 在线一致性快照（不会锁库）
sqlite3 "$D/cloudbox.db" ".backup '$OUT/cloudbox.db'"
# 文件本体增量同步
rsync -a --delete "$D/files/" "$OUT/files/"
# 只保留最近 7 天
find /backup -maxdepth 1 -name 'cloudbox-*' -type d -mtime +7 -exec rm -rf {} +
EOF
chmod +x /usr/local/bin/cloudbox-backup.sh

# 每天凌晨 3 点跑
echo "0 3 * * * root /usr/local/bin/cloudbox-backup.sh" > /etc/cron.d/cloudbox-backup

# 手动先试一次
/usr/local/bin/cloudbox-backup.sh && ls -lh /backup/cloudbox-$(date +%F)
```

> **要备份到另一台机器或对象存储**，只放本机等于没备份（磁盘挂了全没）。

### 8.3 恢复

**从 8.1 的冷备份包恢复（推荐）：**

```bash
cd /opt/cloudbox
docker compose stop                     # 裸机用：systemctl stop cloudbox
rm -rf data
tar -xzf /backup/cloudbox-2026-12-08.tar.gz    # 包内就是 data/，解压后自动还原
docker compose start
```

**从 8.2 的目录备份恢复：**

```bash
cd /opt/cloudbox
docker compose stop
rm -rf data && mkdir -p data
cp -a /backup/cloudbox-2026-12-08/. data/
docker compose start
```

恢复后打开站点确认文件数量和总用量对得上。

---

## 9. 升级和迁移

### 9.1 升级

```bash
cd /opt/cloudbox
git pull                          # 或重新上传代码覆盖
docker compose up -d --build      # 裸机：npm ci && npm run build && systemctl restart cloudbox
bash deploy/check.sh https://pan.example.com
```

`data/` 是挂载卷，重建镜像不影响数据。

### 9.2 换服务器

1. 老机器：按 8.1 打一个 `data/` 的包
2. 传到新机器：`scp /backup/cloudbox-xxx.tar.gz root@新IP:/opt/`
3. 新机器：按第 1、2、3 节装好程序，再按 8.3 把数据解开
4. 域名解析改到新 IP，按第 4 节重新签一次证书（`certbot certonly --nginx`）

---

## 10. 排障表（照着症状找）

| 症状 | 原因 | 处理 |
| --- | --- | --- |
| 域名打开 **502 Bad Gateway** | 后端没起 / 端口不对 | `docker compose ps`、`systemctl status cloudbox`、`curl 127.0.0.1:3000/api/health` |
| 上传大文件报 **413** | Nginx 默认限制 1MB | 确认 `client_max_body_size 0;` 在 443 的 server 里，`nginx -t && systemctl reload nginx` |
| 上传到 **99% 卡住 / 失败** | Nginx 超时或代理缓冲 | 确认 `proxy_request_buffering off;` + `proxy_read_timeout 3600s;` |
| 上传报 **507** | 磁盘余量不足（需要 2× 单文件） | `df -h`，清理或扩盘 |
| 提示 **空间不足** | 该用户已满 10GB | 删除文件，或按 7.2 扩容 |
| 扫码后手机打开 **404 /** 打不开 | `PUBLIC_URL` 写错或用了 http | `.env` 里改成真实 https 域名，重启服务 |
| 手机扫码提示 **不安全** | 用的是 http | 必须配 HTTPS（第 4.3 节） |
| 收不到短信验证码 | 短信驱动没配 / 模板未过审 | 先 `SMS_DRIVER=console` 看日志；腾讯云要签名+模板审核通过 |
| 登录成功但**立刻掉线** | 服务器时间不准 / Cookie Secure | `timedatectl` 校时；`COOKIE_SECURE` 设 `auto` |
| 后台频繁 **401** | 会话过期（默认 30 天） | `SESSION_TTL_DAYS` 调大后重启 |
| 页面白屏、控制台报 CSP | 前端没构建或用了旧缓存 | `npm run build` 重新构建；强刷 Ctrl+Shift+R |
| `docker compose up` 卡在 **npm ci** | 网络拉包慢 | 宿主执行 `npm config set registry https://registry.npmmirror.com` 后再 build，或配 Docker 基础镜像加速 |
| 裸机启动报 **EACCES: permission denied** | 数据目录属主不是 www-data | `chown -R www-data:www-data /var/lib/cloudbox` |
| 裸机报 **better-sqlite3 编译失败** | 缺编译工具 | `apt-get install -y build-essential python3` 后 `npm rebuild better-sqlite3` |

---

## 附：这台机器上必须记住的 3 个数字

| 项 | 值 | 在哪改 |
| --- | --- | --- |
| 单文件上限 | 3 GiB | `.env` → `MAX_FILE_BYTES=3221225472` |
| 每人配额 | 10 GiB | `.env` → `USER_QUOTA_BYTES=10737418240` |
| 分片大小 | 8 MiB | `.env` → `CHUNK_SIZE=8388608`（必须 < Nginx 允许的请求体，这里已设为 0 即不限） |

改完任何 `.env` 都要重启服务才生效：`docker compose up -d --force-recreate` / `systemctl restart cloudbox`。
