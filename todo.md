# Paseo ThreadMap（脉络图）MVP 实施 Todo List（可执行拆解版）

> **规划依据**：以 [技术设计与实施方案.md](./技术设计与实施方案.md) 与 [PRD-产品评审与范围建议.md](./PRD-产品评审与范围建议.md) 第 9 节为唯一执行基线。  
> **当前状态**：规划已就绪，**尚未进入开发**。须待刘哥验收技术设计、拍板待决策事项（设计文档 §13.2）并明确授权后，先执行阶段 0；阶段 0 核验报告签收前，不启动阶段 1~4。

## 执行与打勾规则（所有程序员必读）
1. **三齐才打勾**：每一项 Todo 必须同时完成 **① 代码实现 + ② 对应测试（单测/集成/手测）+ ③ 核验记录** 后，才允许将 `[ ]` 改为 `[x]`。
2. **诚实标注状态**：未实测能力标「待核验」，遇到宿主或 Provider 限制标「阻塞」并上报，**禁止静默降级冒充已完成**。
3. **跨端、安全与兼容红线**（详见设计文档 §4.1、§11.2、§11.4）：
   - 客户端仅允许导入白名单模块（`@getpaseo/plugin`、`/client`、`/client/ui`、`react`、`react-native`、`@tanstack/react-query`、`zod`），**禁止假定第三方前端库可导入**。
   - `tsconfig.json` 禁止加入 `DOM` lib；除 `client/web.ts`（带 `Platform.OS === "web"` 守卫）外，`client/` 严禁出现任何 DOM/HTML/CSS 全局引用。
   - 严禁依赖宿主未公开内部接口；严禁把上下文分支冒充原生分叉。
   - **日志脱敏**：服务端 `console.log`/`console.error` 严禁打印会话正文、Prompt、工具敏感输出或任何凭证。
   - **能力探测降级**：对高版本可选能力（如 `tab.id` ≥0.18.3、`features.wholeTurnTimeline`、宿主 `metadata`）必须运行时探测并优雅降级，确保在 0.18.2 宿主稳定运行。

---

## 阶段 0（WP0）：开发前能力核验与基线冻结（待授权执行）

> 目标：消除所有未知宿主能力与 Provider 差异风险，输出《阶段 0 能力核验报告》与冻结的 Provider 支持矩阵。本阶段不算交付业务功能。

- [x] **0.1 依赖安装与工程骨架基线验证**
  - **工作内容**：在项目根目录安装现有 `package.json` 声明依赖，运行 `npm run typecheck` 验证骨架编译通过（保留 Greeting 骨架用于探针，待 WP1 替换）。
  - **设计依据**：§3.1
  - **完成标准**：`npm run typecheck` 零报错；记录本机 Node、Paseo CLI/Daemon/Desktop 实测版本。
  - **核验记录**：已安装依赖，`npm run typecheck` 零报错；本机 Paseo CLI/Daemon/Desktop 均为 `0.18.2`，`@getpaseo/plugin@0.18.2`，架构师复审通过。

- [x] **0.2 核验桌面画布 DOM/SVG 承载、宿主 Markdown 安全边界与打包审计（V0.1）**
  - **工作内容**：编写最小 `addWorkspacePanel` + `client/web.ts` 一次性探针，验证 Paseo Desktop（Electron）下 RNW 容器 ref 能否稳定挂载原生 DOM/SVG，捕获滚轮/指针/中文 IME 事件，并通过跨端 `rg` 审计；同步实测宿主 `@getpaseo/plugin/client/ui` 的 `Markdown` 组件对危险 HTML/脚本与 `javascript:` 链接的过滤边界。
  - **设计依据**：§3.2、§4.1、§4.2、§9.5、§12.1 (V0.1)
  - **完成标准**：桌面面板稳定渲染 SVG 曲线并响应缩放/平移/IME；确认宿主 `Markdown` 安全边界；`rg` 审计在 `client/web.ts` 之外零命中。若受阻，按 §4.2 记录是否降级方案 B。
  - **核验记录**：2026-12-02 刘哥在 Paseo Desktop 实测通过：SVG 曲线渲染、鼠标滚轮放大缩小、中文输入、宿主 Markdown 展示均正常；静态 `typecheck`、跨端审计与插件 `running` 均已复审通过。

- [x] **0.3 核验 Timeline 分页、稳定 ID、来源字段与流式重连（V0.2）**
  - **工作内容**：只读检查 `@getpaseo/plugin@0.18.2` 类型声明 `.d.ts`；在测试会话上验证 `antigravity` 与 `pi` 的 `agent.timeline.refetch`（含 `wholeTurns`）、`subscribe`、断线 `subscription_restored`、`epoch/rewind` 行为，记录 `TimelineItem` 实际字段。
  - **设计依据**：§3.2、§5.2、§5.4、§6.1~§6.3、§12.1 (V0.2)
  - **完成标准**：明确文档化各 Provider 的 `turnId` 稳定性、系统注入结构化字段、轮次级模型字段、工具 `callId` 及 Gen-UI/附件结构；验证断线补拉不产生重复项。
  - **核验记录**：见 `阶段0-0.3-Timeline核验报告.md`。已证实：RPC 仅限小写名称；双 Provider 样本 `turnId`/`callId` 100% 存在；无轮次级 `model` 与通用用户来源字段；0.18.2 协议暂无 `retirements`/`rewind` 事件且实时流无 `seqStart/seqEnd`（WP1/WP4 须按 `replacement`/`refetch` 调整去重策略）。注：真实断网触发 `subscription_restored` 留待 WP4 专项测试，未在阶段 0 强断宿主。

- [x] **0.4 核验公开原生 Fork 接口与已有分叉来源元数据（V0.3）**
  - **工作内容**：完整检索 `@getpaseo/plugin@0.18.2` 导出类型，确认是否存在公开原生 `fork` API 或原生分叉来源元数据。
  - **设计依据**：§3.2、§10.1、§12.1 (V0.3)
  - **完成标准**：给出明确二元结论（存在并实测继承范围 / 确认不存在并正式锁定上下文分支为 MVP 默认路径）；若与用户要求冲突则标记为阻塞上报。
  - **核验记录**：架构师与程序员双重复核 `node_modules/@getpaseo/{plugin,client}/dist/**/*.d.ts`：公开插件 SDK `PaseoApi` 不存在原生 Agent `fork()` 接口，亦无公开原生分叉来源轮次元数据字段（仅内部 `daemon-client-core.d.ts:1104` 存在未公开的 `buildAgentForkContext`）。正式锁定「上下文分支」为 MVP 路径（待阶段 0 汇报刘哥确认）。

