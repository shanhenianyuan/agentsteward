# Changelog

## v2.16.0 — 渐进式代码架构解析与图谱工作台

- 上传接口在项目持久化后直接返回目录级架构预览；前端立即切换到代码解析工作台，不再等待完整 AST、调用图和质量基线完成后才显示项目结构。
- 新增 `GET /api/projects/:id/architecture-preview` 与 `project.architecture.preview` WebSocket 事件，目录盘点、模块依赖和符号/调用图分阶段更新。
- 新工作台展示实时解析阶段、百分比、文件计数、模块数、代码行数、符号数、AST 覆盖、缓存命中和语法诊断；解析错误在工作台内呈现，不覆盖已显示图谱。
- 接入 Cytoscape.js 3.35.x（MIT）作为首次架构工作台的网络图渲染器，支持画布拖拽、缩放、适配全图、节点选择及上下游邻域聚焦。
- 并行解析源码，默认 8 个 worker（可通过 `CODE_PARSE_CONCURRENCY` 配置，限制 2–12）；解析输入优先复用 watcher 快照，避免导入后重复顺序读取文件。
- 新增逐文件 SHA-256 解析缓存；增量索引只重解析内容发生变化的文件，并自然移除已删除文件的旧缓存项。
- 修复索引阶段进度从 AST 解析跳转至模块依赖构建时的数值倒退；首次目录预览保留真实行数。
- 明确 Tree-sitter 多语言语法解析与 SCIP 语义索引作为后续插件化接入目标；本版本并未声称已启用这些语言索引器。GitNexus 未直接打包，避免把其 PolyForm Noncommercial 许可带入产品依赖。
- 验证边界：服务端语法和静态链路检查执行；完整依赖安装/生产构建受当前环境 npm 安装超时影响，需在标准部署环境执行 `npm install && npm run check && npm test && npm run build`。

## v2.15.0 — 索引持久化、后台启动与增量刷新

- 新增压缩索引缓存：模块、文件、符号、依赖边及质量基线以 gzip 持久化，恢复前校验项目 ID、缓存结构和当前工作区 SHA-256 内容指纹；缓存失效时自动重新索引。
- 移除已有项目 AST/质量全量扫描对 HTTP 服务启动监听的阻塞；服务可用后再调度项目索引，避免大型仓库逐个同步索引导致服务端口迟迟不可用。
- 为跨项目索引增加全局并发限制，默认 `INDEX_CONCURRENCY=2`，支持 1–4 范围内配置。
- 文件变更后将索引标记为 queued，并通过默认 900ms 防抖合并连续写入；索引运行期间检测到新 revision 时自动重试，避免将过期结果标记为 ready。
- 前端 Dashboard 请求按项目索引周期隔离，避免项目切换/强制重试复用过期 Promise；对已加载项目，增量索引期间保留最后一份有效监控视图，并在顶部显示刷新阶段和进度。
- 新增磁盘缓存恢复、缓存指纹失效、自动增量重建和跨项目并发限制测试。
- 验证说明：`npm run check` 通过；`npm test` 190 项通过（当前受限测试环境使用临时 Chokidar/Diff 测试适配器）；`npm run build` 因环境缺少 Vite 未能执行，真实 OS 文件监听与浏览器端完整 E2E 仍需在安装项目依赖的部署环境验证。

## v2.14.0 — 代码导入、索引状态机与真实模块拓扑端到端加固

