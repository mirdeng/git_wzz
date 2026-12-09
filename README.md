# 云匣 CloudBox

自托管的私有云盘 + 文件分享系统。跑在你自己的服务器上：单文件 3GB、每人 10GB 空间、上传下载不限速，文件可随时在「开源（任何人可下载）」和「私密（仅自己可见）」之间切换。

没有第三方账号体系，没有会员限速，数据只在你的磁盘和你的数据库里。

---

## 功能

| 能力 | 说明 |
| --- | --- |
| 注册 / 登录 | 邮箱 + 密码注册登录，密码使用 scrypt 加盐哈希存储 |
| 修改密码 | 需要校验当前密码；改密后**其他设备自动退出登录** |
| 手机号验证码登录 | 手机号 + 6 位验证码，未注册的手机号验证通过后自动建号 |
| 绑定手机号 | 登录后在「账号设置」里绑定，之后可用手机号登录 |
| 扫码登录 | 电脑端出二维码 → 手机扫码 → 手机确认 → 电脑端自动登录（同一套账号体系，无需微信开放平台资质） |
| 大文件上传 | 分片上传（默认 8MiB/片）+ 断点续传 + 暂停/继续，实测单文件 3GB |
| 每人 10GB | 服务端按用户统计已用空间，初始化与合并两处都校验，超限直接拒绝 |
| 不限速 | 代码里没有任何限速/排队逻辑，速度取决于你的带宽和磁盘 |
| 开源 / 私密 | 上传时选择，之后在文件列表一键切换；开源文件有 `/f/<id>` 直链，任何人（含未登录）可下 |
| 公开广场 | 所有开源文件汇总成广场页，支持搜索、分页 |
| 分享页 | `/p/<id>` 展示文件信息 + 下载按钮，适合发给别人 |
| Range 下载 | 支持断点续传 / 视频拖动播放，大文件下载中断可续 |
| 数据隔离 | 私密文件下载接口强制校验会话与所有者，匿名或他人一律 404 |

---

## 技术选型

- **后端**：Node.js 20+ / Express 4，SQLite（WAL 模式，`better-sqlite3`），文件直接落本地磁盘
- **前端**：React 18 + TypeScript + Vite，无 UI 框架，手写 CSS（约 26KB，gzip 6KB）
- **鉴权**：HttpOnly + SameSite=Lax 的随机 Session Token（哈希入库，可随时吊销），不依赖 JWT 密钥
- **零外部依赖**：不需要 Redis、不需要对象存储、不需要第三方登录，`npm ci && npm start` 就能跑

为什么用 SQLite 而不用 MySQL/Postgres：单机文件盘场景下它的并发完全够用（WAL 支持并发读 + 单写），
却省掉了一整套数据库运维。用户量真正上来后再迁 Postgres 也不难——所有 SQL 都是标准写法。

---

## 目录结构

```
.
├── client/              # 前端源码
│   ├── index.html
│   └── src/
│       ├── pages/       # 登录、我的文件、开源广场、设置、扫码确认、分享页
│       ├── components/  # 上传面板、文件表格、二维码、弹窗、Toast、图标
│       ├── useUploader.ts  # 分片上传 / 断点续传 / 暂停恢复
│       ├── api.ts       # 接口封装
│       └── styles.css   # 全部样式
├── server/
│   ├── index.js         # 服务入口（托管前端产物 + API）
│   ├── config.js        # 环境变量
│   ├── db.js            # SQLite 表结构与迁移
│   ├── auth.js          # 会话、CSRF 同源校验
│   ├── sms.js           # 短信驱动（console / webhook / 腾讯云）
│   ├── util.js          # 密码哈希、随机数、限流
│   └── routes/
│       ├── auth.js      # 注册登录、改密、验证码、扫码
│       └── files.js     # 上传、合并、下载、配额、广场
├── deploy/              # Nginx / systemd 示例 + check.sh 上线自检 + verify-env.sh 配置校验
├── DEPLOY.md            # 一步步部署手册（装 Docker → 签证书 → 自检 → 备份）
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

数据目录（默认 `./data`）：

```
data/
├── cloudbox.db     # 用户、会话、文件元数据
├── files/<uid>/    # 用户文件实体（文件名用随机 id，不用用户原始名）
└── tmp/<uploadId>/ # 上传中的分片，合并后自动删除
```

---

## 快速开始（本机试跑）

```bash
# 1. 安装依赖
npm install

