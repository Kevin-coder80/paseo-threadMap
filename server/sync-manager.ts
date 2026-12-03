import type { PluginHandlerContext, PluginServerContext, PluginSubscriptionContext } from '@getpaseo/plugin/server';
import type { WorkspaceEvent } from '../shared/contracts.js';
import type { GraphEdge, SessionGroup, TimelineCursor, TurnCard, TurnStatus } from '../shared/models.js';
import { detailCache } from './detail-loader.js';
import { collectBranchTreeAgentIds } from '../shared/layout.js';
import { fetchPage } from './index-loader.js';
import { projectTimeline } from './projector.js';
import { fileL1MetaStore } from './storage.js';

type Agent = Awaited<ReturnType<PluginHandlerContext['paseo']['agents']['list']>>['entries'][number]['agent'];
type Timeline = ReturnType<PluginHandlerContext['paseo']['agents']['ref']>['timeline'];
type Page = Awaited<ReturnType<Timeline['refetch']>>;
type Entry = Page['entries'][number];
type TimelineSubscription = ReturnType<Timeline['subscribe']>;
type Directory = Awaited<ReturnType<PluginHandlerContext['paseo']['agents']['list']>>['subscription'];
type Subscriber = { agentId?: string; push: (event: WorkspaceEvent) => Promise<void>; signal: AbortSignal; remove: () => void; pending: Promise<void> };
type State = { agent: Agent; subscription: TimelineSubscription; epoch?: string; cursor?: TimelineCursor; cards: TurnCard[]; entries: Entry[]; session?: SessionGroup; forceReset: boolean; dirty: boolean; statuses: Map<string, TurnStatus>; anonymousStatus?: TurnStatus; edges: GraphEdge[] };
type Options = { graceMs?: number; throttleMs?: number; clearCache?: (workspaceId: string) => void; invalidateCache?: (workspaceId: string) => void; loadEdges?: (hostId: string, workspaceId: string) => Promise<GraphEdge[]> };