- 将项目代码索引明确建模为 `idle → queued → indexing → ready/failed` 状态机；新增阶段、进度、文件计数、模块数、符号数、依赖边数和可恢复错误信息，并通过 `GET /api/projects/:id/index-status` 提供真实状态。
- 新增 `POST /api/projects/:id/index` 作为显式启动/强制重试入口；前端轮询与 WebSocket 共用同一状态，只有索引 `ready` 后才拉取监控 Dashboard，索引失败展示服务端具体原因。
- 上传/注册后台引导不再通过调用完整 Dashboard 聚合来判断索引是否成功，避免 Git、治理面板或其他附属模块失败被误报成代码索引失败。
- 安全治理元数据初始化降级为非阻塞附属能力；其失败不会让已经落盘的项目导入接口返回失败，也不会挡住核心代码索引和实时监控页。
- 质量基线扫描失败时保留真实文件清单、代码符号和模块拓扑，质量区单独显示不可用原因；单个源文件 AST 解析异常自动降级到启发式解析，避免一处异常使整个仓库无法打开。
- 优化拓扑构建的路径查找和边去重，消除重复线性搜索；拓扑图直接绘制索引生成的模块依赖边，并显示真实依赖数量。无静态边时明确显示“未识别到静态依赖”，不伪造连线。
- 修正错误页重试逻辑：索引已就绪但 Dashboard 聚合失败时只重新加载监控视图，不强制重新扫描整个仓库；WebSocket 收到 `ready` 事件时可直接触发 Dashboard 加载。
- 新增质量基线故障隔离测试，并扩展导入、状态轮询、索引恢复、拓扑边和界面重试专项检查。

## v2.13.0 — Upload-to-monitoring workflow repair

- Fixed the post-upload navigation path so a successfully imported repository activates the real-time monitoring page instead of leaving the user on the empty workspace screen.
- Upload and local-registration APIs now acknowledge a durable project import and schedule code/quality indexing in the background; the Dashboard request joins the same in-flight indexing job. Upload imports reuse already-received file bytes as the initial watcher snapshot instead of rereading every file sequentially.
- Dashboard loading now treats safety, change-feed, feature-registry, and task APIs as independently degradable side channels. A token-mode `401` or another optional API failure can no longer cancel the primary `/api/dashboard` response.
- Added a dedicated indexing/loading state and a retryable error state when a project exists but its code inventory cannot be loaded. Concurrent Dashboard requests share one index job to avoid duplicate AST scans.
- Added server-side recognition for common extensionless project files (`Dockerfile`, `Makefile`, `Procfile`, `LICENSE`, `Justfile`, `CMakeLists.txt`) so they appear in the real code inventory and their subsequent file changes enter the watcher path.
- Upload registration now rejects an import that produces no monitorable source/configuration files rather than registering an empty project silently.
- Removed the secondary project-list refresh from the upload navigation critical path; the upload response's project ID activates the monitoring page directly. The project list refreshes independently. Added tests for preserved paths, symbol indexing, extensionless file baselines and change events, shared indexing jobs, and empty imports.


## 2.12.0 — 实时代码变更监督与代码块级风险防护

- 在每个隔离 Git Worktree 启动文件系统监听前，捕获整个有界工作树的前序文件内容快照（不仅限于批准路径），以便计划外路径变化也尽可能展示真实 Diff；对后续新增、修改和删除事件进行逐次前后版本比较。
- 新增 JS/TS AST 与多语言启发式符号差异分析，识别函数、类、方法、接口、类型及模块级声明的新增、修改和删除。
- 将代码块变更与批准计划对照，明确区分“计划内操作”“候选审查点”“操作不匹配”和“计划外代码块变化”，避免把候选点误认为已经批准。
- 未计划的整个文件删除或导出符号删除升级为 critical 并自动冻结任务；任何公共导出符号删除（即使已列入计划）和导出签名变化均按高风险冻结，等待调用方兼容性核验；未计划的内部函数/类删除也会触发高风险冻结。
- 记录脱敏后的源码行级 Diff 预览，Dashboard 通过独立变更查询接口展开真实新增/删除行，任务概览不重复携带大体积 Diff；不把完整文件正文写入审计账本，检测到 PEM 私钥内容时不生成 Diff 预览。
- 新增 `GET /api/safety/changes`，供控制台和外部治理组件读取实时变更记录；健康检查报告新能力标志。
- 限制前序快照规模（单文件 2 MiB、总计 64 MiB、最多 2,500 个文件），二进制或缺失基线的文件不伪造符号删除结论，并明确标注基线不足。
- 新增 21 项专项单元测试，覆盖批准修改、误删导出函数、计划内删除、候选审查点、导出签名变更、整文件删除、Python 公共函数删除和基线缺失等边界。
- 说明：当前监听是文件系统写入后的近实时观测与冻结；要在首次写入前实现原子级阻止，仍需 Agent 写入 Hook/工具网关对接，不能把事后监听表述成操作系统级拦截。