# 2. 准备配置
cp .env.example .env
#    默认 SMS_DRIVER=console：验证码会打印在后端日志里（同时接口返回 devCode，方便自测）
#    生产环境务必把 ALLOW_DEV_OTP 改成 false

# 3. 构建前端并启动（单端口 3000）
npm run build
npm start
# 打开 http://localhost:3000
```

开发模式（前后端分离热更新）：

```bash
npm run dev     # 后端 :3000（node --watch） + 前端 :5173（Vite 代理 /api）
```

---

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `DATA_DIR` | `./data` | 数据库与文件存放目录，**请指向大盘** |
| `PUBLIC_URL` | 空 | 对外地址，如 `https://pan.example.com`。用于生成扫码二维码；https 时自动给 Cookie 加 Secure |
| `COOKIE_SECURE` | `auto` | `auto/true/false` |
| `MAX_FILE_BYTES` | `3221225472` | 单文件上限，默认 3GiB |
| `USER_QUOTA_BYTES` | `10737418240` | 新用户配额，默认 10GiB |
| `CHUNK_SIZE` | `8388608` | 分片大小，8MiB。需小于 Nginx 允许的请求体 |
| `SMS_DRIVER` | `console` | `console` / `webhook` / `tencent` |
| `ALLOW_DEV_OTP` | `false` | 仅在 `console` 驱动下生效：把验证码返回给前端（测试用，生产必须关） |
| `SMS_WEBHOOK_URL` | 空 | `webhook` 驱动的地址，会 POST `{phone, code, purpose, ttlSeconds}` |
| `SMS_WEBHOOK_TOKEN` | 空 | webhook 的 Bearer Token（可选） |
| `SESSION_TTL_DAYS` | `30` | 登录状态有效期 |

### 短信怎么配

**A. 先用控制台模式跑通（默认）**

`SMS_DRIVER=console`，验证码打到服务器日志：

```
[短信验证码] 手机号 13800138000（login）→ 483920，5 分钟内有效
```

前端也会在「测试模式」下直接显示验证码，方便你验证流程。

**B. 接到你自己的短信网关（最通用）**

```env
SMS_DRIVER=webhook
SMS_WEBHOOK_URL=https://your-gateway.example.com/sms
SMS_WEBHOOK_TOKEN=your-token
```

云匣会 `POST` 一个 JSON：

```json
{ "phone": "13800138000", "code": "483920", "purpose": "login", "ttlSeconds": 300 }
```

你的网关（几行代码）去调阿里云 / 腾讯云 / 华为云 / 容联等任意短信 API 即可。

**C. 直接用腾讯云短信**

```env
SMS_DRIVER=tencent
TENCENT_SMS_SECRET_ID=...
TENCENT_SMS_SECRET_KEY=...
TENCENT_SMS_SDK_APP_ID=1400xxxxxx
TENCENT_SMS_SIGN_NAME=你的签名
TENCENT_SMS_TEMPLATE_ID=1234567
TENCENT_SMS_REGION=ap-guangzhou
```

模板正文需要两个变量，例如：`您的验证码为 {1}，{2} 分钟内有效。`（代码会传 `[验证码, 5]`）。
如果你申请的模板只有一个变量，把 `server/sms.js` 里 `TemplateParamSet` 改成 `[code]` 即可。

> 注意：短信需要备案签名 + 模板审核，审核通过后才能真实下发。

---

## 生产部署

