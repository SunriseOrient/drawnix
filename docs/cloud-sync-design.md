# Drawnix 自建云同步概要设计

- 状态：草案
- 日期：2026-12-21
- 范围：阶段 1–3（本地多文档、用户名密码登录、云端文件列表、自动同步与冲突保留双方）
- 部署形态：Docker Compose 自托管

## 1. 目标与非目标

### 1.1 目标

- 支持预置账号的用户名 + 密码登录、退出，以及多设备会话管理。
- 账号由后台数据库预置并保管，不提供任何创建或修改用户信息的入口。
- 提供云端文件列表：新建、重命名、打开、复制、删除（回收站）、搜索。
- 本地优先的自动同步：编辑自动保存到本地并去抖推送到服务端；其它设备能拉取更新。
- 冲突时保留双方，不静默丢失任何一边的编辑。
- 浏览器跨平台使用（桌面与移动端适配），前后端共用一个对外端口。
- 第一版以本地开发运行为主，不封装 Docker；后续阶段再补充 Docker 部署。
- 对上游仓库保持最小侵入，上游更新时可以低成本合并。

### 1.2 非目标（本期不做）

- 用户注册、修改用户信息、修改密码、忘记密码/密码找回、注销账号。
- 多人实时协作、CRDT。
- 公开分享链接、团队空间、权限体系。
- 原生桌面/移动应用、PWA 安装。
- 图片资源抽离与对象存储（沿用现有内联 data URL，设置体积上限）。

## 2. 设计原则

1. **上游代码只加接缝，不写业务**：云同步的业务代码全部放在新目录中；对上游已有文件的修改只保留必要的最小接缝。
2. **本地优先**：浏览器本地存储始终是编辑时唯一数据源，网络只负责同步，断网不影响编辑。
3. **复用上游公开能力**：文档加载通过重新挂载编辑器实现，不修改 `packages/drawnix` 和 `packages/react-board`。
4. **依赖隔离**：前端不新增第三方依赖；后端依赖独立管理，不改根 `package.json` 和 `package-lock.json`。
5. **单端口同源**：浏览器只访问一个入口端口，开发期由 Vite 代理 `/api` 到后端，后续生产/Docker 由后端或反向代理统一托管静态资源与 `/api`，避免跨域 Cookie 问题。

## 3. 总体架构

```
┌──────────────────────────── Browser ────────────────────────────┐
│  apps/web                                                       │
│  ┌───────────────────────┐      ┌────────────────────────────┐  │
│  │ upstream App          │◀────▶│ packages/cloud-sync        │  │
│  │ (Drawnix + 菜单等)     │ 端口  │ CloudRoot / 文档存储 / 同步  │  │
│  └───────────────────────┘      │ 引擎 / API 客户端 / 云 UI    │  │
│                                 └──────────┬─────────────────┘  │
│                                            │ IndexedDB          │
└────────────────────────────────────────────┼────────────────────┘
                                             │ HTTPS /api (同源)
                              ┌──────────────▼──────────────┐
                              │ nginx / 反向代理             │
                              │  /      → 静态站点 dist/apps/web │
                              │  /api/* → apps/api:3000      │
                              └──────────────┬──────────────┘
                                             │
                              ┌──────────────▼──────────────┐
                              │ apps/api (Fastify + pg)     │
                              └──────────────┬──────────────┘
                                             │
                              ┌──────────────▼──────────────┐
                              │ PostgreSQL 16 (volume)       │
                              └─────────────────────────────┘
```

## 4. 代码结构与上游侵入方案

### 4.1 新增目录（全部为 fork 自有，与上游无冲突）

