import { useRpc, useWorkspace } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { getGraphRpc, getTurnDetailRpc, loadOlderTurnsRpc } from "../../shared/contracts";
import type { SessionGroup, TurnCard, ToolDetailItem, RichBlockSummary, WorkspaceGraph } from "../../shared/models";
import { ClientDetailCache, WorkspaceGuard } from "../state/workspaceGuard";
import { mergeOlderGraph } from "../state/mergeOlderGraph";

type Detail = { userContent: string; assistantContent: string; tools: ToolDetailItem[]; richBlocks: RichBlockSummary[]; isPartial: boolean; unavailableReason?: string };
let instanceCounter = 0;

export function useGraphData(hostId: string, workspaceId: string, agentId: string, selected: TurnCard | null) {
  const name = useWorkspace(workspaceId, w => w.title || w.name);
  const directory = useWorkspace(workspaceId, w => w.directory);
  const getGraph = useRpc(getGraphRpc), getDetail = useRpc(getTurnDetailRpc), getOlder = useRpc(loadOlderTurnsRpc);
  const queryClient = useQueryClient();
  const guard = useRef(new WorkspaceGuard(hostId, workspaceId)).current;
  const cache = useRef(new ClientDetailCache<Detail>()).current;
  const instance = useRef(++instanceCounter).current;
  const currentSelection = useRef<string | null>(null);
  const [olderErrors, setOlderErrors] = useState<Record<string, string>>({});
  const [loadingOlder, setLoadingOlder] = useState<Record<string, boolean>>({});
  const token = guard.snapshot();
  const graphKey = ["threadmap", hostId, workspaceId, instance, token.viewGeneration, "graph"] as const;
  useEffect(() => () => { guard.advance(); cache.clear(); queryClient.removeQueries({ queryKey: ["threadmap", hostId, workspaceId, instance] }); }, [guard, cache, queryClient, hostId, workspaceId, instance]);
  const graph = useQuery({ queryKey: graphKey, queryFn: async () => {
    const t = guard.snapshot(); const result = await getGraph({ workspaceId, agentId });
    if (!guard.isCurrent(t) || result.hostId !== hostId || result.workspaceId !== workspaceId) throw new Error("过期的工作区响应");
    return result;
  }, retry: false, gcTime: 0 });
  const card = selected ? graph.data?.cards.find(item => item.cardId === selected.cardId) ?? selected : null;
  const cardRef = useRef<TurnCard | null>(card);
  cardRef.current = card;
  const selectedKey = card ? JSON.stringify([card.cardId, card.epoch]) : null;
  currentSelection.current = selectedKey;
  const detail = useQuery({ queryKey: ["threadmap", hostId, workspaceId, instance, token.viewGeneration, "detail", card?.cardId, card?.epoch], enabled: !!card,
    queryFn: async () => {
      const current = cardRef.current;
      if (!current) throw new Error("未选择卡片");
      const t = guard.snapshot();
      const selectionKey = JSON.stringify([current.cardId, current.epoch]);
      const cacheKey = JSON.stringify([current.cardId, current.epoch, current.seqStart, current.seqEnd]);
      if (current.turnStatus === "completed") {
        const cached = cache.get(workspaceId, cacheKey);
        if (cached) return cached;
      }
      const value = await getDetail({ workspaceId, agentId: current.agentId, cardId: current.cardId, epoch: current.epoch, seqStart: current.seqStart, seqEnd: current.seqEnd });
      if (!guard.isCurrent(t) || currentSelection.current !== selectionKey) throw new Error("过期的详情响应");
      if (current.turnStatus === "completed" && !value.isPartial) cache.set(workspaceId, cacheKey, value);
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
        return mergeOlderGraph(old, session.agentId, result);
      });
    } catch (e) { if (guard.isCurrent(t)) setOlderErrors(v => ({ ...v, [session.agentId]: e instanceof Error ? e.message : "源历史不可用" })); }
    finally { if (guard.isCurrent(t)) setLoadingOlder(v => ({ ...v, [session.agentId]: false })); }
  }
  function setGraph(next: WorkspaceGraph) { queryClient.setQueryData<WorkspaceGraph>(graphKey, next); }
  const refetchPending = useRef(false);
  useEffect(() => {
    if (!detail.isFetching && refetchPending.current) {
      refetchPending.current = false;
      const current = cardRef.current;
      if (current) {
        void queryClient.invalidateQueries({ queryKey: ["threadmap", hostId, workspaceId, instance, token.viewGeneration, "detail", current.cardId, current.epoch] });
      }
    }
  }, [detail.isFetching, queryClient, hostId, workspaceId, instance, token.viewGeneration]);
  function refreshDetail() {
    const current = cardRef.current;
    if (!current) return;
    if (current.turnStatus === "completed") cache.clear(workspaceId);
    if (detail.isFetching) {
      refetchPending.current = true;
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ["threadmap", hostId, workspaceId, instance, token.viewGeneration, "detail", current.cardId, current.epoch] });
  }
  return { name, directory, graph, detail, loadOlder, olderErrors, loadingOlder, setGraph, refreshDetail };
}