> 🚀 **第一次上线：直接看 [部署方案.md](./部署方案.md)** —— 19 步逐条执行，每步都写了「敲什么命令 / 应该看到什么 / 不对怎么办」。
> 想先了解全貌、或需要选路线和排障，看 [DEPLOY.md](./DEPLOY.md)。
> 部署完跑一次自检：`bash deploy/check.sh https://你的域名`

### 部署后跑一次自检

```bash
bash deploy/check.sh https://pan.example.com
```

逐项检查后端健康、前端页面、公开接口、**Nginx 有没有拦住大请求体**、HTTPS、安全响应头。

### 方式一：Docker Compose（推荐）

```bash
git clone <你的仓库> cloudbox && cd cloudbox
cp .env.example .env
vim .env          # 至少改 PUBLIC_URL、SMS_DRIVER、ALLOW_DEV_OTP=false

docker compose up -d --build
docker compose logs -f
```

- 容器只把 3000 端口绑在 `127.0.0.1`，对外由 Nginx 反代
- `./data` 挂载到容器内 `/app/data`，重建镜像不丢数据
- 升级：`git pull && docker compose up -d --build`（数据不受影响）

### 方式二：裸机 + systemd

```bash
cd /opt/cloudbox
npm ci
npm run build

sudo mkdir -p /var/lib/cloudbox
sudo chown -R www-data:www-data /var/lib/cloudbox /opt/cloudbox
sudo cp deploy/cloudbox.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now cloudbox
```

### Nginx 反代（关键）

把 `deploy/nginx.conf.example` 改好域名后放进 `conf.d`。三个参数是 3GB 大文件能不能传完的关键：

```nginx
client_max_body_size 0;         # 不限制上传体积
proxy_request_buffering off;    # 上传直通后端，不先在 Nginx 落盘
proxy_read_timeout 3600s;       # 大文件长时间传输不被掐断
```

### HTTPS 与扫码登录

扫码登录是把 `https://你的域名/qr/<id>` 生成二维码，**手机用系统相机扫码**再跳转浏览器。
所以：

- 必须用 **HTTPS** 域名（手机浏览器对 http 页面限制较多，摄像头识别也会提示不安全）
- 证书用 Let's Encrypt 免费签即可：`certbot --nginx -d pan.example.com`

---

## 容量规划

- 每个用户 10GB 是**逻辑配额**，实际占用是所有人用量的总和
- 上传时需要**约 2 倍单文件大小**的空闲空间（分片临时区 + 合并后文件），代码在 `init` 和 `complete` 两处都做了磁盘余量检查，不够会返回 507
- 建议磁盘预留：`用户数 × 10GB × 1.3`，并把 `DATA_DIR` 放在独立数据盘
- 单个文件上限改大时，记得同时调 `CHUNK_SIZE`（保持 4–32MiB）和 Nginx 的 `client_max_body_size`

给某个用户单独扩容：

```sql
-- 进容器执行：docker compose exec cloudbox node -e "..." 或者用 sqlite3 打开 data/cloudbox.db
UPDATE users SET quota_bytes = 53687091200 WHERE email = 'vip@example.com';  -- 50GB
```

---

## 备份与恢复

需要备份的只有两样：**`data/cloudbox.db`**（含 `-wal`、`-shm`）和 **`data/files/`**。

```bash
# 停机冷备最稳
docker compose stop cloudbox
tar czf cloudbox-$(date +%F).tar.gz data/
docker compose start cloudbox

# 不停机时先做一次 WAL checkpoint，再复制
sqlite3 data/cloudbox.db "PRAGMA wal_checkpoint(TRUNCATE);"
```

恢复：把 `data/` 解压回原位，重启服务即可。注意数据库里的 `storage_key` 和 `files/<uid>/<fileId>` 必须一一对应，不要单独删改文件实体。

---

## 安全建议