## 2.11.0
- Dashboard 默认开放访问：浏览页面、读取项目数据及使用平台管理 API 不再要求管理员令牌。
- 管理 API 令牌改为显式可选：仅设置 `AUTH_MODE=token` 时启用。
- 模型 Base URL 支持 HTTP/HTTPS，便于连接本地及内网模型服务；仍禁止 URL 内嵌账号密码和查询参数。
- 移除任务列表为空时自动弹出管理员鉴权窗口的行为。
- 保留 Agent 上报接口的服务间 Token，避免把平台页面免登录误解为外部 Agent 上报无需身份标识。

## 2.11.0 — AgentSteward 品牌升级与真实数据治理

- 将产品、包名、Docker 服务/容器、SDK 示例、API 标识、事件属性和 Git 安全引用统一更名为 AgentSteward；移除旧产品标识。
- 首次启动不再自动注册示例仓库；旧数据中识别到的内置 Demo 项目也不会进入项目列表。
- 注册代码库改为系统文件夹选择器，前端预览筛选文件后上传为平台工作区副本；无需手动输入服务端路径。
- 明确浏览器目录导入不会同步用户电脑后续文件变化；原目录实时监听需要由管理员挂载服务端工作区。
- 目录导入支持最多 2,500 个文件、单文件 2 MiB、总量 100 MiB；服务端流式存储在达到总量上限时立即拒绝，避免先将超限请求整体缓存在内存。
- 移除无数据场景下推算的默认健康指数；无功能/质量证据时显示 N/A，不能将证据缺失表现成 100 分。
- Dashboard 无观测事件时显示真实空状态；页脚连接状态改为反映事件流实际连接状态。
- 新增回归测试，验证不自动注册示例项目、Dashboard 指标来自当前仓库，以及无证据时不计算健康指数。

## 2.9.0 — Continuous Health Governance Hardening

- Added optional server-side scheduled health scans (`HEALTH_GOVERNANCE_SCAN_INTERVAL_MINUTES`, default disabled, 15–1440 min when enabled).
- Deduplicated manual and scheduled scans per project within a server process.
- Bound health-governance application state (`policy`, `issues`, scans, latest report) to a state-commit event in the audit hash chain; HMAC signs the committed digest when configured.
- Added a signed-entry requirement marker so stripping a newly required HMAC signature is detected.
- Added online disk verification API and Dashboard control; verification reads persisted data and locks mutations on mismatch.
- Added monotonic audit sequence tracking and state tamper checks for issue/policy/report payloads.
- Fixed low-confidence-only findings being incorrectly promoted to `attention` after persistence.
- Fixed issues reappearing after pending confirmation to reopen with their stable identity.
- Current proof coverage now requires a non-empty Git Commit matching a clean HEAD.
- Hardened HMAC hex validation before constant-time signature comparison.
- Added regression tests for state-only tampering, signature stripping, malformed signatures, stale proofs, debt reopening and scan status.

## 2.7.0 — 功能完整性证明、运行时契约门禁与签名审计锚点

### 功能完整性证明
- 新增版本化功能契约，绑定业务验收标准、启用测试用例、运行环境/服务、证据有效期和候选 Commit。
- 新增 Commit 绑定的功能完整性证明，关联候选 Git Commit、契约摘要、功能档案版本、Git Blob 源文件指纹、逐用例测试结果和运行时差分。
- 证明记录必须与 `proof.generated` 审计事件精确关联；契约或功能档案变化后，旧证明保留为历史记录并明确失效，不得继续作为当前版本凭据。
- 风险豁免改为逐条 `findingId` 确认；明确测试失败、运行时回归、Commit 不匹配、过期证据和源码指纹不完整均不可豁免。

### 运行时契约门禁
- 功能契约可独立设置 Span 错误率增幅、P95 延迟增幅和业务失败率增幅阈值。
- 可要求应用显式上报 `agentsteward.outcome=success/failure`；缺少足够业务结果证据时进入人工复核，不会误认定为稳定。
- 样本、候选 Commit、服务、环境、证据新鲜度、版本身份和延迟直方图完整性均参与门禁。