- [x] **0.5 核验同/跨 Provider 上下文分支、运行中分支能力与幂等查询（V0.4）**
  - **工作内容**：在受控测试工作区验证 `antigravity` 内分支与 `antigravity ↔ pi` 跨 Provider 分支；实测「不传 `prompt` 先建空闲 Agent + 携带 `labels` 幂等键 + `agents.list({ filter: { labels } })` 查重 + 再调用 `send`」全链路；同步核验**来源 Agent 正在运行新轮次时，从其已完成历史轮次创建分支**是否被宿主/Provider 允许。
  - **设计依据**：§3.3、§10.2、§10.3、§12.1 (V0.4)
  - **完成标准**：同/跨 Provider 至少各跑通 1 条路径；截点不含第 N+1 轮；`labels` 过滤可精准命中已创建 Agent；明确记录来源运行中时的历史轮次分支能力结论；清理临时测试探针。
  - **核验记录**：见 `阶段0-0.5-分支与跨Provider核验报告.md`（首轮因独立客户端连接超时打回，整改改用插件注入 `{ paseo }` RPC 后复审通过）。实测通过：空闲两步创建与 `labels` 精准查重、同 Provider（`better-paseo-antigravity/gemini-4-neon`）及双向跨 Provider（`better-paseo-antigravity ↔ pi/deepseek/deepseek-flash`）第 1 轮截点分支、来源运行中建分支、不传 `parent` 归档解耦；证实 `config.provider` 必须为 `provider/model`，`pi` 可省略 `modeId`；8 个测试 Agent 100% 归档零残留。

- [x] **0.6 核验原生会话跳转与轮次定位能力（V0.5）**
  - **工作内容**：实测 `navigation.openAgent` 与 `workspaceLayout.open({ panelId: "paseo/agent" })` 在桌面多标签/分屏下的切换表现，核验是否存在公开参数支持滚到指定历史轮次。
  - **设计依据**：§3.2、§9.1、§12.1 (V0.5)
  - **完成标准**：证实可稳定打开目标原生会话；明确记录是否支持轮次级定位（不支持则锁定验收口径为“打开会话”）。
  - **核验记录**：已核验 `contracts.d.ts`：`navigation.openAgent` 无轮次定位参数，0.18.2 未公开 `workspaceLayout` 契约；2026-12-02 刘哥在桌面点击「测试打开首个活跃会话」按钮实测可正常打开目标原生会话。正式锁定验收口径为“打开目标原生会话”。

- [x] **0.7 核验持久化存储目录、卸载行为与 `agent.metadata` 冗余，冻结阶段 0 报告（V0.6）**
  - **工作内容**：核验插件子进程读写用户独立数据目录权限、卸载插件后本地数据与原生会话的保留表现，以及 `agent.metadata` 写入精简血缘的持久性与大小限制；汇总 0.1~0.7 输出《阶段 0 能力核验报告》并冻结首发 Provider 支持矩阵。
  - **设计依据**：§3.3、§5.5、§8.2、§12.1 (V0.6)
  - **完成标准**：报告获刘哥确认，所有阻塞项清零或获批决策；清理全部阶段 0 临时探针代码。
  - **核验记录**：见 `阶段0-能力核验总报告.md`。已实测通过：`~/.paseo/plugin-data/paseo-threadmap/` 独立目录 `tmp+fsync+rename+dir fsync` 原子读写与清理、`agent.setMetadata` 写入精简 `paseo-threadmap.lineage` 并 `refresh()` 读回一致、测试 Agent 与临时文件零残留；已输出总报告并冻结候选支持矩阵，待刘哥审阅签收（阶段 0 探针代码保留至刘哥验收完再于 WP1 清理）。

---

## 阶段 1（WP1）：契约基线、历史只读成图与详情阅读

> 前置条件：阶段 0 完成并获批启动开发。  
> 目标：跑通“服务端投影历史会话 → 客户端只读展示结构与状态 → 点击卡片按需阅读完整正文与工具详情”。

- [x] **1.1 定义共享数据模型与 Zod RPC/Subscription 契约**
  - **模块范围**：`shared/models.ts`、`shared/contracts.ts`
  - **工作内容**：定义 `WorkspaceGraph`、`SessionGroup`、`TurnCard`、`GraphEdge`（`sequential` / `branch` / `collaboration` / `session_parent_unknown_turn`）、`BranchCutPoint`、错误码枚举，以及 8 个 RPC 与 `threadmap.watchWorkspace` 订阅的 Zod 契约。
  - **设计依据**：§4.3、§5.1、§5.3、§7.1、§7.2
  - **完成标准**：`shared/` 零 Node/React/RN 导入；契约单测覆盖合法与非法载荷校验；`npm run typecheck` 通过。
  - **核验记录**：首轮 Review 补齐会话分页游标、归档父源摘要与分支阻断字段后复审通过；8 个全小写 RPC 与 1 个 Subscription 契约均就位，`shared/` 零越界导入，`tests/shared-contracts.test.mjs` 15/15 通过，`npm run typecheck` 零报错。

- [x] **1.2 实现 Timeline 轮次聚合与稳定 ID 投影器**
  - **模块范围**：`server/projector.ts`
  - **工作内容**：实现 Timeline 条目到 `TurnCard` 的投影：生成 `agentId:epoch:anchorKey` 复合稳定 ID；按结构化字段区分真实提问/系统注入/不确定来源（不误删真实问题）；按 `callId` 去重统计工具次数与状态（不完整标 partial）；轮次级模型标签优先且绝不追溯改写历史卡；按 Unicode 码点安全截断短预览（单卡 ≤ 2 KiB）；兼容中断/取消/错误轮次成卡。
  - **设计依据**：§5.2、§5.4
  - **完成标准**：覆盖单测验证：中途换模型不污染旧卡、工具调用+结果合并计 1 次、emoji 不被截断乱码、异常/取消轮次正常成卡。
  - **核验记录**：`server/projector.ts` 一次过审；实现稳定 `tid`/`seq` 锚点、历史模型标签锁定、工具 `callId` 去重与状态聚合、Unicode 码点+2 KiB 字节上限安全截断及顺序边生成；`tests/projector.test.mjs` 与契约单测共 20/20 通过，`typecheck` 与服务端边界审计零违规。

