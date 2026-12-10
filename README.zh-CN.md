<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/skillet-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/brand/skillet-wordmark-light.svg" />
    <img alt="Skillet" src="./assets/brand/skillet-wordmark-light.svg" height="64" />
  </picture>
</p>

<p align="center">
  <strong>开源、可自托管的轻量 Agent Skill Registry。</strong><br />
  为结构化 Agent Skill 包提供不可变发布、确定性校验与标准化只读分发，零重型门槛。
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/status-work%20in%20progress-orange.svg" alt="状态：开发建设中" />
  <a href="./docs/requirements.md"><img src="https://img.shields.io/badge/PRD-v1.0-18181b.svg" alt="PRD v1.0" /></a>
</p>

> [!NOTE]
> **早期建设中（文档驱动 / Spec-First）**：Skillet 当前处于从 0 到 1 的起步阶段。v1.0 产品需求文档已在 [`docs/requirements.md`](./docs/requirements.md) 定稿，接下来将推进技术设计（`docs/design.md`）与代码实现。下文的快速开始与接口示例为 v1.0 目标体验约定。

---

## 为什么做 Skillet？

如今可复用的 Agent Skill 已不再是一段孤立的提示词，而是包含 `SKILL.md`、脚本、参考文档与静态资源的**结构化文件夹包**。

- **直接用 Git 仓库托管**：对非研发不友好，缺少包规范校验、标签检索、确定性包哈希，以及面向插件与 Agent 的标准化只读拉取接口。
- **重型企业制品库（如 Harbor / Nexus）**：组织、权限与审批配置过于沉重，冷启动门槛过高，不适合个人创作者、开源社区或中小团队快速落地。

**Skillet** 定位在两者之间的甜点区：既可直接部署到公网做开源社区，也能一键私有化自托管，同时坚守**版本不可变**与**清晰只读契约**。

---

## 核心特性

- **统一 `@namespace/slug` 命名空间** — 每个 Skill 位于 `@namespace/slug` 下（如 `@alice/code-review`），彻底避免公网抢注好名字，同时天然平滑兼容未来扩展团队空间。
- **规范校验与确定性包哈希（`skillet-v1`）** — 校验 `SKILL.md` YAML frontmatter、逐字节原样存储、收敛 `0644`/`0755` 权限位、防路径穿越与压缩炸弹，并算出跨平台一致的 `sha256:<hex>` 包哈希。
- **不可变发布与一键回滚** — 严格三段语义化版本（`MAJOR.MINOR.PATCH`），发布后内容永久不可改，支持随时移动 `latest` 指针回滚、弃用旧版与安全归档（已发布 Skill 永不硬删，保护下游不断链）。
- **网页编辑 + 跨平台 ZIP 导入导出** — 支持网页直接维护文件树或上传 ZIP 全量替换草稿；自动忽略 `.DS_Store` / `__MACOSX/`、自动剥离单层包裹目录，二创导入他人不同名 Skill 时支持显式确认对齐包名。
- **标准化只读 `/api/v1` 与 OpenAPI 3.1** — 默认公开可读（也可一键切为受限只读模式），支持只读个人访问令牌（`skl_pat_`）并暴露完整 OpenAPI 3.1 规范。
- **轻量认证与安全账号注销** — 基于 Better Auth 支持多模式登录（用户名/邮箱 + 密码及 GitHub 等 OAuth），极简管理员治理；支持一键注销账号（立即作废会话与令牌、自动归档已发布 Skill、永久封存原 `@handle` 防抢注投毒）。

---

## 长什么样

### 1. 标准 Skill 包结构

每个 Skill 包是一棵根目录包含 `SKILL.md` 的文件树（`SKILL.md` 中的 `name` 对应 `slug`，不含 `@namespace/` 前缀）：

```text
code-review/
├── SKILL.md          # YAML frontmatter（name、description 及可选元数据）+ 说明正文
├── scripts/
│   └── lint.sh       # 可执行权限位保留为 0755
├── references/
│   └── checklist.md  # 普通文件权限位保留为 0644
└── assets/
    └── diagram.png   # 逐字节原样存储
```

### 2. 通过 `/api/v1` 只读拉取

按 `latest` 或精确版本号（如 `1.2.0`）拉取清单与整包：

```bash
# 公开可读模式（免凭据直接读取）
curl -s https://your-skillet-host/api/v1/skills/alice/code-review/versions/latest

# 受限模式（或携带只读个人令牌下载整包并核对包哈希）
curl -s -H "Authorization: Bearer skl_pat_xxxxxxxx" \
  https://your-skillet-host/api/v1/skills/alice/code-review/versions/latest/archive.zip \
  -D - -o code-review.zip
```

只读 API 端点一览：

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/v1/skills` | 分页列出与搜索已发布 Skill |
| `GET` | `/api/v1/skills/:namespace/:slug` | 读取 Skill 元数据、`latest` 指针与已发布版本列表 |
| `GET` | `/api/v1/skills/:namespace/:slug/versions/:ref` | 读取指定版本清单、frontmatter、文件列表与 `packageHash` |
| `GET` | `/api/v1/skills/:namespace/:slug/versions/:ref/files/*path` | 读取单个文件原始内容 |
| `GET` | `/api/v1/skills/:namespace/:slug/versions/:ref/archive.zip` | 下载版本 ZIP（响应头附带 `X-Skill-Package-Hash`） |
| `GET` | `/api/v1/openapi.json` | 返回 OpenAPI 3.1 规范文档 |

---

## 快速开始（v1.0 自托管目标体验）

> **提示**：应用代码与 `compose.yaml` 将在后续开发里程碑中落地。

```bash
git clone https://github.com/<your-org>/skillet.git
cd skillet
cp .env.example .env
docker compose up --build
```

v1.0 规划的核心配置项：

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `DATABASE_URL` | *(本地 Compose PostgreSQL)* | PostgreSQL 数据库连接串 |
| `S3_ENDPOINT` / `S3_BUCKET` | *(本地 Compose MinIO)* | S3 兼容对象存储（支持 MinIO、AWS S3、R2、阿里云 OSS） |
| `ACCESS_MODE` | `public` | `public`（游客免密只读已发布 Skill）或 `authenticated`（全站要求登录或 PAT） |
| `ALLOW_SELF_SIGNUP` | `true` | 是否开放自助注册（支持可选准入白名单） |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | *(可选)* | 配置后开启 GitHub OAuth 登录 |

---

## 技术栈与文档导航

**规划技术栈**：Next.js 16 · tRPC · Drizzle ORM · PostgreSQL · Better Auth · S3 兼容对象存储（MinIO）· Docker Compose

| 文档 | 用途 | 状态 |
|---|---|---|
| [`docs/requirements.md`](./docs/requirements.md) | 产品需求文档（PRD v1.0：产品定位、核心旅程、业务规则与验收标准） | 已就绪（待评审） |
| `docs/design.md` | 技术设计文档（系统架构、表结构、Better Auth 方案、并发与缓存设计） | 规划中 |
| [`assets/brand/`](./assets/brand/) | Skillet 官方矢量 SVG、Favicon、多尺寸 PNG 与高清 App Icon 渲染图 | 已就绪 |

---

## 开源协议

基于 [MIT License](./LICENSE) 开源。
