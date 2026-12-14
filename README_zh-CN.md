# UptimEdge

**基于单个 Cloudflare Worker + D1 构建的 Serverless 站点监控与多状态页平台。**

> 灵感源自 [Uptime Kuma](https://github.com/louislam/uptime-kuma) 与 [lyc8503/UptimeFlare](https://github.com/lyc8503/UptimeFlare)。

UptimEdge 专为 **「Fork 后零文件修改、直连 Cloudflare Git 自动部署」** 而重新设计：

- **单 Cloudflare Worker 一体化**：单个 Worker 同时承载 Vue 3 前端静态资源（Workers Static Assets）、REST API、定时探测（Cron Triggers）与异地探测 Durable Object。彻底告别 CF Pages、双 Worker、Terraform 与复杂的 GitHub Actions 脚本。
- **仓库零文件修改**：所有监控项、分组、多状态页、维护公告与通知渠道全部持久化存储在 **Cloudflare D1**（原生关系型 SQLite 表，首次请求自动建表），通过内置 `/admin` 控制台可视化管理。后续跟随上游更新只需在 GitHub 点击 **Sync fork**，永无合并冲突。
- **自动创建与绑定 D1**：`wrangler.toml` 省略 `database_id` 并开启 `keep_vars = true`，首次连接 Git 部署时由 Cloudflare Automatic Provisioning 自动创建并关联 D1，且 Dashboard 中配置的 Secrets 在后续每次自动部署中都会完整保留。

---

## 核心特性

- **4 种监控类型**
  - **HTTP(S)**：自定义请求方法、期望状态码、包含/排除关键字、**JSON Path 断言**、自定义 Headers / Body、重定向控制。
  - **TCP 端口**：基于 `cloudflare:sockets` 原生探测端口连通性与延迟。
  - **DNS（DoH）**：检测 `A`、`AAAA`、`CNAME`、`MX`、`TXT`、`NS` 解析记录并支持期望值校验。
  - **Push 被动心跳**：生成专属 `/api/push/<token>?status=up&msg=OK&ping=42` 上报地址，轻松监控内网服务、NAS、定时备份与 Cron 任务，超时未上报自动告警。
- **Uptime Kuma 风格控制台（`/admin`）**
  - 模块化 Vue 3 管理后台与独立嵌套路由（`/admin/monitors`、`/admin/status-pages`、`/admin/notifications`、`/admin/maintenances`、`/admin/settings`，自动兼容旧版 `?tab=` / `?monitor=` 查询参数重定向）。
  - 左右分栏实时监控面板，支持搜索/状态筛选、逐次实时心跳条、24h / 7d / 30d / 90d 多维度可用率、Chart.js 响应延迟曲线、90 天每日可用率历史与状态变更事件日志。
  - 支持单监控独立配置 **检测间隔（60s ~ 24h，支持 `5m`、`2h`、`1d` 等快捷输入）** 与 **失败重试次数（Retries）**，并在 `PENDING` 重试期自动加速每 60 秒复检，有效过滤偶发网络抖动误报。
  - 内置 **干跑测试探测**、**立即检测**、暂停/恢复、一键克隆、**默认脱敏的 JSON 备份导出/导入**（可选包含明文密钥），以及 **WebDAV 云端备份**（定时/手动推送、列表浏览、远程恢复与保留份数自动清理）。
- **可选异地探测**
  - 支持 `worker://<region>`（通过内置 SQLite Durable Object 指定区域如 `weur`、`apac`、`wnam`）、`globalping://` 以及自定义 HTTP 探测代理（支持失败回退本地边缘节点）。
- **可复用的多平台通知渠道**
  - 独立管理通知渠道并按监控项自由绑定，内置 **Telegram、Discord、飞书、钉钉、企业微信、Slack、Bark** 与 **自定义 Webhook** 表单，支持一键 **测试发送**。
  - 支持 `${SECRET_NAME}` 占位符，运行时从 Cloudflare Secrets 动态读取密钥，导出 JSON 备份默认脱敏不泄露隐私。
- **多状态页与徽章**
  - 支持创建多个独立公开状态页（默认状态页为 `/s`，自定义页面为 `/s/:slug` 与 `/status/:slug`）、独立事件记录页 `/s/:slug/incidents`（`/` 固定展示仓库概览页），支持自定义分组、导航链接、安全过滤后的自定义页脚、计划维护公告与可选访问密码。
  - 支持单项监控 iframe 嵌入（`/#<monitor-id>` 或 `/s/:slug#<monitor-id>`）。
  - 支持 Shields.io 状态/可用率/延迟徽章：`/api/badge?id=<monitor-id>&type=status|uptime24h|uptime30d|uptime90d|ping`。

---

## 架构与技术栈

- **Worker / 后端**：Cloudflare Workers + [Hono](https://hono.dev/) + [Zod](https://zod.dev/)（`@shared/schemas`）+ [Drizzle ORM](https://orm.drizzle.team/) + Cloudflare D1（版本号驱动运行时自动迁移）+ Durable Objects（`RemoteChecker`）。
- **前端**：Vue 3 + Pinia + Vue Router + Naive UI + Tailwind CSS v4 + Chart.js。

---

## 快速部署：Fork + Cloudflare Git 自动部署（推荐）

无需在本地安装 Node.js 或 Wrangler，也无需配置 GitHub Actions：

1. **Fork 本仓库** 到你的 GitHub 账号（**无需修改仓库中的任何文件**）。
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Workers** → **Import a repository**，关联你 Fork 的仓库。
3. 填写构建配置：
   - **Build command（构建命令）**：`pnpm install --frozen-lockfile && pnpm run build`
   - **Deploy command（部署命令）**：`npx wrangler deploy`
4. 点击 **Deploy** 部署。首次部署时 Cloudflare 会自动创建并绑定名为 `uptimedge` 的 D1 数据库，首次访问时自动建表并初始化默认状态页。
5. 配置管理员密码：
   - 进入 **Worker → Settings → Variables and Secrets**
   - 添加 **Secret**：`ADMIN_PASSWORD` = `<你的高强度密码>`
   - _（可选）_ 可添加 `SITE_PASSWORD` 全局保护公开状态页，或添加自定义密钥（如 `TG_BOT_TOKEN`）并在监控/通知配置中以 `${TG_BOT_TOKEN}` 引用。
6. 访问 `https://<你的域名>/admin`，输入 `ADMIN_PASSWORD` 登录，即可开始添加监控项！

> 建议在 **Worker → Settings → Domains & Routes** 中绑定自定义域名。

### 如何升级到最新版本？

当上游仓库发布新功能或修复时：

1. 在你的 GitHub Fork 页面点击 **Sync fork → Update branch**；
2. Cloudflare Workers 会自动触发构建并重新部署——你 D1 中的全部配置、90 天监控历史以及 Dashboard Secrets 均完好保留。

---

## 本地开发

```bash
# 安装依赖（Node 22+ & pnpm）
pnpm install

# 创建本地开发环境变量（已被 .gitignore 忽略）
cat << 'EOF' > .dev.vars
ADMIN_PASSWORD=dev-password
EOF

# 一键启动 Vite 前端热更新 + 本地 Workers / D1 / DO 运行时
pnpm dev
```

打开 `http://localhost:5173/admin`，使用 `dev-password` 登录体验完整功能。

### 质量校验命令

```bash
pnpm run check          # Typecheck + oxlint + Vitest 全量测试 + Vite 生产构建
pnpm run typecheck      # 前端 + Worker + 测试 TypeScript 类型检查
pnpm run lint           # oxlint 代码规范检查
pnpm run test:run       # Vitest 测试（Node SQLite Worker 测试 + client happy-dom 测试）
pnpm run format:check   # Prettier 代码格式校验
```

---

## 平台说明（Cloudflare Workers）

- **最小定时粒度**：1 分钟（Cloudflare Cron Triggers 限制）。
- **ICMP Ping**：Workers 沙箱不支持原生 ICMP，可使用 TCP 端口、HTTP(S)、DNS 或 Push 心跳替代。
- **自签名 HTTPS 证书**：Cloudflare `fetch()` 强制校验证书有效性。

---

## 致谢与开源协议

- 本项目最初衍生并受启发于 [lyc8503/UptimeFlare](https://github.com/lyc8503/UptimeFlare)（Apache-2.0）。
- 控制台交互与心跳展示理念参考了 [louislam/uptime-kuma](https://github.com/louislam/uptime-kuma)。
- 采用 [Apache License 2.0](./LICENSE) 开源协议。
