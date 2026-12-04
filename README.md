# Muse Web

Muse Web 是个人管理网站。任务 1 提供中文仪表盘、订阅／待办／日程入口与 API 健康检查。数据读写和 PostgreSQL 接入由后续任务实现。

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

## 测试与构建

在仓库根目录运行以下命令即可检查前端和 API 两个 workspace。也可以进入 `apps/web` 或 `apps/api` 后单独运行相同命令。

```sh
npm test
npm run build
```

## Compose

使用支持 `dockerfile_inline` 的 Docker Compose（2.17 或更高版本）构建并启动生产模式脚手架。

```sh
docker compose up --build
```

容器启动后，通过 [仪表盘](http://127.0.0.1:8080) 和 [健康检查](http://127.0.0.1:8080/api/health) 验证服务。Express 在同一端口提供前端静态文件和 API。
