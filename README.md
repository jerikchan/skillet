<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/skillet-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/brand/skillet-wordmark-light.svg" />
    <img alt="Skillet" src="./assets/brand/skillet-wordmark-light.svg" height="64" />
  </picture>
</p>

<p align="center">
  <strong>Open-source, self-hostable Agent Skill Registry.</strong><br />
  Publish, version, verify, and serve structured Agent Skill packages with zero heavy overhead.
</p>

<p align="center">
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/status-work%20in%20progress-orange.svg" alt="Status: Work in Progress" />
  <a href="./docs/requirements.md"><img src="https://img.shields.io/badge/PRD-v1.0-18181b.svg" alt="PRD v1.0" /></a>
</p>

> [!NOTE]
> **Early Development (README-Driven / Spec-First):** Skillet is currently being built from 0 to 1. The v1.0 product specification is finalized in [`docs/requirements.md`](./docs/requirements.md); the technical design (`docs/design.md`) and application implementation are next. The Quick Start and API examples below define the target v1.0 experience.

---

## Why Skillet?

Agent Skills have outgrown single prompt snippets — they are structured folder packages (`SKILL.md`, scripts, references, and assets) that need reliable versioning and distribution.

- **Plain Git repos** work for engineers, but lack package validation, tag-based discovery, deterministic package hashes, and clean read-only consumption APIs for plugins and agents.
- **Enterprise artifact registries** (Harbor, Nexus, Artifactory) bring heavy org hierarchies, complex RBAC, and approval gates that slow down individuals, open-source communities, and small teams.

**Skillet** sits in the sweet spot: ready to run as a public open-source registry on the internet **or** self-hosted in one command, with strict immutability and a clean HTTP contract.

---

## Key Features

- **Unified `@namespace/slug` Addressing** — Every Skill lives at `@namespace/slug` (e.g. `@alice/code-review`), preventing global name squatting on public deployments while staying naturally extensible to team namespaces.
- **Structured Package Validation & Deterministic Hash (`skillet-v1`)** — Validates Agent Skills layout (`SKILL.md` YAML frontmatter, byte-exact storage, normalized `0644`/`0755` modes, zip-slip & size protection) and computes a cross-platform `sha256:<hex>` package hash.
- **Immutable Publishing & Instant Rollback** — Strict 3-part SemVer (`MAJOR.MINOR.PATCH`), immutable published snapshots, one-click `latest` pointer rollback, version deprecation, and safe archiving (published skills are never hard-deleted so downstream consumers never break).
- **Web Editor + Cross-Platform ZIP Import/Export** — Edit file trees in the browser or import/export ZIP archives (auto-ignoring `.DS_Store` / `__MACOSX/`, stripping single wrapper folders, and offering explicit name-alignment confirmation when remixing another author's Skill).
- **Standardized Read-Only `/api/v1` & OpenAPI 3.1** — Public read by default (or switchable to authenticated-only read via an instance flag), scoped read-only Personal Access Tokens (`skl_pat_`), and full OpenAPI 3.1 schema.
- **Lightweight Auth & Safe Account Lifecycle** — Multi-mode sign-in via Better Auth (username/email + password and OAuth like GitHub), minimal admin governance, and one-click account deletion that auto-archives published Skills and permanently locks the deleted `@handle` against revival hijacking.

---

## How It Looks

### 1. Skill Package Layout

Every Skill package is a standard directory tree with `SKILL.md` at its root (`name` matches `slug`, without the `@namespace/` prefix):

```text
code-review/
├── SKILL.md          # YAML frontmatter (name, description, optional metadata) + instructions
├── scripts/
│   └── lint.sh       # Executable bit preserved as 0755
├── references/
│   └── checklist.md  # Regular file preserved as 0644
└── assets/
    └── diagram.png   # Stored byte-for-byte
```

### 2. Consuming via `/api/v1`

Fetch the `latest` version manifest (or pin an exact SemVer like `1.2.0`):

```bash
# Public read mode (no token required)
curl -s https://your-skillet-host/api/v1/skills/alice/code-review/versions/latest

# Authenticated mode (or with a read-only Personal Access Token)
curl -s -H "Authorization: Bearer skl_pat_xxxxxxxx" \
  https://your-skillet-host/api/v1/skills/alice/code-review/versions/latest/archive.zip \
  -D - -o code-review.zip
```

Available read-only endpoints:

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/skills` | Paginated listing and search of published Skills |
| `GET` | `/api/v1/skills/:namespace/:slug` | Skill metadata, `latest` pointer, and published versions |
| `GET` | `/api/v1/skills/:namespace/:slug/versions/:ref` | Version manifest, parsed frontmatter, file list, and `packageHash` |
| `GET` | `/api/v1/skills/:namespace/:slug/versions/:ref/files/*path` | Raw single file content |
| `GET` | `/api/v1/skills/:namespace/:slug/versions/:ref/archive.zip` | Downloadable ZIP with `X-Skill-Package-Hash` header |
| `GET` | `/api/v1/openapi.json` | OpenAPI 3.1 specification |

---

## Quick Start (Target v1.0 Self-Hosting)

> **Note:** Executable application files and `compose.yaml` are coming in upcoming milestones.

```bash
git clone https://github.com/<your-org>/skillet.git
cd skillet
cp .env.example .env
docker compose up --build
```

Core configuration variables planned for v1.0:

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | *(local compose PostgreSQL)* | PostgreSQL connection string |
| `S3_ENDPOINT` / `S3_BUCKET` | *(local compose MinIO)* | S3-compatible object storage (MinIO, AWS S3, R2, OSS) |
| `ACCESS_MODE` | `public` | `public` (anonymous read of published Skills) or `authenticated` (require login or PAT) |
| `ALLOW_SELF_SIGNUP` | `true` | Enable/disable open self-registration (supports optional allowlists) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | *(optional)* | Enable GitHub OAuth sign-in alongside account/password |

---

## Tech Stack & Documentation

**Planned Stack:** Next.js 16 · tRPC · Drizzle ORM · PostgreSQL · Better Auth · S3-Compatible Storage (MinIO) · Docker Compose

| Document | Purpose | Status |
|---|---|---|
| [`docs/requirements.md`](./docs/requirements.md) | Product Requirements Document (PRD v1.0 — scope, journeys, rules, acceptance criteria) | Ready for review |
| `docs/design.md` | Technical Design Document (architecture, schema, Better Auth, concurrency, caching) | Planned |
| [`assets/brand/`](./assets/brand/) | Official Skillet vector SVGs, favicons, multi-size PNGs, and studio icon renders | Ready |

---

## License

Released under the [MIT License](./LICENSE).