```
packages/cloud-sync/          前端云同步库（React 组件 + 框架无关核心）
  src/
    ports.ts                  AppPersistence 端口类型
    format.ts                 .drawnix 序列化/校验/哈希
    local-db.ts               本地文档存储（localforage）
    store.ts                  文档 Store（CRUD、dirty、active doc）
    sync/engine.ts            同步引擎（推送、拉取、冲突）
    sync/scheduler.ts         触发时机（去抖、聚焦、轮询、在线状态）
    api/client.ts             请求封装、401 刷新、错误类型
    api/auth.ts               认证接口
    api/documents.ts          文档接口
    ui/CloudRoot.tsx          组合根：登录态、页面路由（登录/文件/编辑）、文档切换
    ui/LoginPage.tsx          登录页面
    ui/FilesPage.tsx          文件列表页面（文件/回收站/搜索/重命名/复制/删除）
    ui/SyncStatus.tsx         同步状态指示
    ui/ConflictDialog.tsx     冲突提示
    i18n/                     云端 UI 文案（独立于上游 i18n）
    index.ts

apps/api/                     后端服务（独立 package.json 与 lockfile）
  src/
    server.ts                 Fastify 启动、路由注册
    config.ts                 加载并校验配置文件（APP_CONFIG_PATH，默认 config/app.config.json）
    db.ts                     pg Pool、Database 接口与 SQL 迁移执行
    auth.ts / documents.ts    认证与文档服务、路由
    app.ts / server.ts        Fastify 组装与启动入口
  config/
    app.config.json           配额、保留策略等可配置项（committed 默认值）
    auth/                     登录、刷新、登出、会话校验
    documents/                文件 CRUD、乐观锁
  migrations/                 SQL 迁移
  package.json
  package-lock.json
  Dockerfile                  仅用于 API 镜像

apps/web/vite.cloud.config.ts  开发期 Vite 配置（复用上游 vite.config.ts，增加 /api 代理；新文件）
scripts/dev-cloud.mjs          一条命令同时启动 API 与前端开发服务（新文件）

deploy/                        后续阶段再落地，第一版不做
  docker-compose.yml
  Dockerfile.api
  Dockerfile.web
  .env.example
```

依据：`packages/cloud-sync` 是一个普通 Nx/Vite 库，前端只使用已有依赖（`react`、`localforage`、浏览器 `fetch` / `crypto.subtle`），不修改根依赖。`apps/api` 不接入根 npm workspace，独立安装与构建，避免污染根 lockfile。

### 4.2 对上游文件的改动清单

只允许修改以下三个文件，且改动保持在接缝层面：

| 文件 | 改动内容 | 预估规模 |
|---|---|---|
| `tsconfig.base.json` | 增加 `@drawnix/cloud-sync` 路径映射一行 | +1 行 |
| `apps/web/src/main.tsx` | 把直接渲染 `<App />` 改为由 `CloudRoot` 组合 `App` | ~4 行 |
| `apps/web/src/app/app.tsx` | 增加可选的 `persistence` 属性注入，默认实现保持原 localforage 行为 | ~20–30 行 |

以下上游文件**不改动**：

- `packages/drawnix/**`（包括序列化、菜单、i18n、工具栏）
- `packages/react-board/**`、`packages/react-text/**`
- 根 `package.json`、`package-lock.json`
- 根 `Dockerfile`、`.github/workflows/**`
- 现有测试与 e2e 配置

### 4.3 接缝一：持久化端口注入（`apps/web/src/app/app.tsx`）

现状中 `App` 直接调用 `localforage` 读写 `main_board_content`、`main_board_tool_state`、`main_board_preference`。改为接受可选的持久化实现，不传时使用原有行为：

```ts
// packages/cloud-sync/src/ports.ts
export type AppValue = {
  children: PlaitElement[];
  viewport?: Viewport;
  theme?: PlaitTheme;
};

export interface AppPersistence {
  loadContent(): Promise<AppValue | null>;
  saveContent(value: AppValue): void;
  loadToolState(): Promise<Partial<DrawnixToolState> | null>;
  saveToolState(state: Partial<DrawnixToolState>): void;
  loadPreference(): Promise<MainBoardPreference | null>;
  savePreference(preference: MainBoardPreference): void;
}
```

