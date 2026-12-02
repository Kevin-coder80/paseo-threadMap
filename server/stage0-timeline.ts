import type { PluginHandlerContext } from "@getpaseo/plugin/server";

const safeEntryKeys = ["provider", "item", "turnId", "timestamp", "seqStart", "seqEnd", "sourceSeqRanges", "collapsed", "turnMetrics", "model", "epoch"];
const safeItemKeys = ["type", "text", "messageId", "clientMessageId", "images", "callId", "toolCallId", "name", "detail", "metadata", "status", "error", "agentMessage", "items", "message", "level", "trigger", "preTokens", "id", "pluginId", "kind", "version", "data", "model", "provider", "attachments", "source"];
const safeTypes = new Set(["user_message", "assistant_message", "reasoning", "tool_call", "todo", "error", "notification", "compaction", "plugin"]);
type Page = Awaited<ReturnType<ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>["timeline"]["refetch"]>>;
function summary(page: Page) {
  const entryKeys = new Set<string>();
  const itemKeys = new Set<string>();
  const types = new Set<string>();
  let hasTurnId = 0, hasCallId = 0, hasEntryModel = 0, hasItemModel = 0;
  for (const entry of page.entries) {
    const e = entry as unknown as Record<string, unknown>;
    const item = entry.item as unknown as Record<string, unknown>;
    for (const key of safeEntryKeys) if (key in e) entryKeys.add(key);
    for (const key of safeItemKeys) if (key in item) itemKeys.add(key);
    types.add(typeof item.type === "string" && safeTypes.has(item.type) ? item.type : "other");
    if (typeof e.turnId === "string") hasTurnId++;
    if (typeof item.callId === "string") hasCallId++;
    if ("model" in e) hasEntryModel++;
    if ("model" in item) hasItemModel++;
  }
  return { count: page.entries.length, types: [...types].sort(), entryKeys: [...entryKeys].sort(), itemKeys: [...itemKeys].sort(), hasTurnId, hasCallId, hasEntryModel, hasItemModel, hasOlder: page.hasOlder, hasNewer: page.hasNewer, startCursor: !!page.startCursor, endCursor: !!page.endCursor, reset: page.reset, staleCursor: page.staleCursor, gap: page.gap };
}
export async function inspectTimeline(_: object, { paseo }: PluginHandlerContext) {
  const wanted = ["antigravity", "pi"] as const;
  const found = new Map<string, { id: string; provider: "pi" | "antigravity" | "better-paseo-antigravity" }>();
  let cursor: string | undefined;
  for (let i = 0; i < 20 && found.size < 2; i++) {
    const list = await paseo.agents.list({ page: { limit: 100, ...(cursor ? { cursor } : {}) } });
    for (const { agent } of list.entries) {
      const provider = agent.provider;
      if (provider === "pi" || provider === "antigravity" || provider === "better-paseo-antigravity") {
        const key = provider === "pi" ? "pi" : "antigravity";
        if (!found.has(key)) found.set(key, { id: agent.id, provider });
      }
    }
    cursor = list.pageInfo.nextCursor ?? undefined;
    if (!cursor) break;
  }
  const providers = await Promise.all(wanted.map(async (provider) => {
    const agent = found.get(provider);
    if (!agent) return { provider, result: "not_found" as const };
    try {
      const timeline = paseo.agents.ref(agent.id).timeline;
      let subscriptionReady = false;
      const unsubscribe = timeline.subscribe(() => {});
      try { await unsubscribe.ready; subscriptionReady = true; } finally { unsubscribe(); }
      const options = { direction: "tail" as const, limit: 10, projection: "projected" as const, wholeTurns: true };
      const tail = await timeline.refetch(options);
      if (tail.error) return { provider, result: "error" as const };
      const repeat = await timeline.refetch(options);
      const before = tail.startCursor ? await timeline.refetch({ ...options, direction: "before", cursor: tail.startCursor }) : undefined;
      if (repeat.error || before?.error) return { provider, result: "error" as const };
      const signature = (p: Page) => JSON.stringify([p.epoch, p.entries.map(e => [e.seqStart, e.seqEnd, e.turnId, e.item.type])]);
      return { provider, result: "ok" as const, actualProvider: agent.provider, tail: summary(tail), ...(before ? { before: summary(before) } : {}), wholeTurnsAccepted: true, repeatStable: signature(tail) === signature(repeat), subscriptionReady };
    } catch { return { provider, result: "error" as const }; }
  }));
  return { providers };
}