function matches(event: WorkspaceEvent, agentId?: string, tree = new Set<string>()): boolean {
  if (!agentId || event.type === 'sync_warning') return true;
  switch (event.type) {
    case 'turn_upsert': return tree.has(event.card.agentId);
    case 'turn_retire': case 'agent_epoch_reset': return tree.has(event.agentId);
    case 'session_status': return tree.has(event.session.agentId);
    case 'edge_upsert': return tree.has(event.edge.fromAgentId) && tree.has(event.edge.toAgentId);
    default: return false;
  }
}
function parentId(agent: Agent): string | null {
  const p = (agent as unknown as { parent?: unknown }).parent;
  if (typeof p === 'string') return p || null;
  if (p && typeof p === 'object') { const v = p as { agentId?: unknown; id?: unknown }; return typeof v.agentId === 'string' ? v.agentId : typeof v.id === 'string' ? v.id : null; }
  return null;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const key = (entry: Entry) => `${entry.seqStart}:${entry.seqEnd}`;

export class WorkspaceWatcher {
  readonly subscribers = new Set<Subscriber>();
  private readonly states = new Map<string, State>();
  private directory?: Directory;
  private directoryListener?: () => void;
  private startPromise?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private grace?: ReturnType<typeof setTimeout>;
  private work?: Promise<void>;
  private directoryDirty = true;
  private stopped = false;
  private edges = new Map<string, GraphEdge>();
  private releases = new Set<Promise<void>>();
  readonly workspaceId: string;
  private readonly context: PluginHandlerContext;
  private readonly options: Required<Options>;
  private readonly onEmpty: () => void;
  constructor(workspaceId: string, context: PluginHandlerContext, options: Required<Options>, onEmpty: () => void) {
    this.workspaceId = workspaceId; this.context = context; this.options = options; this.onEmpty = onEmpty;
  }

  add(input: { agentId?: string }, ctx: PluginSubscriptionContext<WorkspaceEvent>): void {
    if (ctx.signal.aborted || this.stopped) return;
    if (this.grace) { clearTimeout(this.grace); this.grace = undefined; }
    const sub: Subscriber = { agentId: input.agentId, push: ctx.push, signal: ctx.signal, remove: () => {}, pending: Promise.resolve() };
    sub.remove = () => { ctx.signal.removeEventListener('abort', sub.remove); if (!this.subscribers.delete(sub)) return; if (!this.subscribers.size) this.grace = setTimeout(() => this.onEmpty(), this.options.graceMs); else { this.directoryDirty = true; this.schedule(); } };
    this.subscribers.add(sub);
    ctx.signal.addEventListener('abort', sub.remove, { once: true });
    if (ctx.signal.aborted) { sub.remove(); return; }
    for (const state of this.states.values()) {
      if (state.session) this.sendTo(sub, { type: 'session_status', session: state.session });
      for (const card of state.cards) this.sendTo(sub, { type: 'turn_upsert', card });
    }
    for (const edge of this.edges.values()) this.sendTo(sub, { type: 'edge_upsert', edge });
    if (!this.startPromise) this.startPromise = this.start().catch(() => this.warn());
    else { this.directoryDirty = true; this.schedule(); }
  }
  private sendTo(sub: Subscriber, event: WorkspaceEvent) { if (!sub.signal.aborted && matches(event, sub.agentId, sub.agentId ? collectBranchTreeAgentIds(sub.agentId, this.edges.values()) : undefined)) sub.pending = sub.pending.then(async () => { if (!sub.signal.aborted) await sub.push(event); }).catch(() => {}); }
  private emit(event: WorkspaceEvent) { if (!this.stopped) for (const s of this.subscribers) this.sendTo(s, event); }
  private warn() { this.emit({ type: 'sync_warning', message: '实时同步暂不可用，请稍后刷新。' }); }
  private async start() {
    const result = await this.context.paseo.agents.list({ filter: { includeArchived: true, includeBackground: true }, page: { limit: 100 }, subscribe: {} });
    this.directory = result.subscription;
    if (this.stopped) { await this.releaseDirectory(); return; }
    this.directoryListener = result.subscription.subscribe({ snapshot: () => this.markDirectory(), update: () => this.markDirectory(), error: () => this.warn() });
    await result.subscription.ready;
    if (!this.stopped) this.schedule();
  }
  private markDirectory() { if (this.stopped || !this.subscribers.size) return; this.directoryDirty = true; this.schedule(); }
  hook(agentId: string, kind: string, turnId?: string | null, outcome?: TurnStatus) {
    if (!this.subscribers.size || this.stopped) return;
    const state = this.states.get(agentId);
    if (state && kind === 'agent.turn.before') { if (turnId) { state.anonymousStatus = undefined; state.statuses.set(turnId, 'streaming'); } else state.anonymousStatus = 'streaming'; }
    if (state && kind === 'agent.turn.after' && outcome) { if (turnId) state.statuses.set(turnId, outcome); else state.anonymousStatus = outcome; }
    if (state) state.dirty = true;
    this.directoryDirty = true; this.schedule();
  }
  private schedule() { if (this.stopped || !this.subscribers.size || this.timer) return; this.timer = setTimeout(() => { this.timer = undefined; void this.run(); }, this.options.throttleMs); }
  private async run() {
    if (this.stopped || !this.subscribers.size) return;
    if (this.work) { this.schedule(); return; }
    this.work = this.refresh().catch(() => this.warn());
    try { await this.work; } finally { this.work = undefined; if (!this.stopped && this.subscribers.size && (this.directoryDirty || [...this.states.values()].some(s => s.dirty))) this.schedule(); }
  }
  private async listAgents(): Promise<Agent[]> {
    const agents: Agent[] = []; const seen = new Set<string>(); let cursor: string | undefined;
    do {
      const page = await this.context.paseo.agents.list({ filter: { includeArchived: true, includeBackground: true }, page: { limit: 100, ...(cursor ? { cursor } : {}) } });
      agents.push(...page.entries.map(x => x.agent).filter(a => a.workspaceId === this.workspaceId));
      cursor = page.pageInfo.nextCursor ?? undefined;
      if (cursor && seen.has(cursor)) throw new Error('Repeated directory cursor');
      if (cursor) seen.add(cursor);
    } while (cursor && !this.stopped);
    return agents;
  }
  private async refreshDirectory() {
    this.directoryDirty = false;
    const agents = await this.listAgents();
    if (this.stopped || !this.subscribers.size) return;
    const host = (await this.context.paseo.hosts.list()).self.serverId;
    const edges = await this.options.loadEdges(host, this.workspaceId);
    if (this.stopped) return;
    const changed = edges.filter(edge => !same(this.edges.get(edge.edgeId), edge));
    for (const edge of edges) this.edges.set(edge.edgeId, edge);
    for (const edge of changed) this.emit({ type: 'edge_upsert', edge });
    const all = [...this.subscribers].some(s => !s.agentId);
    const selected = new Set([...this.subscribers].flatMap(s => s.agentId ? [...collectBranchTreeAgentIds(s.agentId, this.edges.values())] : []));
    const wanted = agents.filter(a => all || selected.has(a.id));
    const ids = new Set(wanted.map(a => a.id));
    for (const [id, state] of this.states) if (!ids.has(id)) { this.states.delete(id); const release = this.releaseTimeline(state.subscription); this.releases.add(release); void release.finally(() => this.releases.delete(release)); }
    for (const agent of wanted) {
      let state = this.states.get(agent.id);
      if (!state) {
        const subscription = this.context.paseo.agents.ref(agent.id).timeline.subscribe(event => this.onTimeline(agent.id, event));
        state = { agent, subscription, cards: [], entries: [], forceReset: false, dirty: true, statuses: new Map(), edges: [] };
        this.states.set(agent.id, state);
        try { await subscription.ready; } catch { this.states.delete(agent.id); await this.releaseTimeline(subscription); this.warn(); continue; }
        if (this.stopped) return;
      } else if (!same(state.agent, agent)) { state.agent = agent; state.dirty = true; }
    }
  }
  private updateEdge(edge: GraphEdge) { const previous = this.edges.get(edge.edgeId); if (!same(previous, edge)) { this.edges.set(edge.edgeId, edge); this.emit({ type: 'edge_upsert', edge }); } }
  private onTimeline(agentId: string, message: Parameters<Parameters<Timeline['subscribe']>[0]>[0]) {
    const state = this.states.get(agentId); if (!state || this.stopped || !this.subscribers.size) return;
    const event = message.event;
    if (event.type === 'replacement') state.forceReset = true;
    if (event.type === 'error') { this.warn(); return; }
    if (event.type === 'turn_started' || event.type === 'turn_completed' || event.type === 'turn_failed' || event.type === 'turn_canceled') {
      const status: TurnStatus = event.type === 'turn_started' ? 'streaming' : event.type === 'turn_completed' ? 'completed' : event.type === 'turn_failed' ? 'failed' : 'canceled';
      if (event.turnId) { if (event.type === 'turn_started') state.anonymousStatus = undefined; state.statuses.set(event.turnId, status); } else state.anonymousStatus = status;
    }
    state.dirty = true; this.schedule();
  }
  private async after(agentId: string, cursor: TimelineCursor): Promise<Entry[] | null> {
    const seen = new Set<string>(); const entries = new Map<string, Entry>(); let current = cursor;
    while (true) {
      const page = await fetchPage(this.context, agentId, { direction: 'after', cursor: current, limit: 200, projection: 'projected' });
      if (page.error || page.gap || page.staleCursor || page.reset || page.epoch !== cursor.epoch) return null;
      for (const entry of page.entries) entries.set(key(entry), entry);
      if (!page.hasNewer) return [...entries.values()].sort((a, b) => a.seqStart - b.seqStart || a.seqEnd - b.seqEnd);
      const next = page.endCursor;
      if (!next || next.epoch !== current.epoch || next.seq <= current.seq || seen.has(`${next.epoch}:${next.seq}`)) return null;
      seen.add(`${next.epoch}:${next.seq}`); current = next;
    }
  }
  private async full(agentId: string): Promise<{ page: Page; entries: Entry[] }> {
    const tail = await fetchPage(this.context, agentId, { direction: 'tail', limit: 200, projection: 'projected' });
    if (tail.error || tail.gap || tail.staleCursor) throw new Error('History unavailable');
    const entries = new Map(tail.entries.map(e => [key(e), e])); let page = tail;
    while (page.hasOlder) {
      const cursor = page.startCursor;
      if (!cursor || cursor.epoch !== tail.epoch) throw new Error('Incomplete history');
      page = await fetchPage(this.context, agentId, { direction: 'before', cursor, limit: 200, projection: 'projected' });
      if (page.error || page.gap || page.staleCursor || page.reset || page.epoch !== tail.epoch || (page.hasOlder && (!page.startCursor || page.startCursor.seq >= cursor.seq))) throw new Error('Incomplete history');
      for (const entry of page.entries) if (!entries.has(key(entry))) entries.set(key(entry), entry);
    }
    return { page: tail, entries: [...entries.values()].sort((a,b) => a.seqStart - b.seqStart || a.seqEnd - b.seqEnd) };
  }
  private async refresh() {
    if (this.directoryDirty) await this.refreshDirectory();
    for (const [id, state] of this.states) {
      if (this.stopped || !this.subscribers.size) return;
      if (!state.dirty) continue;
      state.dirty = false;
      const requestedReset = state.forceReset; state.forceReset = false;
      try {
        let reset = requestedReset;
        let delta: Entry[] = [];
        if (state.cursor && !reset) {
          const fetched = await this.after(id, state.cursor);
          if (fetched === null) reset = true; else delta = fetched;
        }
        const snapshot = await this.full(id);
        const { page } = snapshot;
        // Merge paginated catch-up by the host-provided sequence boundaries. The
        // later complete snapshot is authoritative for rewinds and changed rows.
        const merged = new Map(state.entries.map(entry => [key(entry), entry]));
        for (const entry of delta) merged.set(key(entry), entry);
        const incremental = [...merged.values()].sort((a, b) => a.seqStart - b.seqStart || a.seqEnd - b.seqEnd);
        const entries = !reset && page.epoch === state.epoch && same(incremental, snapshot.entries) ? incremental : snapshot.entries;
        if (this.stopped || this.states.get(id) !== state || !this.subscribers.size) return;
        if (state.epoch && page.epoch !== state.epoch) reset = true;
        const old = state.cards;
        const statusMap = new Map<string, TurnStatus>();
        for (const card of old) { const status = card.providerTurnId ? state.statuses.get(card.providerTurnId) : undefined; if (status) statusMap.set(card.cardId, status); }
        const model = state.agent.runtimeInfo?.model ?? state.agent.model ?? null;
        const projection = projectTimeline({ agentId: id, epoch: page.epoch, entries, isLatestTurn: true, sessionCurrentModelId: model, activeTurnId: state.agent.activeTurn?.turnId, existingCards: new Map(old.map(c => [c.cardId,c])), turnStatuses: statusMap });
        // Live lifecycle evidence applies even when the card did not exist before this fetch.
        for (const card of projection.cards) {
          const evidence = card.providerTurnId ? state.statuses.get(card.providerTurnId) : undefined;
          const last = card === projection.cards.at(-1);
          const value = card.providerTurnId && state.agent.activeTurn?.turnId === card.providerTurnId ? 'streaming' : evidence ?? (last ? state.anonymousStatus : undefined);
          if (value) card.turnStatus = value;
          else {
            const previous = !reset ? old.find(c => c.cardId === card.cardId) : undefined;
            // An idle agent is not a turn-completion event. Preserve known state,
            // otherwise leave the latest turn streaming until explicit evidence arrives.
            if (previous) card.turnStatus = previous.turnStatus;
            else if (last) card.turnStatus = 'streaming';
          }
        }
        const oldIds = new Set(projection.cards.map(c => c.cardId));
        const retired = old.filter(c => !oldIds.has(c.cardId)).map(c => c.cardId);
        if (reset) this.emit({ type: 'agent_epoch_reset', agentId: id, epoch: page.epoch });
        if (retired.length) this.emit({ type: 'turn_retire', agentId: id, cardIds: retired });
        const oldMap = new Map(old.map(c => [c.cardId, c]));
        const oldEntries = new Map(state.entries.map(entry => [key(entry), entry]));
        // A text fragment can change beyond the preview limit without changing a
        // card's visible fields or cursor. Notify readers and invalidate detail.
        const changedEntries = entries.filter(entry => !same(oldEntries.get(key(entry)), entry));
        const changed = projection.cards.filter(card => reset || !same(oldMap.get(card.cardId), card) || changedEntries.some(entry => entry.seqEnd >= card.seqStart && entry.seqStart <= card.seqEnd));
        if (changed.length || retired.length) this.options.invalidateCache(this.workspaceId);
        for (const card of changed) this.emit({ type: 'turn_upsert', card });
        state.epoch = page.epoch; state.cursor = page.endCursor ?? undefined; state.cards = projection.cards; state.entries = entries; state.edges = projection.edges;
        for (const edge of projection.edges) this.updateEdge(edge);
        const parent = parentId(state.agent);
        const session: SessionGroup = { agentId: id, title: state.agent.title ?? '', providerId: state.agent.provider, currentModelId: model, lifecycleStatus: state.agent.status, isArchived: !!state.agent.archivedAt, hasPendingPermission: !!state.agent.pendingPermissions?.length, hasUnknownParent: !!parent && ![...this.edges.values()].some(e => e.kind === 'branch' && e.toAgentId === id), hostParentAgentId: parent, hasOlderHistory: false, olderCursor: null };
        if (!same(state.session, session)) { state.session = session; this.emit({ type: 'session_status', session }); }
      } catch { state.forceReset ||= requestedReset; this.warn(); }
    }
  }
  private async releaseTimeline(subscription: TimelineSubscription) { try { await subscription.ready; } catch {} try { subscription(); } catch {} }
  private async releaseDirectory() { const dir = this.directory; this.directory = undefined; this.directoryListener?.(); this.directoryListener = undefined; if (dir) { try { await dir.ready; } catch {} try { await dir.release(); } catch {} } }
  async dispose() {
    if (this.stopped) return;
    this.stopped = true; if (this.timer) clearTimeout(this.timer); if (this.grace) clearTimeout(this.grace);
    for (const sub of [...this.subscribers]) sub.remove();
    if (this.grace) clearTimeout(this.grace);
    await this.startPromise; await this.work; await Promise.all([...this.states.values()].map(s => this.releaseTimeline(s.subscription))); this.states.clear(); await Promise.all([...this.releases]); await this.releaseDirectory(); this.options.clearCache(this.workspaceId);
  }
}

export class SyncManager {
  readonly watchers = new Map<string, WorkspaceWatcher>();
  private readonly options: Required<Options>;
  private hooks: Array<() => void> = [];
  private stopped = false;
  private retiring = new Set<Promise<void>>();
  constructor(options: Options = {}) { this.options = { graceMs: options.graceMs ?? 3000, throttleMs: options.throttleMs ?? 300, clearCache: options.clearCache ?? (id => detailCache.clear(id)), invalidateCache: options.invalidateCache ?? (id => detailCache.clear(id)), loadEdges: options.loadEdges ?? (async (host, workspace) => (await fileL1MetaStore.read(host, workspace)).branchEdges) }; }
  subscribe(input: { workspaceId: string; agentId?: string }, ctx: PluginSubscriptionContext<WorkspaceEvent>) {
    if (this.stopped || ctx.signal.aborted) return;
    let watcher = this.watchers.get(input.workspaceId);
    if (!watcher) {
      const id = input.workspaceId;
      watcher = new WorkspaceWatcher(id, ctx, this.options, () => { const current = this.watchers.get(id); if (current && !current.subscribers.size) { this.watchers.delete(id); const retiring = current.dispose(); this.retiring.add(retiring); void retiring.finally(() => this.retiring.delete(retiring)); } });
      this.watchers.set(id, watcher);
    }
    watcher.add(input, ctx);
  }
  attachHooks(server: PluginServerContext) {
    const route = (kind: string, agent: { id: string; workspaceId: string | null }, turnId?: string | null, outcome?: TurnStatus) => { if (agent.workspaceId) this.watchers.get(agent.workspaceId)?.hook(agent.id, kind, turnId, outcome); };
    this.hooks.push(server.addHook('agent.create.after', async ({ agent }) => route('agent.create.after', agent)));
    this.hooks.push(server.addHook('agent.archive.after', async ({ agent }) => route('agent.archive.after', agent)));
    this.hooks.push(server.addHook('agent.permission.before', async ({ agent }) => route('agent.permission.before', agent)));
    this.hooks.push(server.addHook('agent.permission.after', async ({ agent }) => route('agent.permission.after', agent)));
    this.hooks.push(server.addHook('agent.turn.before', async ({ agent, turnId }) => route('agent.turn.before', agent, turnId)));
    this.hooks.push(server.addHook('agent.turn.after', async ({ agent, turnId, outcome }) => route('agent.turn.after', agent, turnId, outcome.kind)));
  }
  async dispose() { if (this.stopped) return; this.stopped = true; for (const remove of this.hooks.splice(0)) remove(); const watchers = [...this.watchers.values()]; this.watchers.clear(); await Promise.all([...watchers.map(w => w.dispose()), ...this.retiring]); }
}