### 审计账本加固
- 审计事件支持 `AGENTSTEWARD_AUDIT_HMAC_KEY` 逐条 HMAC-SHA256 签名（密钥至少 32 字节）。
- 新增独立账本头锚点 sidecar，检测事件尾部删除、账本截断、签名剥离和锚点回滚。
- 发现篡改后校验操作不会重写锚点；契约和审批写操作继续 fail-closed。
- 文件与锚点使用临时文件、fsync、权限收紧和原子重命名持久化。

### 验证
- 新增运行时阈值阻断、业务结果强制埋点、HMAC 错误密钥、日志尾部截断、签名剥离和独立锚点删除测试。
- 需要注意：HMAC 密钥丢失/变更会使已签名账本无法验证；本版本不提供自动密钥轮换。高等级部署应将密钥托管在 Secret Manager，并将锚点定期复制到外部不可变存储。

## v2.5.0 — 智能回归治理可靠性与幂等增强

### 新增与优化
- 功能测试覆盖统计排除禁用/待实现用例，避免未验证草案虚增覆盖率。
- 模型生成的多个测试草案通过 `draftId` 精确匹配；未匹配的草案保留规则生成结果。
- 限制单次模型测试草案上下文规模，超出部分继续使用确定性规则草案。
- 测试草案审批使用稳定测试用例 ID，支持重复请求和中途恢复，避免重复登记。
- 修复建议只接受“较强/高度关联”证据；可能关联和证据不足时要求先人工根因调查。
- 修复任务继承受影响功能已启用测试的白名单验证命令，支持 pytest 等非 Node 项目。
- 修复建议重复审批返回已有任务，避免任务计划重复创建。
- Dashboard 显示修复任务采用的验证命令，并根据证据强度控制建议入口。
- 新增针对禁用测试覆盖、模型草案配对、重复审批、证据门槛和命令继承的专项测试。

### 安全边界
- 生成的测试代码仍是待审核草案，不自动写仓库、不自动执行。
- 任何新测试仍需隔离 Runner 精确逐用例通过和 Commit 绑定后才能启用。
- 不将低置信度关联升级为自动修复；所有修复仍需人工批准并重新经过标准任务计划审批。

## v2.4.0 — 智能测试生成、跨功能回归关联与受控修复

### 新增
- 新增智能回归治理工作台，整合测试设计草案、跨功能异常关联分析和修复任务建议。
- 基于任务影响功能、受影响符号、历史用例覆盖缺口和运行时差分异常生成测试设计草案。
- 支持可选 OpenAI 兼容模型辅助完善测试前置条件、步骤、断言和代码草案；未配置模型时使用结构化规则生成。
- 测试设计草案必须经过人工批准，批准后仅创建禁用的功能测试记录和独立测试实现任务，不会自动写入仓库或执行生成代码。
- 新增可信 Runner 对禁用测试草案的显式单项验证入口；只有 Runner 返回精确 `testCaseId`、逐用例 `passed` 和 Git Commit 后，平台才允许人工启用测试。
- 新增跨功能回归关联分析，融合静态功能影响、运行时嵌套 Span、候选 Commit、服务/环境一致性及历史测试逐用例失败。
- 对多证据高度关联的明确回归，可冻结关联任务并生成严重预警，要求工程负责人确认。
- 新增修复任务建议与人工审批流程；审批仅创建常规任务计划，继续复用既有隔离 Worktree、验证 Runner、人工审批和 Git 安全集成闭环。
- 新增工程智能档案持久化存储和专项自动化测试。

### 安全边界
- 模型生成的测试代码始终是未执行草案，不会被平台直接写入或运行。
- 测试用例默认禁用；未获得精确逐用例结果和对应 Commit 时不能启用。
- 跨功能分析输出“关联程度”，不宣称形式化因果证明；低证据情况明确显示证据不足。
- 修复建议必须人工审批，批准后仍需通过标准任务计划审批和安全开发流程，不自动创建安全工作树或移动主分支。
- 对运行时关联证据不足的回归不猜测根因，也不会自动触发高置信度冻结。