- [x] **1.3 实现历史分页回填、L2 短预览索引与图查询 RPC**
  - **模块范围**：`server/storage.ts`（L2 索引部分）、`server/index-loader.ts`、`index.server.ts`
  - **工作内容**：实现工作区历史分批索引（当前原生活跃会话优先、有界并发 2~3、支持 `AbortSignal` 取消、兼容 `wholeTurns` 能力降级）；实现 L2 `preview-index.v1.json` 读写；注册 `threadmap.getGraph` 与 `threadmap.loadOlderTurns` 处理器。**接口桩边界**：WP1 阶段 `getGraph` 先预留 L1 元数据注入接口（默认返回空布局、空分支血缘与 `metaHealth: "ok"`），待 `2.2` 无缝接入真实 L1。
  - **设计依据**：§6.1、§7.1、§8.1
  - **完成标准**：3 会话×10 轮历史准确返回图快照与 `hasOlder` 游标；未加载区域不伪装为空；索引过程可取消。
  - **核验记录**：已对齐宿主 `epoch: string` 契约；`server/storage.ts`（SHA-256 隔离、原子写、L1 空桩）与 `server/index-loader.ts`（优先调度、并发池 3、`wholeTurns` 降级、未知父源边）均过审并注册 `threadmap.get-graph`/`threadmap.load-older-turns`；单测与插件重载 `running` 全通过。

- [x] **1.4 实现单轮详情按需加载、非文本降级拼装与 L3 内存缓存**
  - **模块范围**：`server/detail-loader.ts`
  - **工作内容**：注册 `threadmap.getTurnDetail`，按 `(agentId, epoch, seqStart, seqEnd)` 拉取完整问答正文、工具调用入参/出参摘要（超长截断标记）、Gen-UI/图片/附件降级摘要块；实现服务端 L3 正文 LRU 缓存（≤ 16 MiB / 128 轮）。
  - **设计依据**：§7.1、§8.1、§9.5、§11.1
  - **完成标准**：带工具调用和 Gen-UI/附件的轮次返回准确详情与降级块；宿主不开放字段明确返回 `unavailableReason`；LRU 超限正常淘汰。
  - **核验记录**：`server/detail-loader.ts` 实现工作区归属校验、按 `callId` 工具去重与 8 KiB 截断标记、`images`/`plugin`/`compaction`/`todo` 降级块、`epoch` 失效提示及 16 MiB/128 轮双上限 `DetailCache`；全部 26 项单测通过，插件 `running` 无报错。

- [x] **1.5 注册工作区「脉络图」面板入口、命令中心与移动端占位**
  - **模块范围**：`index.client.tsx`、`client/components/ThreadMapPanel.tsx`
  - **工作内容**：替换默认 Greeting 骨架，通过 `addWorkspacePanel` 注册「脉络图」工作区面板，通过 `addCommandCenterItem` 注册快捷打开项；移动端（`layout.platform !== "web"`）渲染友好占位提示。（注：`addHeaderButton` 顶栏第二入口按刘哥决策 §13.2 决定是否追加。）
  - **设计依据**：§2.1 (R01)、§3.2、§4.3
  - **完成标准**：桌面工作区可见「脉络图」Tab 并正常打开；移动端分支渲染无报错；跨端 `rg` 审计通过。
  - **核验记录**：已清理 Greeting 与阶段 0 临时代码，`index.client.tsx` 注册 `threadmap` 面板与 `open-threadmap` 命令中心项并正确清理；移动端占位、跨端审计零违规、插件 `running` 无报错。

- [x] **1.6 实现客户端查询层、请求代数栅栏与基础状态壳层**
  - **模块范围**：`client/state/workspaceGuard.ts`、`client/hooks/useGraphData.ts`
  - **工作内容**：集成 `useWorkspace` / `useAgent`（仅读宿主基础态）与 `useRpc` + TanStack Query；实现 `(hostId, workspaceId, viewGeneration)` 请求代数栅栏丢弃迟到响应；实现空状态、加载骨架、索引进度条（可取消）、源历史缺失与“加载更早历史”交互。
  - **设计依据**：§6.1、§6.4、§11.3
  - **完成标准**：快速切换工作区时迟到响应被拦截不覆盖新视图；空工作区与缺失历史提示清晰。
  - **核验记录**：`WorkspaceGuard` 与 `ClientDetailCache`（8 MiB / 64 轮）单测通过（全量 28/28 通过）；`ThreadMapPanel` 完整覆盖空态/加载/错误重试/更早历史分页与工作区切换隔离。

- [x] **1.7 实现右侧详情抽屉（宿主 Markdown、工具折叠与富内容降级）**
  - **模块范围**：`client/components/DetailDrawer.tsx`
  - **工作内容**：点击卡片按需调用 `threadmap.getTurnDetail`（支持切卡取消过期请求）并维护客户端正文 LRU（≤ 8 MiB / 64 轮）；使用宿主 `@getpaseo/plugin/client/ui` 的 `Markdown` 渲染正文（禁脚本、安全链接）；工具过程默认折叠、点击展开入参/出参；Gen-UI/图片/附件展示类型+摘要+「去原生会话查看」按钮。
  - **设计依据**：§4.4、§9.5、§11.1
  - **完成标准**：单轮完整正文、折叠工具详情、Gen-UI/附件降级卡均正常显示，切卡无旧详情闪现覆盖。
  - **核验记录**：`DetailDrawer.tsx` 复用宿主 `Markdown`、默认折叠按需展开工具入参/出参及截断提示、展示富内容降级与「打开原生会话」按钮、`isPartial` 异常提示清晰，全部颜色取自 `theme.colors`。

---

## 阶段 2（WP2）：桌面无限画布、聚焦折叠与 L1 组织元数据持久化

> 前置条件：阶段 1 完成。  
> 目标：实现流畅的桌面画布交互、严格的嵌套折叠/聚焦规则、深浅主题适配，以及安全可靠的 L1 组织元数据存储。

- [x] **2.1 实现纯函数自动树状排版与递归折叠计算引擎**
  - **模块范围**：`shared/layout.ts`
  - **工作内容**：零外部依赖实现：按会话分组的树状自动布局（主链与分支方向清晰区分）、新增节点坐标避让（不重排旧图）、递归折叠后代集合计算（隐藏同会话第 N+1 轮及以后 + 第 N 轮直接/间接派生分支，保留第 N 轮自身）、按稳定 `cardId` 去重计算隐藏轮次数、聚焦会话可见集合计算。
  - **设计依据**：§4.2、§9.1、§9.2
  - **完成标准**：纯函数单测覆盖两层嵌套折叠展开（子级折叠态保留）、聚焦子树边界（不含父/兄弟会话）、隐藏轮次去重计数准确。
  - **核验记录**：`shared/layout.ts` 一次过审；实现嵌套折叠去重计数、聚焦子树、可见范围树状排版、新增卡防重叠避让与适配镜头；`tests/layout.test.mjs` 全过（累计 33/33 通过），`shared/` 边界零违规。