`App` 的改动仅限：

- 导出 `AppPersistence` 相关类型在 `ports.ts`，`App` 组件签名改为 `App({ persistence = defaultPersistence })`；
- 原 `localforage.getItem/setItem` 调用替换为 `persistence.load*/save*`；
- 原 localforage 配置与默认实现保留在 `app.tsx`（或抽到同目录新文件），保证未注入时行为完全一致。

这样上游对 `App` 的任何功能改动都会正常合入，我们只在存储调用点有修改。

### 4.4 接缝二：组合入口（`apps/web/src/main.tsx`）

```tsx
import { CloudRoot } from '@drawnix/cloud-sync';
import App from './app/app';

root.render(
  <StrictMode>
    <CloudRoot App={App} />
  </StrictMode>
);
```

`CloudRoot` 负责：

- 构造面向当前活动文档的 `AppPersistence`，传给 `App`；
- 用 `key={activeDocumentId}` 挂载 `<App persistence={...} />`，切换文档时由 React 重新初始化整个编辑器；
- 渲染账号入口、文件列表、同步状态、冲突提示等云端 UI；
- 首次启动时读取上游遗留的 `main_board_content`，迁移为第一份本地文档（仅读取一次，不删旧 key）。

### 4.5 为什么不需要改 `packages/drawnix`

- 获取画布数据：`Drawnix` 已有 `onChange`，`App` 已将 `children/viewport/theme` 通过 `persistence.saveContent` 传出。
- 加载画布数据：通过 `CloudRoot` 的 `key` 切换让 `<Drawnix>` 重新挂载，`App` 的 `persistence.loadContent()` 返回目标文档内容，`Wrapper` 初始化时即可应用 `value/viewport/theme`。
- 序列化格式：`packages/cloud-sync/src/format.ts` 实现与 `.drawnix` 一致的 JSON 结构，并由单元测试与上游 `packages/drawnix/src/data/json.ts` 的输出做字段一致性对比。若未来上游格式变化，测试会先失败提醒适配，而不是悄悄产生不兼容数据。

### 4.6 合并上游的工作方式

- 保持 `upstream` remote 指向 `plait-board/drawnix`，日常从 `upstream/develop` 合并。
- 预计冲突只会出现在上表三个文件；每个接缝保持小块、无格式化噪音。
- 新功能尽量以新文件提交，不顺手格式化或重构上游文件。

## 5. 数据模型

### 5.1 服务端（PostgreSQL）

```sql
users
  id                uuid primary key
  username          citext unique not null   -- 大小写不敏感唯一，由后台预置
  password_hash     text not null             -- argon2id，由后台预置
  created_at        timestamptz not null
  updated_at        timestamptz not null
  -- 无注册、修改、删除用户信息的 API；账号仅通过数据库初始化脚本写入

sessions
  id                uuid primary key
  user_id           uuid not null references users
  device_name       text
  user_agent        text
  refresh_token_hash text not null
  expires_at        timestamptz not null
  revoked_at        timestamptz
  last_seen_at      timestamptz not null
  created_at        timestamptz not null

documents
  id                uuid primary key             -- 客户端生成
  owner_id          uuid not null references users
  name              text not null
  revision          integer not null default 1
  content           jsonb not null               -- .drawnix 数据结构
  content_hash      text not null                -- sha256
  size              integer not null
  last_device       text
  created_at        timestamptz not null
  updated_at        timestamptz not null
  deleted_at        timestamptz
  index (owner_id, updated_at)

document_revisions
  id                bigserial primary key
  document_id       uuid not null references documents
  revision          integer not null
  content           jsonb not null
  content_hash      text not null
  device_name       text
  created_at        timestamptz not null
  unique (document_id, revision)
```

说明：

