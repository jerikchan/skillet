<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/skillet-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/brand/skillet-wordmark-light.svg" />
    <img alt="Skillet" src="./assets/brand/skillet-wordmark-light.svg" height="64" />
  </picture>
</p>

<p align="center">Skillet 是一个开源、可自托管的结构化 Agent Skill 包注册表。</p>

<p align="center"><a href="./README.md">English</a> · <a href="./README.zh-CN.md"><strong>简体中文</strong></a></p>

<p align="center"><a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT 开源协议" /></a> <img src="https://img.shields.io/badge/status-work%20in%20progress-orange.svg" alt="开发中" /></p>

## 项目状态

Skillet 当前处于 Spec-First 规格阶段。仓库包含 [`docs/requirements.md`](./docs/requirements.md) 与品牌资产，尚未提交应用代码或部署文件。下文的包结构与 HTTP 请求用于预览 v1.0 规划契约。

## 核心能力

v1.0 规格定义了以下注册表能力：

- 每个 Skill 使用全局唯一的 `@namespace/slug` 标识，并基于规范化路径、权限位与文件字节生成确定性 `skillet-v1` SHA-256 包哈希。
- 作者可在浏览器中编辑文件树，或导入与导出保留原始字节及 `0644`、`0755` 权限位的 ZIP 压缩包。
- 已发布版本须使用未曾使用过的 `MAJOR.MINOR.PATCH` 语义化版本号且发布后不可修改，所有者可将 `latest` 回滚到任意未弃用版本。
- 客户端通过只读 `/api/v1` 接口拉取已发布 Skill，接口附带 OpenAPI 3.1 文档并支持 `skl_pat_` 只读令牌。
- Better Auth 提供密码与 OAuth 登录，配合可配置的注册准入控制与管理员账号治理。

## 包格式与 API 预览

每个 Skill 包是一棵根目录包含 `SKILL.md` 的文件树，其中的 `name` 与 `slug` 一致且不含 `@namespace/` 前缀。

```text
code-review/
├── SKILL.md          # YAML frontmatter 与说明正文
├── scripts/
│   └── lint.sh       # 可执行文件，权限位保存为 0755
├── references/
│   └── checklist.md  # 普通文件，权限位保存为 0644
└── assets/
    └── diagram.png   # 按原始字节存储
```

规划中的只读客户端通过 `/api/v1` 拉取版本清单、单个文件或 ZIP 压缩包：

```bash
curl -s https://skillet.example.com/api/v1/skills/alice/code-review/versions/latest
```

完整的 `/api/v1` 端点规范、`skillet-v1` 哈希规则与配置规则见 [`docs/requirements.md`](./docs/requirements.md)。

## 仓库内容与技术栈

本仓库包含以下文件与目录：

- [`docs/requirements.md`](./docs/requirements.md) 定义了中文版 v1.0 产品需求规格。
- [`assets/brand/`](./assets/brand/) 存放 SVG 字标、应用图标、Favicon 与 PNG 渲染图。
- [`LICENSE`](./LICENSE) 包含 MIT 开源协议文本。

规划的技术栈为 Next.js 16、tRPC、Drizzle ORM、PostgreSQL、Better Auth、S3 兼容对象存储与 Docker Compose。

## 开源协议

Skillet 基于 [MIT License](./LICENSE) 开源。