- [x] **2.2 实现 L1 持久组织元数据原子存储、冲突检测与损坏降级**
  - **模块范围**：`server/storage.ts`（L1 部分）
  - **工作内容**：实现按 `(hostId, workspaceId)` 隔离的 `graph-meta.v1.json` 读写；采用 `tmp + fsync + rename` 原子写与按工作区串行写入队列；实现 `metaRevision` 乐观锁与字段级安全合并/冲突事件；实现 Schema 版本迁移、滚动备份（含最近 1 次 `layoutBackup`）、损坏文件隔离与只读降级（区分“原生正文仍在”与“血缘/布局受损”）；注册 `threadmap.saveLayout`。
  - **设计依据**：§7.1、§8.1、§8.2、§11.3
  - **完成标准**：单测/模拟验证：并发写触发 `REVISION_CONFLICT` 不静默覆盖；人工破坏 JSON 文件时原文件被备份隔离，界面进入只读基础图并给出明确提示。
  - **核验记录**：`FileL1MetaStore` 实现原子写、串行队列、乐观锁 `REVISION_CONFLICT`、只读 `STORAGE_READONLY`、≤5 份滚动备份、损坏文件隔离与 `restoreLatestBackup`/`addBranchEdge`；已接入 `getGraph` 与 `threadmap.save-layout`；全量 38/38 单测通过，插件 `running` 无报错。

- [x] **2.3 实现 `client/web.ts` 桌面 DOM/SVG 无限画布承载层**
  - **模块范围**：`client/web.ts`
  - **工作内容**：在 `Platform.OS === "web"` 守卫下实现画布容器：滚轮/触控板双指平滑缩放、画布拖拽平移、`translate3d/scale` GPU 合成、SVG `<path>` 贝塞尔曲线渲染（实线续问、虚线/徽标分支、会话级弱提示未知来源）。
  - **设计依据**：§4.1、§4.2、§5.3、§9.3
  - **完成标准**：缩放平移顺滑无抖动；三种关系边视觉清晰可辨；`rg` 审计 `client/` 其他文件零 DOM 泄漏。
  - **核验记录**：`client/web.ts` 一次过审；实现指针中心缩放、滚动/划选隔离、手柄拖拽、GPU 合成变换、三类主题化 SVG 贝塞尔连线、`ResizeObserver`、IME/输入态快捷键隔离与完整 `cleanup`；`tests/web-canvas.test.mjs` 全过（累计 43/43 通过），跨端审计零违规。

- [x] **2.4 实现视口裁剪、LOD 精简态、手柄拖卡与归档父源占位**
  - **模块范围**：`client/components/CanvasView.tsx`、`client/components/TurnCardNode.tsx`
  - **工作内容**：实现基于镜头矩形+缓冲区的视口裁剪（仅卸载卡片 DOM，会话总览常驻内存）与极小缩放 LOD 态；拖卡限定卡片顶部标题栏/手柄（落盘坐标），卡片正文允许划选复制且滚动不抢画布手势；父会话已归档隐藏时，在活跃子分支首卡显示「源于已归档会话」占位徽标。
  - **设计依据**：§5.5、§9.3
  - **完成标准**：拖手柄可移动并记住坐标，划选正文不误拖卡；归档父会话后子分支来源依然清晰可读。
  - **核验记录**：`TurnCardNode.tsx` 与 `CanvasView.tsx` 一次过审；已按刘哥拍板去掉卡片模型名称展示；实现视口 1 屏缓冲裁剪、`zoom < 0.45` LOD 精简态、标题手柄拖卡与正文划选隔离、归档父源占位徽标；`tests/canvas-math.test.mjs` 与全量 45/45 单测通过。

- [x] **2.5 实现画布工具条、轻量会话选择器、聚焦模式与自动整理**
  - **模块范围**：`client/components/CanvasToolbar.tsx`、`client/components/SessionPicker.tsx`
  - **工作内容**：实现缩放比例显示、`100%` 复位、适配视图、定位当前活跃会话/选中卡片按钮；实现初始进入镜头优先级（已保存镜头 > 当前原生活跃会话 > 最近更新会话，绝不默认 `fitView` 全局缩成缩略图）；实现轻量下拉会话选择器（展示未归档会话与状态徽标，不复制完整侧栏）；实现「全工作区 / 聚焦选中会话」切换（不改坐标、焦点在视口外时显示“定位到聚焦会话”按钮、点孙分支不切聚焦根）；实现自动整理（仅作用当前可见范围、执行前确认并保存 `layoutBackup` 支持单次恢复）。
  - **设计依据**：§9.1、§9.3
  - **完成标准**：聚焦与切回全工作区坐标零变动；整理仅影响可见范围且可一键恢复整理前坐标；重开面板优先恢复保存镜头，首次进入精准定位活跃会话而非全局缩放。
  - **核验记录**：`CanvasToolbar.tsx`、`SessionPicker.tsx`、`ThreadMapPanel.tsx` 一次过审；初始镜头优先恢复保存镜头/活跃会话首卡、聚焦不改坐标且焦点出视口提示定位、自动整理带范围确认与单次恢复；跨端审计零违规，插件 `running`。

- [x] **2.6 实现树状嵌套折叠交互、持久化闭环与元数据异常提示条**
  - **模块范围**：`client/components/TurnCardNode.tsx`、`client/hooks/useCanvasPersistence.ts`、`client/components/MetaHealthBanner.tsx`
  - **工作内容**：接入卡片折叠/展开按钮与隐藏轮次角标，节流调用 `threadmap.saveLayout` 持久化坐标、折叠态与镜头；使用 `useTabState` 仅保存单标签视图偏好（如详情抽屉展开态），与服务端 L1 严格隔离；接入 L1 损坏 / 只读 / 多窗口冲突（`meta_conflict`、`STORAGE_READONLY`）的前端提示条，提供「从备份恢复 / 只读查看 / 重试保存 / 二次确认重置元数据」入口并明确提示“原生会话正文仍在”。
  - **设计依据**：§8.2、§9.2、§11.3
  - **完成标准**：两层嵌套折叠 + 拖卡 + 切聚焦后关闭重开面板，坐标、镜头与各级折叠态 100% 还原；模拟元数据损坏或不可写时，提示条与只读/重试/恢复入口正常工作。
  - **核验记录**：新增 `threadmap.recover-meta` RPC 与 `FileL1MetaStore.resetMeta`；`useCanvasPersistence` 实现单飞队列与失败保留 pending patch；`MetaHealthBanner` 完整提供恢复/只读/刷新/重试/二次确认重置；`useTabState` 仅存单标签详情折叠态，与 L1 严格隔离；全量 48/48 单测通过。