- 文档 `id` 由客户端生成，离线新建也能同步且不会撞号。
- 版本表仅在内容变化时写入，同一文档设置写入节流并限制保留数量，避免内联图片导致存储膨胀；节流间隔与保留数量来自配置文件。
- 访问不属于当前用户的文档统一按 404 处理。

### 5.2 客户端本地（IndexedDB / localforage）

新增独立 store（不复用上游 `drawnix_store` 的文档 key）：

```
documents: Record<documentId, LocalDocument>
  LocalDocument = {
    id, name, content, contentHash,
    serverRevision,      // 上次同步成功的服务端版本，0 表示未上传
    dirty,               // 本地有未推送修改
    updatedAt, lastSyncedAt, lastDevice, deletedAt
  }

meta:
  activeDocumentId
  syncCursor           // 服务端增量拉取游标
  lastSyncAt
```

`tool_state`、`preference` 仍按设备保存在原 `drawnix_store`，不参与云同步。

### 5.3 配额与保留配置（可配置文件，不写死代码）

配置文件：`apps/api/config/app.config.json`（提交到仓库的默认值）；可通过环境变量 `APP_CONFIG_PATH` 指向自定义配置文件，启动时校验字段合法性，校验失败拒绝启动。业务代码统一从配置对象读取，不出现魔法数字。

```json
{
  "limits": {
    "documentMaxBytes": 10485760,
    "userMaxDocuments": 100,
    "userMaxTotalBytes": 524288000,
    "revisionMaxCount": 20,
    "revisionRetentionDays": 30,
    "revisionMinIntervalMinutes": 5,
    "trashRetentionDays": 30
  }
}
```

- `documentMaxBytes`：单文档内容上限（10 MB）。
- `userMaxDocuments` / `userMaxTotalBytes`：单用户文档数量与总容量上限（100 份 / 500 MB）。
- `revisionMaxCount` / `revisionRetentionDays`：版本表保留策略（最近 20 份且最多 30 天）。
- `revisionMinIntervalMinutes`：同一文档版本写入最小间隔。
- `trashRetentionDays`：回收站保留天数（30 天）。
- 清理任务（定期清理过期版本和回收站）的周期同样从配置读取。

## 6. 后端接口概要

统一约定：JSON 请求/响应；错误体 `{ code, message }`；认证使用 httpOnly refresh cookie + 短效 access token（内存保存，必要时通过刷新接口续期）。

### 6.1 认证

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | 用户名 + 密码登录，设置 refresh cookie |
| POST | `/api/auth/refresh` | 轮换 refresh token，返回新 access token |
| POST | `/api/auth/logout` | 注销当前会话 |
| GET | `/api/auth/me` | 当前登录用户信息（只读） |
| GET | `/api/auth/sessions` | 当前用户已登录设备列表 |
| DELETE | `/api/auth/sessions/:id` | 下线指定设备会话 |

不提供注册、修改用户信息、修改密码、忘记密码、注销账号接口。用户账号由后台数据库初始化脚本预置（用户名、argon2id 密码哈希写入 `users` 表），修改账号只能由管理员直接操作数据库后重启/刷新会话。密码使用 argon2id 哈希；refresh token 仅存哈希；登录接口做限流。用户名不区分大小写唯一。

