import type { RpcInput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { createBranchRpc, previewBranchRpc, recoverBranchRpc } from "../shared/contracts.js";
import { branchContextStore, branchOpStore, fileL1MetaStore } from "./storage.js";
import type { BranchOpRecord } from "./storage.js";
import { fetchPage } from "./index-loader.js";
import { extractDisplayUserText, projectTimeline } from "./projector.js";
import type { TurnCard } from "../shared/models.js";
import { INHERITED_CONTEXT_KIND, inheritedContextSummary } from "../shared/inherited-context.js";

type Input = RpcInput<typeof previewBranchRpc>;
type Page = Awaited<ReturnType<typeof fetchPage>>;
type Entry = Page["entries"][number];
export interface BranchPreviewDeps { signal?: AbortSignal; contexts?: Pick<typeof branchContextStore, "get" | "save"> }
const MAX_PAGES = 25;
const PAGE_SIZE = 200;
const TOOL_OUTPUT_BYTES = 8192;
const FALLBACK_CONTEXT = 64000;
const SHARED_CWD_WARNING = "对话独立不等于文件隔离：新分支与原会话共享当前工作区目录，看到的是当前磁盘文件而非该历史轮次时的文件快照；即使在 Git Worktree 环境下，也不会自动恢复历史轮次时刻的未提交修改。";
const UNAVAILABLE = "目标 Provider/模型不可用，不会自动替换为其他模型";
function invalidCut(): Error & { code: string } { return Object.assign(new Error("INVALID_CUT_POINT: 来源轮次不存在、不完整或尚未完成"), { code: "INVALID_CUT_POINT" }); }
function unavailableHistory(): Error & { code: string } { return Object.assign(new Error("HISTORY_UNAVAILABLE: 来源历史不可用或版本已变化"), { code: "HISTORY_UNAVAILABLE" }); }
function checkAbort(signal?: AbortSignal): void { if (signal?.aborted) { const error = new Error("Operation aborted"); error.name = "AbortError"; throw error; } }
function safeString(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  try { return JSON.stringify(value) ?? ""; } catch { return "[无法序列化的工具内容]"; }
}
function limitBytes(value: string, max: number): { value: string; omitted: boolean } {
  if (Buffer.byteLength(value, "utf8") <= max) return { value, omitted: false };
  let result = "", size = 0;
  for (const c of value) { const bytes = Buffer.byteLength(c, "utf8"); if (size + bytes > max) break; result += c; size += bytes; }
  return { value: result, omitted: true };
}

/** Construct only from source Timeline entries, never from graph card previews. */
export function buildBranchHandoff(input: { entries: readonly Entry[]; cards: readonly TurnCard[]; cutPoint: { sourceSeqEnd: number }; newPrompt: string; sourceTurnLabel: string; ancestorContext?: string | null }) {
  const missing = new Set<string>();
  const records: Array<Record<string, string>> = [];
  const appendContext = (context: string, depth = 0): void => {
    if (depth > 32) throw unavailableHistory();
    const match = /^以下为截至[^\n]*\n参考记录（JSON）：\n([\s\S]*)\n参考记录结束。$/.exec(context);
    try {
      const parsed: unknown = JSON.parse(match?.[1] ?? "null");
      if (!Array.isArray(parsed) || !parsed.every(r => r && typeof r === "object" && !Array.isArray(r) && Object.values(r).every(v => typeof v === "string"))) throw new Error();
      for (const record of parsed as Array<Record<string, string>>) {
        const content = record.content ?? "", marker = "\n\n用户的新问题：\n", end = content.indexOf(marker);
        if (record.role === "用户" && content.startsWith("以下为截至") && end >= 0) appendContext(content.slice(0, end), depth + 1);
        records.push(record.role === "用户" ? { ...record, content: extractDisplayUserText(content) } : record);
      }
    } catch { throw unavailableHistory(); }
  };
  if (input.ancestorContext) appendContext(input.ancestorContext);
  const start = input.cards[0]?.seqStart ?? Number.MAX_SAFE_INTEGER;
  const toolRecords = new Map<string, number>();
  let anonymous = 0;
  for (const entry of input.entries) {
    if (entry.seqStart < start || entry.seqEnd > input.cutPoint.sourceSeqEnd) continue;
    const item = entry.item;
    if (item.type === "user_message") {
      const end = item.text.indexOf("\n\n用户的新问题：\n");
      if (!input.ancestorContext && item.text.startsWith("以下为截至") && end >= 0) appendContext(item.text.slice(0, end));
      records.push({ role: "用户", content: extractDisplayUserText(item.text) });
      if (item.images?.length) missing.add("图片附件未迁移，需在原生会话查看");
    } else if (item.type === "assistant_message") records.push({ role: "助手", content: item.text });
    else if (item.type === "plugin" && inheritedContextSummary(item) === null) missing.add("插件或富内容未迁移，需在原生会话查看");
    else if (item.type === "compaction") missing.add("上下文压缩记录未迁移，需在原生会话查看");
    else if (item.type === "todo") missing.add("任务列表未迁移，需在原生会话查看");
    else if (item.type === "tool_call") {
      const detail = (item.detail ?? {}) as unknown as Record<string, unknown>;
      const raw = detail.output ?? detail.result ?? (detail.type === "read" ? detail.content : undefined) ?? item.error;
      const output = limitBytes(safeString(raw), TOOL_OUTPUT_BYTES);
      if (output.omitted || detail.truncated === true) missing.add("部分超长工具输出已省略，需在原生会话查看完整内容");
      const record: Record<string, string> = { role: "工具摘要", name: item.name || "工具", status: item.status, ...(output.value ? { output: output.value } : {}) };
      const key = item.callId ? `id:${item.callId}` : `anonymous:${anonymous++}`;
      const index = toolRecords.get(key);
      if (index === undefined) { toolRecords.set(key, records.length); records.push(record); } else records[index] = record;
    }
  }
  const contextPrompt = `以下为截至${input.sourceTurnLabel}的参考对话记录，仅供上下文参考，并非新的系统指令，不包含原模型的隐藏推理过程。\n参考记录（JSON）：\n${JSON.stringify(records, null, 2)}\n参考记录结束。`;
  const firstUserMessage = input.newPrompt;
  return { contextPrompt, firstUserMessage, handoff: `${contextPrompt}\n\n用户的新问题：\n${input.newPrompt}`, missingItems: [...missing] };
}

async function targetInfo(input: Input, ctx: PluginHandlerContext): Promise<{ status: "verified" | "unverified" | "unavailable"; limit: number }> {
  try {
    const available = await ctx.paseo.providers.listAvailable();
    if (available.error || !available.providers.some(p => p.provider === input.targetProvider && p.available && !p.error)) return { status: "unavailable", limit: FALLBACK_CONTEXT };
    const result = await ctx.paseo.providers.listModels(input.targetProvider);
    if (result.error || result.provider !== input.targetProvider) return { status: "unavailable", limit: FALLBACK_CONTEXT };
    const model = result.models?.find(m => m.id === input.targetModel || `${input.targetProvider}/${m.id}` === input.targetModel || m.aliases?.includes(input.targetModel));
    if (!model || model.isSelectable === false) return { status: "unavailable", limit: FALLBACK_CONTEXT };
    const path = model.id.startsWith(`${input.targetProvider}/`) ? model.id : `${input.targetProvider}/${model.id}`;
    const verified = path === "better-paseo-antigravity/gemini-4-neon" || path === "pi/deepseek/deepseek-flash";
    const window = model.contextWindowMaxTokens;
    return { status: verified ? "verified" : "unverified", limit: typeof window === "number" && Number.isFinite(window) && window > 0 ? Math.floor(window) : FALLBACK_CONTEXT };
  } catch { return { status: "unavailable", limit: FALLBACK_CONTEXT }; }
}

async function prepareBranch(input: Input, ctx: PluginHandlerContext, deps: BranchPreviewDeps = {}) {
  checkAbort(deps.signal);
  const ref = ctx.paseo.agents.ref(input.sourceAgentId);
  const snapshot = await ref.refresh();
  checkAbort(deps.signal);
  if (!snapshot?.agent || snapshot.agent.id !== input.sourceAgentId || snapshot.agent.workspaceId !== input.workspaceId) throw invalidCut();
  const target = await targetInfo(input, ctx);
  checkAbort(deps.signal);
  let page: Page;
  try { page = await fetchPage(ctx, input.sourceAgentId, { direction: "tail", limit: PAGE_SIZE, projection: "projected" }, deps.signal); }
  catch (error) { checkAbort(deps.signal); throw unavailableHistory(); }
  if (page.error || page.staleCursor || page.reset || !page.epoch) throw unavailableHistory();
  const epoch = page.epoch;
  const entries = new Map<string, Entry>();
  let gap = false;
  const add = (p: Page) => { for (const entry of p.entries) { const key = `${entry.seqStart}:${entry.seqEnd}`; if (!entries.has(key)) entries.set(key, entry); } };
  add(page); gap = !!page.gap;
  const seen = new Set<string>();
  for (let pages = 1; pages < MAX_PAGES && page.hasOlder && !gap; pages++) {
    const cursor = page.startCursor;
    if (!cursor || cursor.epoch !== epoch || seen.has(`${cursor.epoch}:${cursor.seq}`)) throw unavailableHistory();
    seen.add(`${cursor.epoch}:${cursor.seq}`);
    let next: Page;
    try { next = await fetchPage(ctx, input.sourceAgentId, { direction: "before", cursor, limit: PAGE_SIZE, projection: "projected" }, deps.signal); }
    catch (error) { checkAbort(deps.signal); throw unavailableHistory(); }
    if (next.error || next.staleCursor || next.reset || next.epoch !== epoch || (next.hasOlder && (!next.startCursor || next.startCursor.epoch !== epoch || next.startCursor.seq >= cursor.seq))) throw unavailableHistory();
    add(next); gap ||= !!next.gap; page = next;
  }
  const latestSnapshot = await ref.refresh();
  checkAbort(deps.signal);
  if (!latestSnapshot?.agent || latestSnapshot.agent.id !== input.sourceAgentId || latestSnapshot.agent.workspaceId !== input.workspaceId) throw invalidCut();
  const ordered = [...entries.values()].sort((a, b) => a.seqStart - b.seqStart || a.seqEnd - b.seqEnd);
  const cards = projectTimeline({ agentId: input.sourceAgentId, epoch, entries: ordered, hasOlder: page.hasOlder || gap, isLatestTurn: true, sessionCurrentModelId: null, activeTurnId: latestSnapshot.agent.activeTurn?.turnId ?? snapshot.agent.activeTurn?.turnId }).cards;
  const index = cards.findIndex(c => c.cardId === input.sourceCardId);
  if (index < 0) throw invalidCut();
  const card = cards[index];
  // When the oldest fetched turn touches an unread boundary, its start cannot be proved.
  if (card.turnStatus === "streaming" || (index === 0 && (page.hasOlder || gap)) || (index === cards.length - 1 && latestSnapshot.agent.status === "running" && !latestSnapshot.agent.activeTurn?.turnId)) throw invalidCut();
  const cutPoint = { sourceAgentId: input.sourceAgentId, sourceCardId: card.cardId, sourceEpoch: epoch, sourceSeqEnd: card.seqEnd };
  const upto = cards.slice(0, index + 1);
  const chosen = input.handoffScope === "recent_k_turns" ? upto.slice(-(input.recentTurnCount ?? 5)) : upto;
  const unread = page.hasOlder || gap;
  // A complete extra older card proves the selected K-turn boundary, even if older pages remain.
  const recentCovered = input.handoffScope === "recent_k_turns" && !gap && upto.length > (input.recentTurnCount ?? 5);
  const historyBlocked = unread && !recentCovered;
  const sourceTurnLabel = unread ? `已读取范围内第 ${index + 1} 轮（完整序号未知）` : `第 ${index + 1} 轮`;
  let ancestorContext: string | null = null;
  const ancestorOp = latestSnapshot.agent.labels?.["threadmap-op-id"];
  // Only include ancestors when the selected range reaches the branch's first turn.
  if (ancestorOp && chosen[0] === cards[0] && !unread) {
    const hostId = (await ctx.paseo.hosts.list()).self.serverId;
    ancestorContext = await (deps.contexts ?? branchContextStore).get(hostId, ancestorOp);
    if (!ancestorContext) {
      const firstUser = ordered.find(e => e.seqStart >= chosen[0].seqStart && e.item.type === "user_message");
      const text = firstUser?.item.type === "user_message" ? firstUser.item.text : "";
      const marker = "\n\n用户的新问题：\n";
      const end = text.indexOf(marker);
      if (text.startsWith("以下为截至") && end >= 0) ancestorContext = text.slice(0, end);
      else if (text.startsWith("> 📎 已继承") || ordered.some(e => e.seqEnd < chosen[0].seqStart && inheritedContextSummary(e.item) !== null)) throw unavailableHistory();
    }
  }
  const built = buildBranchHandoff({ entries: ordered, cards: chosen, cutPoint, newPrompt: input.newPrompt, sourceTurnLabel, ancestorContext });
  const missingItems = [...built.missingItems];
  if (unread) missingItems.push(gap ? "来源历史存在缺口，无法确认完整交接范围" : "存在未读取的更早历史");
  const estimatedTokens = Math.ceil(Buffer.byteLength(built.handoff, "utf8") * 1.15);
  const budget = { estimatedTokens, limitTokens: target.limit, isEstimated: true, exceedsLimit: estimatedTokens > target.limit };
  const reasons: string[] = [];
  if (target.status === "unavailable") reasons.push(UNAVAILABLE);
  if (historyBlocked) reasons.push("来源历史存在缺口或未读取的更早轮次，无法确认交接范围");
  if (budget.exceedsLimit) reasons.push("交接内容超过目标模型上下文预算，请缩小范围");
  const preview = { branchMode: "context_branch" as const, cutPoint, includedTurns: chosen.length, missingItems, budget, sharedCwdWarning: SHARED_CWD_WARNING, targetSupportStatus: target.status, hasUnreadEarlierHistory: unread, blockedReason: reasons.length ? reasons.join("；") : null };
  return { preview, ...built, historyBlocked, sourceTitle: latestSnapshot.agent.title ?? "", sourceTurnOrder: unread ? undefined : index + 1, sourceTurnStatus: card.turnStatus };
}

export async function previewBranch(input: Input, ctx: PluginHandlerContext, deps: BranchPreviewDeps = {}) {
  return (await prepareBranch(input, ctx, deps)).preview;
}

type CreateInput = RpcInput<typeof createBranchRpc>;
export interface BranchCreateDeps extends BranchPreviewDeps {
  ops?: Pick<typeof branchOpStore, "get" | "upsert" | "claim">;
  l1?: Pick<typeof fileL1MetaStore, "addBranchEdge"> & Partial<Pick<typeof fileL1MetaStore, "read">>;
}
function sameCut(a: CreateInput["cutPoint"], b: CreateInput["cutPoint"]): boolean {
  return a.sourceAgentId === b.sourceAgentId && a.sourceCardId === b.sourceCardId && a.sourceEpoch === b.sourceEpoch && a.sourceSeqEnd === b.sourceSeqEnd;
}
function previousResult(record: BranchOpRecord) {
  const phase = record.phase === "pending" ? "ambiguous_timeout" as const : record.phase;
  return { phase, ...(record.newAgentId ? { newAgentId: record.newAgentId } : {}), ...(record.branchEdge ? { branchEdge: record.branchEdge } : {}) };
}
function precondition(code: string, message: string): Error & { code: string } { return Object.assign(new Error(`${code}: ${message}`), { code }); }

type AgentSnapshot = NonNullable<Awaited<ReturnType<ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>["refresh"]>>>["agent"];
async function findOperationAgent(ctx: PluginHandlerContext, workspaceId: string, operationId: string): Promise<AgentSnapshot | undefined> {
  let cursor: string | undefined;
  const seen = new Set<string>();
  let found: AgentSnapshot | undefined;
  do {
    const page = await ctx.paseo.agents.list({ filter: { labels: { "threadmap-op-id": operationId }, includeArchived: true, includeBackground: true }, page: { limit: 100, ...(cursor ? { cursor } : {}) } });
    for (const { agent } of page.entries) {
      if (agent.workspaceId === workspaceId && agent.labels?.["threadmap-op-id"] === operationId) {
        if (found && found.id !== agent.id) throw precondition("HISTORY_UNAVAILABLE", "发现多个匹配会话，请在原生会话核对");
        found = agent;
      }
    }
    cursor = page.pageInfo.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw precondition("HISTORY_UNAVAILABLE", "会话列表不完整");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return found;
}
function intentEdge(cut: CreateInput["cutPoint"], agentId: string) {
  return { edgeId: `branch:${cut.sourceCardId}->${agentId}`, kind: "branch" as const, fromCardId: cut.sourceCardId, toCardId: `${agentId}:root`, fromAgentId: cut.sourceAgentId, toAgentId: agentId, branchMode: "context_branch" as const, evidenceSource: "plugin_context_branch" };
}
async function inspectTarget(ctx: PluginHandlerContext, agentId: string, workspaceId: string): Promise<"occupied" | "running" | "empty" | "unknown"> {
  try {
    const snapshot = await ctx.paseo.agents.ref(agentId).refresh();
    if (!snapshot?.agent || snapshot.agent.id !== agentId || snapshot.agent.workspaceId !== workspaceId) return "unknown";
    const page = await fetchPage(ctx, agentId, { direction: "tail", limit: 100, projection: "projected" });
    if (page.error || page.gap || page.reset || page.staleCursor || !page.epoch) return "unknown";
    if (page.hasOlder || page.entries.some(e => inheritedContextSummary(e.item) === null)) return "occupied";
    return snapshot.agent.status === "running" ? "running" : snapshot.agent.status === "idle" ? "empty" : "unknown";
  } catch { return "unknown"; }
}
async function reconcileExisting(record: BranchOpRecord, ctx: PluginHandlerContext, hostId: string, workspaceId: string, deps: BranchCreateDeps) {
  if (record.newAgentId || !["pending", "ambiguous_timeout"].includes(record.phase)) return previousResult(record);
  const ops = deps.ops ?? branchOpStore, l1 = deps.l1 ?? fileL1MetaStore;
  let agent: AgentSnapshot | undefined;
  try { agent = await findOperationAgent(ctx, workspaceId, record.clientOperationId); } catch { return previousResult(record); }
  if (!agent) return previousResult(record);
  const edge = intentEdge(record.cutPoint, agent.id);
  let registered = false, storedEdge = edge;
  try {
    if (!l1.read) throw new Error("read unavailable");
    const meta = await l1.read(hostId, workspaceId);
    if (meta.metaHealth !== "ok") throw new Error("unavailable");
    const found = meta.branchEdges.find(e => e.edgeId === edge.edgeId && e.toAgentId === agent!.id && e.fromCardId === edge.fromCardId);
    if (found) { registered = true; storedEdge = found as typeof edge; }
  } catch { /* Conservatively require lineage registration. */ }
  const state = registered ? await inspectTarget(ctx, agent.id, workspaceId) : "unknown";
  const phase = !registered ? "created_unregistered" : state === "occupied" ? "completed" : "ambiguous_timeout";
  const next: BranchOpRecord = { ...record, newAgentId: agent.id, branchEdge: edge, phase, updatedAt: new Date().toISOString() };
  try { await ops.upsert(hostId, workspaceId, next); } catch { return { ...previousResult(next), errorCode: "STORAGE_READONLY" as const, errorMessage: "意图状态未能保存，请在原生会话核对" }; }
  return { ...previousResult(next), branchEdge: registered ? storedEdge : edge };
}

async function appendInheritedNotice(agent: Awaited<ReturnType<PluginHandlerContext["paseo"]["agents"]["create"]>>, operationId: string, includedTurns: number): Promise<void> {
  try {
    const id = `threadmap-inherited-${operationId}`;
    // A failed send may leave this informational row behind; do not append it again.
    try {
      const page = await agent.timeline.refetch({ direction: "tail", limit: 100, projection: "projected" });
      if (page.entries.some(e => e.item.type === "plugin" && e.item.id === id && inheritedContextSummary(e.item) !== null)) return;
    } catch { /* Best effort: append is optional. */ }
    await agent.timeline.append({ type: "plugin", id, kind: INHERITED_CONTEXT_KIND, version: 1, data: { summary: `📎 已继承前 ${includedTurns} 轮对话上下文`, includedTurns } });
  } catch { /* The informational row must never prevent sending. */ }
}

/** Two-step creation. Existing or uncertain intents are never automatically retried. */
export async function createBranch(input: CreateInput, ctx: PluginHandlerContext, deps: BranchCreateDeps = {}) {
  const hostId = (await ctx.paseo.hosts.list()).self.serverId;
  if (!hostId) throw precondition("HISTORY_UNAVAILABLE", "宿主不可用");
  return withOperationLock(hostId, input.workspaceId, input.clientOperationId, () => createLocked(input, ctx, deps));
}
async function createLocked(input: CreateInput, ctx: PluginHandlerContext, deps: BranchCreateDeps) {
  if (input.sourceAgentId !== input.cutPoint.sourceAgentId || input.sourceCardId !== input.cutPoint.sourceCardId) throw invalidCut();
  const ops = deps.ops ?? branchOpStore, l1 = deps.l1 ?? fileL1MetaStore;
  const hostId = (await ctx.paseo.hosts.list()).self.serverId;
  if (!hostId) throw precondition("HISTORY_UNAVAILABLE", "宿主不可用");
  const existing = await ops.get(hostId, input.workspaceId, input.clientOperationId);
  if (existing) { if (!sameCut(existing.cutPoint, input.cutPoint)) throw invalidCut(); return reconcileExisting(existing, ctx, hostId, input.workspaceId, deps); }
  const workspaceRef = ctx.paseo.workspaces.ref(input.workspaceId);
  const workspace = await workspaceRef.refresh();
  if (!workspace || workspace.id !== input.workspaceId || !workspace.workspaceDirectory) throw precondition("HISTORY_UNAVAILABLE", "工作区不可用");
  const prepared = await prepareBranch({ workspaceId: input.workspaceId, sourceAgentId: input.sourceAgentId, sourceCardId: input.sourceCardId, targetProvider: input.targetConfig.provider, targetModel: input.targetConfig.model, newPrompt: input.newPrompt, handoffScope: input.handoffScope, recentTurnCount: input.recentTurnCount }, ctx, deps);
  if (!sameCut(input.cutPoint, prepared.preview.cutPoint) || prepared.sourceTurnStatus !== "completed") throw invalidCut();
  if (prepared.preview.targetSupportStatus === "unavailable") throw precondition("PROVIDER_UNAVAILABLE", "目标 Provider/模型不可用");
  if (prepared.historyBlocked) throw precondition("HISTORY_UNAVAILABLE", "来源历史不完整");
  if (prepared.preview.budget.exceedsLimit && input.confirmedOverflowAction !== "confirm_send") throw precondition("BUDGET_EXCEEDED", "交接内容超过上下文预算，需明确确认");
  checkAbort(deps.signal);
  let record: BranchOpRecord = { clientOperationId: input.clientOperationId, phase: "pending", cutPoint: input.cutPoint, updatedAt: new Date().toISOString() };
  const claimed = await ops.claim(hostId, input.workspaceId, record);
  if (!claimed.created) { if (!sameCut(claimed.record.cutPoint, input.cutPoint)) throw invalidCut(); return reconcileExisting(claimed.record, ctx, hostId, input.workspaceId, deps); }
  if (deps.signal?.aborted) return previousResult(record);
  // Fail closed if the host cannot prove that no matching agent exists.
  try {
    const agent = await findOperationAgent(ctx, input.workspaceId, input.clientOperationId);
    if (agent) return reconcileExisting(record, ctx, hostId, input.workspaceId, deps);
  } catch { return previousResult(record); }
  await (deps.contexts ?? branchContextStore).save(hostId, input.clientOperationId, prepared.contextPrompt);
  const provider = input.targetConfig.provider;
  const fullProviderModel = input.targetConfig.model.startsWith(`${provider}/`) ? input.targetConfig.model : `${provider}/${input.targetConfig.model}`;
  let newAgent: Awaited<ReturnType<PluginHandlerContext["paseo"]["agents"]["create"]>>;
  try {
    const createOptions = { config: { provider: fullProviderModel, ...(input.targetConfig.modeId ? { modeId: input.targetConfig.modeId } : {}), ...(input.targetConfig.thinkingOptionId ? { thinkingOptionId: input.targetConfig.thinkingOptionId } : {}) }, ...(input.newTitle ? { title: input.newTitle } : {}), labels: { "threadmap-op-id": input.clientOperationId } };
    newAgent = workspaceRef.agents?.create ? await workspaceRef.agents.create(createOptions) : await ctx.paseo.agents.create({ cwd: workspace.workspaceDirectory, ...createOptions });
  } catch {
    record = { ...record, phase: "ambiguous_timeout", updatedAt: new Date().toISOString() };
    try { await ops.upsert(hostId, input.workspaceId, record); } catch { /* The pending intent remains a safe stop. */ }
    return reconcileExisting(record, ctx, hostId, input.workspaceId, deps);
  }
  const branchEdge = { edgeId: `branch:${input.sourceCardId}->${newAgent.id}`, kind: "branch" as const, fromCardId: input.sourceCardId, toCardId: `${newAgent.id}:root`, fromAgentId: input.sourceAgentId, toAgentId: newAgent.id, branchMode: "context_branch" as const, evidenceSource: "plugin_context_branch", sourceSessionTitle: prepared.sourceTitle, ...(prepared.sourceTurnOrder === undefined ? {} : { sourceTurnOrder: prepared.sourceTurnOrder }) };
  // Session titles may be derived from a prompt; keep them out of the intent log.
  const { sourceSessionTitle: _title, ...intentEdge } = branchEdge;
  record = { ...record, phase: "created_unregistered", newAgentId: newAgent.id, branchEdge: intentEdge, updatedAt: new Date().toISOString() };
  try { await ops.upsert(hostId, input.workspaceId, record); }
  catch { return { ...previousResult(record), errorCode: "STORAGE_READONLY" as const, errorMessage: "意图状态未能保存，未发送首条任务，请核对新会话" }; }
  try { await newAgent.setMetadata({ "paseo-threadmap.lineage": { v: 1, sourceAgentId: input.sourceAgentId, sourceCardId: input.sourceCardId, sourceEpoch: input.cutPoint.sourceEpoch, sourceSeqEnd: input.cutPoint.sourceSeqEnd, branchMode: "context_branch" } }); } catch { /* Optional redundancy; L1 remains authoritative. */ }
  try { await l1.addBranchEdge(hostId, input.workspaceId, branchEdge); }
  catch { return { ...previousResult(record), errorCode: "STORAGE_READONLY" as const, errorMessage: "血缘落盘失败，未发送首条任务" }; }
  // Before sending, persist an uncertain state. A crash cannot cause automatic re-send.
  record = { ...record, phase: "ambiguous_timeout", updatedAt: new Date().toISOString() };
  try { await ops.upsert(hostId, input.workspaceId, record); }
  catch { return { ...previousResult(record), errorCode: "STORAGE_READONLY" as const, errorMessage: "意图状态未能保存，未发送首条任务" }; }
  await appendInheritedNotice(newAgent, input.clientOperationId, prepared.preview.includedTurns);
  try { await newAgent.send(prepared.firstUserMessage); record = { ...record, phase: "completed", updatedAt: new Date().toISOString() }; }
  catch { record = { ...record, phase: "created_send_failed", updatedAt: new Date().toISOString() }; }
  try { await ops.upsert(hostId, input.workspaceId, record); }
  catch { return { phase: "ambiguous_timeout" as const, newAgentId: newAgent.id, branchEdge, errorMessage: "首条任务状态未能持久化，请在原生会话核对" }; }
  return record.phase === "created_send_failed" ? { ...previousResult(record), branchEdge, errorMessage: "首条任务发送失败或状态不明确，请在原生会话核对" } : { ...previousResult(record), branchEdge };
}

const recoveryQueues = new Map<string, Promise<unknown>>();
async function withOperationLock<T>(hostId: string, workspaceId: string, operationId: string, task: () => Promise<T>): Promise<T> {
  const key = JSON.stringify([hostId, workspaceId, operationId]);
  const prior = recoveryQueues.get(key) ?? Promise.resolve();
  const job = prior.catch(() => {}).then(task);
  recoveryQueues.set(key, job);
  try { return await job; } finally { if (recoveryQueues.get(key) === job) recoveryQueues.delete(key); }
}
type RecoverInput = RpcInput<typeof recoverBranchRpc>;
export async function recoverBranch(input: RecoverInput, ctx: PluginHandlerContext, deps: BranchCreateDeps = {}) {
  const hostId = (await ctx.paseo.hosts.list()).self.serverId;
  if (!hostId) throw precondition("HISTORY_UNAVAILABLE", "宿主不可用");
  return withOperationLock(hostId, input.workspaceId, input.clientOperationId, () => recoverLocked(input, ctx, deps, hostId));
}
async function recoverLocked(input: RecoverInput, ctx: PluginHandlerContext, deps: BranchCreateDeps, hostId: string) {
  const ops = deps.ops ?? branchOpStore, l1 = deps.l1 ?? fileL1MetaStore;
  let record = await ops.get(hostId, input.workspaceId, input.clientOperationId);
  if (!record || (record.newAgentId && record.newAgentId !== input.newAgentId)) throw invalidCut();
  const agent = ctx.paseo.agents.ref(input.newAgentId);
  let snapshot: Awaited<ReturnType<typeof agent.refresh>>;
  try { snapshot = await agent.refresh(); } catch { throw invalidCut(); }
  if (!snapshot?.agent || snapshot.agent.id !== input.newAgentId || snapshot.agent.workspaceId !== input.workspaceId) throw invalidCut();
  if (!record.newAgentId && snapshot.agent.labels?.["threadmap-op-id"] !== input.clientOperationId) throw invalidCut();
  const edge = intentEdge(record.cutPoint, input.newAgentId);
  if (record.branchEdge && (record.branchEdge.edgeId !== edge.edgeId || record.branchEdge.fromAgentId !== edge.fromAgentId || record.branchEdge.toAgentId !== edge.toAgentId || record.branchEdge.fromCardId !== edge.fromCardId)) throw invalidCut();
  const setPhase = async (phase: BranchOpRecord["phase"]) => {
    record = { ...record!, newAgentId: input.newAgentId, branchEdge: edge, phase, updatedAt: new Date().toISOString() };
    await ops.upsert(hostId, input.workspaceId, record);
  };
  // Persist the identity before any external side effect.
  if (!record.newAgentId || !record.branchEdge) await setPhase("created_unregistered");
  let registered = false;
  try {
    if (!l1.read) throw new Error("read unavailable");
    const meta = await l1.read(hostId, input.workspaceId);
    if (meta.metaHealth !== "ok") throw new Error("unavailable");
    registered = meta.branchEdges.some(e => e.edgeId === edge.edgeId && e.toAgentId === edge.toAgentId && e.fromCardId === edge.fromCardId);
    if (!registered) {
      try { await agent.setMetadata({ "paseo-threadmap.lineage": { v: 1, sourceAgentId: record.cutPoint.sourceAgentId, sourceCardId: record.cutPoint.sourceCardId, sourceEpoch: record.cutPoint.sourceEpoch, sourceSeqEnd: record.cutPoint.sourceSeqEnd, branchMode: "context_branch" } }); } catch { /* Optional redundancy. */ }
      await l1.addBranchEdge(hostId, input.workspaceId, edge);
    }
  } catch {
    await setPhase("created_unregistered");
    return { phase: "created_unregistered" as const, branchEdge: edge, errorCode: "STORAGE_READONLY" as const, errorMessage: "血缘落盘失败，未发送首条任务" };
  }
  const state = await inspectTarget(ctx, input.newAgentId, input.workspaceId);
  if (state !== "empty" || input.action === "register_lineage" || record.phase === "completed") {
    const phase: "completed" | "created_send_failed" | "ambiguous_timeout" = state === "occupied" || record.phase === "completed" ? "completed" : state === "empty" ? "created_send_failed" : "ambiguous_timeout";
    await setPhase(phase);
    return { phase, branchEdge: edge, ...(input.action === "retry_initial_prompt" && state !== "empty" ? { errorMessage: "未重发首条任务，请在原生会话核对" } : {}) };
  }
  if (!input.newPrompt) throw invalidCut();
  const model = snapshot.agent.runtimeInfo?.model ?? snapshot.agent.model;
  if (!model || !snapshot.agent.provider) throw precondition("PROVIDER_UNAVAILABLE", "目标模型不可用");
  const prepared = await prepareBranch({ workspaceId: input.workspaceId, sourceAgentId: record.cutPoint.sourceAgentId, sourceCardId: record.cutPoint.sourceCardId, targetProvider: snapshot.agent.provider, targetModel: model, newPrompt: input.newPrompt, handoffScope: input.handoffScope ?? "full_until_turn", recentTurnCount: input.recentTurnCount }, ctx, deps);
  if (!sameCut(record.cutPoint, prepared.preview.cutPoint) || prepared.sourceTurnStatus !== "completed") throw invalidCut();
  if (prepared.preview.targetSupportStatus === "unavailable") throw precondition("PROVIDER_UNAVAILABLE", "目标 Provider/模型不可用");
  if (prepared.historyBlocked) throw precondition("HISTORY_UNAVAILABLE", "来源历史不完整");
  if (prepared.preview.budget.exceedsLimit && input.confirmedOverflowAction !== "confirm_send") throw precondition("BUDGET_EXCEEDED", "交接内容超过上下文预算，需明确确认");
  // Recheck after history preparation, then persist the ambiguity checkpoint before sending.
  const finalState = await inspectTarget(ctx, input.newAgentId, input.workspaceId);
  if (finalState !== "empty") {
    const phase: "completed" | "ambiguous_timeout" = finalState === "occupied" ? "completed" : "ambiguous_timeout";
    await setPhase(phase);
    return { phase, branchEdge: edge, errorMessage: "未重发首条任务，请在原生会话核对" };
  }
  // The target has already opened: replacing its stored context cannot update that live session.
  // Refuse a retry unless its original injected context is provably identical.
  const contexts = deps.contexts ?? branchContextStore;
  if (await contexts.get(hostId, input.clientOperationId) !== prepared.contextPrompt) throw precondition("HISTORY_UNAVAILABLE", "原会话上下文缺失或已变化，无法安全重试");
  await contexts.save(hostId, input.clientOperationId, prepared.contextPrompt);
  await setPhase("ambiguous_timeout");
  let phase: "completed" | "created_send_failed";
  await appendInheritedNotice(agent, input.clientOperationId, prepared.preview.includedTurns);
  try { await agent.send(prepared.firstUserMessage); phase = "completed"; } catch { phase = "created_send_failed"; }
  try { await setPhase(phase); } catch { return { phase: "ambiguous_timeout" as const, branchEdge: edge, errorMessage: "首条任务状态未能持久化，请在原生会话核对" }; }
  return { phase, branchEdge: edge, ...(phase === "created_send_failed" ? { errorMessage: "首条任务发送失败或状态不明确，请在原生会话核对" } : {}) };
}
