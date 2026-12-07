# Muse Web

Muse Web 是个人管理网站。首页汇总到期待办、近期续费提醒和订阅月支出。订阅、待办和提醒可以在各自页面管理。

线上站点由 ChatGPT Sites 托管，使用 Supabase 保存数据。网站通过所有者邮箱接收验证码登录。 [打开 Muse Web](https://muse-web.aloftdaisy66.chatgpt.site)

## 本地开发

使用 Node.js 24.2 或更高的 24.x 版本，从仓库根目录安装依赖。

```sh
npm ci
```

分别在两个终端启动前端和 API。

```sh
npm run dev --workspace @muse/web
```

```sh
npm run dev --workspace @muse/api
```

打开 [仪表盘](http://127.0.0.1:5173)。[API 健康检查](http://127.0.0.1:3001/api/health) 返回 `{"status":"ok"}`，也可以通过 Vite 的 [同源代理](http://127.0.0.1:5173/api/health) 访问。

本地开发版可直接访问。Express 在未设置 `DATABASE_URL` 时使用内存存储，重启 API 会清空本次运行的数据。如需保留数据，请为 API 进程配置开发用 PostgreSQL 的连接串。

## 前端组件

前端使用 React、Vite 和 Tailwind CSS。shadcn/ui 组件源码位于 `apps/web/src/components/ui`，交互组件使用 Radix UI，图标使用 Lucide。动效通过 `motion/react` 实现，并遵循系统的减少动态效果设置。

## 测试与构建

在仓库根目录运行以下命令即可检查前端和 API 两个 workspace。也可以进入 `apps/web` 或 `apps/api` 后单独运行相同命令。

```sh
npm test
npm run build
```

配置测试用 PostgreSQL 的 `TEST_DATABASE_URL` 后，API 测试也会运行 PostgreSQL 集成用例。

## Docker Compose 部署

使用支持 `dockerfile_inline` 的 Docker Compose（2.17 或更高版本）。启动前，通过环境变量或本地 `.env` 设置 `DATABASE_URL`，指向用于 Compose 的 PostgreSQL 数据库。生产模式需要该连接串。

若 PostgreSQL 由 Supabase 提供，从项目的 Connect 面板选择 Direct connection，或在仅有 IPv4 的环境使用 Session pooler。连接串只在后端配置。 [Supabase 连接文档](https://supabase.com/docs/guides/database/connecting-to-postgres)

```sh
docker compose up --build
```

容器启动后，通过 [仪表盘](http://127.0.0.1:8080) 和 [健康检查](http://127.0.0.1:8080/api/health) 验证服务。Compose 默认只监听本机。Express 在同一端口提供前端静态文件和 API，邮箱验证码由 Sites Worker 提供。

## Sites Worker 构建与部署

```sh
npm run build:sites
node --test sites/worker.test.mjs
```

构建将前端资源与 Worker 一起打包到 `dist/server/index.js`，并将部署清单复制到 `dist/.openai/hosting.json`。使用现有 Sites 项目，将同一源码版本的构建产物打包并发布到该项目。

首次配置 Supabase 时，执行 `sites/supabase.sql`，开启 Data API，并为所有者邮箱配置验证码登录。Worker 通过 Data API 调用 `muse_web_records`，读写 `muse_web` schema 内的表。为 `muse_web.credentials` 中名为 `sites` 的记录配置 `MUSE_DB_TOKEN` 的 SHA-256 十六进制摘要。

在 Worker 运行环境配置 `SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`、`MUSE_DB_TOKEN`、`MUSE_OWNER_EMAIL` 和 `MUSE_SESSION_SECRET`。需要给 Agent 授权时，再配置 `MUSE_AGENT_READ_HASH` 或 `MUSE_AGENT_WRITE_HASH`。服务密钥只保存在部署环境。

## 记账与 Agent 权限

发布记账前，在既有 Supabase 项目执行 `sites/supabase-migrations/0001_ledger.sql`。公网账本由 Sites Worker 校验权限，邮箱验证码登录的所有者可以维护流水和分类。本地 Express 和 Compose 用于本机开发和验证。

为每个获准访问账本的 Agent 生成独立的 32 字节随机令牌，编码为 64 位十六进制字符串。把令牌字符串的 SHA-256 十六进制摘要按 Agent 名称登记到 Worker 密钥 `MUSE_LEDGER_READ_HASHES`，格式为 `{"agent-name":"<sha256-hex>"}`。将原令牌通过安全渠道交给相应 Agent。移除对应条目并使 Worker 配置生效即可撤销权限。

Agent 通过 `Authorization: Bearer <token>` 对以下账本端点执行 `GET` 或 `HEAD`。

- `/api/ledger/months/YYYY-MM` 返回该月流水、人民币收入和支出小计，以及缺报价的币种。
- `/api/ledger/categories` 返回分类，包括用于历史流水的已归档分类。
- `/api/ledger/latest-expense` 返回最近一笔支出。

账本令牌的权限仅覆盖账本读取。`MUSE_AGENT_READ_HASH` 和 `MUSE_AGENT_WRITE_HASH` 继续用于一期端点。月度汇总使用记录保存时获取的交易日汇率，报价缺失时仍可保存原币流水。再次保存该流水可重试报价。

## 目标与里程碑

在「目标」页维护项目或学习目标，并把各阶段添加为里程碑。目标进度是所有里程碑进度的等权平均值，四舍五入到整数。没有里程碑时显示 0%。删除目标会同时删除所属里程碑。

发布前执行 `sites/supabase-migrations/0002_goals.sql`。公网 `/api/goals` 由邮箱验证码登录的所有者访问。

## Gmail 自动发现订阅

发布含 Gmail 功能的 Sites Worker 前，先在现有 Supabase 项目执行 `sites/supabase-migrations/0003_gmail.sql`。本地 Express 继续提供手动订阅管理。Gmail 登录和扫描由 Sites Worker 处理。

1. 使用想连接的 Google 账号启用 Gmail API，创建 Web application 类型的 OAuth 客户端。个人单账号项目可使用 [Google Personal mode](https://support.google.com/cloud/answer/15544987?hl=en)。如果使用 External / Testing，将实际授权的账号加入测试用户。Gmail 只读权限属于受限范围，外部测试项目的 OAuth 刷新令牌通常在 7 天后过期。 [Gmail 权限](https://developers.google.com/workspace/gmail/api/auth/scopes) [OAuth 刷新令牌](https://developers.google.com/identity/protocols/oauth2)
2. 登记回调 `https://muse-web.aloftdaisy66.chatgpt.site/api/gmail/callback`。如改用其他站点域名，登记该域名下的相同路径。仅申请 `https://www.googleapis.com/auth/gmail.readonly`。
3. 在 Sites Worker 的运行密钥中加入 `MUSE_GMAIL_OAUTH_CLIENT_ID`、`MUSE_GMAIL_OAUTH_CLIENT_SECRET` 与独立生成的 `MUSE_GMAIL_ENCRYPTION_KEY`。加密密钥使用 32 字节随机值的 64 位十六进制编码。轮换密钥前先断开 Gmail。Client Secret、加密密钥和连接凭据仅用于部署运行环境。
4. 发布后用邮箱验证码登录 Muse Web。打开订阅页并点「连接 Gmail」，用目标 Google 账号授权。打开订阅页会扫描近期匹配的收据，也可手动重新扫描。核对并确认后才创建订阅。忽略建议可跨页面保留。断开会撤销 Google 权限并清除保存的连接凭据和忽略记录。

默认由规则扫描。可选 Gemini 扫描需要已开通结算的 [Google Cloud Gemini（Vertex AI Express）](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/express-mode/overview)，使用 `MUSE_GMAIL_VERTEX_API_KEY` 与该项目可用的 `MUSE_GMAIL_GEMINI_MODEL` 配置。只有使用者在页面上明确同意本次 Gemini 扫描，才会传送提取出的金额、币种、周期和日期。未配置 Gemini 或模型请求失败时使用规则。站点 `/gmail-privacy` 提供数据使用和删除方式。

## 仪表盘 API

`GET /api/dashboard` 的 `upcoming` 按提醒触发日汇总，`upcomingSubscriptions` 按实际续费日列出未来 7 天的有效订阅，含当天。若 `monthlyTotalComplete` 为 `false`，`monthlyTotalCNY` 是可换算部分的小计。汇率请求失败后会退避一分钟，并在下次需要时重试。
