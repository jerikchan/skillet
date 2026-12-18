# Skillet v1.0 技术设计

[产品需求](requirements.md) 定义用户目标、状态和业务规则。本文定义数据结构、写入协议、包格式、权限、接口契约和部署验收。

## 1. 系统架构

首发是一个可以自托管的模块化 Web 应用。Next.js App Router 处理网页、公开 HTTP 和内部 RPC。所有入口共用领域服务的命令及查询；PostgreSQL 是身份、状态及发布记录的权威数据源，私有 S3 服务保存不可变 ZIP 快照。运行时采用 Node.js + Docker Compose，后续 Workers 通过环境适配层接入同一业务逻辑。

```mermaid
flowchart LR
    U[浏览器] --> W[Next.js Web]
    C[Agent / 安装器] --> R[只读 REST /api/v1]
    W --> T[内部 tRPC / 上传与会话 HTTP]
    W --> Q[领域查询]
    T --> S[领域命令]
    R --> Q
    Q --> A[认证与授权]
    S --> A
    S --> P[包解析 / 校验 / 哈希]
    A --> D[(PostgreSQL)]
    Q --> D
    S --> D
    S --> O[(私有 S3 ZIP 快照)]
    Q --> O
    M[初始化与维护进程] --> D
    M --> O
```

