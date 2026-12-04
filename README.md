# Muse Web

Muse Web 是个人管理网站，API 支持订阅、待办、日程提醒和仪表盘数据。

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

## 前端组件

Arc UI 组件通过 `@uiarc` 注册表按需安装，源码位于 `apps/web/src/components/arc`。例如在仓库根目录运行：

```sh
npx shadcn@latest add --cwd apps/web @uiarc/button
```

React 动效从 `motion/react` 导入。应用根节点已配置为遵循系统的减少动态效果设置。

## 测试与构建

在仓库根目录运行以下命令即可检查前端和 API 两个 workspace。也可以进入 `apps/web` 或 `apps/api` 后单独运行相同命令。

```sh
npm test
npm run build
```

## Compose

使用支持 `dockerfile_inline` 的 Docker Compose（2.17 或更高版本）。启动生产模式前，通过环境变量或本地 `.env` 设置 `DATABASE_URL`，指向用于 Muse Web 的 PostgreSQL 数据库。未配置时服务会拒绝启动。开发模式可以不配置数据库，此时记录只保存在当前进程内。

使用 Supabase 时，从项目的 Connect 面板选择 Direct connection，或在仅有 IPv4 的环境使用 Session pooler，并将 PostgreSQL 连接串填入 `DATABASE_URL`。连接串只在后端配置。如果 Supabase 项目专供 Muse Web 使用，可以关闭 Data API。 [Supabase 连接文档](https://supabase.com/docs/guides/database/connecting-to-postgres)

```sh
docker compose up --build
```

容器启动后，通过 [仪表盘](http://127.0.0.1:8080) 和 [健康检查](http://127.0.0.1:8080/api/health) 验证服务。Express 在同一端口提供前端静态文件和 API。

`GET /api/dashboard` 的 `upcoming` 按提醒触发日汇总，`upcomingSubscriptions` 按实际续费日列出未来 7 天的有效订阅，含当天。若 `monthlyTotalComplete` 为 `false`，`monthlyTotalCNY` 是可换算部分的小计。汇率请求失败后会退避一分钟，并在下次需要时重试。