### 6.2 文档

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/documents?since=&limit=` | 增量返回当前用户的文档元数据 |
| POST | `/api/documents` | 新建文档（id 客户端生成） |
| GET | `/api/documents/:id` | 读取文档内容 |
| PUT | `/api/documents/:id` | 更新名称/内容，携带 `base_revision` 乐观锁 |
| DELETE | `/api/documents/:id` | 软删除 |
| POST | `/api/documents/:id/restore` | 从回收站恢复 |

`PUT` 使用条件更新：`WHERE id = $1 AND owner_id = $2 AND revision = $3`。影响行数为 0 时返回 `409` 及当前 `current_revision`；内容校验失败返回 `422`；超出大小/配额返回对应错误码。

错误码枚举：`AUTH_INVALID_CREDENTIALS`、`DOC_CONFLICT`、`DOC_TOO_LARGE`、`QUOTA_EXCEEDED`、`VALIDATION_ERROR`、`RATE_LIMITED`。

## 7. 同步引擎设计

### 7.1 推送

1. `persistence.saveContent` 写入本地文档后标记 `dirty`，通知同步引擎。
2. 去抖约 3 秒推送，最长约 30 秒强制推送一次；每次推送前计算内容哈希，未变化则跳过。
3. `PUT /api/documents/:id { name, content, base_revision: serverRevision }`。
4. 成功（200）：更新 `serverRevision`、`dirty=false`、`lastSyncedAt`。
5. 冲突（409）：进入冲突处理。
6. 页面隐藏或关闭前（`visibilitychange` / `pagehide`）执行一次 flush（`keepalive`）。
7. 同一文档同一时间只允许一个推送请求在途，期间的修改合并到下一次推送。

### 7.2 拉取

触发时机：

- 登录成功、窗口重新获得焦点；
- 页面可见时每 60 秒轮询一次，带 `since` 游标仅拉元数据；
- 推送成功后顺手拉取一次元数据；
- 用户点击“立即同步”。

服务端 `serverRevision` 大于本地且本地不脏时，拉取内容并覆盖本地；本地脏时按冲突处理。

### 7.3 冲突处理（保留双方）

1. 收到 409 或拉取发现远端更新而本地 `dirty`。
2. 把本地版本另存为新文档（新客户端 UUID，按产品确认的冲突命名规则命名），并标记为待同步。
3. 用服务端版本更新原文档本地内容并清除其 `dirty`。
4. 弹出冲突提示，提供三种选择：保留云端、保留本地、两者都保留（默认）。选择保留本地时把副本内容推回原文档并清理副本。
5. 服务端保留的 `document_revisions` 可作为进一步恢复的兜底。

### 7.4 状态

同步状态由引擎暴露给 UI：

`unauthenticated` / `synced` / `syncing` / `dirty` / `offline` / `error`。

## 8. 本地多文档与旧数据迁移

1. 首次启动：从 `drawnix_store` 读取 `main_board_content`，若存在且本地文档为空，则创建一份文档；旧 key 保留不删除，迁移可重入。
2. 文件列表操作全部作用于本地文档 Store，并由同步引擎逐份上传。
3. 登录后进入文件列表页面；未登录时只显示登录页面。
4. 退出登录时默认保留本机缓存。

## 9. 页面与 UI 集成

- 采用三个独立页面，通过浏览器路径切换（`/login`、`/files`、`/editor/:docId`）：
  1. **登录页**：完整页面居中卡片，用户名 + 密码，无注册/忘记密码入口。
  2. **文件列表页**：顶部品牌与账号/同步状态；文件网格卡片、搜索、新建、重命名、复制、删除；卡片基于文档内容渲染矢量缩略图（思维导图/图形/文字/箭头/图片）；回收站标签页支持恢复与彻底删除。
  3. **编辑/新建页**：渲染上游官方 `App` 默认编辑器页面，仅保留一个精简的返回文件列表/同步状态浮动工具条；不改变官方画布和工具栏布局。
- 冲突弹窗在编辑页或文件页同步发现冲突时弹出。
- 视觉贴合现有设计风格：沿用扁平圆角、浅色/深色主题、桌面与移动端响应式布局。
- 文案独立放在 `packages/cloud-sync/src/i18n`，由 fork 自行编写维护，不修改上游 `translations` 文件；默认提供中文与英文，其余语言按上游语言列表回退中文。

## 10. 运行形态与端口（第一版：本地开发，不做 Docker）

- 单入口端口：浏览器只访问前端端口（开发期默认 `http://localhost:7200`），前端通过代理把 `/api` 转发到后端内部端口（如 `3000`），Cookie 同源，不存在跨域。
- 开发启动：`scripts/dev-cloud.mjs` 同时拉起 `apps/api`（tsx watch）与前端 Vite 开发服务，后者使用新增的 `apps/web/vite.cloud.config.ts`（继承上游 `vite.config.ts` 并只追加 `server.proxy['/api']`），不修改上游 `vite.config.ts`。
- 首次准备：准备本地 PostgreSQL，在 `apps/api` 执行 `npm install`，配置 `.env` 的 `DATABASE_URL` / `SESSION_SECRET`，执行 `npm run migrate` 与 `npm run seed:user -- <用户名> <密码>`，然后在仓库根目录执行 `node scripts/dev-cloud.mjs`，浏览器访问 `http://localhost:7200`。
- 前端构建产物由后端在生产模式下统一托管（Fastify 静态文件插件），继续只暴露一个端口；开发期不依赖 Nginx。
- 环境变量：`DATABASE_URL`、`SESSION_SECRET`、`ACCESS_TOKEN_TTL`、`REFRESH_TOKEN_TTL`、`WEB_DIST_DIR`、`APP_CONFIG_PATH` 等，本地放入 `apps/api/.env`（不提交）；配额与保留策略放在 `apps/api/config/app.config.json`（可配置文件，见 5.3）。采用用户名密码登录，不依赖邮件服务。
- 数据备份：直接备份 PostgreSQL（`pg_dump`）。
- **后续阶段**再封装 Docker：`docker-compose.yml` 包含 `postgres` 和 `app`（构建前端 + 运行 API/静态托管）两个服务，只向外暴露 app 的一个端口。