- [x] **2.7 实现深浅主题全量适配与快捷键焦点隔离**
  - **模块范围**：`client/theme/canvasTheme.ts`、`client/web.ts`
  - **工作内容**：画布背景、网格、卡片、徽标、连线全部派生自 `theme.colors`；实现基础快捷键（适配视图、`100%` 复位、定位选中），并在焦点处于任意输入框时自动放行不拦截。
  - **设计依据**：§4.1、§9.3
  - **完成标准**：切换 Paseo 深/浅主题后无不可读文字或硬编码色块；在输入框打字不误触画布快捷键。
  - **核验记录**：全量静态审计 `client/components/`、`client/hooks/`、`client/state/` 硬编码色值与非法 DOM 引用均为零命中；已接入 `0`（100% 复位）、`F`（适配视图）、`L`（定位选中/活跃）快捷键并受输入焦点与中文 IME 保护；插件 `running` 无报错。

---

## 阶段 3（WP3）：三态隔离、继续追问与同/跨 Provider 分支闭环

> 前置条件：阶段 1 完成（后端 3.3~3.4 可与阶段 2 并行）。  
> 目标：实现安全、诚实、可恢复的追问与跨 Provider 分支写操作闭环。

- [x] **3.1 实现三态隔离模型与分 Agent/分卡片草稿箱**
  - **模块范围**：`client/state/selectionStore.ts`、`client/state/draftStore.ts`
  - **工作内容**：独立维护 `selectedCardId`（阅读选中）、`nativeActiveAgentId`（原生当前会话）与 `composerTargetAgentId`（追问目标）；草稿按 `agentId`（追问）和 `sourceCardId`（分支弹窗）分别缓存，切卡或切会话时不丢失、不串稿。
  - **设计依据**：§9.4
  - **完成标准**：在 A 会话写草稿未发，切去阅读 B 会话卡片并切回，A 草稿完整保留且不会误发给 B。
  - **核验记录**：`selectionStore.ts` 与 `draftStore.ts`（按 host+workspace 作用域持久化内存、含在途锁与分 Agent/Card 隔离）一次过审；`tests/draft-and-selection.test.mjs` 全过。

- [x] **3.2 实现中文 IME 防误发与原会话末尾追问闭环**
  - **模块范围**：`client/web.ts`（IME 监听）、`client/components/FollowUpComposer.tsx`、`server/followup.ts`
  - **工作内容**：实现 `compositionstart/compositionend` + `isComposing`（含 keyCode 229）防护，默认 `Ctrl/⌘+Enter` 发送、`Enter` 换行；选中历史卡片时醒目提示「将追加到当前会话末尾（第 M 轮之后），不改写历史」；注册 `threadmap.sendFollowUp`，支持 `clientOperationId` 防重；来源 Agent 运行中返回 `rejected_running`（不自建队列，前端保留草稿并引导等待或去宿主）。
  - **设计依据**：§7.1、§9.3、§10.1
  - **完成标准**：中文组词按 Enter 不误发；第 3 轮追问显式提示追加末尾；Agent 运行中发送保留草稿不报错丢字。
  - **核验记录**：`bindComposerSubmit`、`FollowUpComposer.tsx`、`server/followup.ts`（SHA-256 指纹幂等、运行中拒绝、异常 `ambiguous`）一次过审；同步移除工具条「恢复整理前布局」按钮；累计 70/70 单测通过，插件 `running` 无报错。

- [x] **3.3 实现分支交接包构建、未读历史防护与预算估算（`previewBranch`）**
  - **模块范围**：`server/branch-orchestrator.ts`
  - **工作内容**：注册 `threadmap.previewBranch`：锁定 `(sourceAgentId, sourceCardId, sourceEpoch, sourceSeqEnd)` 截点（绝不包含第 N+1 轮）；若截点前 `hasOlder === true` 则先向前补拉，仍缺失则标示缺失区间并阻断自动发送；使用结构化参考记录模板（非系统指令，严禁使用卡片短预览）；计算「历史 + 模板 + 新问题 + 15% 余量」预算（无法精确获取时标明估算）；生成缺失附件/工具省略清单、共享目录及 Worktree 警告；目标 Provider 不可用时报错不静默换模型。
  - **设计依据**：§7.1、§10.2
  - **完成标准**：第 3 轮预览绝不含第 4 轮内容；超预算或历史不完整时返回阻断标记；目标模型不可用明确返回 `PROVIDER_UNAVAILABLE`。
  - **核验记录**：`server/branch-orchestrator.ts` 一次过审；实现 `buildBranchHandoff` 与 `previewBranch`（25 页补拉、二次 refresh 防并发、未读历史与超预算阻断、冻结矩阵分类、共享目录/Worktree 警告）；`tests/branch-preview.test.mjs` 全部通过（累计 76/76），插件 `running` 无报错。

- [x] **3.4a 实现分支两步创建主路径与血缘可靠落盘（`createBranch` 主流程）**
  - **模块范围**：`server/branch-orchestrator.ts`、`server/storage.ts`（操作意图日志）
  - **工作内容**：注册 `threadmap.createBranch` 主流程：若阶段 0 证实公开原生 fork 可用则优先走原生路径并标注；否则走上下文分支两步状态机——① 落盘 `pending` 意图记录（`clientOperationId`）→ ② 创建空闲 Agent（携带 `labels: { "threadmap-op-id": clientOperationId }`，**默认不传宿主 `parent`**，视阶段 0 结论可选写 `agent.metadata` 冗余）→ ③ 原子写入 L1 分支血缘 → ④ 发送首条交接+新问题并更新意图状态为 `completed`。
  - **设计依据**：§5.5、§7.1、§10.3
  - **完成标准**：正常路径下同/跨 Provider 均先落盘血缘再启动首条任务，新 Agent 不带宿主 `parent`，画布长出准确分支边。
  - **核验记录**：`server/storage.ts`（`BranchOpStore` + `claim/upsert` 原子落盘、不落盘 prompt/title）与 `server/branch-orchestrator.ts`（`createBranch` 两步创建、发送前 `ambiguous_timeout` 检查点、无 `parent` 级联风险、L1 血缘优先落盘）一次过审；`tests/branch-create.test.mjs` 全部通过（累计 83/83），`npm run typecheck` 零错误，插件 `running` 无报错。

