<p align="center">
  <picture>
    <source
      media="(prefers-color-scheme: dark)"
      srcset="./assets/brand/skillet-wordmark-dark.svg"
    >
    <source
      media="(prefers-color-scheme: light)"
      srcset="./assets/brand/skillet-wordmark-light.svg"
    >
    <img
      alt="Skillet"
      src="./assets/brand/skillet-wordmark-light.svg"
      height="64"
    >
  </picture>
</p>

<p align="center">
  Skillet 是一个开源、可自托管的结构化 Agent Skill 包注册表。
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

## 项目状态

v1.0 产品范围已确认。当前工作树包含 Next.js、Better Auth、PostgreSQL、Drizzle 和 tRPC 应用脚手架，注册表业务和完整部署验收待实现。Docker Compose 为首发部署目标，Cloudflare Workers 支持将在后续按兼容和实机证据推进。

- [产品需求文档](docs/requirements.md)
- [技术设计文档](docs/design.md)

## 规划能力

- 作者上传完整 ZIP 或文件夹，自动校验、预览及修正 `SKILL.md`，确认后发布不可变版本。
- 人或 Agent 可通过 `@namespace/slug` 搜索和检查 Skill，选择固定版本下载，按 `skillet-v1` SHA-256 清单校验完整性。
- 发布者可回退 `latest`、弃用历史版本和归档。管理员可撤回具体危险版本或整包下架，保留发布身份及审计记录。
- 支持公开与受控实例访问、用户名密码、管理员开户、只读 PAT 和 `/api/v1` OpenAPI 3.1 接口。

## 包结构与客户端契约预览

Agent Skill 为根目录包含 `SKILL.md` 的文件树，根目录名与 frontmatter `name`、Skillet slug 一致。

```text
code-review/
├── SKILL.md
├── scripts/
│   └── lint.sh
├── references/
│   └── checklist.md
└── assets/
    └── diagram.png
```

以下为规划接口。客户端先解析默认版本的清单，再使用清单返回的固定版本 URL 下载并验证内容。

```bash
curl https://skillet.example.com/api/v1/skills/alice/code-review/versions/latest
```

开发脚手架的安装和启动说明见 [English README](README.md)。完整首发环境与实现验收见技术设计。

## 开源协议

Skillet 基于 [MIT License](LICENSE) 开源。
