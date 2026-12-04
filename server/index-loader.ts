/// <reference types="node" />
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { GraphEdge, SessionGroup, TimelineCursor, TurnCard } from "../shared/models.js";
import { projectTimeline } from "./projector.js";
import { collectBranchTreeAgentIds } from "../shared/layout.js";
import { FileL1MetaStore, fileL1MetaStore, readPreviewIndex, writePreviewIndex } from "./storage.js";
import type { L1MetaStore } from "./storage.js";

type Context = PluginHandlerContext;
type Agent = Awaited<ReturnType<Context["paseo"]["agents"]["list"]>>["entries"][number]["agent"];
type Options = Parameters<ReturnType<Context["paseo"]["agents"]["ref"]>["timeline"]["refetch"]>[0];
type Page = Awaited<ReturnType<ReturnType<Context["paseo"]["agents"]["ref"]>["timeline"]["refetch"]>>;
export interface ReadDeps { baseDir?: string; signal?: AbortSignal; l1?: L1MetaStore }
function check(signal?: AbortSignal) { if (signal?.aborted) { const e = new Error("Operation aborted"); e.name = "AbortError"; throw e; } }
function unsupported(error: unknown): boolean {
  const s = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  return /whole.?turn/i.test(s) && /unsupported|unknown|unexpected|unrecognized|invalid|not supported/i.test(s);
}
export async function fetchPage(ctx: Context, agentId: string, options: NonNullable<Options>, signal?: AbortSignal): Promise<Page> {
  check(signal);
  const timeline = ctx.paseo.agents.ref(agentId).timeline;
  let page: Page;
  try {
    page = await timeline.refetch({ ...options, wholeTurns: true });
    if (page.error && unsupported(page.error)) page = await timeline.refetch(options);
  } catch (err) {
    check(signal);
    if (!unsupported(err)) throw err;
    page = await timeline.refetch(options);
  }
  check(signal);
  return page;
}
async function listAgents(ctx: Context, includeArchived: boolean, signal?: AbortSignal): Promise<Agent[]> {
  const agents: Agent[] = []; let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    check(signal);
    const page = await ctx.paseo.agents.list({ filter: { includeArchived, includeBackground: true }, page: { limit: 100, ...(cursor ? { cursor } : {}) } });
    check(signal); agents.push(...page.entries.map(e => e.agent));
    cursor = page.pageInfo.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error("Agent list cursor repeated");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return agents;
}
function parentOf(agent: Agent): string | null {
  const value = (agent as unknown as { parent?: unknown }).parent;
  if (typeof value === "string" && value) return value;
  if (value && typeof value === "object") {
    const p = value as { agentId?: unknown; id?: unknown };
    if (typeof p.agentId === "string" && p.agentId) return p.agentId;
    if (typeof p.id === "string" && p.id) return p.id;
  }
  return null;
}
function unavailable(): Error & { code: string } { return Object.assign(new Error("HISTORY_UNAVAILABLE: 源历史不可用或游标已失效"), { code: "HISTORY_UNAVAILABLE" }); }
export async function getWorkspaceGraph(input: { workspaceId: string; agentId?: string; includeArchived?: boolean; priorityAgentId?: string }, ctx: Context, deps: ReadDeps = {}) {
  const hostId = (await ctx.paseo.hosts.list()).self.serverId;
  check(deps.signal);
  const store = deps.l1 ?? (deps.baseDir ? new FileL1MetaStore(deps.baseDir) : fileL1MetaStore);
  const [index, meta, lineage] = await Promise.all([readPreviewIndex(hostId, input.workspaceId, deps.baseDir), store.read(hostId, input.workspaceId, input.agentId), input.agentId ? store.read(hostId, input.workspaceId) : Promise.resolve(null)]);
  const branchEdges = lineage?.branchEdges ?? meta.branchEdges;
  const treeAgentIds = input.agentId ? collectBranchTreeAgentIds(input.agentId, branchEdges) : null;
  const agents: Agent[] = [];
  const archivedAgentIds = new Set<string>();
  if (treeAgentIds) {
    for (const id of treeAgentIds) {
      try {
        check(deps.signal);
        const agent = (await ctx.paseo.agents.ref(id).refresh())?.agent;
        if (agent && agent.workspaceId === input.workspaceId) {
          if (agent.archivedAt) archivedAgentIds.add(agent.id);
          if (id === input.agentId || input.includeArchived || !agent.archivedAt) agents.push(agent);
        }
      } catch (error) { check(deps.signal); if (id === input.agentId) throw error; }
    }
  } else {
    for (const a of await listAgents(ctx, true, deps.signal)) {
      if (a.workspaceId !== input.workspaceId) continue;
      if (a.archivedAt) archivedAgentIds.add(a.id);
      if (input.includeArchived || !a.archivedAt) agents.push(a);
    }
  }
  agents.sort((a, b) => Number(b.id === input.priorityAgentId) - Number(a.id === input.priorityAgentId) || b.updatedAt.localeCompare(a.updatedAt));
  const old = new Map((index?.cards ?? []).map(c => [c.cardId, c]));
  const results: Array<{ session: SessionGroup; cards: TurnCard[]; edges: GraphEdge[] }> = new Array(agents.length);
  let next = 0;
  async function worker() {
    while (true) {
      check(deps.signal); const i = next++; if (i >= agents.length) return;
      const agent = agents[i];
      try {
      const tail = await fetchPage(ctx, agent.id, { direction: "tail", limit: input.agentId ? 200 : 20, projection: "projected" }, deps.signal);
      if (tail.error || tail.gap || tail.staleCursor) throw unavailable();
      let earliest = tail;
      const entries = new Map(tail.entries.map(entry => [`${entry.seqStart}:${entry.seqEnd}`, entry]));
      const seen = new Set<string>();
      for (let pages = 1; input.agentId && pages < 25 && earliest.hasOlder && earliest.startCursor; pages++) {
        check(deps.signal);
        const cursor = earliest.startCursor;
        const key = `${cursor.epoch}:${cursor.seq}`;
        if (cursor.epoch !== tail.epoch || seen.has(key)) throw unavailable();
        seen.add(key);
        const page = await fetchPage(ctx, agent.id, { direction: "before", cursor, limit: 200, projection: "projected" }, deps.signal);
        if (page.error || page.gap || page.staleCursor || page.epoch !== tail.epoch || (page.hasOlder && page.startCursor && page.startCursor.seq >= cursor.seq)) throw unavailable();
        for (const entry of page.entries) { const entryKey = `${entry.seqStart}:${entry.seqEnd}`; if (!entries.has(entryKey)) entries.set(entryKey, entry); }
        earliest = page;
      }
      const parent = parentOf(agent);
      const model = agent.runtimeInfo?.model ?? agent.model ?? null;
      const projection = projectTimeline({ agentId: agent.id, epoch: tail.epoch, entries: [...entries.values()].sort((a, b) => a.seqStart - b.seqStart || a.seqEnd - b.seqEnd), hasOlder: earliest.hasOlder, isLatestTurn: true, sessionCurrentModelId: model, existingCards: old, activeTurnId: agent.activeTurn?.turnId });
      results[i] = { ...projection, session: { agentId: agent.id, title: agent.title ?? "", providerId: agent.provider, currentModelId: model, lifecycleStatus: agent.status, isArchived: !!agent.archivedAt, hasPendingPermission: !!agent.pendingPermissions?.length, hasUnknownParent: !!parent && !branchEdges.some(e => e.kind === "branch" && e.toAgentId === agent.id), hostParentAgentId: parent, hasOlderHistory: earliest.hasOlder, olderCursor: earliest.hasOlder ? earliest.startCursor : null } };
      } catch (error) { check(deps.signal); if (!input.agentId || agent.id === input.agentId) throw error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, agents.length) }, () => worker())); check(deps.signal);
  const loaded = results.filter(Boolean);
  const cards = loaded.flatMap(r => r.cards);
  if (input.agentId) for (const { session, cards: projected } of loaded) {
    if (session.agentId === input.agentId || projected.length || !branchEdges.some(e => e.kind === "branch" && e.toAgentId === session.agentId)) continue;
    cards.push({ cardId: `${session.agentId}:root`, agentId: session.agentId, anchorKind: "seq_fallback", providerTurnId: null, epoch: "pending", seqStart: 0, seqEnd: 0, displayOrder: 0, userPreview: session.title || "新分支", assistantPreview: "", modelId: session.currentModelId, modelScope: session.currentModelId ? "session_current" : "unknown", toolCallCount: 0, toolCountPartial: false, toolStatus: "idle", turnStatus: session.lifecycleStatus === "error" ? "failed" : "streaming", sourceKind: "user", hasRichContent: false });
  }
  const edges = [...loaded.flatMap(r => r.edges), ...branchEdges.filter(e => {
    if (e.kind === "branch" && !input.includeArchived && archivedAgentIds.has(e.toAgentId)) return false;
    return !treeAgentIds || (e.kind === "branch" && treeAgentIds.has(e.fromAgentId) && treeAgentIds.has(e.toAgentId));
  }).map(e => {
    if (e.kind !== "branch") return e;
    const first = cards.filter(c => c.agentId === e.toAgentId).sort((a, b) => a.displayOrder - b.displayOrder || a.seqStart - b.seqStart)[0];
    return first ? { ...e, toCardId: first.cardId } : e;
  })];
  for (const { session } of loaded) if (!input.agentId && session.hasUnknownParent && session.hostParentAgentId) edges.push({ edgeId: `parent:${session.hostParentAgentId}->${session.agentId}`, kind: "session_parent_unknown_turn", fromAgentId: session.hostParentAgentId, toAgentId: session.agentId, evidenceSource: "host_parent" });
  const combined = new Map(old); for (const card of cards) combined.set(card.cardId, card);
  try { await writePreviewIndex(hostId, input.workspaceId, { schemaVersion: 1, cards: [...combined.values()] }, deps.baseDir); } catch { console.warn("ThreadMap preview index write failed"); }
  return { hostId, workspaceId: input.workspaceId, schemaVersion: 1, metaRevision: meta.metaRevision, metaHealth: meta.metaHealth, sessions: loaded.map(r => r.session), cards, edges, layout: meta.layout, camera: meta.camera, indexingProgress: { completed: agents.length, total: agents.length, status: "completed" as const } };
}
export async function loadOlderTurns(input: { workspaceId: string; agentId: string; cursor: TimelineCursor; limit: number }, ctx: Context, deps: ReadDeps = {}) {
  const agents = await listAgents(ctx, true, deps.signal);
  if (!agents.some(a => a.id === input.agentId && a.workspaceId === input.workspaceId)) throw unavailable();
  let page: Page;
  try { page = await fetchPage(ctx, input.agentId, { direction: "before", cursor: input.cursor, limit: input.limit, projection: "projected" }, deps.signal); } catch (err) { check(deps.signal); throw unavailable(); }
  if (page.error || page.staleCursor || page.gap || page.epoch !== input.cursor.epoch) throw unavailable();
  const hostId = (await ctx.paseo.hosts.list()).self.serverId;
  const index = await readPreviewIndex(hostId, input.workspaceId, deps.baseDir);
  const existing = new Map((index?.cards ?? []).map(c => [c.cardId, c]));
  const result = projectTimeline({ agentId: input.agentId, epoch: page.epoch, entries: page.entries, hasOlder: page.hasOlder, isLatestTurn: false, sessionCurrentModelId: null, existingCards: existing });
  for (const card of result.cards) existing.set(card.cardId, card);
  try { await writePreviewIndex(hostId, input.workspaceId, { schemaVersion: 1, cards: [...existing.values()] }, deps.baseDir); } catch { console.warn("ThreadMap preview index write failed"); }
  return { ...result, nextCursor: page.hasOlder ? page.startCursor : null, hasOlder: page.hasOlder, retirements: [] as string[] };
}