## 11. 测试策略

- `packages/cloud-sync` 单元测试：格式编解码与上游输出一致性、哈希、本地 Store、同步引擎（去抖、跳过无变化推送、409 冲突、离线重试）。
- `apps/api` 集成测试：认证流程、会话轮换、文档 CRUD、乐观锁、越权访问返回 404、配额与校验。
- e2e（新增测试文件，不改上游现有测试）：登录、新建/打开/重命名/删除、两个浏览器上下文之间的同步、冲突保留双方。
- 合并上游后 CI 必须全部通过，格式一致性测试用于捕获上游 `.drawnix` 格式变化。

## 12. 实施阶段

| 阶段 | 内容 | 交付物 |
|---|---|---|
| 1 | 本地多文档、文件列表、持久化端口接缝、旧数据迁移 | 无后端也能管理多个文件 |
| 2 | 后端认证、文档 API、Postgres schema、账号种子脚本、登录 UI、单端口开发脚本 | 可登录、可云端存列表 |
| 3 | 同步引擎、状态指示、冲突保留双方、e2e | 自动同步完整可用 |
| 4（后续） | Docker 封装：postgres + app，仅暴露一个端口 | 一键部署 |

## 13. 已确认事项

- 预置账号：由后台种子脚本写入数据库（如 `npm run seed:user -- <用户名> <密码>`，生成 argon2id 哈希后 upsert 到 `users` 表），无任何 HTTP 用户管理接口；不做注册与忘记密码。
- 配额与保留：默认单文档 ≤ 10 MB，单用户 ≤ 100 份文档 / 500 MB，版本表保留最近 20 份且最多 30 天，回收站保留 30 天；这些值统一放在可配置文件 `apps/api/config/app.config.json` 中，可通过 `APP_CONFIG_PATH` 覆盖，不写死在代码里。
- 文案与视觉：云端 UI 文案由 fork 自行编写，界面贴合上游现有设计风格。
- 端口：前后端共用一个对外端口；第一版本地开发运行，不做 Docker，后续再封装（容器只对外暴露一个端口）。
- 设备级设置（工具状态、语言、导出偏好）不参与云同步。
- 自动保存并同步，不新增手动保存按钮；保留 `.drawnix` 导入导出。
