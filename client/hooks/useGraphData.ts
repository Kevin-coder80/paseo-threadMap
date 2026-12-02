import { useRpc, useWorkspace } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { getGraphRpc, getTurnDetailRpc, loadOlderTurnsRpc } from "../../shared/contracts";
import type { SessionGroup, TurnCard, ToolDetailItem, RichBlockSummary, WorkspaceGraph } from "../../shared/models";
import { ClientDetailCache, WorkspaceGuard } from "../state/workspaceGuard";

type Detail = { userContent: string; assistantContent: string; tools: ToolDetailItem[]; richBlocks: RichBlockSummary[]; isPartial: boolean; unavailableReason?: string };
let instanceCounter = 0;

export function useGraphData(hostId: string, workspaceId: string, selected: TurnCard | null) {
  const name = useWorkspace(workspaceId, w => w.title || w.name);
  const directory = useWorkspace(workspaceId, w => w.directory);
  const getGraph = useRpc(getGraphRpc), getDetail = useRpc(getTurnDetailRpc), getOlder = useRpc(loadOlderTurnsRpc);
  const queryClient = useQueryClient();
  const guard = useRef(new WorkspaceGuard(hostId, workspaceId)).current;
  const cache = useRef(new ClientDetailCache<Detail>()).current;
  const instance = useRef(++instanceCounter).current;
  const selectedKey = selected ? JSON.stringify([selected.cardId, selected.epoch, selected.seqStart, selected.seqEnd]) : null;
  const currentSelection = useRef(selectedKey); currentSelection.current = selectedKey;
  const [olderErrors, setOlderErrors] = useState<Record<string, string>>({});
  const [loadingOlder, setLoadingOlder] = useState<Record<string, boolean>>({});
  const token = guard.snapshot();
  const graphKey = ["threadmap", hostId, workspaceId, instance, token.viewGeneration, "graph"] as const;
  useEffect(() => () => { guard.advance(); cache.clear(); queryClient.removeQueries({ queryKey: ["threadmap", hostId, workspaceId, instance] }); }, [guard, cache, queryClient, hostId, workspaceId, instance]);
  const graph = useQuery({ queryKey: graphKey, queryFn: async () => {
    const t = guard.snapshot(); const result = await getGraph({ workspaceId });
    if (!guard.isCurrent(t) || result.hostId !== hostId || result.workspaceId !== workspaceId) throw new Error("过期的工作区响应");
    return result;
  }, retry: false, gcTime: 0 });
  const card = selected;
  const detail = useQuery({ queryKey: ["threadmap", hostId, workspaceId, instance, token.viewGeneration, "detail", card?.cardId, card?.epoch, card?.seqStart, card?.seqEnd], enabled: !!card,
    queryFn: async () => {
      if (!card) throw new Error("未选择卡片");
      const t = guard.snapshot(); const cacheKey = JSON.stringify([card.cardId, card.epoch, card.seqStart, card.seqEnd]);
      const cached = cache.get(workspaceId, cacheKey); if (cached) return cached;
      const value = await getDetail({ workspaceId, agentId: card.agentId, cardId: card.cardId, epoch: card.epoch, seqStart: card.seqStart, seqEnd: card.seqEnd });
      if (!guard.isCurrent(t) || currentSelection.current !== cacheKey) throw new Error("过期的详情响应");
      if (!value.isPartial) cache.set(workspaceId, cacheKey, value);
      return value;
    }, retry: false, gcTime: 0, staleTime: Infinity });
  async function loadOlder(session: SessionGroup) {
    if (!session.olderCursor || loadingOlder[session.agentId]) return;
    const t = guard.snapshot(); setLoadingOlder(v => ({ ...v, [session.agentId]: true })); setOlderErrors(v => ({ ...v, [session.agentId]: "" }));
    try {
      const result = await getOlder({ workspaceId, agentId: session.agentId, cursor: session.olderCursor, limit: 50 });
      if (!guard.isCurrent(t)) return;
      queryClient.setQueryData<WorkspaceGraph>(graphKey, old => {
        if (!old) return old;
        const retired = new Set(result.retirements); const cards = new Map(old.cards.filter(c => !retired.has(c.cardId)).map(c => [c.cardId, c]));
        result.cards.forEach(c => cards.set(c.cardId, c));
        const edges = new Map(old.edges.filter(e => !("fromCardId" in e && (retired.has(e.fromCardId) || retired.has(e.toCardId)))).map(e => [e.edgeId, e]));
        result.edges.forEach(e => edges.set(e.edgeId, e));
        return { ...old, cards: [...cards.values()], edges: [...edges.values()], sessions: old.sessions.map(s => s.agentId === session.agentId ? { ...s, hasOlderHistory: result.hasOlder, olderCursor: result.nextCursor } : s) };
      });
    } catch (e) { if (guard.isCurrent(t)) setOlderErrors(v => ({ ...v, [session.agentId]: e instanceof Error ? e.message : "源历史不可用" })); }
    finally { if (guard.isCurrent(t)) setLoadingOlder(v => ({ ...v, [session.agentId]: false })); }
  }
  return { name, directory, graph, detail, loadOlder, olderErrors, loadingOlder };
}