| 模块             | 职责                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`       | 路由、表单、页面数据、会话 cookie 及 HTTP 传输适配、响应头、配置装配。React 页面不直接执行 SQL 或签名对象 URL            |
| `packages/api`   | 用例、领域规则、授权策略、命令/查询和包校验。内部 tRPC 与公开 REST 调用同一查询函数                                      |
| `packages/auth`  | Better Auth 配置、原生用户名认证适配、事务内账号与会话操作。Skillet 账号生命周期由领域命令协调                           |
| `packages/db`    | Drizzle schema、migration、事务与锁、数据库及对象存储访问的基础设施适配。对象访问仅接收受权查询解析出的内部 snapshot key |
| `packages/ui`    | shadcn/ui 基础组件                                                                                                       |
| 初始化和维护入口 | 同一镜像及领域代码，迁移、管理员 bootstrap、私有 bucket 准备、过期会话和对象回收                                         |

包验证、哈希、版本比较及权限判断使用明确的输入结构，避免依赖 Next 请求类型、全局数据库连接或 Node 文件路径。公开接口将业务错误转换为规范 HTTP 响应。内部 RPC 复用相同错误码。首发无外部消息队列、独立搜索服务或共享缓存依赖。

### 1.1 架构选型

| 设计                                       | 选择依据                                                                                                                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 单应用与统一领域服务                       | 共享认证、查询与事务规则，支持 Web、公共 REST 和内部 RPC，降低自托管的部署依赖。固定包限额和限流控制单应用的文件处理负载                                                                                 |
| PostgreSQL + 每快照一个私有 S3 STORE ZIP   | PostgreSQL 保证发布、指针和权限状态的事务一致性。大规模包内容保存在独立对象存储，一次下载一个 ZIP，单文件按字节范围读取；独立 key 避免跨快照去重与引用清理冲突。以预留、校验、绑定和回收协议保证引用可靠 |
| Better Auth 与账号领域事务                 | 复用用户名登录、密码哈希和 session；由业务入口控制账号准入，并在同一数据库事务内处理账号生命周期和凭证撤销                                                                                               |
| 短期待发布会话、不可变 Release、独立可见性 | 正式发布创建永久标识，默认版本指针支持回滚，撤回与整包下架独立控制读取，当前权限由权威数据实时判断                                                                                                       |
| 规范化归档与逻辑文件哈希                   | 统一安全路径、权限位和文件字节，独立于压缩时间戳的确定性哈希允许客户端使用任意 ZIP 工具校验内容；单对象 STORE ZIP 支持文件范围读取                                                                       |
| Docker Compose 首发                        | 容器化 PostgreSQL、私有 S3、初始化和维护具有明确部署及恢复边界，业务和基础设施适配分离可支持后续 Workers                                                                                                 |

数据库事务、Better Auth 事务组合、私有 S3 的条件写入与范围读取、ZIP 字节及权限位往返、逻辑文件哈希和最大包处理路径已通过独立机制验证。完整产品验收以第 9 章为准。

## 2. 领域数据与数据库

### 2.1 实体关系

```mermaid
erDiagram
    ACCOUNT ||--o{ SKILL : owns
    ACCOUNT ||--o{ PENDING_UPLOAD : stages
    ACCOUNT ||--o{ PAT : owns
    ACCOUNT ||--o{ SESSION : authenticates
    ACCOUNT o|--o{ AUDIT_EVENT : acts
    SKILL ||--|{ RELEASE : contains
    SKILL o|--o{ PENDING_UPLOAD : targets_existing
    SNAPSHOT ||--o{ SNAPSHOT_FILE : describes
    SNAPSHOT ||--o| RELEASE : released_as
    SNAPSHOT ||--o| PENDING_UPLOAD : pending_as
    SKILL o|--o| RELEASE : latest
    ACCOUNT ||--o{ SNAPSHOT : storage_owner
```

关系图中的 Snapshot 是已验证文件树的存储单位。任一 snapshot 最多关联一个待发布会话或一个 Release。发布将待发布引用消费并移交给 Release。不会跨用户、版本或会话共享同一对象。暂存中的 Snapshot 尚无对用户可读的关联。

### 2.2 表与约束

所有业务主键采用 UUID；Better Auth 现有账号、账户及 session 主键保留其 text ID。公共 Skill ID 是 `@namespace/slug`，UUID 仅用于内部管理。新业务时间字段为 `timestamptz(3)`，UTC。状态、mode、版本数字、长度、必填项及唯一性由 DB 约束保护。类型在下表中固定，`?` 表示可空。

| 表                                   | 必需字段与类型                                                                                                                                                                                                                                                                                                                                            | 约束及索引                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`（扩展现有 Better Auth 表）    | `id text`、`username text`、`name text`、`email text`、`role enum(user,admin)`、`status enum(active,banned,deleted)`、`must_change_password bool`、`deleted_at timestamptz?`、Better Auth 时间字段                                                                                                                                                        | username 唯一非空，规范化且不可改；email 唯一。单管理员部分 unique index `WHERE role='admin'`。管理员必 active 且无需强制改密；deleted 必有 deleted_at；索引 status                                                                                                                                                                                                                                      |
| `account`, `session`, `verification` | 保留 Better Auth 生成字段及关系                                                                                                                                                                                                                                                                                                                           | credential 账号每 user 恰一条（账号未注销时），`provider_id='credential'`；为 `(provider_id, user_id)` 建唯一约束。session token 唯一，按 user_id 和 expires_at 索引                                                                                                                                                                                                                                     |
| `skill`                              | `id uuid`、`owner_id text`、`slug text`、`status enum(active,archived,suspended)`、`latest_release_id uuid?`、`revision bigint`、`created_at`、`last_published_at`、`suspension_reason enum?`、`suspended_at?`                                                                                                                                            | owner FK user，`UNIQUE(owner_id,slug)`；`slug`、owner 不可变；`revision >=1`；最近发布时间 `(last_published_at DESC,id DESC)` 部分索引（active AND latest 非空），治理列表 status 索引；`(id,latest_release_id)` 复合 FK 引用 `release(skill_id,id)`                                                                                                                                                     |
| `release`                            | `id uuid`、`skill_id uuid`、`snapshot_id uuid`、`major int`、`minor int`、`patch int`、`release_notes text`、`published_at`、`deprecated_at?`、`withdrawn_at?`、`withdrawal_reason enum?`                                                                                                                                                                 | FK skill、snapshot；`UNIQUE(skill_id,major,minor,patch)`、`UNIQUE(skill_id,id)`、snapshot 唯一；三个 int 非负；撤回时间与原因一起存在；索引按 skill/version 降序。版本字符串由三个数字生成                                                                                                                                                                                                               |
| `pending_upload`                     | `id uuid`、`owner_id text`、`target_skill_id uuid?`、`target_slug text?`、`base_skill_revision bigint?`、`base_release_id uuid?`、`snapshot_id uuid`、`revision bigint`、`created_at`、`expires_at`                                                                                                                                                       | owner FK，target Skill 可空（新建意图）；若非空，target_slug 等于 Skill.slug，base_revision 非空，base_release_id 为创建/确认时的 latest（可空），引用同 Skill 历史版本；snapshot 唯一，`revision>=1`；索引 owner/expiry、target_skill、expires_at                                                                                                                                                       |
| `snapshot`                           | `id uuid`、`owner_id text`、`object_key text`、`status enum(reserved,pending,released,garbage,deleting,deleted)`、`archive_root text?`、`archive_size bigint`、`archive_sha256 char(64)?`、`package_hash text?`、`file_count int?`、`total_bytes int?`、`metadata_json jsonb?`、`issues_json jsonb?`、`created_at`、`lease_until?`、`delete_attempts int` | key 唯一且永久不复用；正长度，hash 格式；reserved/pending/released 必有 archive_root/hash/file_count/total_bytes/issues 元数据；file_count 0..200，total_bytes 0..5 MiB；garbage/deleting/deleted 仅保留 key、ID、owner、archive_size/回收时间及重试账务，其余置 null；索引 owner/status、status/lease_until。metadata 仅为已知字段投影；issues 只存结构化安全错误及警告。release 对应快照必通过发布校验 |
| `snapshot_file`                      | `snapshot_id uuid`、`path text`、`size int`、`mode smallint`、`sha256 char(64)`、`offset bigint`                                                                                                                                                                                                                                                          | PK `(snapshot_id,path)`；FK snapshot；size 0..1 MiB；mode 为十进制 420/493（API 为字符串 0644/0755）；offset 非负且 `offset+size<=archive_size` 由生成校验；按 UTF-8 字节顺序输出                                                                                                                                                                                                                        |
| `pat`                                | `id uuid`、`owner_id text`、`name text`、`token_hash char(64)`、`created_at`、`expires_at?`、`revoked_at?`、`last_used_at?`                                                                                                                                                                                                                               | FK user，hash 唯一，owner/expiry/revoked 索引；有效条件见 §5；终态撤销                                                                                                                                                                                                                                                                                                                                   |
| `audit_event`                        | `id uuid`、`occurred_at`、`actor_id text?`、`action enum`、`target_type enum`、`target_id text`、`skill_id uuid?`、`summary jsonb`                                                                                                                                                                                                                        | actor_id FK user 或系统操作时 null；skill 可空；按 `(occurred_at DESC,id DESC)`、`(skill_id,occurred_at DESC,id DESC)`；应用角色只可 INSERT/SELECT                                                                                                                                                                                                                                                       |
| `command_receipt`                    | `actor_id text`、`key uuid`、`operation text`、`input_hash char(64)`、`result jsonb`、`created_at`                                                                                                                                                                                                                                                        | PK `(actor_id,key)`；结果仅存目标 ID/版本/修订/状态确认等安全变更标识，不缓存文件/元数据/哈希 DTO；密码、PAT、cookie 不进入指纹/结果；24 小时内幂等。正式版本本身永久唯一                                                                                                                                                                                                                                |
| `storage_budget`                     | 单例 `id=1`                                                                                                                                                                                                                                                                                                                                               | 事务锁，用于额度预留、确认删除及统计；用 snapshot 状态聚合字节数，避免双写计数漂移                                                                                                                                                                                                                                                                                                                       |
| `rate_bucket`                        | `bucket_key text`、`window_start timestamptz`、`count int`、`expires_at`                                                                                                                                                                                                                                                                                  | PK `(bucket_key,window_start)`，atomic upsert；expires_at 索引，维护清理                                                                                                                                                                                                                                                                                                                                 |

`skill.revision` 及 `pending_upload.revision` 使用数据库整数单调递增，API 序列化为十进制字符串，避免 JS 大整数精度丢失。`metadata_json` 由受控类型生成，保存 known fields；issue/warning 的 code、path、field（短字符串）、message，不保存整个文件或潜在秘钥值。

### 2.3 状态约束和可派生属性

Release 状态从时间字段派生，`withdrawn_at != null` 为 withdrawn，否则 `deprecated_at != null` 为 deprecated，其余 available。撤回可覆盖弃用状态，时间不可清空。公开目录条件恒为 `skill.status='active' AND latest_release_id IS NOT NULL`，默认指针只可指向同一 Skill 的 available Release。历史最高版号为全部 Release 数字元组的最大值。最近发布时间只在发布时更新。

Skill.latest_release_id 采用 `DEFERRABLE INITIALLY DEFERRED` 复合 FK；skill/release 的 INSERT/UPDATE 使用延迟 constraint trigger，在提交时检查同 Skill Release 数、available 数及 latest 指针。snapshot/pending_upload/release 的引用变化采用同样的 deferred constraint trigger，基于受影响 snapshot ID 校验提交态关联与状态。release、skill 和 released snapshot/file 的不可变字段由 DB BEFORE trigger 及运行角色权限保护。账号跨表生命周期由单一事务命令及目标账号锁保证。所有下列不变量通过新增写入口集成测试覆盖。

- 每个 Skill 至少有一条 Release。非空 latest 指向同 Skill 的 available Release。若不存在任何 available Release，latest 为空；反之 latest 必有值。归档或整包下架不改变该关系。
- Release 对应 snapshot 的状态为 released，且同 owner；pending_upload 对应 snapshot 的状态为 pending，且 owner 相符。每个 pending/released snapshot 恰有一个相应引用。reserved/garbage/deleting/deleted 无业务引用。
- `pending_upload.target_skill_id` 存在时属于相同 owner，且该 Skill 处于 active。归档、下架、注销事务清理关联会话。
- 发布后 release 的身份、版本、snapshot、发布时间、发布说明不可变。released snapshot 的 key、文件元数据、hash 和文件内容不可变。pending 及 reserved snapshot 的内容不修改，替换或清理时整份解关联。数据库约束阻止 release 删除、Skill 标识修改，运行角色没有直接删除正式数据的权限。状态改变仅通过允许的命令。
- `user.status=deleted` 无 credential、session 或有效 PAT，无待发布会话，且所拥有 Skill 无 active 状态。墓碑不会被 auth 注册流程绕过。

### 2.4 数据库迁移

配置 username 插件与受保护附加字段，使用锁定版本的生成器维护 auth schema，并生成、审阅 SQL migration。业务 schema 使用独立文件并纳入 Drizzle 关系配置。生产执行 `migrate`，禁止以 `db:push` 替代迁移。迁移角色与运行角色区分权限。

空库直接应用 migration。若从仅包含邮箱认证的数据库迁移且存在账号，初始化须停止，提示运营者提供明确的 namespace 映射。迁移工具接受运营者准备的完整 `user_id,namespace` 映射，在备份后预检合法性、唯一性和保留名。保留既有 credential hash，设置内部邮箱及规范 name、普通角色、active 状态和 must_change_password=true，撤销旧 session；发现非 credential 认证、缺失映射或管理员名冲突，整次映射不提交。部署管理员按 §8 单独引导。登录只接受 namespace；映射后必须更改密码。旧密码不符合当前输入限额时由管理员重置临时密码。迁移后的账号统一使用 namespace 登录。

## 3. 应用命令、事务与存储

### 3.1 共享写入协议

事务隔离默认 READ COMMITTED。所有需要修改相同资源的命令按顺序锁 `storage_budget`（仅额度预留/回收）→ 目标 `user` 行 → `skill` 行 → `pending_upload` 行 → `snapshot` 行 → `pat` 等相关行。涉及多个账号 ID 或 Skill ID 时按 ID 升序加锁。管理员治理锁定 actor 和 target 两个账号，避免账号状态与管理员命令的竞争。与账号会话有关的命令在锁内重新确认 session 仍存在、未过期、user active 且角色充足。登录也锁定已存在的目标账号。采用相同锁域阻断封禁/注销与新 session、PAT、发布并发；配额查询在目标账号锁下执行。

外部 I/O、解压、YAML、哈希及对象准备在事务外完成。进入最终事务重新检查权限、状态、revision（包括更新的 base_skill_revision）、快照预留状态、配额及版本规则。任何失败回滚本次业务写入。DB commit 是外部可见状态的线性化点，此后开始的新请求观察到结果；commit 前启动的请求可以完成已经授权的读取。

### 3.2 命令及前置条件

| 命令                                     | 前置条件                                                                                                                                                                                                                                                               | 原子结果                                                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `upload.create`                          | 有效会话；目标为新建或本人 active Skill；安全包、会话/对象预算未超限                                                                                                                                                                                                   | 建独立 pending；revision=1，24h 后到期；更新目标记录当前 Skill revision 和 latest Release ID；初始 slug 使用现有 Skill 或合法 `name`，否则 null                              |
| `upload.edit`                            | 本人、未过期、匹配 pending revision；目标仍 active（已有 Skill）                                                                                                                                                                                                       | 验证明确提交的 `SKILL.md` 文本及新建 target_slug；生成新 snapshot，原对象标 garbage；revision++，expires_at 保持不变                                                         |
| `upload.confirmBase`                     | 本人、未过期、目标仍 active，提供当前已展示的 Skill revision 和 pending revision                                                                                                                                                                                       | base_skill_revision 与 base_release_id 更新为已确认的 Skill revision 和 latest，pending revision++，内容不变                                                                 |
| `upload.cancel`                          | 本人、匹配 pending revision                                                                                                                                                                                                                                            | 删除 pending，snapshot 标 garbage，并清除其私有 manifest/issue                                                                                                               |
| `release.publish`                        | 本人、pending 未过期、revision 和确定的 target_slug 匹配；目标为新建且 slug 未占用，或 active 已有 Skill 且 base_revision 匹配；snapshot 校验无 error、archive_root 等于 slug；版本和 quota 合法（release_notes trim 后 1–2000 Unicode 码点，无 NUL/未配对 surrogate） | 若新建则创建 active Skill；创建 Release；snapshot pending→released；删除 pending；设置 latest，更新 last_published_at，skill revision++（首版为 1）；审计及幂等结果同行提交  |
| `skill.setLatest`                        | active owner、匹配 skill revision、目标同 Skill available                                                                                                                                                                                                              | latest 指针改为指定版本，revision++；审计。目标已是 latest 时为成功空操作                                                                                                    |
| `release.deprecate`                      | active owner、匹配 skill revision、目标 available 且非 latest                                                                                                                                                                                                          | 写 deprecated_at，revision++，审计；重复同状态为成功空操作                                                                                                                   |
| `skill.archive`                          | active owner、匹配 revision、明确确认清理待发布                                                                                                                                                                                                                        | 置 archived，删除所有 target 此 Skill 的 pending 并标记垃圾对象，revision++，审计                                                                                            |
| `skill.restore`                          | archived active owner、匹配 revision（可无 latest）                                                                                                                                                                                                                    | 置 active，revision++，审计                                                                                                                                                  |
| `admin.withdrawRelease`                  | admin session、匹配 skill revision、目标 available/deprecated（包括 archived/suspended Skill），理由必填                                                                                                                                                               | 写 withdrawn_at、reason；若为 latest，选择其余 available 数值最高版，否则 null；revision++，审计。所有 pending 内容仍私有，基础 revision 已过期；若 Skill 被下架则之前已清理 |
| `admin.suspendSkill`                     | admin session，active/archived、匹配 revision、确认影响及理由                                                                                                                                                                                                          | 置 suspended、记录原因和时间，清理关联 pending，revision++，审计                                                                                                             |
| `admin.liftSkill`                        | admin session，suspended、匹配 revision                                                                                                                                                                                                                                | 转 archived，清除当前 suspension 字段（历史保留在 audit），revision++，审计。版本状态不变                                                                                    |
| `account.create`/`register`              | 按入口和开关，规范 namespace 唯一                                                                                                                                                                                                                                      | 原子创建普通 user/credential 与账号审计；管理员创建的账号必须更换临时密码                                                                                                    |
| `account.ban`                            | admin 对普通 active 账号                                                                                                                                                                                                                                               | banned，删除 session，吊销其全部未吊销 PAT，审计；Skill 和待发布数据不自动变更，待发布会话仍按原到期时间清理                                                                 |
| `account.unban`                          | admin 对普通 banned 账号                                                                                                                                                                                                                                               | active；旧 credential 仍按现有密码策略，旧 session/PAT 永不恢复，审计                                                                                                        |
| `account.resetPassword`/`changePassword` | 前者 admin 对非 deleted 普通账号，后者本人验证当前密码                                                                                                                                                                                                                 | 更新 Better Auth credential hash，删除 session，吊销全部未吊销 PAT，设置相应 must_change_password 标记，审计。reset 不变更账号封禁状态                                       |
| `account.delete`                         | active 普通用户，当前密码正确、确认 namespace                                                                                                                                                                                                                          | tombstone 状态、清除 profile/credential/session/verification/command_receipt、撤销 PAT、清理其全部 pending、active Skill→archived（revision++）、审计；保留已发布记录与身份  |
| `pat.create`/`revoke`                    | 本人有效 session 创建；本人或 admin 吊销，额度有效                                                                                                                                                                                                                     | 创建只读 token 摘要或设置 revoked_at；审计；反复吊销为空操作                                                                                                                 |

所有 `revision` 校验使用相同主键 + revision，防止旧页面写入被删除再创建的新记录。revision 不匹配返回 `409 STALE_REVISION`；会话 expired/not found 返回 `404 UPLOAD_NOT_FOUND`；owner 不匹配的 pending 也返回 404。错误 UI 保留当前表单原文，提示读取当前版本后重新确认。若更新目标 `latest`/revision 已变，必须明确执行 confirmBase 而不是自动覆盖。新建 slug 同时被注册时返回 `409 SKILL_EXISTS`，用户可修改 slug 和 `SKILL.md`，或重新选择已有 Skill 更新。

账号注销及归档/下架的逻辑清理与业务状态同事务，底层对象随后回收。凡 pending/reserved 被转为 garbage，在逻辑清理事务内删除 snapshot_file 行并置空 snapshot 的 archive_root、archive_sha256、package_hash、metadata_json、issues_json、file_count、total_bytes，留下 key、ID、owner、archive_size、时间及回收重试账务。所有被删除的待发布会话只能按 ID 在 receipt 中追踪拒绝重放，receipt 的安全请求指纹最多保留 24 小时；注销删除该账号 receipt。删除账号的内部邮箱改为 `deleted-{base64url(SHA-256(UTF8(userId)))}@skillet.invalid`（无 padding，DB 唯一约束仍适用），清空 image、display username 和非必要凭据资料；namespace 字段保持。公开作者展示通过账号当前状态派生。已发布字节内容可能仍包含作者提供的信息。

### 3.3 发布重试与幂等

上传、编辑、confirmBase、publish 及 Skill 状态变更提交唯一 UUID `commandId`（原始 ZIP HTTP 使用 `Idempotency-Key`）。同一账号下 key + operation + 安全输入指纹（规范化 JSON；原始 ZIP 指纹包含 operation、targetSkillId（新建为 null）及 ZIP 原始字节 SHA-256）相同则返回已经持久化的安全结果，指纹不同返回 `409 IDEMPOTENCY_CONFLICT`。receipt 与实际成功变更同事务。无结果时可重试并重新执行全部校验；并发提交 key 唯一约束冲突时读取并比对现有记录；若结果仍不明，等待事务完成后查一次确认。24h 后 receipt 可清理，Release 唯一性和历史版号约束仍然有效。receipt 仅保留结果身份和安全变更标识，重放先按当前权限重新构建返回 DTO：pending 已消费/到期/取消返回 404，已下架或撤回的发布结果返回 403（不返回已禁止读取的 hash、文件清单或内容链接）。对于仍可读取的发布，按首次提交结果的具体版本还原发布 DTO；状态命令返回当前管理元数据，不重复执行变更。

账号、PAT、密码操作没有凭证明文结果缓存。已经生成但响应丢失的临时密码通过管理员 reset 重新生成；PAT 明文丢失后用户查列表，吊销该 token 后创建新 token。响应重试不得提供旧明文。重复目标状态的封禁/解封、吊销等命令为成功空操作，未发生状态变更不新写成功审计。非法状态迁移返回 `409 INVALID_STATE`。

### 3.4 对象格式与访问

存储适配器使用 `aws4fetch` 1.0.20 签名 S3 请求（GET/Range、HEAD、PUT、DELETE、ListObjectsV2、初始化 CreateBucket）。对象固定私有，path-style endpoint、环境配置 region 和凭证。对象 key 为 `snapshots/<uuid>.zip`，从随机 snapshot ID 生成，永不复用，且与用户文件路径无关。禁止域名直接公开桶和向客户端发放预签名 URL。

每个 snapshot 是校验后用 ZIP STORE 方式生成的一个归档。其唯一根文件夹为确定的 slug；新建待发布意图没有合法 target_slug 时暂用 `package`，修改 slug 时重建 snapshot。正式版本必须根文件夹与 slug 一致。每个文件在 ZIP local file header 后为原始未压缩数据，记录 payload offset 及 size。生成完成后严格读回目录，验证 method=0，offset、size、CRC、文件 SHA-256 及 packageHash；按 §4 的逻辑目录计算包 hash。canonical ZIP 总体不超过 6 MiB。整包下载 GET 对象流；单文件非空时通过 `Range: bytes=offset-(offset+size-1)` 读取一次，验 `206`、`Content-Range`、长度和文件 SHA-256，零字节文件直接返回空 body（前提是其对象 HEAD 可用）。

`archive_sha256` 是实际对象 ZIP 字节的 SHA-256，用于写入确认及修复；对外 `packageHash` 与 ZIP 元信息无关。公开下载以 `Content-Length` 与预期大小校验对象响应；包 hash 由客户端独立验证。后端缺失或错误对象返回 `503 STORAGE_UNAVAILABLE` 并记录 requestId/内部 snapshot ID，不能把已发布记录伪装成不存在。流已开始后遇到底层断流，终止响应，客户端按长度/哈希判定失败并重试具体版本。服务端不在响应过程中切换到另一个版本。

### 3.5 暂存、提交和回收协议

数据库无法与 S3 共享原子事务。采用下面的对象状态机，以数据库确认的引用控制所有读取，校验对象先于业务引用提交。

```mermaid
stateDiagram-v2
    [*] --> reserved: 预留 UUID 和容量
    reserved --> pending: PUT及逐字节确认成功后绑定
    reserved --> garbage: 失败或租约过期
    pending --> released: 正式发布事务
    pending --> garbage: 取消/替换/过期/归档/注销/下架
    garbage --> deleting: 维护进程领取
    deleting --> deleted: S3 DELETE 和 HEAD 不存在
    deleting --> garbage: 删除失败重试
```

1. 解析并验证输入，构造 canonical ZIP、文件元数据、完整归档哈希。生成随机 snapshot ID。在短事务内锁 storage_budget 和账号，复查身份及配额，插入 reserved snapshot 和文件清单、预留 archive_size，设置 15 分钟写入租约。已有 pending 在此阶段保持原状。
2. 使用 `If-None-Match: *` 写入对象，附长度/内容类型。PUT 成功后 GET 完整对象并独立算出 archive_sha256 与预期值对比。条件冲突 412 或 PUT 超时结果不明时先 GET 并核对字节，匹配可继续，否则失败。对象操作 60s 超时，不自动覆盖已存在 key。
3. 最终绑定事务按锁序复查 owner、租约未过期、reserved 状态、目标 Skill 或 pending revision、配额。创建或更新 pending，将 snapshot 置 pending。替换旧 snapshot 标 garbage。若绑定 commit 成功但响应遗失，通过 receipt/pending ID 确认结果。正式发布复用该已确认对象，事务只将 pending→released 并建立发布记录，无新的 S3 写入。
4. 失败绑定且确定未提交时可标 garbage；结果不明先查数据库。维护进程定期把无引用且超租约的 reserved 标 garbage，把 expired pending 逻辑删除并将其 snapshot 标 garbage。失败的上传请求不会使之前已有 pending 失效。
5. 每 10 分钟维护任务小批量领取垃圾对象（每批 100 个，DB `FOR UPDATE SKIP LOCKED`、领取租约 5 分钟）。事务先验证无任何 pending/release 引用并置 deleting，再调用幂等 DELETE；HEAD 返回 404 才置 deleted 并释放容量。删除失败按 1/5/30 分钟退避重试，超领取租约可重新领取。永不删除 released snapshot，包括 archived/suspended/withdrawn 内容。
6. 超时 PUT 可能在清理后迟到。key 永不复用，deleting/deleted 禁止再绑定。每日小批分页对账私有快照前缀：未知 key 或 deleted 记录中的留存对象超过 1 小时后重新核对 DB 状态并删除；发现 referenced 对象缺失发告警，不修改发布记录。存储桶仅 Skillet 服务账号可写，维护程序保留 deleted key 墓碑。正常对象分配严格受预算控制；迟到孤儿可能临时占实际磁盘空间，需磁盘监控和清理。

容量按 snapshot 状态 `reserved/pending/released/garbage/deleting` 的 archive_size 累加，每账号及实例两条预算。新对象预留时旧对象同时计入，避免先删旧内容才能更新；已绑定 snapshot 在发布时间复用，无新容量预留。降低限额后存量内容读取和清理照常，新增对象需在预算内。超过额度返回 `413 STORAGE_QUOTA_EXCEEDED`。取消待发布会话会逻辑清除，但释放底层字节异步，UI 显示正在回收。存量发布持续保留，运营者增加容量后可继续发布。

## 4. 包安全、校验及完整性协议

### 4.1 逻辑路径和文件限制

入库内容为 path、mode、原始 bytes。路径以去包裹目录后的安装根为基准，禁止 URL 解码后再修改路径、文件名自动大小写转换或换行转换。使用严格 UTF-8 解码（拒绝非法序列），路径必须已经处于 Unicode NFC；拒绝不符合的输入并给出文件名。v1 的跨平台冲突键为每段 `toUpperCase().normalize('NFC')`，发生冲突时拒绝而不合并。目录前缀也参与检查。算法按照所锁运行时 Unicode 数据实现，升级时用固定测试向量比较；API 文件查找仍使用原始精确路径。它是 Skillet 的便携性规则，不能为每种下游文件系统的所有特殊映射提供保证。

| 规则                                                                                                                    | 接受例                                      | 拒绝例                                                         |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------- |
| POSIX 相对、无空段/`.`/`..`                                                                                             | `scripts/run.sh`、`.gitignore`              | `/tmp/a`、`C:/a`、`\\host\\a`、`a\\b`、`a//b`、`a/../b`、`./a` |
| UTF-8、NFC、无控制/格式字符（Unicode Cc/Cf/Zl/Zp）                                                                      | `assets/图.png`、`references/é.md`（NFC）   | NUL、LF、双向控制符、非 NFC 的 `e` + combining acute           |
| 路径段不得首尾空白、末尾点或含 Windows 特殊字符 `< > : " \| ? *`                                                        | `my file.md`、`file.v1`                     | ` name`、`name `、`name.`、`foo:bar`、`a?.txt`                 |
| 禁用操作系统保留 basename（大小写无关，按第一个点前的部分）。含 CON、PRN、AUX、NUL、COM1–9、LPT1–9、COM/LPT 的 ¹²³ 形式 | `console.md`                                | `CON.txt`、`aux`、`LPT1.txt`                                   |
| 禁 `.git` 路径段、文件类型仅 regular                                                                                    | `git.md`、合法零字节文件                    | `.git/config`、`.GIT/index`、符号链接、设备/FIFO/socket        |
| 树中路径及前缀唯一，冲突键下名称正交                                                                                    | `a/x.md`、`a/y.md`                          | 同名重复；`README.md`+`Readme.md`；`A/x`+`a/y`；`a`+`a/b`      |
| 大小与深度                                                                                                              | ≤255 UTF-8 字节/段、≤1024 字节/路径、≤32 段 | 任一超限                                                       |

单包 ≤200 个逻辑常规文件，单文件 ≤1,048,576 字节，总和 ≤5,242,880 字节。0 字节合法，不保留独立空目录资产。文件 bit `mode` 从可信 Unix mode 的任一可执行位 `mode & 0o111` 派生为 0755，否则为 0644；未提供 Unix mode 的普通文件默认 0644。丢弃 setuid/setgid/sticky bits。文本预览判定为完整严格 UTF-8 且无 NUL；从算 hash 到存储均使用原始字节。

### 4.2 ZIP 导入与导出

使用 `@zip.js/zip.js@2.27.0`，`useWebWorkers:false`、支持时使用原生 CompressionStream，严格 ZIP reader。采用 `getEntriesGenerator`，避免读取无限数量条目到数组。接受 STORE/DEFLATE，拒绝加密、分卷、多义归档、Zip64、未支持方法或不一致的本地头/中央目录、CRC 错误。entry 元数据及 rawFilename 均检查，ASCII 无 UTF-8 标志可接受；非 ASCII 要求有效 UTF-8 编码标志，Unicode Path extra 与解码结果一致。目录条目允许末尾单个 `/`，仅在有子文件且目录结构合法时接受。类型标记与路径形态矛盾、symlink 及其他 Unix 特殊类型均拒绝。

导入顺序固定。

1. 按真实 HTTP body 流计数，超过 10 MiB 立即中断，Content-Length 仅用于预先拒绝。ZIP parser 无本地磁盘解包；检查原始 entry 数 ≤1000，包含将被忽略的条目。对原始所有条目执行路径安全、类型、重复与文件/目录冲突检查。原始路径为允许合法单层包裹而设 ≤1089 UTF-8 字节、≤33 段（额外 64 字节 slug + slash、1 段），每段保持 ≤255 字节；完成剥离后严格执行 §4.1 的 ≤1024 字节/32 段。
2. 忽略 basename 恰为 `.DS_Store` 的文件和根 `__MACOSX/` 子树的元数据；原始安全与条目数检查仍适用。不解压被忽略文件的数据。移除过滤后仅剩的目录元数据。如果过滤前存在无子孙常规文件的显式空目录且不在忽略树内，拒绝。合法目录条目本身不参与哈希。
3. 根缺少严格 `SKILL.md` 且过滤后所有常规文件都位于同一顶层目录，并且该目录根有严格 `SKILL.md`，则剥离该目录前缀。其他情况保留原结构，供作者预览/修正规范错误。不通过剥离修复不安全路径。对最终树再执行 §4.1 校验。
4. 用 bounded WritableStream 接收文件真实解压块，逐块累加单文件和总包字节数，超过立刻取消读取。核对 CRC、实际字节数、声明长度。解压完成后形成逻辑文件树和校验结果。安全错误、超限或 ZIP 结构错误不创建新的可读 pending。
5. 用户选文件夹时，客户端基于 File/相对路径先检查明显数量和大小超限，再生成普通 ZIP（mode 默认 0644，界面提示），服务器走同一入口和完整校验。若浏览器的目录选择器忽略空目录，界面告知；完整 ZIP 是携带 Unix 权限位的标准入口。

导出使用 canonical ZIP，每个条目 path 为 `${slug}/${logicalPath}`，显式 Unix regular file + 0644/0755 external attrs，method STORE，ZIP 32 位尺寸，UTF-8 文件名，按 UTF-8 字节顺序写，固定可表示的 ZIP 时间戳 1980-01-01；无目录附加内容。客户端在安装或重新导入时去掉唯一 slug 根，验证逻辑文件集合和 mode。不同 ZIP 工具可能忽略 Unix mode，manifest 提供所需权限恢复依据。`packageHash` 的稳定性独立于 ZIP 容器字节。

### 4.3 `SKILL.md` 发布校验

`SKILL.md` 必须是根部大小写精确的常规文本文件。接受 UTF-8 BOM 并保留原字节；首个逻辑行必须是 `---`，随后一个 YAML frontmatter 和关闭的 `---` 行，支持 LF 或 CRLF。允许空 Markdown body（官方最小示例只有 frontmatter）。YAML 文本最大 64 KiB、深度 32、AST 节点 4096；仅允许 YAML 1.2 基本映射、序列和标量。禁止别名、锚点、显式 tag、多文档、重复 key、非字符串映射键及循环。所有解析后的字符串标量和映射键（含 YAML 转义产生的值）必须为有效 Unicode 且不含 NUL；拒绝未配对 surrogate。避免 PG text/jsonb 无法存储的字符串。`yaml@2.9.1` 使用 `parseDocument` 严格 mode + `uniqueKeys`，先检查 errors/warnings、遍历受限 AST 后才转换，`toJS({maxAliasCount:0})` 防止别名扩展。禁止自动改写类型或执行包内代码。

| 字段            | 类型与规则                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | required string，严格 ASCII `^[a-z0-9]+(?:-[a-z0-9]+)*$`，1–64，必须等于 target_slug 和导出根目录名。禁止自动修改源文件                                        |
| `description`   | required string，1–1024 Unicode 码点，去首尾空白后非空；允许多行；索引原始解析字符串                                                                           |
| `license`       | optional string，非全空白，许可证名或包内许可证文件引用；Skillet 不判断授权有效性                                                                              |
| `compatibility` | optional string，1–500 Unicode 码点，去首尾空白后非空                                                                                                          |
| `metadata`      | optional map，键和值均为 string，空 map 合法                                                                                                                   |
| `allowed-tools` | optional string；实验性 Agent Skills 字段，原样保留，不运行、不解释为 Skillet 权限                                                                             |
| 未知顶层字段    | 在安全 YAML 限制内允许任意受支持标量、序列、字符串键映射；原始 `SKILL.md` 完整保留；返回 `UNKNOWN_FRONTMATTER_FIELD` warning，明确可能不兼容官方参考 validator |

安全上传阶段保留不满足发布规则的文件（包括缺失或非法 `SKILL.md`）。issue 形状 `{severity:'error'|'warning', code, path?, field?, message}`。稳定校验 code 为 `MISSING_SKILL_MD`、`INVALID_SKILL_MD_ENCODING`、`INVALID_FRONTMATTER`、`FRONTMATTER_LIMIT`、`MISSING_FIELD`、`INVALID_FIELD_TYPE`、`INVALID_FIELD_LENGTH`、`INVALID_NAME`、`NAME_MISMATCH`、`TARGET_SLUG_REQUIRED`、`UNKNOWN_FRONTMATTER_FIELD`。未知字段键名称若超长则截断用于显示，不截断源文件。任何 error 阻断发布，warning 展示且允许继续。target slug 的冲突/必填由待发布会话和发布事务再确认。

`upload.edit` 输入作者编辑后的完整根文件字符串（可新建）。服务器严格编码 UTF-8，重新执行路径树、单文件、总字节及发布语义校验。除了作者指定的根文件和新建目标 slug，所有其他文件字节和 mode 不变。根文件已存在时保留其 mode，新建默认 0644。若原有 `skill.md` 等冲突文件无法通过根编辑解决，提示重新上传。选择修正后才允许改变 BOM、CRLF 或其他根文件字节；未编辑的原内容保真。

### 4.4 `skillet-v1` 完整性算法

对每个常规文件计算 `fileSha256 = SHA-256(bytes)`，输出 64 位小写十六进制，无前缀。以逻辑路径 UTF-8 字节按 unsigned 字典序排序，不用 JS 默认 UTF-16 compare 或 localeCompare。构造 UTF-8 清单，头及每行都以 LF 结尾。

```text
skillet-v1\n
<0644|0755> <fileSha256> <logicalPath>\n
```

其中 `<...>` 表示占位符，`\n` 表示单个 LF 字节，字段间一个 ASCII 空格，无 BOM。对完整文本的 UTF-8 字节计算 SHA-256，前加 `sha256:` 得 packageHash。每文件路径、mode、字节均覆盖；归档目录根、ZIP timestamp/编码、版本号、发布说明、状态不进入 hash。校验者必须比较精确文件集合（包括不存在额外文件）、mode、长度、每文件 SHA-256 和 packageHash。哈希不签名作者身份，也不判断包的安全性。

Golden fixture 为 `SKILL.md` 字节 `---\r\nname: demo\r\ndescription: Use when testing\r\n---\r\n`（0644），`assets/图.bin` 为 `[0,255,1]`（0644），`empty` 为零字节（0644），`scripts/run.sh` 为 `#!/bin/sh\n`（0755）。预期 `sha256:26cb595cbceeba7e312575dbcf074a69d2e494e045b661974c98af7dcbfa7d26`。该样例用于不同语言和运行环境的实现互验。

## 5. 认证、权限和安全

### 5.1 Better Auth 配置与入口

保留 `better-auth`/`@better-auth/drizzle-adapter` 1.7.30 与 Drizzle relations-v2。`username` 插件设置 min 3、max 39、规范正则、`validationOrder.username='post-normalization'`、`immutableUsername:true`。账号注册的业务入口构建 `{username:namespace, name:namespace, email:namespace+'@skillet.invalid', password}` 后在外部 Drizzle 事务中调用 `auth.api.signUpEmail`；使用事务对象初始化 auth adapter，adapter 的 `transaction:false` 由外部事务统一提交。`emailAndPassword` enabled、`requireEmailVerification:false`、`autoSignIn:false`，无邮件、OAuth、密码找回、账号链接和原生删除插件。所有可由客户端修改的业务字段 `input:false`。Better Auth schema 的 username 是唯一业务 namespace，不另存双份。

普通账户注册后由登录入口取得 cookie。所有 `namespace` 输入先 trim，再验证原输入为 ASCII 字母/数字/连字符（大小写可输入），统一小写。集中保留名为 `new, admin, api, settings, login, signin, signup, logout, auth, skills, explore, search, health, docs, openapi, system, root, support, security, deleted, ghost, skillet`；管理员创建和部署引导同样检查。slug 严格小写输入，保留名只限制 namespace。密码采用 Better Auth 默认 scrypt/NFKC，长度以 NFKC 后 12–128 Unicode 码点计算，UTF-8 最多 512 字节，拒绝非法 Unicode/NUL，不 trim、不改变大小写、不截断。Better Auth min/max 设置能容纳合法 UTF-16 长度（12/256）；业务边界再做一致校验。临时密码由 crypto 随机生成 24 字节并 base64url 编码。

仅开放 Skillet 自己的会话 HTTP 入口（§6.3）。现有 `/api/auth/[...all]` 不透传默认 endpoint；取消该 catch-all 或明确返回 404，验证直接 HTTP signup/email、signin/email、update-user、admin、change-email、delete-user、token/bearer 等不能绕过。内部登录用 `auth.api.signInUsername`，在 user 行锁内检查 status，调用 `asResponse:true`，事务成功后转发 Better Auth 的 `Set-Cookie`，只向浏览器返回安全账号 DTO。对于无账号、被封禁、密码错误均使用 `401 INVALID_CREDENTIALS`，保持认证库的 dummy hash/验证行为；账号被封禁时不允许提交创建 session 的事务。管理员重置和用户主动改密使用 `auth.$context.password.hash/verify` 原生密码 API 更新 credential，并在同一外部事务撤销旧 session/PAT。密码校验失败事务完全回滚。

有效 Web session 来自 Better Auth 数据库，cookie 缓存关闭，session 绝对期限 7 天，禁用自动延长。生产 HTTPS、HttpOnly、Secure、SameSite=Lax、Host-only cookie（不共享子域），与公开 baseURL 设置一致。所有状态变更 HTTP 和 RPC 检查 `Origin`（单一与 baseURL 相同的 origin，缺失/其他 origin 拒绝），保留 Better Auth 自带 CSRF 检查。登录也遵循 origin 检查和限流。受限模式的登录重定向仅接受本站相对路径。临时密码在管理员再次重置或用户改密前有效（没有单独到期时间），登录后的会话受限。强制改密会话只允许读取本人账号 DTO、修改密码和 logout；任何发布内容或其它命令返回 `403 PASSWORD_CHANGE_REQUIRED`，完成改密后重新登录。

### 5.2 PAT

使用 Web Crypto CSPRNG 生成 32 随机字节，无 padding base64url 43 字符，前缀 `skl_pat_`，完整正则 `^skl_pat_[A-Za-z0-9_-]{43}$`，验证 Base64url 为规范编码。token 哈希为完整 token UTF-8 SHA-256，小写 hex，DB 只保存摘要与显示信息。仅通过 `Authorization: Bearer <token>`（scheme 不区分大小写，单一值）传输；URL query、cookie 和日志均不保存 PAT。Bearer 校验格式、hash 匹配、revoked_at is null、expires_at is null 或 server time < expires_at、user active 且无需强制改密。单用户有效 token 统计及创建账号行锁内完成；失效 token 不计入上限。显示名称 trim 后 1–80 Unicode 码点，无控制字符。期限从 DB 时间起按 24h 天数计算。`last_used_at` 在成功认证并通过读取权限后至多每 15 分钟更新一次，更新为当前 DB 时间，失败不泄露信息；展示为近似时间。撤销及账号降权立即使 token 无效。

### 5.3 单一授权决策顺序

- 对 `/api/v1` 或受保护 Web 入口先识别请求凭证。存在 Authorization 但格式错误/不存在/已失效，或存在无效的 session cookie，返回 401，不降级为已授权访问。有效 Bearer 与有效 session cookie 同时出现返回 `400 AMBIGUOUS_CREDENTIALS`。带有效 PAT 调用非只读入口返回 403，若 PAT 无效则 401。登录、注册、静态资源、健康检查是前置例外，不是内容读取入口；login/register 的 body 只接受账号密码且拒绝 Authorization。
- 未携带凭证时，public 的公开读取为匿名 principal，authenticated 内容读取为 401；管理和写入均 401。浏览器无效 cookie 清除登录态并转入登录流程。网页公开入口在 public 且下一请求不再带凭证时可匿名浏览。
- 已认证且需要强制改密的账号使用 §5.1 的限制。在读事务内校验账号状态和凭证仍有效，再解析资源。采用 read-only REPEATABLE READ 或一个等价复合查询确定 Skill 状态、具体 Release、snapshot 与返回 DTO。事务结束后再执行对象读取，避免持有 DB 锁等待网络。
- 公共资源访问先检查实例准入，再验证参数和 Skill 状态。Skill 不存在 404；suspended 为 403；再解析 ref，latest=null 为 404；Release 不存在 404、withdrawn 403；再查文件路径，不存在 404。公开资源权限对管理员与其他读者相同。未公开的 pending 查询只有本人 session 通过；他人查询 404。内部已发布 Skill 管理访问须本人有效 session，违规操作针对可知身份使用 403。
- 写事务重检角色、所有权、有效 session、当前状态和 revision。账号封禁、注销、重置与会话建立共享账号锁。状态检查和并发冲突映射统一错误，UI 可见按钮从相同 policy 派生。

### 5.4 内容和运行安全

所有动态页、API、错误响应 `Cache-Control: no-store`，Next 动态渲染/route，不使用 ISR 或缓存会话、目录、latest、具体版本权限。反代禁止缓存 `/api` 和资源页面，静态不可变构建资产可长期缓存。后续 Hyperdrive 禁用查询缓存。操作后即时生效以事务提交后开始的请求为边界；客户端已下载的包无法回收。

以 Markdown AST 渲染说明并禁用 raw HTML、危险 URL 协议、外部图像自动加载和服务端 URL fetch。相对链接按逻辑目录解析，拒绝越界及不存在路径，用同一固定版本的授权文件接口访问；文件文本用转义的 `<pre>`，不以内联 HTML/SVG/JS 执行。外部 http(s) 链接用户主动打开，使用 `rel="noopener noreferrer"`。应用页面配置 CSP（限制脚本、frame、object 和外连资源）及 `X-Content-Type-Options: nosniff`；原始 API 文件 `application/octet-stream`、attachment、`Content-Security-Policy: default-src 'none'; sandbox`。ZIP 下载使用 application/zip 与 attachment。服务器只处理文件，不运行包内指令、脚本、工具配置。

请求安全解析在传输边界进行。用 Zod 验证明确 schema，所有持久或检索的 JSON/query 字符串必须为有效 Unicode，不含 NUL；所有 query 字段单值（拒绝重复与未知参数），限制 JSON 体 ≤128 KiB（`upload.edit` 允许 ≤8 MiB，以容纳 1 MiB 根文件最坏情况下的 JSON 转义，最终 UTF-8 字节仍限 1 MiB），路径每段只解码一次。S3 key 不从用户输入构造。所有 SQL 参数化；搜索字面转义 `%`、`_`、`\\`。HTTP 错误体不含 stack、对象 key、SQL 或敏感字段。evlog 可用于运行事件及 requestId，严禁记录原始 Authorization、Cookie、密码字段、临时明文、ZIP、YAML body、内部连接串。

## 6. API 与 Web 契约

### 6.1 通用公开 API

基址 `/api/v1`，仅六个 GET 端点（若框架处理 HEAD，必须执行相同授权且不返回 body；非读方法 405 并带 Allow）。用 `namespace` 小写规范名（不含 @）与 `slug` 查找 identity。`ref` 是 `latest` 或三段正规版本号，每段 int 0..2147483647，根据数字元组比较；非法、前导零、预发布/构建后缀返回 400。版本号字符串是 `${major}.${minor}.${patch}`。所有时间采用 RFC 3339 UTC 毫秒表示，size/byte count 为非负整数。接口返回 JSON `application/json; charset=utf-8`，二进制响应按表定义。所有成功响应和错误禁止缓存。公开 id 形如 `@alice/demo`，内部 UUID 不作为公共 identity。

DTO（`?` 表示 JSON 字段可省略，`| null` 表示字段总存在但值可空）。

```ts
type SkillStatus = "active" | "archived"; // suspended 在公开入口报错
type ReleaseStatus = "available" | "deprecated" | "withdrawn";
type KnownMetadata = {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  "allowed-tools"?: string;
};
type SkillSummary = {
  id: string;
  namespace: string;
  slug: string;
  authorDisplay: string;
  status: SkillStatus;
  description: string | null;
  latest: string | null;
  lastPublishedAt: string;
  webUrl: string;
};
type ReleaseSummary = {
  version: string;
  status: ReleaseStatus;
  publishedAt: string;
  packageHash: string | null;
  manifestUrl: string | null;
};
type SkillDetail = SkillSummary & { versions: ReleaseSummary[] };
type FileEntry = {
  path: string;
  mode: "0644" | "0755";
  size: number;
  sha256: string;
  url: string;
};
type Manifest = {
  id: string;
  namespace: string;
  slug: string;
  authorDisplay: string;
  skillStatus: SkillStatus;
  resolvedVersion: string;
  releaseStatus: "available" | "deprecated";
  publishedAt: string;
  releaseNotes: string;
  metadata: KnownMetadata;
  warnings: { code: string; path?: string; field?: string; message: string }[];
  packageHash: string;
  fileCount: number;
  totalBytes: number;
  files: FileEntry[];
  archiveUrl: string;
};
```

`SkillSummary.description` 是当前 latest 的 description，latest=null 时 description=null。作者活跃或封禁时展示 `@namespace`，注销后展示 `已注销用户`。`SkillDetail.versions` 依数值版号降序包含所有已发身份；withdrawn 墓碑只含 version、status、publishedAt，`packageHash`、`manifestUrl` 为 null。可读版本的摘要两字段非空。整包 suspension 时不返回 DTO。所有 URL 为以 `/` 开头的同实例相对路径，单文件 query 以 UTF-8 百分号编码。公开 Manifest 中 files 是 UTF-8 路径字节升序，所有 archive/file 链接使用 resolvedVersion。已知 metadata 保持规范解析值，扩展字段原始字节从 SKILL.md 取得。

| Endpoint                                                      | 参数及成功响应                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /skills`                                                 | q 可空/省略，trim 后最长 128 Unicode 码点，无 NUL/未配对 surrogate。以不区分大小写的字面子串匹配 `@namespace/slug` 或 latest 的 description（PG `ILIKE` 及确定 UTF-8 locale）；CJK 按实际文字匹配。limit 默认 20，1–100 十进制。cursor 可省略。`200 {items:SkillSummary[],nextCursor:string\|null}`；仅 active 且 latest 非空 |
| `GET /skills/{namespace}/{slug}`                              | `200 SkillDetail`，可读归档状态，返回全部既有历史，即使运营者降低版本配额后已有数量超过新上限                                                                                                                                                                                                                                 |
| `GET /skills/{namespace}/{slug}/versions/{ref}`               | `200 Manifest`，只返回解析到的可读版本，归档和弃用标记显式。无 latest 返回 `404 NO_DEFAULT_RELEASE`                                                                                                                                                                                                                           |
| `GET /skills/{namespace}/{slug}/versions/{ref}/file?path=...` | 必需单值 path，为逻辑 POSIX 路径百分号编码；URL query 解码一次后按 §4.1 验证。`200 application/octet-stream`，精确原字节，无 Range 公共契约                                                                                                                                                                                   |
| `GET /skills/{namespace}/{slug}/versions/{ref}/archive.zip`   | `200 application/zip`，归档原字节，`Content-Disposition: attachment; filename="<slug>-<version>.zip"`                                                                                                                                                                                                                         |
| `GET /openapi.json`                                           | `200` OpenAPI 3.1.1 文档。完整六条 path、request/response schema、两种模式的 auth 条件、二进制媒体类型、响应头、错误、示例及 `securitySchemes`（session cookie 与 bearer PAT）。受实例读取规则保护                                                                                                                            |

目录排序 `last_published_at DESC, id DESC`（内部 UUID）。cursor 为 base64url 无 padding 的 UTF-8 JSON `{v:1,t:lastPublishedAt,i:skillId,q:normalizedSearch}`，解析限制 1024 字节，非法、搜索不一致非法 400。keyset `(last_published_at,id)<(t,i)`，取 limit+1 决定 nextCursor，结果集合变化可能影响后续页，但不使用 offset 产生不稳定边界。使用 PG database UTF-8 与固定 `C.utf8` collation/locale 可复现匹配，检索 `%`/`_` 字面转义；v1 无语言分词、模糊排序。查询索引依据真正负载新增，维护写与读同一权威数据。

Manifest、file、archive 成功均提供 `X-Skill-Resolved-Version: <version>`、`X-Skill-Package-Hash: sha256:<hex>`、`X-Skill-Archived: true|false`、`X-Version-Deprecated: true|false`。file 另 `X-File-SHA256: <hex>`，file/ZIP 返回 `Content-Length`、attachment。单文件使用安全 ASCII fallback `filename="file"` 加 RFC 5987/8187 UTF-8 编码 `filename*`，不把原文件名直接放入 header。`Cache-Control: no-store` 避免 stale latest、弃用或撤回权限。每个请求先解析一次 ref，再取得固定 snapshot。客户端应保存 manifest.resolvedVersion，所有后续 URL 使用固定版号。

### 6.2 错误契约

公开 HTTP 错误为 JSON `{ "error": { "code": string, "message": string, "requestId": string, "issues"?: Issue[] } }`。`message` 面向人，稳定 code 面向调用者。对指定用户和未知资源执行 §5.3 的顺序。用户错误的 HTTP 响应不含内部异常细节。

| HTTP | code 与触发条件                                                                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `INVALID_PARAMETER`（schema、路径、ref、cursor、query/header 语法）、`AMBIGUOUS_CREDENTIALS`                                                                           |
| 401  | `AUTH_REQUIRED`、`INVALID_CREDENTIALS`、`INVALID_TOKEN`、`INVALID_SESSION`；API 带 `WWW-Authenticate: Bearer`，网页登录引导                                            |
| 403  | `FORBIDDEN`、`SIGNUP_DISABLED`、`PASSWORD_CHANGE_REQUIRED`、`RESOURCE_SUSPENDED`、`RELEASE_WITHDRAWN`                                                                  |
| 404  | `SKILL_NOT_FOUND`、`RELEASE_NOT_FOUND`、`NO_DEFAULT_RELEASE`、`FILE_NOT_FOUND`、`UPLOAD_NOT_FOUND`（包含隐藏的非所有者私有数据/到期会话）                              |
| 405  | `METHOD_NOT_ALLOWED`                                                                                                                                                   |
| 409  | `SKILL_EXISTS`、`NAMESPACE_EXISTS`、`VERSION_CONFLICT`、`STALE_REVISION`、`INVALID_STATE`、`IDEMPOTENCY_CONFLICT`、`QUOTA_EXCEEDED`（Skill/版本/PAT/pending 数量限额） |
| 413  | `UPLOAD_TOO_LARGE`（真实 body/条目/路径/包/文件资源限额）、`STORAGE_QUOTA_EXCEEDED`、`PAYLOAD_TOO_LARGE`                                                               |
| 422  | `PACKAGE_UNSAFE`（格式、CRC、结构、路径等非限额错误）、`PACKAGE_INVALID`（发布语义 issues）、`VALIDATION_FAILED`（业务字段内容格式）                                   |
| 429  | `RATE_LIMITED`，带 `Retry-After` 秒                                                                                                                                    |
| 503  | `STORAGE_UNAVAILABLE`、`DATABASE_UNAVAILABLE`、`NOT_READY`（可重试基础设施失败）                                                                                       |

未知服务器错误用 `500 INTERNAL_ERROR`、requestId 和通用 message。普通治理下架一律 403；`451` 的法律要求语义不用于通用撤回。在 JSON metadata 暴露前处理权限，原始文件读取同样检查。OpenAPI 逐路声明 HTTP 400/401/403/404/405/429/500/503 中适用情形。参数校验、凭证和资源状态的优先级见 §5.3。限流及方法检查在该决策之前，可先返回 429 或 405。用户可见表单错误区分当前输入的问题与重试/刷新指示。

| 公共端点                                    | 端点特有错误结果（通用错误另见上表）                                                                                             |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `/skills`                                   | 非法 q/limit/cursor：400；无结果仍 200 items=[]                                                                                  |
| `/skills/{namespace}/{slug}`                | identity 非法：400；不存在：404 SKILL_NOT_FOUND；suspended：403 RESOURCE_SUSPENDED                                               |
| `/skills/{namespace}/{slug}/versions/{ref}` | 同 Skill 详情；非法 ref：400；不存在：404 RELEASE_NOT_FOUND；空 latest：404 NO_DEFAULT_RELEASE；withdrawn：403 RELEASE_WITHDRAWN |
| `/versions/{ref}/file`                      | 同版本清单；非法/缺失 path：400，文件不存在：404 FILE_NOT_FOUND，底层对象缺损：503 STORAGE_UNAVAILABLE                           |
| `/versions/{ref}/archive.zip`               | 同版本清单；对象缺损：503 STORAGE_UNAVAILABLE                                                                                    |
| `/openapi.json`                             | 实例访问、凭证和方法通用错误；无资源状态 404                                                                                     |

### 6.3 会话 HTTP 与内部 API

以下均同源，没有 PAT 认证；除登录、注册和无 cookie 的 session 查询，要求有效 Web 会话。请求和响应限额、Origin、错误、无缓存与公开 API 同一原则。`AccountDTO={id:string,namespace:string,role:'user'|'admin',status:'active'|'banned'|'deleted',mustChangePassword:boolean}`，不包含内部 synthetic email、session token/password hash。创建账号只返回安全 DTO（临时密码按下面一次性例外）。原生 Better Auth HTTP endpoint 不对外开放。

| HTTP                                              | Input                                                                              | Success                                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `POST /api/session/register`                      | `{namespace,password}`                                                             | 201 AccountDTO，无自动登录 cookie                                        |
| `POST /api/session/sign-in`                       | `{namespace,password}`                                                             | 200 AccountDTO，提交后 Better Auth Set-Cookie                            |
| `GET /api/session`                                | cookie 可选                                                                        | 200 AccountDTO 或 null；过期或撤销 cookie 401 并清理                     |
| `POST /api/session/sign-out`                      | `{}`                                                                               | 204，删除本人当前 session，清 cookie（失效 cookie 也可清除）             |
| `POST /api/session/change-password`               | `{currentPassword,newPassword}`                                                    | 204，普通用户改密、撤销全部凭证、清 cookie，重新登录                     |
| `POST /api/internal/uploads?targetSkillId=<uuid>` | application/zip 原始 body，targetSkillId 可省略（新建）；`Idempotency-Key: <uuid>` | 201 PendingDTO。无语义错误时或仅有发布校验错误时均成功创建安全待发布会话 |
| `GET /api/internal/uploads/{id}/file?path=...`    | 本人 session，path 精确                                                            | 200 安全原始文件下载（attachment），expired/他人 404                     |

JSON 业务操作通过现有 `/api/trpc`（UI 内部契约，无跨版本公开兼容承诺）调用以下 procedures。共用 `Issue` 形状、`FileEntry` 字段（pending file url 为内部 owner 路径），`VersionRef` 为正规三段字符串。`PendingDTO={id,revision,expiresAt,targetSkillId:null\|UUID,targetSlug:null\|string,baseSkillRevision:null\|string,baseLatest:null\|VersionRef,files:FileEntry[],issues:Issue[],metadata:KnownMetadata\|null,packageHash:string}`。所有内部 revision 字符串为十进制正整数。`ManagedSkillDTO` 复用 SkillSummary 的字段但将 `id` 改名为 `identity`，新增 `id:UUID`、`revision:string`、`versions:ReleaseSummary[]`，status 可为 `active/archived/suspended`。suspended 时 description=null，所有版本只显示 version、实际 status、publishedAt，且 manifestUrl/packageHash=null。公开 DTO 的 status 只适用于允许公开读取的 Skill。`admin.skills` 统一使用该结构的安全投影，description 以及所有版本的 manifestUrl/packageHash 恒为 null（管理员可通过普通公开端点查看其允许读取的发布）。所有列表按固定时间及 ID 降序分页，`Page<T>={items:T[],nextCursor:string|null}`，cursor 形状同 §6.1，UI 无搜索的列表以相关查询身份绑定 cursor，默认 20 最大 100。

| tRPC procedure (query / mutation)         | Input                                                                   | Output                                                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `uploads.list` q                          | `{limit?,cursor?}`                                                      | `Page<{id,revision,targetSkillId,targetSlug,expiresAt}>` 本人未过期会话；详细文件清单由 get 提供  |
| `uploads.get` q                           | `{uploadId}`                                                            | PendingDTO                                                                                        |
| `uploads.edit` m                          | `{uploadId,revision,commandId,skillMarkdown:string,targetSlug?:string}` | PendingDTO，targetSlug 仅新建可提供（若省略保持原值）                                             |
| `uploads.confirmBase` m                   | `{uploadId,revision,skillRevision,commandId}`                           | PendingDTO                                                                                        |
| `uploads.cancel` m                        | `{uploadId,revision,commandId}`                                         | `{ok:true}`                                                                                       |
| `releases.publish` m                      | `{uploadId,revision,version:VersionRef,releaseNotes:string,commandId}`  | `{skillId,id:publicIdentity,version,packageHash,manifestUrl,webUrl,skillRevision}`                |
| `skills.mine` q                           | `{limit?,cursor?}`                                                      | `Page<ManagedSkillDTO>`，包含本人 archived/suspended 与 no-default                                |
| `skills.getMine` q                        | `{skillId}`                                                             | ManagedSkillDTO                                                                                   |
| `skills.setLatest` m                      | `{skillId,skillRevision,version,commandId}`                             | `{revision,latest:VersionRef\|null,status}`                                                       |
| `releases.deprecate` m                    | `{skillId,skillRevision,version,commandId}`                             | 同上                                                                                              |
| `skills.archive` m                        | `{skillId,skillRevision,confirm:true,commandId}`                        | 同上                                                                                              |
| `skills.restore` m                        | `{skillId,skillRevision,commandId}`                                     | 同上                                                                                              |
| `pats.list` q                             | `{limit?,cursor?}`                                                      | `Page<PatDTO>` 本人（含 revoked/expired，按时间降序）                                             |
| `pats.create` m                           | `{name,expiresInDays:30\|90\|365\|null}` 默认 90                        | `{pat:PatDTO,token:string}` 一次显示                                                              |
| `pats.revoke` m                           | `{patId}`                                                               | `{ok:true}` 本人，admin 通过治理 procedure                                                        |
| `accounts.delete` m                       | `{currentPassword,confirmNamespace}`                                    | `{ok:true,signedOut:true}` 后续 cookie 清理并跳登录                                               |
| `audit.mine` q                            | `{skillId,limit?,cursor?}`                                              | `Page<AuditDTO>`，本人 Skill                                                                      |
| `admin.config` q                          | `{}`                                                                    | 生效非敏感 config DTO（§8）                                                                       |
| `admin.accounts` q                        | `{q?:string,limit?,cursor?}`（q/分页规则同 §6.1）                       | `Page<AccountDTO>` namespace 字面子串，可包含 deleted/banned                                      |
| `admin.createAccount` m                   | `{namespace}`                                                           | `{account:AccountDTO,temporaryPassword:string}` 一次显示                                          |
| `admin.banAccount`/`admin.unbanAccount` m | `{accountId}`                                                           | AccountDTO                                                                                        |
| `admin.resetPassword` m                   | `{accountId}`                                                           | `{account:AccountDTO,temporaryPassword:string}` 一次显示                                          |
| `admin.pats` q                            | `{accountId,limit?,cursor?}`                                            | `Page<PatDTO>` 指定账号；仅元数据                                                                 |
| `admin.revokePat` m                       | `{patId}`                                                               | `{ok:true}`                                                                                       |
| `admin.skills` q                          | `{q?:string,limit?,cursor?}`（q/分页规则同 §6.1）                       | `Page<ManagedSkillDTO>` 安全治理元数据，q 匹配 public identity，无 pending 数据，无禁止读取的内容 |
| `admin.withdrawRelease` m                 | `{skillId,skillRevision,version,reason,confirm:true,commandId}`         | `{revision,latest,status}`                                                                        |
| `admin.suspendSkill` m                    | `{skillId,skillRevision,reason,confirm:true,commandId}`                 | 同上                                                                                              |
| `admin.liftSkill` m                       | `{skillId,skillRevision,confirm:true,commandId}`                        | 同上                                                                                              |
| `admin.audit` q                           | `{limit?,cursor?,targetType?,action?}`                                  | `Page<AuditDTO>`，可按白名单枚举筛选                                                              |

内部 mutation 不使用 tRPC batching，单次请求只执行一条命令。所有 uuid 是规范 UUID 字符串，所有列出的输入拒绝未知字段。`PatDTO={id,ownerId,name,createdAt,expiresAt:null|string,revokedAt:null|string,lastUsedAt:null|string,status:'active'|'revoked'|'expired'}`；状态由时间派生（revoked 优先），账号非 active 时凭证已撤销。`AuditDTO={id,occurredAt,actorId:null|string,actorDisplay:string,action,targetType,targetId,skillId:null|string,summary}`。reason 枚举 `secret_exposure|malicious_content|policy_violation|legal_request|other`，不接受内容明文作为理由。审计 action/summary 见 §7。内部 JSON 输入字段与结果按 schema 做 runtime 校验。tRPC 按 HTTP 错误映射自身 `TRPCError` 分类，以 `data.domainCode`、`data.requestId`、`data.issues` 提供稳定业务错误；不依赖 tRPC batching 的 HTTP 状态判定单项成功。`baseLatest` 由 pending.base_release_id 对应版本派生，表示已确认的发布基础；页面另读取当前 Skill latest/revision，若变化则显示两者并要求确认。

### 6.4 Web 路由和行为

| 页面                                                         | 内容与命令入口                                                                                                                                                                                |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                          | 目录与 q 搜索，分页，登录/上传入口。可读卡片含标识、description、latest、最近发布时间                                                                                                         |
| `/@{namespace}/{slug}`                                       | Skill 详情，默认显示 current latest，并列出全部版本。latest=null 时显示无默认及固定历史选择；withdrawn 行无内容链接                                                                           |
| `/@{namespace}/{slug}/versions/{version}`                    | 固定版本详情，说明、文件树、发布说明、哈希及固定 URL/ZIP 下载，明确状态。无版本、下架、撤回显示对应 HTTP 错误和通用文案                                                                       |
| `/login`、`/register`、`/change-password`                    | 账号、准入及强制改密。关闭注册时页面提示，后端阻断                                                                                                                                            |
| `/dashboard`                                                 | 本人已发布 Skill 列表及短期待发布会话。无默认的 active 可直接上传修复。本人 suspended 只显示管理状态和安全版本记录                                                                            |
| `/publish`、`/publish/{uploadId}`                            | 选择新建/更新，上传进度、目录说明、结构化 issue、预览、`SKILL.md` 修正、目标 slug、填写合法版号和说明。显示候选版本将替换的 current latest、过期时间、发布后固定 URL/下载命令、并发刷新重确认 |
| `/settings/account`、`/settings/tokens`                      | 修改密码、注销确认，PAT 有效/历史列表、创建一次性展示和撤销                                                                                                                                   |
| `/dashboard/skills/{skillId}`                                | 所有者安全版本管理、默认版本切换、弃用、归档/恢复、相关审计                                                                                                                                   |
| `/admin`、`/admin/accounts`、`/admin/skills`、`/admin/audit` | 部署只读 config、账号管理、PAT 吊销、包/版本治理、全站审计。禁止展示他人 pending、已撤回包的字节与解析内容                                                                                    |

所有删除待发布内容的命令先显示影响和确认信息（24h 到期在上传页提前告知）。输入非法字段或状态冲突返回原表单、清楚的 field/path 提示和重试入口。新版本提交成功显示固定版本引用及 `curl` 示例，网页下载按钮始终使用已解析版本。页内文本预览走固定版本/同一 owner upload 的读取策略。原始 API 文件附件响应可由有权的页面 fetch 后转义显示，禁止导航到不安全内容。

## 7. 审计、运行日志与限流

### 7.1 审计事件

| action                                                                                               | target 与安全 summary 字段                                                                        |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `account.created`、`account.banned`、`account.unbanned`、`account.deleted`                           | account ID，前后 status，是否临时改密，撤销 session/PAT 数、清理 pending/归档 Skill 数（适用时）  |
| `account.password_changed`、`account.password_reset`、`admin.bootstrapped`、`admin.password_rotated` | account ID、凭证变更标记及撤销数量                                                                |
| `pat.created`、`pat.revoked`                                                                         | token ID、owner ID、expiresAt、revokedAt；仅显式吊销记单条事件，账号批量失效在账号事件中汇总      |
| `release.published`                                                                                  | Skill ID、Release ID、version、packageHash、fromLatest、toLatest                                  |
| `skill.latest_changed`                                                                               | Skill ID、fromLatest、toLatest                                                                    |
| `release.deprecated`、`release.withdrawn`                                                            | Skill ID、Release ID、version、前后 release state、fromLatest/toLatest、withdraw reason（适用时） |
| `skill.archived`、`skill.restored`、`skill.suspended`、`skill.lifted`                                | Skill ID、前后状态、reason、清理 pending 数（适用时）                                             |

每个成功状态变更对应一条审计，账号注销所含 Skill 归档由该账号事件汇总并为受影响 Skill 写各自归档事件，以便所有者历史可追溯。事务失败、重放以及同目标空操作不重复审计。actorId 指向不可重用 user，系统操作 null，actorDisplay 查询时由当前状态推导，注销统一显示已注销用户。所有者的审计查询限本人 Skill 生命周期；管理者可查看全站。不记录失败凭证内容和常规编辑；失败运营事件使用已脱敏 evlog。应用级审计为追加表，部署数据库管理员具备基础设施级修改权。

### 7.2 限流

v1 固定窗口由 PG `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE count < limit RETURNING` 原子计数，分布在应用副本上共享。按请求到达时 DB minute/hour 窗口计算。登录/注册先限流再执行昂贵密码运算，上传在读取 body 前限流，公共原始 GET 在对象读取前限流。对同时适用多个 bucket 的请求都计数，任一拒绝返回 429；计数保留至窗口过期后 24h，由维护任务清理。预算可配置，默认如下。

| 入口                     | 默认预算键与上限                                                   |
| ------------------------ | ------------------------------------------------------------------ |
| 登录                     | 每 IP 20 次/分钟 + 每规范 namespace 10 次/分钟（包括普通无效登录） |
| 自助注册                 | 每 IP 5 次/小时                                                    |
| ZIP 上传及 SKILL.md 替换 | 每账号 20 次/小时 + 每 IP 60 次/小时                               |
| `/api/v1` 及内容页读取   | 每有效账号/PAT owner 或匿名 IP 300 次/分钟，另外每 IP 600 次/分钟  |
| ZIP 下载                 | 每有效账号/PAT owner 或匿名 IP 30 次/分钟，在通用读取之外另计      |
| 其它内部写命令           | 每有效账号 120 次/分钟                                             |

生产仅信任配置的 ingress 传入的 `X-Skillet-Client-IP`，代理必须覆盖来自外部的同名头，应用不得公网直连。`TRUST_INGRESS_IP=false` 时忽略所有客户端提供 IP 头，使用单个缺省来源 bucket（本地演练）；公开部署须配置可信 ingress。IPv6 按 /64 聚合。IP/namespace bucket key 用应用密钥 HMAC 派生，不存原 IP；无凭证/非法 bearer 的请求仍计 IP 桶限制。对账号状态和 secret 轮换后不复用可疑计数。运行日志只存事件类型、耗时、错误 code、requestId 和非敏感资源标识，排除原始 body 及认证 headers。

## 8. 配置与部署

### 8.1 只读运行配置

统一 Varlock schema 校验；不存在必须值、枚举不合法或正整数解析失败，初始化及 readiness 失败。运行配置由环境变量读取，在进程启动后只读。表中“必要”表示无默认，由部署配置；容量 MiB/GiB 按字节整数。非敏感 DTO 为访问模式、自助注册、实际限制、公开 baseURL、管理员 namespace、schema 版本、状态就绪标识；不含库/桶连接串和凭证。

| 环境变量                                                                                                      | 默认/约束                                             | 说明                                                        |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------- |
| `BETTER_AUTH_URL`                                                                                             | 必要，绝对 HTTP(S) origin，生产 https                 | 用户访问 origin，本地 `http://localhost:3001`               |
| `BETTER_AUTH_SECRET`                                                                                          | 必要，≥32 字符，CSPRNG 生成                           | 独立实例长期保管，运行时注入                                |
| `DATABASE_URL`                                                                                                | 必要，postgresql://                                   | 运行角色连接，初始化以独立 migration 角色权限执行 migration |
| `MIGRATION_DATABASE_URL`                                                                                      | 必要，postgresql://                                   | 初始化/迁移专用，不交给 web                                 |
| `BOOTSTRAP_ADMIN_USERNAME`                                                                                    | 必要，合法非保留 namespace                            | 仅 init 进程读取                                            |
| `BOOTSTRAP_ADMIN_PASSWORD`                                                                                    | 必要，符合密码规则                                    | 仅 init 进程读取，密钥重置后显式运行 init                   |
| `INSTANCE_ACCESS_MODE`                                                                                        | `public` / `authenticated`，默认 public               | 公开模式规则                                                |
| `ALLOW_SELF_SIGNUP`                                                                                           | `true`/`false`；缺省 public→true，authenticated→false | 开放受限注册会扩大成员范围，管理台展示                      |
| `MAX_SKILLS_PER_USER`                                                                                         | 50，正整数                                            | 已发全状态 Skill 数                                         |
| `MAX_VERSIONS_PER_SKILL`                                                                                      | 100，正整数                                           | 全历史正式版本数                                            |
| `MAX_PENDING_UPLOADS_PER_USER`                                                                                | 5，正整数                                             | 未过期会话数                                                |
| `MAX_PATS_PER_USER`                                                                                           | 20，正整数                                            | 有效 token 数                                               |
| `MAX_STORAGE_BYTES_PER_USER`                                                                                  | 1073741824，正安全整数                                | 按 snapshot 预留字节                                        |
| `MAX_STORAGE_BYTES`                                                                                           | 10737418240，正安全整数，≥每账号预算                  | 实例预留字节                                                |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`                                                                       | 必要 endpoint 与 bucket，region 默认 `us-east-1`      | path style，Compose 内部 endpoint；接入外部服务时需 TLS     |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`                                                                    | 必要，强随机凭据                                      | runtime bucket 权限，禁止公开                               |
| `S3_CREATE_BUCKET`                                                                                            | Compose init true，外部默认 false                     | true 时 init 检查/创建专用 bucket；需权限                   |
| `TRUST_INGRESS_IP`                                                                                            | false/true，默认 false                                | true 时只信任受控 ingress header，app 后端不直连公网        |
| `RATE_LOGIN_IP_PER_MIN`, `RATE_LOGIN_NAME_PER_MIN`, `RATE_SIGNUP_IP_PER_HOUR`                                 | 20、10、5                                             | 正整数限流                                                  |
| `RATE_UPLOAD_USER_PER_HOUR`, `RATE_UPLOAD_IP_PER_HOUR`                                                        | 20、60                                                | 正整数                                                      |
| `RATE_READ_SUBJECT_PER_MIN`, `RATE_READ_IP_PER_MIN`, `RATE_ZIP_SUBJECT_PER_MIN`, `RATE_MUTATION_USER_PER_MIN` | 300、600、30、120                                     | 正整数                                                      |

固定产品限额（路径、YAML、ZIP、文件、版本长度、期限）见需求 §5 和本文 §4。配置正整数使用十进制无小数、无科学计数法，数量/速率最大 2147483647，容量最大 9007199254740991，byte 计算在数据库 bigint 及 JS BigInt 中进行。低配额调整遵守需求，不改变既有身份和已发布内容；滚动部署时先停止旧配置实例接流量，再要求新策略从提交后的请求生效。

### 8.2 初始启动、管理员与健康检查

Docker Compose 包含 PostgreSQL 18、RustFS（私有持久卷）、一次性 `init`、web、同镜像 `maintenance`。PostgreSQL 与 S3 仅 Compose 内网监听，默认 web 本地映射 `127.0.0.1:3001`，生产接 HTTPS ingress。镜像构建不获取运行密钥或连接生产 DB，不在构建中预绘制依赖 DB 的页面。运行机密通过 `.env`（仅开发/自托管受限文件）或 secrets 挂载加载，Varlock 运行时解析，build 不冻结敏感值。Node 26 standalone 构建产物包含静态资产和配置 schema。

空环境顺序。

1. PostgreSQL、RustFS 启动并通过各自服务健康检查；持久 volumes 初始化。Postgres migration 角色运行受审 migration。`init` 验证全部配置、持久化 schema 版本、bucket 私有与必要读写权限。bucket 已存在时核对归属及配置，不重复创建；禁止用已有陌生公开桶冒充。
2. 管理员初始化通过 PostgreSQL transaction advisory lock 串行化。若无管理员，确认 configured namespace 未被普通用户或墓碑占用后，以内部 Better Auth signup 创建 credential，设置 role=admin，记录 bootstrap 事件。若已有管理员，namespace 必须相同；使用 Better Auth verify 已存 hash。匹配密码时空操作，变更时更新 hash、撤销全部 session/PAT 并记录旋转。若配置名改动、占用、缺凭证或身份不一致，init 失败且无部分写入。禁止服务运行时根据登录用户名提升权限。配置的管理员用户名由 DB 查询用于管理台展示，admin password 不进入 web runtime。
3. `init` 成功退出后 `web` 和 `maintenance` 启动。`GET /health/live` 返回 200 `{status:'ok'}` 仅表明进程存活；`GET /health/ready` 校验配置、DB 当前 migration 版本、唯一管理员已创建、对象私有访问及可读性；成功 200，否则 503 `{status:'not-ready'}`，无内部诊断信息。详细原因进入脱敏运营日志。启动时验证 S3 写权限，readiness 仅轻量查询/HEAD，不反复写测试对象。
4. 操作员按部署文档准备 secrets 与 origin，一条 `docker compose up -d --build` 启动，等待 readiness；重复启动不清理业务数据或重置无变化的账号。密码旋转显式重新执行 init（迁移幂等），确认完成后接流量。

备份采用同一维护窗口暂停业务写/清理，数据库 consistent backup 和桶对象复制，记录 schema/dump 及对象清单。恢复到隔离环境，校验每个 released snapshot key、archive_size、archive_sha256、file manifest/packageHash，检查账号、关键状态、latest、privilege 与配置；备份访问受限。已下架和撤回内容同样受备份访问保护。试恢复成功后再切换服务。容器数据存储必须使用实际持久卷，停止服务不会删除卷。

### 8.3 后续 Workers 路径

Workers 支持为后续部署目标。候选适配方案为 OpenNext（1.21.1 需 Next ≥16.5.2）、`pg@8.23.1` 请求级连接、`drizzle({client,relations,jit:false})`、禁用查询缓存的 Hyperdrive、私有 R2、显式运维 migration/bootstrap 和定时回收。基础运行机制在 workerd 中可用，正式适配须处理 PG socket close 错误事件，并验证应用完整依赖及运行时配置。

支持该部署目标前，在目标 Cloudflare 套餐执行完整构建、workerd 预览、真实 Hyperdrive 事务和 R2 读写、凭证撤销、缓存、最大包、压缩极端输入及并发 CPU/内存/连接/产物限制验证。根据实际平台资源和测试结果确定部署预算。参考 [Cloudflare Workers 限额](https://developers.cloudflare.com/workers/platform/limits/) 和 [Hyperdrive 限额](https://developers.cloudflare.com/hyperdrive/platform/limits/)。

## 9. 实现及验收

测试应走真实 Web/RPC/HTTP、真实 PostgreSQL/RustFS 及独立 ZIP/hash 客户端。单元测试用于纯规则，集成测试验证 DB 事务和对象失败，浏览器 E2E 验证用户旅程。每个需求已有唯一 AC；下列分组列出主要工程顺序及跨边界覆盖。

| 单元               | 验收项                                    | 必须完成的可复现验证                                                                                                                                                                                                                                            |
| ------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1 初始化、身份    | AC-A01–A06、AC-G02 的初始化               | 空库、重复并发 bootstrap、账号映射、直接 native auth HTTP 审查、登录/临时改密、账号/PAT 并发封禁/重置/注销、关闭/开启注册、重启。对每条状态边和非法迁移断言 DB 状态及下一请求结果                                                                               |
| T2 包处理及存储    | AC-U01–U03、AC-P01–P03、AC-G03 的对象     | 合法 ZIP/目录、空文件与 mode、独立 golden vector；路径/Unicode/前缀/元信息、特殊类型、CRC、头、ZIP64、原始和实际解压各上限（恰等与 +1）、YAML 安全类型与 optional/unknown 字段。真实 S3 私有 PUT/Range/DELETE，失败保留旧快照                                   |
| T3 发布及状态      | AC-U04、AC-V01–V06、AC-G03 的并发         | 双 tab CAS、并行同名首版/相同版号、重复幂等、发布/回滚/归档/下架/注销、最后一版撤回/no latest、修复发布、权限及配额并发。事务 fault injection：对象写成功 DB 失败、回执丢失、清理竞态、保留已发布字节。所有成功事件 exactly-once                                |
| T4 发现与公开 API  | AC-D01–D03、AC-T01、AC-T03、AC-G04 的读取 | 每个 GET 由 OpenAPI schema 验证。遍历 public/authenticated × credential（无/有效会话/有效PAT/过期/撤销/混合）× Skill 状态 × Release status × ref/path（已知/非法/不存在），验证不会泄露不该读的资源。固定版链接、最新提交即时可见、恶意 Markdown/文件响应和缓存 |
| T5 PAT、审计、限流 | AC-T02、AC-G01、AC-G04 的写安全           | 令牌一次性、到期时间边界/有效数并行限制、权限/CSRF/越权原生接口、匿名 IP spoof、限流窗口边界、无凭证泄露；检查所有 audit action、失败及重放计数、注销显示和 owner/admin 可见性                                                                                  |
| T6 交付            | AC-G02、AC-G03、AC-G04 及成功标准         | 在隔离 Compose 空卷单命令启动，运行 J1–J6 和完整测试。停止/重启同数据，备份后恢复到新卷并独立校验 hash。记录 3 分钟体验演练结果；若未满足则明确改进体验。常规部署无秘密烘焙或公开数据库/桶端口                                                                  |

### 9.1 首发交付门槛

- 锁定 Node、Next、依赖及容器镜像版本/digest。CI 执行 `pnpm install --frozen-lockfile`、`pnpm run check-types`、`pnpm run check`、业务测试及 Docker 镜像构建。验证构建产物和镜像不包含运行时秘密。
- 在空持久卷的 Docker Compose 环境完成启动、初始化、重复部署、完整 T1–T6 及备份恢复验证，覆盖全部产品验收项。
- 验证最大体积及文件数、不同压缩率和并发请求，记录成功/失败、CPU、内存及对象数，确定目标部署的进程资源、数据库连接池和容量预算。
- 实测核心发布、发现、下载与校验旅程，达到产品需求中的体验目标。后续 Workers 部署也须满足同一业务验收矩阵及实际平台资源限制。
