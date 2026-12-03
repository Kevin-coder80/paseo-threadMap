import { useRpc, useTabState } from "@getpaseo/plugin/client";
import type { PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { z } from "zod";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { computeCollapsedState, computeFitCamera, computeWrappedRowLayout, DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH, placeNewWrappedCards } from "../../shared/layout";
import type { CameraState, CardPosition, TurnCard } from "../../shared/models";
import { recoverMetaRpc } from "../../shared/contracts";
import { useCanvasPersistence } from "../hooks/useCanvasPersistence";
import { useGraphData } from "../hooks/useGraphData";
import { BranchModal } from "./BranchModal";
import { CanvasToolbar } from "./CanvasToolbar";
import { CanvasView } from "./CanvasView";
import { DetailDrawer } from "./DetailDrawer";
import { MetaHealthBanner } from "./MetaHealthBanner";
import { SelectionStore } from "../state/selectionStore";
import { workspaceDraftStore } from "../state/draftStore";

const tabSchema = z.object({ detailCollapsed: z.boolean() });

export function ThreadMapPanel(props: PluginAgentPanelProps) {
  if (props.layout.platform !== "web") return <View style={{ flex: 1, padding: 20, backgroundColor: props.theme.colors.surface0 }}><Text style={{ color: props.theme.colors.foreground }}>脉络图当前仅支持桌面端查看，请在桌面端打开。</Text></View>;
  return <WorkspaceView key={JSON.stringify([props.host.id, props.workspaceId, props.params.agentId])} {...props} />;
}
function WorkspaceView({ host, workspaceId, params, theme, layout, navigation, tab }: PluginAgentPanelProps) {
  const [selected, setSelected] = useState<TurnCard | null>(null);
  const [branchSourceCard, setBranchSourceCard] = useState<TurnCard | null>(null);
  const selection = useRef(new SelectionStore(params.agentId)).current;
  const drafts = useMemo(() => workspaceDraftStore(host.id, workspaceId), [host.id, workspaceId]);
  selection.setNativeActiveAgent(params.agentId);
  if (!selection.getState().composerTargetAgentId) selection.setComposerTargetAgent(params.agentId);
  const data = useGraphData(host.id, workspaceId, params.agentId, selected), graph = data.graph.data, c = theme.colors;
  const persistence = useCanvasPersistence(workspaceId, params.agentId, graph?.metaRevision, graph?.metaHealth);
  const recoverMeta = useRpc(recoverMetaRpc);
  const [tabState, setTabState] = useTabState(tab, tabSchema, { detailCollapsed: false });
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, CardPosition>>({});
  const positionsRef = useRef(positions); positionsRef.current = positions;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [highlightedCardId, setHighlightedCardId] = useState<string | undefined>();
  const [camera, setCamera] = useState<CameraState>({ x: 0, y: 0, zoom: 1 });
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [locateNotice, setLocateNotice] = useState("");
  const initialized = useRef(false), cameraInitialized = useRef(false);
  useEffect(() => { tab.setModified(persistence.hasPending); }, [tab, persistence.hasPending]);
  useEffect(() => () => { tab.setModified(false); }, [tab]);
  useEffect(() => {
    if (!graph) return;
    if (!initialized.current) {
      initialized.current = true;
      setPositions(placeNewWrappedCards(graph.layout.positions, graph.cards));
      setCollapsed(new Set(graph.layout.collapsedCardIds));
      if (graph.camera) { setCamera(graph.camera); cameraInitialized.current = true; }
    } else setPositions(old => placeNewWrappedCards(old, graph.cards));
  }, [graph]);
  const collapse = useMemo(() => graph ? computeCollapsedState(graph.cards, graph.edges, collapsed) : { hiddenCardIds: new Set<string>(), hiddenCountByCardId: {} as Record<string, number> }, [graph, collapsed]);
  const visibleCards = useMemo(() => graph?.cards.filter(card => card.agentId === params.agentId && !collapse.hiddenCardIds.has(card.cardId)) ?? [], [graph, params.agentId, collapse]);
  const visibleIds = useMemo(() => new Set(visibleCards.map(card => card.cardId)), [visibleCards]);
  useEffect(() => {
    if (!graph || cameraInitialized.current || !viewportSize.width || !viewportSize.height || !visibleCards.length) return;
    const cardPositions = Object.fromEntries(visibleCards.filter(card => positions[card.cardId]).map(card => [card.cardId, positions[card.cardId]]));
    if (Object.keys(cardPositions).length !== visibleCards.length) return;
    cameraInitialized.current = true;
    setCamera(computeFitCamera(cardPositions, viewportSize, { maxZoom: 1, minZoom: 0.25, padding: 48 }));
  }, [graph, positions, viewportSize, visibleCards]);
  function locate(agentId?: string, cardId?: string) {
    const card = (cardId ? visibleCards.find(x => x.cardId === cardId) : undefined) ?? visibleCards.filter(x => x.agentId === agentId).sort((a, b) => a.displayOrder - b.displayOrder)[0];
    const p = card && positions[card.cardId];
    if (!p) { setLocateNotice("当前没有可定位的卡片，请先展开折叠卡片。"); return; }
    setLocateNotice("");
    setHighlightedCardId(card!.cardId);
    updateCamera({ ...camera, x: viewportSize.width / 2 - (p.x + DEFAULT_CARD_WIDTH / 2) * camera.zoom, y: viewportSize.height / 2 - (p.y + DEFAULT_CARD_HEIGHT / 2) * camera.zoom });
  }
  function arrange() {
    if (!graph) return;
    const snapshot = { ...positions }, next = computeWrappedRowLayout(graph.cards, { existingPositions: positions, visibleCardIds: visibleIds });
    setPositions(next); positionsRef.current = next;
    const fitted = computeFitCamera(Object.fromEntries([...visibleIds].filter(id => next[id]).map(id => [id, next[id]])), viewportSize, { maxZoom: 1, minZoom: 0.25, padding: 48 });
    setCamera(fitted);
    persistence.queuePatch({ positions: Object.fromEntries([...visibleIds].filter(id => next[id]).map(id => [id, next[id]])), layoutBackup: snapshot, camera: fitted });
  }
  function updateCamera(next: CameraState) { setCamera(next); persistence.queuePatch({ camera: next }); }
  function resetZoom() { updateCamera({ ...camera, zoom: 1 }); }
  function fitView() { updateCamera(computeFitCamera(Object.fromEntries(visibleCards.filter(card => positions[card.cardId]).map(card => [card.cardId, positions[card.cardId]])), viewportSize, { maxZoom: 1, minZoom: 0.25, padding: 48 })); }
  function toggleCollapse(id: string) { const next = new Set(collapsed); if (next.has(id)) next.delete(id); else next.add(id); setCollapsed(next); persistence.queuePatch({ collapsedCardIds: [...next] }); }
  async function refreshSync() { const result = await data.graph.refetch(); if (result.data) persistence.syncRevision(result.data.metaRevision); }
  async function recover(action: "restore_backup" | "reset_meta") {
    try {
      setRecoveryError(null); await recoverMeta({ workspaceId, agentId: params.agentId, action });
      const result = await data.graph.refetch();
      if (!result.data || result.data.metaHealth !== "ok") throw new Error("恢复后未能读取健康元数据");
      persistence.syncRevision(result.data.metaRevision);
      if (!persistence.hasPending) {
        setPositions(placeNewWrappedCards(result.data.layout.positions, result.data.cards));
        setCollapsed(new Set(result.data.layout.collapsedCardIds));
        if (result.data.camera) setCamera(result.data.camera);
      }
    } catch (error) { setRecoveryError(error instanceof Error ? error.message : "元数据恢复失败"); }
  }
  const olderSession = graph?.sessions.find(s => s.agentId === params.agentId);
  const currentCard = selected ? graph?.cards.find(card => card.cardId === selected.cardId) ?? selected : null;
  const button = (label: string, action: () => void) => <Pressable accessibilityRole="button" onPress={action} style={{ padding: 8 }}><Text style={{ color: c.accent }}>{label}</Text></Pressable>;
  return <View style={{ flex: 1, backgroundColor: c.surface0 }}>
    <View style={{ padding: 12, borderBottomWidth: 1, borderColor: c.border }}><Text style={{ color: c.foreground, fontWeight: "600" }}>{olderSession?.title || "当前会话"} · 脉络图</Text><Text style={{ color: c.foregroundMuted }}>{graph ? `当前会话 · ${graph.cards.length} 张卡片` : ""}</Text></View>
    {data.graph.isPending && <Text style={{ color: c.foregroundMuted, padding: 12 }}>正在加载脉络图…</Text>}
    {data.graph.isError && <View><Text style={{ color: c.statusDanger }}>加载失败：{data.graph.error instanceof Error ? data.graph.error.message : "请检查宿主连接"}</Text>{button("重试", () => { void data.graph.refetch(); })}</View>}
    {graph && <>
      <MetaHealthBanner theme={theme} health={graph.metaHealth} saveError={recoveryError ?? persistence.saveError} hasPending={persistence.hasPending} onRecover={action => { void recover(action); }} onRefresh={() => { void refreshSync(); }} onRetry={persistence.retrySave} />
      {graph.cards.length === 0 && <Text style={{ color: c.foregroundMuted, padding: 12 }}>当前会话暂无可显示轮次。</Text>}
      <CanvasToolbar theme={theme} zoom={camera.zoom} onBack={() => navigation?.openAgent({ agentId: params.agentId })} refreshing={data.graph.isFetching}
        onReset={resetZoom} onFit={fitView}
        onLocate={() => locate(selected?.agentId ?? graph.sessions[0]?.agentId, selected?.cardId)} onArrange={arrange} onRefresh={() => { void refreshSync(); }} />
      {!!locateNotice && <Text style={{ color: c.statusWarning, padding: 6 }}>{locateNotice}</Text>}
      <View style={{ flex: 1, flexDirection: layout.compact ? "column" : "row" }}>
        {(!layout.compact || !selected) && <CanvasView theme={theme} cards={visibleCards} edges={graph.edges} positions={positions} camera={camera} viewportSize={viewportSize} collapsed={collapsed} hiddenCounts={collapse.hiddenCountByCardId} selectedId={selected?.cardId} highlightedCardId={highlightedCardId} onHighlight={setHighlightedCardId} onOpenBranch={agentId => navigation?.openAgent({ agentId })} onCreateBranch={setBranchSourceCard} olderSession={olderSession} olderLoading={olderSession ? data.loadingOlder[olderSession.agentId] : false} olderError={olderSession ? data.olderErrors[olderSession.agentId] : undefined} onLoadOlder={() => { if (olderSession) void data.loadOlder(olderSession); }} onSelect={card => { selection.selectCard(card.cardId); setSelected(card); setHighlightedCardId(card.cardId); setTabState({ detailCollapsed: false }); }} onToggle={toggleCollapse} onCamera={updateCamera} onResize={size => setViewportSize(old => old.width === size.width && old.height === size.height ? old : size)} onDrag={(id, dx, dy) => { const old = positionsRef.current, p = old[id]; if (p) { const next = { ...old, [id]: { x: p.x + dx, y: p.y + dy } }; positionsRef.current = next; setPositions(next); } }} onDragEnd={id => { const p = positionsRef.current[id]; if (p) persistence.queuePatch({ positions: { [id]: p } }); }} onReset={resetZoom} onFit={fitView} onLocate={() => locate(selected?.agentId ?? graph.sessions[0]?.agentId, selected?.cardId)} />}
        {selected && <View style={{ flex: tabState.detailCollapsed ? 0 : 1 }}><Pressable accessibilityRole="button" onPress={() => setTabState({ detailCollapsed: !tabState.detailCollapsed })} style={{ padding: 6 }}><Text style={{ color: c.accent }}>{tabState.detailCollapsed ? "展开详情" : "收起详情"}</Text></Pressable>{!tabState.detailCollapsed && <DetailDrawer workspaceId={workspaceId} targetAgentId={selection.getState().composerTargetAgentId!} latestDisplayOrder={Math.max(...graph.cards.filter(card => card.agentId === params.agentId).map(card => card.displayOrder), currentCard!.displayOrder)} drafts={drafts} onAccepted={() => { void refreshSync(); }} onCreateBranch={() => setBranchSourceCard(currentCard!)} card={currentCard!} theme={theme} navigation={navigation} loading={data.detail.isPending} error={data.detail.error} detail={data.detail.data} retry={() => { void data.detail.refetch(); }} close={() => { selection.selectCard(null); setSelected(null); }} />}</View>}
      </View>
    </>}
    {branchSourceCard && <BranchModal key={branchSourceCard.cardId} workspaceId={workspaceId} card={branchSourceCard} drafts={drafts} theme={theme} navigation={navigation} onClose={() => setBranchSourceCard(null)} onChanged={() => { void refreshSync(); }} />}
  </View>;
}
