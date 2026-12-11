<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/skillet-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/brand/skillet-wordmark-light.svg" />
    <img alt="Skillet" src="./assets/brand/skillet-wordmark-light.svg" height="64" />
  </picture>
</p>

<p align="center">Skillet is an open-source, self-hostable registry for structured Agent Skill packages.</p>

<p align="center"><a href="./README.md"><strong>English</strong></a> · <a href="./README.zh-CN.md">简体中文</a></p>

<p align="center"><a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a> <img src="https://img.shields.io/badge/status-work%20in%20progress-orange.svg" alt="Work in progress" /></p>

## Project status

Skillet is currently spec-first. The repository contains [`docs/requirements.md`](./docs/requirements.md) and brand assets, with no application code or deployment files yet. The package layout and HTTP request below preview the planned v1.0 contract.

## Core capabilities

The v1.0 specification defines these registry capabilities:

- Every skill uses a unique `@namespace/slug` identifier and a deterministic `skillet-v1` SHA-256 package hash from normalized paths, modes, and bytes.
- Authors edit file trees in the browser or import and export ZIP archives with byte-exact content and `0644` or `0755` modes.
- Published versions require an unused `MAJOR.MINOR.PATCH` semantic version, stay immutable, and let owners roll `latest` back to any non-deprecated version.
- Clients fetch published skills from read-only `/api/v1` endpoints with an OpenAPI 3.1 document and `skl_pat_` read tokens.
- Better Auth provides username-and-password sign-in alongside configurable signup controls and admin account governance.

## Package format and API preview

Each skill package is a directory tree with `SKILL.md` at the root, where `name` matches `slug` without the `@namespace/` prefix.

```text
code-review/
├── SKILL.md          # YAML frontmatter and instructions
├── scripts/
│   └── lint.sh       # Executable file stored as 0755
├── references/
│   └── checklist.md  # Regular file stored as 0644
└── assets/
    └── diagram.png   # Stored byte-for-byte
```

Planned read-only clients fetch a version manifest, raw file, or ZIP archive over `/api/v1`:

```bash
curl -s https://skillet.example.com/api/v1/skills/alice/code-review/versions/latest
```

Read [`docs/requirements.md`](./docs/requirements.md) for full `/api/v1` endpoint specifications, `skillet-v1` hash rules, and configuration rules.

## Repository contents and tech stack

This repository contains these files and directories:

- [`docs/requirements.md`](./docs/requirements.md) defines the v1.0 product requirements in Chinese.
- [`assets/brand/`](./assets/brand/) stores the SVG wordmarks, app icons, favicons, and PNG renders.
- [`LICENSE`](./LICENSE) contains the MIT license text.

The planned stack uses Next.js 16, tRPC, Drizzle ORM, PostgreSQL, Better Auth, S3-compatible object storage, and Docker Compose.

## License

Skillet is licensed under the [MIT License](./LICENSE).