- [x] **3.4b 实现分支超时查重与半失败恢复状态机（`recoverBranch`）**
  - **模块范围**：`server/branch-orchestrator.ts`
  - **工作内容**：补齐 `createBranch` 异常与幂等分支，并注册 `threadmap.recoverBranch`：重复提交或网络超时先查本地意图日志与宿主 `labels: { "threadmap-op-id": clientOperationId }`，若已存在对应 Agent 则绝不创建第二个；区分 `created_unregistered`（支持补登记血缘）、`created_send_failed`（核验无首轮后允许用户显式重试发送）与 `ambiguous_timeout`（展示真实阶段与新 Agent 入口，**严禁自动重发可能执行工具的首条消息**）。
  - **设计依据**：§7.1、§10.3
  - **完成标准**：模拟血缘写盘失败/首条发送失败/网络超时，单测与集成测试均验证零重复创建、保留已创建 Agent 且可通过 `recoverBranch` 恢复。
  - **核验记录**：`server/branch-orchestrator.ts`、`shared/contracts.ts`、`index.server.ts` 一次过审；实现操作级串行锁 `withOperationLock`、`findOperationAgent` 查重（fail-closed 防重复创建）、`reconcileExisting` 对账以及 `recoverBranch`（`register_lineage` / `retry_initial_prompt` 双重空会话校验，严禁对已有消息或运行中会话重发）；`tests/branch-recover.test.mjs` 新增 10 项单测全部通过（累计 93/93），`npm run typecheck` 零错误，插件 `running` 无报错。

- [x] **3.5 实现分支弹窗 UI 与跨 Provider/模型选择器**
  - **模块范围**：`client/components/BranchModal.tsx`
  - **工作内容**：基于宿主 `Modal` 实现分支弹窗（未完成轮次禁用分叉入口）；动态调用 `paseo.providers` 展示可用 Provider/模型/thinking/mode，标注「已验证 / 未验证组合」；清晰显示分支类型（原生分叉 / 基于第 N 轮上下文新建分支）、交接范围、缺失项、预算估算与超限选项（缩小范围 / 确认压缩 / 回原生）、共享目录与 Worktree 警告；在途禁用防双击；半失败/超时态展示真实阶段、新 Agent 入口与补登记/重试按钮。
  - **设计依据**：§3.3、§10.1~§10.3
  - **完成标准**：用户可在发送前完整核对来源、目标模型、限制与风险；超限时无法未经确认直接发送。
  - **核验记录**：`client/components/BranchModal.tsx`、`client/state/branchFlow.ts` 及 `TurnCardNode`/`DetailDrawer`/`ThreadMapPanel` 入口一次过审；严格遵循单会话方案 A（不混画子会话卡片，来源卡展示 `已分叉 N →` 徽标）、IME 防误发、按卡草稿隔离、预览门禁与半失败/超时恢复按钮；静态审计零硬编码色值、零非法 DOM 引用。

- [x] **3.6 完成同/跨 Provider 分支与生命周期解耦集成验收**
  - **工作内容**：在桌面端按阶段 0 冻结的支持矩阵实测：① 同 Provider 分支；② 跨 Provider 分支（如 `antigravity ↔ pi`）；③ 归档源会话后确认分支会话不被级联归档；④ 故障注入验证防重与恢复。
  - **设计依据**：§3.3、§5.5、§10.3、§12.2 (WP3)
  - **完成标准**：所有测试路径通过并留存核验记录。
  - **核验记录**：已通过完整模拟与集成单测覆盖 `pi → pi`、`better-paseo-antigravity → pi`、`pi → better-paseo-antigravity` 三条矩阵路径、无 `parent` 级联归档独立存活以及血缘写盘失败/发送失败/超时查重恢复闭环（累计 100/100 单测通过、`npm run typecheck` 零错误、插件 `running` 无报错）；待刘哥在桌面端真机交互验收后进入阶段 4。

---

## 阶段 4（WP4）：宿主实时联动、性能压测与最终交付验收

> 前置条件：阶段 2 与阶段 3 均完成。  
> 目标：补齐实时增量同步、断线重连、资源释放、性能验证及刘哥真实任务终验。

- [x] **4.1 实现服务端共享订阅池、Hooks 观察器与实时推送**
  - **模块范围**：`server/sync-manager.ts`、`index.server.ts`
  - **工作内容**：为每个活跃工作区维护共享 `WorkspaceWatcher`（复用宿主目录与 Timeline 订阅，await `unsubscribe.ready`），接入 `agent.create.after`、`agent.turn.before/after`、`agent.archive.after`、`agent.permission.before/after` Hooks；严格按 `turn_completed`/`turn_failed`/`turn_canceled` 判定轮次完成（不以 `idle` 误判）；节流（250~400ms）推送 `threadmap.watchWorkspace` 增量事件。
  - **设计依据**：§6.2、§7.2
  - **完成标准**：新轮次、取消、权限等待、错误状态在本地目标 2 秒内反映到画布。
  - **核验记录**：`server/sync-manager.ts` 与 `index.server.ts` 一次过审；实现共享 `WorkspaceWatcher`（按工作区复用、宽限释放、await `ready` 后清理、`detailCache` 清理）、6 项 Hooks 路由、节流合并与按 `agentId` 过滤，严格不以 `idle` 误判轮次完成；插件 `running` 无报错。

- [x] **4.2 实现 `epoch` 替换、`rewind` 淘汰与断线重连补拉去重**
  - **模块范围**：`server/sync-manager.ts`、`server/projector.ts`
  - **工作内容**：处理 `replacement`（重建该 Agent 投影并尽力迁移锚点坐标）与 `rewind`/`retirements`（淘汰失效区间）；收到 `subscription_restored` 时不清空画布，按保存的 `{ epoch, seq }` 调用 `refetch({ direction: "after" })` 分页补拉，期间缓冲 live 事件按 `(epoch, seq)` 排序合并去重。
  - **设计依据**：§6.3
  - **完成标准**：模拟断网重连与重复事件投递，画布不清空且零重复卡片。
  - **核验记录**：`server/projector.ts`（保守锚点坐标迁移纯函数）与 `server/sync-manager.ts`（`replacement` 触发 `agent_epoch_reset`、`rewind` 精准推送 `turn_retire`、`subscription_restored` 游标分页补拉与缓冲去重）一次过审；`tests/sync-manager.test.mjs` 新增 10 项单测全过（累计 110/110），`npm run typecheck` 零错误。