## 2.2.0

- Hardened runtime differential gating when P50/P95 quantiles reach the top histogram bucket; overflow values are lower bounds and require manual review.
- Added first-class Commit aggregation to feature/symbol runtime evidence summaries and Dashboard candidate details.
- Excluded old Commit spans without `service.version` from unattributed candidate traffic.
- Prevented a candidate version/Commit identical to the captured baseline identity from being treated as proof of a new release.
- Prefer a uniquely observed new Git Commit when the supplied `service.version` is unchanged, preserving precise comparison for same-version redeployments.
- Extended the OTel helper to attach `vcs.revision` and expanded regression coverage for Commit-only deployments and latency histogram saturation.

## 2.1.0

- Added version-aware, feature-level before/after runtime differential regression for task and release review.
- Added Git Commit identity from OTLP Resource/Span attributes (`vcs.revision`, `deployment.revision`, `service.commit`) and explicit candidate Commit comparison.
- Prioritized Commit-level candidate isolation over service version; mixed Commit/version deployments and unversioned traffic require human review.
- Added same-hour capture watermarks and pre-capture subtraction for candidate Commit/version metrics.
- Excluded old Commit telemetry without `service.version` from unattributed candidate traffic.
- Added P50/P95 saturation flags; quantiles that hit the top histogram bucket are treated as lower bounds and cannot auto-pass latency comparison.
- Added Commit counts to persisted runtime aggregation and exposed candidate Commit identity in the differential Dashboard.
- Extended the Node.js OTel helper with `serviceCommit` annotation and documented injecting the deployed Git SHA.
- Added regression tests for same-version/different-Commit deployments, pre-capture watermark handling, stale Commit exclusion, P95 overflow, and Resource-level Git revision parsing.

## 2.0.0

- Added persisted, windowed code-level runtime evidence mapped from OTLP spans to indexed files, symbols, registered features and historical test cases.
- Added a full feature observability matrix that retains unobserved features and explicitly labels missing observations as unknown, not unused.
- Added hourly/daily runtime activity timeline, observed symbol lists, service version/environment evidence and nested-span relationships.
- Improved OTLP resource attribute handling for `service.version` and deployment environment metadata.
- Added runtime evidence overlays to impact analysis and task-planning model context, including changed/affected code symbols.
- Added an optional Node.js helper for attaching AgentSteward code/feature/test attributes to active OpenTelemetry spans.
- Added explicit limitations: runtime spans are not test coverage or proof of correctness; nested spans are not static call edges; raw trace retention belongs in a dedicated trace backend.
- Added service/environment/error-span context to affected feature impact cards and surfaced existing runtime errors as baseline review signals, not as automatic defect assertions.
- Hardened OTLP event persistence: raw host source paths are used only for in-memory unique matching; event history retains relative paths/basenames and a small allowlist of attributes, not arbitrary telemetry fields or secrets.
- Added regression tests for complete feature matrix, hourly timeline, OTel attributes and task-planning runtime context.

## 1.9.0

- Fixed symbol indexing so ordinary local variables do not become standalone graph nodes.
- Added caller-owned unresolved call-site evidence with source file, line, expression and call kind.
- Scoped unresolved-call risk to the changed symbols/files and their propagated impact scope.
- Added an impact-graph panel for unresolved call sites relevant to a selected change.
- Kept conservative project-wide risk for legacy graph snapshots that do not include call-site ownership.
- Added explicit truncation signals for unresolved-call evidence and task-focused graph context.


## 1.8.0

- Added a TypeScript Compiler API symbol-reference graph alongside the function call graph.
- Indexed interfaces, type aliases, enums, enum members, properties, module constants and scoped helper functions.
- Propagated public contract changes to downstream features and historical regression cases.
- Added explicit index truncation signals and high-risk gating for incomplete impact graphs.
- Excluded non-project dependency declarations from workspace-owned symbol indexes.
- Updated impact graph and task review UI to separate calls from contract references.

## 1.7.0

- Added function-level impact graph, TypeScript path alias resolution, affected feature mapping and regression test selection.
