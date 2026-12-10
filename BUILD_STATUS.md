# AgentSteward v2.16.0 — Build & Verification Status

## 本版本变更

- 上传完成并获得项目 ID 后，浏览器立即切换到代码架构解析工作台；首屏先展示真实目录/模块盘点，不等待完整 AST、调用图或质量基线。
- 上传接口直接返回目录级架构预览；`GET /api/projects/:id/architecture-preview` 与 `project.architecture.preview` WebSocket 事件提供后续阶段更新。
- 解析进度、当前阶段、文件处理数、模块、LOC、符号数、依赖边、AST 覆盖、解析缓存命中与语法诊断均展示真实索引数据。
- 模块依赖拓扑、JS/TS 符号/调用关系和质量基线分阶段生成；质量扫描失败不会抹掉已显示的架构图。
- 首次架构工作台集成 Cytoscape.js 3.35.x，支持拖拽、缩放、适配全图、节点选择和邻域聚焦。
- 解析任务并行执行，文件内容 SHA-256 缓存复用未变化文件的解析结果。
- Tree-sitter 与 SCIP 作为后续多语言解析/符号索引适配器路线记录在 `docs/CODE_INTELLIGENCE.md`，本版本没有冒称已启用相应索引器。

## 已执行验证

- `npm run check`：通过；包括服务端语法检查、前端 JSX 语法/交互特征检查及渐进式索引启动链路检查。
- `npm test`：192 项通过，0 失败。
- `node --check`：核心服务端、索引器、路由及相关测试脚本检查通过（已包含在 `npm run check`）。
- `npm install --ignore-scripts --no-audit --no-fund`：当前环境连接 npm registry 超过 120 秒后超时，未完成正式依赖安装。
- `npm run build`：未执行成功；由于依赖安装超时，当前容器没有 Vite 构建依赖，不能宣称生产构建通过。

## 验证边界

- 本次服务端回归测试使用容器中的临时 Chokidar 兼容桩完成；因此 192 项测试通过并不等同于真实操作系统文件监听已验证。打包源码不包含该临时测试桩。
- 当前容器未能完整安装 npm 依赖，Cytoscape 浏览器端实际运行、不同规模图谱性能、真实 Chokidar 文件事件以及 Vite 生产构建仍需在可访问 npm registry 的标准环境执行验证。
- 当前高置信度语义解析和调用/引用分析以 TypeScript Compiler API 的 JS/TS 路径为主；其他语言维持显式标记的启发式解析，Tree-sitter/SCIP 适配器需要单独接入、按语言安装并通过一致性测试后才能启用。

## 部署验证命令

```bash
npm install
npm run check
npm test
npm run build
npm start
```

## 推荐重点验证

1. 上传完成后应直接进入代码架构解析工作台，目录模块预览先于完整 AST 图谱显示。
2. 解析过程中进度、文件数和图谱阶段应持续更新；模块依赖图不应等待质量基线。
3. 中途刷新浏览器后，通过项目 ID 获取已持久化项目与当前可用预览，继续显示索引进度。
4. 重启服务后，已校验的缓存应恢复；源文件指纹变化时应重新索引，不得把旧拓扑误标为 ready。
5. 修改一个代码文件后，索引应在防抖后重建，并尽量复用未变化文件的解析缓存。
6. 在标准依赖环境验证 Cytoscape 图谱在小/大仓库下的布局时间、拖拽/缩放和节点邻域聚焦体验。