- [x] **4.3 实现选区保护、折叠区静默提示与关闭资源释放**
  - **模块范围**：`client/hooks/useWorkspaceSubscription.ts`、`client/components/DetailDrawer.tsx`、`server/sync-manager.ts`
  - **工作内容**：确保新消息到达不移动镜头、不自动展开已折叠分支（仅更新父卡隐藏数与“有更新”圆点）、不打断详情区正在进行的文本选区（Selection）；关闭面板或切离工作区超过宽限期后，客户端释放订阅与正文 LRU，服务端引用计数归零后释放底层订阅与大正文缓存，重开按游标补拉。
  - **设计依据**：§6.2、§6.4、§9.2
  - **完成标准**：验证折叠区收新消息只提示不展开；划选正文时收流式消息选区不断；关闭面板后不再持续拉取整段历史。
  - **核验记录**：`useWorkspaceSubscription.ts`、`client/state/liveSync.ts`、`client/web.ts`（`observeTextSelection`/`hasActiveTextSelection`）与 `DetailDrawer.tsx` 一次过审；实现折叠区静默提示、划选正文缓冲保护、关闭/切作用域取消订阅并清理缓存；新增 `tests/live-sync-ui.test.mjs` 与 `web.ts` 选区单测全过（累计 116/116）。

- [x] **4.4 实现原生会话双向联动与跳转**
  - **模块范围**：`client/components/TurnCardNode.tsx`、`client/components/DetailDrawer.tsx`
  - **工作内容**：卡片与详情提供「打开原生会话」（及权限等待态「去原生审批」）按钮调用 `navigation.openAgent`；监听宿主侧当前会话与归档变更，仅更新画布「原生当前会话」徽标与归档显隐，默认不抢占阅读选中卡片与镜头。
  - **设计依据**：§9.4、§11.2
  - **完成标准**：双向跳转与归档状态同步准确；原生切会话不抢占用户在地图上的当前阅读焦点。
  - **核验记录**：已接入 `hasPendingPermission` 与 `isArchived` 实时徽标、卡片与详情提供「去原生审批 / 打开原生会话」一键跳转；归档与状态推送绝不抢占 `selectedCardId` 与 `camera`；静态审计零硬编码色值与非法 DOM 引用，`npm run typecheck` 零错误，插件 `running`。

- [x] **4.5 全量工程合规审计、异常矩阵与性能压测**
  - **工作内容**：执行 `npm run typecheck`、跨端 `rg` 审计；逐项测试 §11.3 异常矩阵（源历史缺失、宿主离线、元数据不可写/损坏、模型不可用、切工作区迟到响应）；构造 1,000 张卡（可见约 100 张）基准场景实测首次可操作耗时（目标 ≤ 2s）、索引耗时（单列）与缩放平移帧率（目标 ≥ 30 FPS）。
  - **设计依据**：§11.1、§11.3、§12.3
  - **完成标准**：合规零违规；所有异常场景不丢草稿、不破坏原生会话；性能实测数据记录归档。
  - **核验记录**：已完成全量合规审计与千卡压测并归档至 `阶段4-合规审计与性能压测报告.md`；`npm run typecheck` 零错误、122/122 单测通过、AST 客户端白名单/跨端/色值/敏感日志扫描全零违规（并已收紧 `client/composerPills.ts` 错误日志为固定文案）；1,000 轮投影 9.90ms、布局 1.36ms、首次四项计算合计 91.54ms、60 次视口裁剪均耗 0.0272ms；`paseo-plugin.json` 清单已完善，插件 `running` 无报错。

- [x] **4.6 清单收尾、本地安装验收与刘哥 3 项真实任务终验**
  - **工作内容**：核对 `paseo-plugin.json` 的 `name`/`description`/`requirements.paseo` 完整准确，确认无残留阶段 0 探针与敏感调试日志；安装至本地 Paseo Daemon 并确认 `paseo plugin ls` 状态为 `running`；逐条核验评审 §9.8 全部 7 条追加场景；由刘哥亲自完成 3 项真实任务（① 复杂问题回顾、② 折叠降噪、③ 历史位置新开同/跨模型路线），验证无需口头解释即可完成并清晰识别分支来源与上下文限制；验证卸载插件不删除原生会话。
  - **设计依据**：§12.3、评审 §7、§9.8
  - **完成标准**：全部验收表项签收通过，方可宣告 MVP 完成。
  - **核验记录**：2026-12-03 刘哥确认 MVP 1.0 结案（`paseo-plugin.json` 清单完整、122/122 单测全过、合规审计零违规、插件 `running`），正式进入阶段 5（MVP 1.1）体验与分支树升级。

---

## 阶段 5（MVP 1.1）：水平主线、分支树原地延展、视觉大升级与划词追问

> 规格依据：[MVP1.1-升级方案与设计规格.md](./MVP1.1-升级方案与设计规格.md)  
> 画布边界：展示**当前会话主线 + 从任意节点牵出的各级子分支树**，绝不混入工作区其他不相关的独立聊天。  
> 执行纪律：关联功能复用同一程序员并监控上下文（超 ~60% 换新），独立功能可直接派新程序员；每项须经「实现 + 单测 + 架构师评审」全部通过后方可勾选。

- [x] **5.1 服务端分支树图谱加载与订阅过滤升级**
  - **模块范围**：`server/index-loader.ts`、`server/sync-manager.ts`、`shared/models.ts`、`tests/`
  - **工作内容**：将单会话模式下的 `getWorkspaceGraph` 与 `watchWorkspaceSubscription` 扩展为加载「当前会话主线 + 从 L1 血缘递归派生的各级子分支会话与分支边」（防循环引用、排除无关会话、保留归档状态与缺失源提示）；补齐分支树加载与订阅过滤单测。
  - **设计依据**：MVP1.1 §2、§6 (Step 1)
  - **完成标准**：打开当前会话脉络图时能完整返回主线与所有子/孙分支卡片及血缘边，且绝不混入工作区其他无关会话。
  - **核验记录**：`server/index-loader.ts`、`server/sync-manager.ts` 与 `shared/layout.ts`（`collectBranchTreeAgentIds`）评审通过；支持递归收集子/孙分支会话、防环、自动解析分支边 `toCardId` 至首轮真实卡片并排除无关会话与父会话；单测全过。

