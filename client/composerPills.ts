import type { PluginClientContext, PluginText } from "@getpaseo/plugin/client";
import { THREADMAP_ICON } from "../shared/icon.js";
import { setActiveThreadMapAgent } from "./state/activeAgentStore.js";

type Agent = { id: string; workspaceId?: string | null; archivedAt?: string | null };
type Update = { kind: "upsert"; agent: Agent } | { kind: "remove"; agentId: string };

/** Own the directory subscription and the pill registrations as one lifetime. */
export function registerComposerPills(client: PluginClientContext, pillTitle: PluginText = "ThreadMap"): () => void {
  const pills = new Map<string, { workspaceId: string; remove(): void }>();
  let stopped = false, scanning = true, rescanRequested = false;
  let queued: Update[] = [];
  let releaseSubscription: (() => Promise<void>) | undefined;
  let unsubscribeSnapshots: (() => void) | undefined;
  function remove(id: string) { pills.get(id)?.remove(); pills.delete(id); }
  function apply(update: Update) {
    if (stopped) return;
    if (update.kind === "remove") { remove(update.agentId); return; }
    const { id, workspaceId, archivedAt } = update.agent;
    if (!workspaceId || archivedAt) { remove(id); return; }
    if (pills.get(id)?.workspaceId === workspaceId) return;
    remove(id);
    const registration = client.addComposerPill({ id: "open-threadmap", workspaceId, agentId: id, button: {
      title: pillTitle, label: pillTitle, icon: THREADMAP_ICON,
      behavior: { kind: "action", onPress() { setActiveThreadMapAgent(workspaceId, id); client.openPanel("threadmap", { workspaceId }); } },
    } });
    pills.set(id, { workspaceId, remove: () => registration.remove() });
  }
  const unsubscribeUpdates = client.paseo.agents.subscribe(update => {
    if (stopped) return;
    if (scanning) queued.push(update); else apply(update);
  });
  async function scan(initial?: Awaited<ReturnType<typeof client.paseo.agents.list>>) {
    if (stopped) return;
    scanning = true;
    try {
      let page = initial ?? await client.paseo.agents.list({ filter: { includeArchived: false }, page: { limit: 100 } });
      const agents: Agent[] = [], seen = new Set<string>();
      while (true) {
        agents.push(...page.entries.map(entry => entry.agent));
        const cursor = page.pageInfo.nextCursor;
        if (!cursor) break;
        if (seen.has(cursor)) throw new Error("Agent list cursor repeated");
        seen.add(cursor);
        page = await client.paseo.agents.list({ filter: { includeArchived: false }, page: { limit: 100, cursor } });
      }
      if (stopped) return;
      const ids = new Set(agents.filter(a => a.workspaceId && !a.archivedAt).map(a => a.id));
      for (const id of pills.keys()) if (!ids.has(id)) remove(id);
      for (const agent of agents) apply({ kind: "upsert", agent });
    } catch { if (!stopped) console.error("ThreadMap agent directory refresh failed"); }
    finally {
      if (!stopped) {
        for (const update of queued) apply(update);
        queued = []; scanning = false;
        if (rescanRequested) { rescanRequested = false; void scan(); }
      }
    }
  }
  void client.paseo.agents.list({ filter: { includeArchived: false }, page: { limit: 100 }, subscribe: {} }).then(result => {
    if (stopped) { void result.subscription.release().catch(() => console.error("ThreadMap subscription cleanup failed")); return; }
    releaseSubscription = () => result.subscription.release();
    unsubscribeSnapshots = result.subscription.subscribe({
      snapshot: () => { if (scanning) rescanRequested = true; else void scan(); },
      update: () => {},
      error: () => console.error("ThreadMap agent subscription failed"),
    });
    void scan(result);
  }).catch(() => { if (!stopped) { console.error("ThreadMap agent subscription failed"); scanning = false; for (const update of queued) apply(update); queued = []; } });
  return () => {
    stopped = true;
    unsubscribeUpdates(); unsubscribeSnapshots?.();
    if (releaseSubscription) void releaseSubscription().catch(() => console.error("ThreadMap subscription cleanup failed"));
    for (const id of pills.keys()) remove(id);
    queued = [];
  };
}