1. `ALLOW_DEV_OTP=false`、`SMS_DRIVER` 改成真实网关——否则任何人拿到接口返回的验证码就能登录任意手机号
2. 全站 HTTPS，并把 `PUBLIC_URL` 写成 https 地址（Cookie 会自动加 Secure）
3. 不要在公网直接暴露 3000 端口，只让 Nginx 反代
4. 已有内置限流：登录 20 次/10 分钟/IP、验证码 1 次/分钟/号码、二维码 30 次/10 分钟/IP；用户量大时建议在 Nginx 层再加 `limit_req`
5. 数据库里的手机号是**明文**（登录需要），如果合规要求加密，可在 `db.js` 里对 `phone` 做对称加密 + 盲索引
6. 定期 `docker compose logs` 观察异常登录；`files/` 与 `data/` 的权限保持仅服务账号可读写

---

## 常见问题

**Q：上传到 99% 卡住 / 报 413？**
Nginx 的 `client_max_body_size` 没设成 0，或者用了 CDN（多数 CDN 限制请求体 100MB 左右）。云盘类站点不要套 CDN 的上传链路。

**Q：上传几分钟后连接断掉？**
把 `proxy_read_timeout` / `proxy_send_timeout` 调到 3600s；云厂商 SLB 也有空闲超时，需要一并调大。

**Q：扫码后手机打开是 404？**
`PUBLIC_URL` 必须和实际访问域名一致（含 https），否则二维码里是 localhost。

**Q：验证码收不到？**
先看 `docker compose logs`。`console` 驱动只打日志不发短信；`tencent` 驱动要检查签名/模板是否审核通过、模板变量个数是否匹配。

**Q：能换绑手机号吗？**
当前版本绑定后不支持自助换绑（避免被盗号后改绑）。需要换绑时由管理员执行：
`UPDATE users SET phone = '新号码' WHERE id = '用户id';`

**Q：刷新页面后上传进度没了？**
分片断点续传在**同一次会话内**有效（暂停/继续、网络抖动自动重试 3 次）。关闭页面后任务会失效，服务端会在 24 小时内清理未完成分片。

---

## API 速查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | 邮箱注册 |
| POST | `/api/auth/login` | 邮箱/手机号 + 密码登录 |
| POST | `/api/auth/logout` | 退出 |
| GET | `/api/me` | 当前用户 + 用量 |
| POST | `/api/auth/change-password` | 修改密码 |
| POST | `/api/auth/otp/send` | 发送验证码（`purpose`: `login`/`bind`） |
| POST | `/api/auth/otp/login` | 验证码登录（不存在则自动注册） |
| POST | `/api/auth/otp/bind` | 绑定手机号 |
| POST | `/api/auth/qr/start` | 生成扫码登录二维码 |
| GET | `/api/auth/qr/:id/status?token=` | 电脑端轮询扫码结果 |
| POST | `/api/auth/qr/:id/confirm` | 手机端确认登录 |
| GET | `/api/files` | 我的文件 + 用量 |
| POST | `/api/files/upload/init` | 初始化上传 |
| PUT | `/api/files/upload/:id/chunk?index=n` | 上传第 n 片（裸 body） |
| POST | `/api/files/upload/:id/complete` | 合并分片 |
| DELETE | `/api/files/upload/:id` | 取消上传 |
| PATCH | `/api/files/:id` | 改名 / 切换可见性 |
| DELETE | `/api/files/:id` | 删除文件 |
| GET | `/api/files/:id/download` | 下载（仅本人，支持 Range） |
| GET | `/api/public/files` | 开源文件列表（`q`、`page`、`pageSize`） |
| GET | `/api/public/files/:id` | 开源文件详情 |
| GET | `/f/:id` | 开源文件直链（无需登录） |

---

## 可以继续加的东西

- 邮箱找回密码（接 SMTP）、邮箱验证
- 分享码 / 提取密码、有效期、下载次数限制
- 对象存储后端（S3 / 阿里云 OSS / 腾讯云 COS）替换本地磁盘
- 秒传（按 SHA-256 去重）、图片视频在线预览、文件夹
- 管理后台（用户列表、配额调整、封禁）
- WebDAV 挂载

需要哪个直接说，我按现有结构往下加。