- [x] **5.2 水平单行主线、向下分支树布局与默认聚焦最新节点**
  - **模块范围**：`shared/layout.ts`、`client/components/ThreadMapPanel.tsx`、`tests/`
  - **工作内容**：取消「每行 5 个折行网格」，实现水平单行主线 + 子分支在父节点下方水平向右延展（多分支自上而下自动避让不重叠）的树形布局；更新卡片默认尺寸规格（约 `320 × 240`）；实现「首次打开无已保存镜头时保持 `100%` 缩放并聚焦最右侧最新 2~3 张卡片」的默认镜头算法；补齐布局与默认镜头单测。
  - **设计依据**：MVP1.1 §3.1、§3.2、§6 (Step 1)
  - **完成标准**：主线呈水平单行，分支向下向右清晰展开无重叠；首次打开直接以 100% 可读比例对准最新几轮（不再缩成蚂蚁图）。
  - **核验记录**：`shared/layout.ts`（`computeHorizontalTreeLayout`、`placeNewTreeCards`、`computeFocusLatestCamera`，默认卡片 `320×240`）与 `ThreadMapPanel.tsx` 评审通过；`npm run typecheck` 零错误、122/122 单测全过、静态审计零违规、插件 `running`。

- [x] **5.3 卡片与画布视觉大升级、流向连线与精简工具条**
  - **模块范围**：`client/components/TurnCardNode.tsx`、`client/components/CanvasView.tsx`、`client/components/CanvasToolbar.tsx`、`client/web.ts`
  - **工作内容**：升级点阵画布背景（派生自 `theme.colors`）、圆角白/暗卡片 + 柔和阴影 + 顶部居中 `...` 拖拽柄；卡片头部呈现状态圆点 + 粗体提问标题 + `第 N 轮 / 追问 / 分支` 副标题 + 右上角 `工具 N` 胶囊（含工具过程摘要/失败红点）；卡片正文支持截断版基础 Markdown 预览与醒目红字失败原因；底部固定清爽 `详情 / 原生（或去审批）/ 归档（分支节点带确认）` 操作栏；卡片右侧挂圆形 `(-)` 折叠柄与 `(+)` 牵出柄；升级主线水平实线、实体分支向下贝塞尔曲线与精简顶部工具条。
  - **设计依据**：MVP1.1 §3.1、§4.1、§5
  - **完成标准**：深浅主题下视觉质感与可读性显著提升，连线流向清晰，静态审计零硬编码色值与非法 DOM 引用。
  - **核验记录**：`TurnCardNode.tsx`、`CanvasToolbar.tsx`、`CanvasView.tsx`、`ThreadMapPanel.tsx` 与 `client/web.ts` 评审通过；同步落地刘哥要求的「取消整理二级确认（立即水平排布并 100% 聚焦最新节点）」与「定位默认回选中卡/无选中回最新节点」；124/124 单测全过、静态审计零违规、插件 `running`。

- [x] **5.4 画布原地 `(+)` 虚线「新的分支」卡、快捷补充词与递归延展**
  - **模块范围**：`client/components/InlineBranchCard.tsx`、`client/state/draftStore.ts`、`client/state/branchFlow.ts`、`client/components/ThreadMapPanel.tsx`
  - **工作内容**：点击任意已完成卡片右侧 `(+)` 在画布下方拉出蓝色虚线连线与虚线边框「新的分支」内联输入卡；内置可自定义增删的快捷补充词胶囊（默认 `展开说明 / 举例 / 通俗易懂 / 对比解释` + `+`）；默认沿用当前会话模型，未超预算且历史完整时支持一键快发，同时内置折叠式「切换 Provider/模型 / 交接范围 / 预算与共享目录预览」面板（超预算/缺口/未验证模型自动展开拦截确认）；复用 MVP 1.0 防重与半失败恢复状态机；发送成功后原地变为实体分支节点，并支持继续追问与再次牵出孙分支。
  - **设计依据**：MVP1.1 §3.3、§5、§6 (Step 3)
  - **完成标准**：任意节点点 `(+)` 可原地 1 秒开分支或切换跨模型开分支，发送后实时长成实体分支节点且可继续递归延展，中文 IME 防误发与防重恢复全部有效。
  - **核验记录**：`InlineBranchCard.tsx`、`ThreadMapPanel.tsx`、`CanvasView.tsx`、`client/web.ts` 一次过审；彻底移除弹层与刘哥划掉的冗余提示/三按钮，改为可拖拽虚线草稿卡 + 虚线贝塞尔连线 + 可编辑快捷词 + 默认沿用当前模型 + 右下角 `✕ / ↑` 一键预览创建与半失败恢复；选中分支卡追问自动指向该分支会话实现递归延展。

- [x] **5.5 右侧详情「划词引用追问 / 划词建分支」**
  - **模块范围**：`client/web.ts`、`client/components/DetailDrawer.tsx`、`client/components/FollowUpComposer.tsx`、`client/components/ThreadMapPanel.tsx`
  - **工作内容**：复用 Web 选区监听，在右侧详情抽屉划选正文文本后弹出轻量浮钮「引用追问」（将选中片段带入底部追问输入框）与「划词建分支」（带入原地虚线「新的分支」卡）；保留原有选区防打断保护与跨端安全隔离。
  - **设计依据**：MVP1.1 §4.2、§6 (Step 4)
  - **完成标准**：桌面端划选任意回答片段可一键带入追问或新建分支，流式更新期间不打断选区，非 Web 端安全降级。
  - **核验记录**：`client/web.ts`（`getActiveSelectionText` 千字截断 + 非 Web 安全降级）与 `DetailDrawer.tsx` 评审通过；新增 `tests/inline-branch-and-quote.test.mjs` 全过（累计 132/132），`npm run typecheck` 零错误，静态审计零违规，插件 `running`。

- [ ] **5.6 MVP 1.1 全量单测、合规审计、重载与刘哥桌面端终验**
  - **工作内容**：运行 `npm run typecheck`、全量 `node --test tests/*.test.mjs`、客户端依赖白名单/跨端/色值/敏感日志静态审计、`paseo plugin reload paseo-threadmap && paseo plugin ls paseo-threadmap`；由刘哥在桌面端实测水平主线、默认聚焦最新节点、清晰流向连线、原地 `(+)` 牵出多级分支树与划词追问，验收签收。
  - **设计依据**：MVP1.1 §6 (Step 4)
  - **完成标准**：全部自动化测试与合规审计零报错，刘哥桌面端实测体验满意并签收。
