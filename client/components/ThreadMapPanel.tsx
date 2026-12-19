import { usePaseo, useRpc, useSettings } from "@getpaseo/plugin/client";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { computeCollapsedState, computeFitCamera, computeHorizontalTreeLayout, computeFocusLatestCamera, placeNewTreeCards } from "../../shared/layout";
import type { CameraState, CardPosition, TurnCard } from "../../shared/models";
import { recoverMetaRpc } from "../../shared/contracts";
import type { WorkspaceEvent } from "../../shared/contracts";
import { cardDimensionsForSize, DEFAULT_THREADMAP_SETTINGS, threadMapSettings } from "../../shared/settings";
import { openThreadMapSettings } from "../state/settingsOpener";
import { getActiveThreadMapAgent, setActiveThreadMapAgent, subscribeActiveThreadMapAgent } from "../state/activeAgentStore";
import { useWorkspaceSubscription } from "../hooks/useWorkspaceSubscription";
import { applyWorkspaceEvent } from "../state/liveSync";
import { cameraForInlineCard, inlineModeForCard, inlinePosition, locateCamera } from "../state/canvasMath";
import type { InlineMode } from "../state/canvasMath";
import { useCanvasPersistence } from "../hooks/useCanvasPersistence";
import { useGraphData } from "../hooks/useGraphData";
import { formatQuote } from "../state/branchFlow";
import { CanvasToolbar, type ToolbarSessionItem } from "./CanvasToolbar";
import { CanvasView } from "./CanvasView";
import { DetailDrawer } from "./DetailDrawer";
import { MetaHealthBanner } from "./MetaHealthBanner";
import { workspaceDraftStore } from "../state/draftStore";
import { useThreadMapT } from "../i18n";

type WorkspaceAgent = ToolbarSessionItem & { updatedAt: string };

export function ThreadMapPanel(props: PluginWorkspacePanelProps) {
  const { t } = useThreadMapT();
  if (props.layout.platform !== "web") return <View style={{ flex: 1, padding: 20, backgroundColor: props.theme.colors.surface0 }}><Text style={{ color: props.theme.colors.foreground }}>{t("desktopOnlyNotice")}</Text></View>;
  return <WorkspaceHost key={JSON.stringify([props.host.id, props.workspaceId])} {...props} />;
}

function WorkspaceHost(props: PluginWorkspacePanelProps) {
  const { t } = useThreadMapT();
  const paseo = usePaseo(), c = props.theme.colors;
  const [selectedAgentId, setSelectedAgentId] = useState<string | undefined>(() => getActiveThreadMapAgent(props.workspaceId));
  const [workspaceAgents, setWorkspaceAgents] = useState<WorkspaceAgent[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(true);

  useEffect(() => {
    setSelectedAgentId(getActiveThreadMapAgent(props.workspaceId));
    return subscribeActiveThreadMapAgent(() => setSelectedAgentId(getActiveThreadMapAgent(props.workspaceId)));
  }, [props.workspaceId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const list: WorkspaceAgent[] = [];
        let cursor: string | undefined;
        do {
          const page = await paseo.agents.list({ filter: { includeArchived: false, includeBackground: false }, page: { limit: 100, ...(cursor ? { cursor } : {}) } });
          for (const { agent } of page.entries) {
            if (agent.workspaceId === props.workspaceId && !agent.archivedAt) {
              list.push({ id: agent.id, title: agent.title || "未命名会话", status: agent.status, updatedAt: agent.updatedAt ?? "" });
            }
          }
          cursor = page.pageInfo.nextCursor ?? undefined;
        } while (cursor && active);
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        if (active) { setWorkspaceAgents(list); setLoadingAgents(false); }
      } catch {
        if (active) setLoadingAgents(false);
      }
    };
    void load();
    const unsub = paseo.agents.subscribe(update => {
      if (!active) return;
      if (update.kind === "remove") {
        setWorkspaceAgents(old => old.filter(a => a.id !== update.agentId));
        return;
      }
      const a = update.agent;
      if (a.workspaceId !== props.workspaceId || a.archivedAt) {
        setWorkspaceAgents(old => old.filter(x => x.id !== a.id));
        return;
      }
      setWorkspaceAgents(old => {
        const nextItem: WorkspaceAgent = { id: a.id, title: a.title || "未命名会话", status: a.status, updatedAt: a.updatedAt ?? "" };
        return [nextItem, ...old.filter(x => x.id !== a.id)].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
      });
    });
    return () => { active = false; unsub(); };
  }, [paseo, props.workspaceId]);

  useEffect(() => {
    if (!selectedAgentId && workspaceAgents[0]?.id) {
      setActiveThreadMapAgent(props.workspaceId, workspaceAgents[0].id);
    }
  }, [selectedAgentId, workspaceAgents, props.workspaceId]);

  const activeAgentId = selectedAgentId ?? workspaceAgents[0]?.id;
  if (!activeAgentId) {
    return <View style={{ flex: 1, padding: 20, backgroundColor: c.surface0 }}>
      <Text style={{ color: c.foregroundMuted }}>{loadingAgents ? t("loadingSessions") : t("noActiveSessions")}</Text>
    </View>;
  }
  return <WorkspaceView
    key={JSON.stringify([props.host.id, props.workspaceId, activeAgentId])}
    {...props}
    agentId={activeAgentId}
    workspaceAgents={workspaceAgents}
    onSelectAgent={id => setActiveThreadMapAgent(props.workspaceId, id)}
  />;
}

type ViewProps = PluginWorkspacePanelProps & { agentId: string; workspaceAgents: readonly ToolbarSessionItem[]; onSelectAgent(agentId: string): void };

function WorkspaceView({ host, workspaceId, agentId, workspaceAgents, onSelectAgent, theme, layout, navigation, tab }: ViewProps) {
  const { t } = useThreadMapT();
  const [selected, setSelected] = useState<TurnCard | null>(null);
  const [inlineBranch, setInlineBranch] = useState<{ sourceCard: TurnCard; position: CardPosition; mode: InlineMode } | null>(null);
  const drafts = useMemo(() => workspaceDraftStore(host.id, workspaceId), [host.id, workspaceId]);
  const data = useGraphData(host.id, workspaceId, agentId, selected), graph = data.graph.data, c = theme.colors;
  const settingsState = useSettings(threadMapSettings);
  const prefs = settingsState.status === "ready" ? settingsState.values : DEFAULT_THREADMAP_SETTINGS;
  const cardSize = useMemo(() => cardDimensionsForSize(prefs.cardSize), [prefs.cardSize]);
  const lastCardSizePreset = useRef(prefs.cardSize);
  const persistence = useCanvasPersistence(workspaceId, agentId, graph?.metaRevision, graph?.metaHealth);
  const recoverMeta = useRpc(recoverMetaRpc);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, CardPosition>>({});
  const positionsRef = useRef(positions); positionsRef.current = positions;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [updatedParents, setUpdatedParents] = useState<Set<string>>(new Set());
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [events, setEvents] = useState<WorkspaceEvent[]>([]);
  const previousEpoch = useRef<TurnCard[]>([]);
  const subscription = useWorkspaceSubscription(workspaceId, agentId, event => setEvents(old => [...old, event]));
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
      positionsRef.current = placeNewTreeCards(graph.layout.positions, graph.cards, graph.edges, agentId, cardSize);
      setPositions(positionsRef.current);
      if (!graph.cards.length) cameraInitialized.current = true;
      setCollapsed(new Set(graph.layout.collapsedCardIds));
      if (graph.camera) { setCamera(graph.camera); cameraInitialized.current = true; }
    } else setPositions(old => placeNewTreeCards(old, graph.cards, graph.edges, agentId, cardSize));
  }, [graph]);
  useEffect(() => {
    if (lastCardSizePreset.current === prefs.cardSize) return;
    lastCardSizePreset.current = prefs.cardSize;
    if (!graph || !initialized.current) return;
    const next = computeHorizontalTreeLayout(graph.cards, graph.edges, { rootAgentId: agentId, existingPositions: positionsRef.current, visibleCardIds: visibleIds, cardWidth: cardSize.width, cardHeight: cardSize.height });
    positionsRef.current = next; setPositions(next);
  }, [prefs.cardSize, cardSize]);
  useEffect(() => {
    if (!graph || !events.length || !initialized.current) return;
    let state = { graph, agentId, positions: positionsRef.current, collapsed, updatedParents, selectedCardId: selected?.cardId ?? null, camera, notice: liveNotice, warning: syncWarning, priorEpochCards: previousEpoch.current };
    for (const event of events) state = applyWorkspaceEvent(state, event);
    previousEpoch.current = state.priorEpochCards;
    positionsRef.current = state.positions; setPositions(state.positions);
    setUpdatedParents(state.updatedParents); setLiveNotice(state.notice); setSyncWarning(state.warning);
    if (state.graph !== graph) data.setGraph(state.graph);
    if (selected && selected.epoch === "pending" && !state.graph.cards.some(c => c.cardId === selected.cardId)) {
      const replacement = state.graph.cards.find(c => c.agentId === selected.agentId && c.displayOrder === 0);
      if (replacement) { setSelected(replacement); setHighlightedCardId(replacement.cardId); }
    }
    if (selected && events.some(e => e.type === "turn_upsert" && e.card.cardId === selected.cardId)) data.refreshDetail();
    setEvents(old => old.slice(events.length));
  }, [graph, events]);
  const collapse = useMemo(() => graph ? computeCollapsedState(graph.cards, graph.edges, collapsed) : { hiddenCardIds: new Set<string>(), hiddenCountByCardId: {} as Record<string, number> }, [graph, collapsed]);
  const visibleCards = useMemo(() => graph?.cards.filter(card => !collapse.hiddenCardIds.has(card.cardId)) ?? [], [graph, agentId, collapse]);
  const visibleIds = useMemo(() => new Set(visibleCards.map(card => card.cardId)), [visibleCards]);
  useEffect(() => {
    if (!graph || cameraInitialized.current || !viewportSize.width || !viewportSize.height || !visibleCards.length) return;
    const cardPositions = Object.fromEntries(visibleCards.filter(card => positions[card.cardId]).map(card => [card.cardId, positions[card.cardId]]));
    if (Object.keys(cardPositions).length !== visibleCards.length) return;
    cameraInitialized.current = true;
    setCamera(computeFocusLatestCamera(visibleCards, cardPositions, viewportSize, { rootAgentId: agentId, cardWidth: cardSize.width, cardHeight: cardSize.height }));
  }, [graph, positions, viewportSize, visibleCards]);
  const latestCard = useMemo(() => {
    const own = graph?.cards.filter(card => card.agentId === agentId) ?? [];
    return own.reduce<TurnCard | undefined>((best, card) => (!best || card.displayOrder > best.displayOrder ? card : best), undefined);
  }, [graph, agentId]);
  function openInlineFollowUp(prefillText?: string) {
    if (!latestCard || !graph) return;
    if (latestCard.turnStatus !== "completed") { setLocateNotice(t("latestReplyingNotice")); return; }
    if (collapse.hiddenCardIds.has(latestCard.cardId)) {
      setCollapsed(new Set());
      persistence.queuePatch({ collapsedCardIds: [] });
    }
    if (prefillText) {
      const current = drafts.getFollowUpDraft(latestCard.agentId);
      drafts.setFollowUpDraft(latestCard.agentId, prefillText.startsWith(">") ? prefillText + current : prefillText);
    }
    openInlineBranch(latestCard, false);
  }
  function openInlineBranch(card: TurnCard, explicitBranch = false, quote?: string) {
    if (card.turnStatus !== "completed" || !graph) return;
    if (inlineBranch && drafts.isSending(inlineBranch.mode === "branch" ? `branch:${inlineBranch.sourceCard.cardId}` : inlineBranch.sourceCard.agentId)) { setLocateNotice(t("requestInProgressNotice")); return; }
    const mode = inlineModeForCard(card.cardId, graph.edges, explicitBranch), existing = drafts.getBranchOptions(card.cardId);
    if (quote && existing.operationId) { setLocateNotice(t("pendingOpDraftNotice")); return; }
    const source = positionsRef.current[card.cardId];
    if (!source) { setLocateNotice(t("sourcePosMissingNotice")); return; }
    if (quote) drafts.setBranchOptions(card.cardId, { ...existing, prompt: formatQuote(quote) + existing.prompt, confirmed: false });
    const position = inlinePosition(source, mode, positionsRef.current, new Set(visibleCards.map(c => c.cardId)), cardSize);
    setLocateNotice(""); setInlineBranch({ sourceCard: card, position, mode });
    const nextCamera = cameraForInlineCard(camera, viewportSize, source, position, 280, 24, cardSize);
    if (nextCamera) updateCamera(nextCamera);
    if (layout.compact) setSelected(null);
  }
  function locate() {
    const targetId = selected?.cardId ?? highlightedCardId;
    const next = locateCamera(targetId ? graph?.cards ?? [] : visibleCards, positionsRef.current, viewportSize, agentId, targetId, cardSize);
    if (!next) { setLocateNotice(t("noLocatableCardNotice")); return; }
    setLocateNotice("");
    if (targetId) setHighlightedCardId(targetId);
    updateCamera(next);
  }
  function arrange() {
    if (!graph) return;
    const snapshot = { ...positions }, next = computeHorizontalTreeLayout(graph.cards, graph.edges, { rootAgentId: agentId, existingPositions: positions, visibleCardIds: visibleIds, cardWidth: cardSize.width, cardHeight: cardSize.height });
    setPositions(next); positionsRef.current = next;
    const fitted = computeFocusLatestCamera(visibleCards, next, viewportSize, { rootAgentId: agentId, cardWidth: cardSize.width, cardHeight: cardSize.height });
    setCamera(fitted);
    persistence.queuePatch({ positions: Object.fromEntries([...visibleIds].filter(id => next[id]).map(id => [id, next[id]])), layoutBackup: snapshot, camera: fitted });
  }
  function updateCamera(next: CameraState) { setCamera(next); persistence.queuePatch({ camera: next }); }
  function resetZoom() { updateCamera({ ...camera, zoom: 1 }); }
  function stepZoom(delta: number) { const zoom = Math.max(0.2, Math.min(2, Math.round((camera.zoom + delta) * 100) / 100)); const ratio = zoom / camera.zoom; updateCamera({ x: viewportSize.width / 2 - (viewportSize.width / 2 - camera.x) * ratio, y: viewportSize.height / 2 - (viewportSize.height / 2 - camera.y) * ratio, zoom }); }
  function fitView() { updateCamera(computeFitCamera(Object.fromEntries(visibleCards.filter(card => positions[card.cardId]).map(card => [card.cardId, positions[card.cardId]])), viewportSize, { maxZoom: 1, minZoom: 0.25, padding: 48, cardWidth: cardSize.width, cardHeight: cardSize.height })); }
  function toggleCollapse(id: string) { const next = new Set(collapsed); if (next.has(id)) { next.delete(id); setUpdatedParents(old => { const value = new Set(old); value.delete(id); return value; }); } else next.add(id); setCollapsed(next); persistence.queuePatch({ collapsedCardIds: [...next] }); }
  async function refreshSync() { const result = await data.graph.refetch(); if (result.data) persistence.syncRevision(result.data.metaRevision); }
  async function recover(action: "restore_backup" | "reset_meta") {
    try {
      setRecoveryError(null); await recoverMeta({ workspaceId, agentId, action });
      const result = await data.graph.refetch();
      if (!result.data || result.data.metaHealth !== "ok") throw new Error("恢复后未能读取健康元数据");
      persistence.syncRevision(result.data.metaRevision);
      if (!persistence.hasPending) {
        setPositions(placeNewTreeCards(result.data.layout.positions, result.data.cards, result.data.edges, agentId, cardSize));
        setCollapsed(new Set(result.data.layout.collapsedCardIds));
        if (result.data.camera) setCamera(result.data.camera);
      }
    } catch (error) { setRecoveryError(error instanceof Error ? error.message : "元数据恢复失败"); }
  }
  const olderSession = graph?.sessions.find(s => s.agentId === agentId);
  const activeTitle = olderSession?.title || workspaceAgents.find(a => a.id === agentId)?.title || t("currentSession");
  const currentCard = selected ? graph?.cards.find(card => card.cardId === selected.cardId) ?? selected : null;
  const canFollowUp = !!latestCard && latestCard.turnStatus === "completed" && !olderSession?.isArchived;
  const followUpDisabledReason = olderSession?.isArchived ? t("archivedFollowUpDisabled") : latestCard && latestCard.turnStatus !== "completed" ? t("replyingFollowUpDisabled") : t("emptyFollowUpDisabled");
  const button = (label: string, action: () => void) => <Pressable accessibilityRole="button" onPress={action} style={{ padding: 8 }}><Text style={{ color: c.accent }}>{label}</Text></Pressable>;
  return <View style={{ flex: 1, backgroundColor: c.surface0 }}>
    {data.graph.isPending && <Text style={{ color: c.foregroundMuted, padding: 12 }}>{t("loadingGraph")}</Text>}
    {data.graph.isError && <View><Text style={{ color: c.statusDanger }}>{t("loadGraphFailed", { error: data.graph.error instanceof Error ? data.graph.error.message : t("checkHostConnection") })}</Text>{button(t("retry"), () => { void data.graph.refetch(); })}</View>}
    {graph && <>
      <MetaHealthBanner theme={theme} health={graph.metaHealth} saveError={recoveryError ?? persistence.saveError} hasPending={persistence.hasPending} onRecover={action => { void recover(action); }} onRefresh={() => { void refreshSync(); }} onRetry={persistence.retrySave} />
      {graph.cards.length === 0 && <Text style={{ color: c.foregroundMuted, padding: 12 }}>{t("noTurnsYet")}</Text>}
      <CanvasToolbar theme={theme} zoom={camera.zoom} onBack={() => navigation?.openAgent({ agentId })} refreshing={data.graph.isFetching}
        onReset={resetZoom} onZoom={stepZoom}
        onLocate={locate} onArrange={arrange} onRefresh={() => { void refreshSync(); }}
        onSettings={openThreadMapSettings}
        activeSessionTitle={activeTitle}
        cardCount={graph.cards.length}
        sessions={workspaceAgents}
        activeAgentId={agentId}
        onSelectSession={onSelectAgent}
        statusBadge={olderSession?.hasPendingPermission ? { label: t("waitingApproval"), warn: true, onPress: () => navigation?.openAgent({ agentId }) } : olderSession?.isArchived ? { label: t("archived") } : undefined} />
      {!!locateNotice && <Text style={{ color: c.statusWarning, padding: 6 }}>{locateNotice}</Text>}
      {!!liveNotice && <Text style={{ color: c.statusWarning, padding: 6 }}>{liveNotice}</Text>}
      {(syncWarning || subscription.status === "error" || subscription.status === "closed") && <Text style={{ color: c.statusWarning, padding: 6 }}>{syncWarning || t("syncDisconnected")}</Text>}
      <View style={{ flex: 1, flexDirection: layout.compact ? "column" : "row" }}>
        {(!layout.compact || !selected) && <CanvasView inlineBranch={inlineBranch} workspaceId={workspaceId} drafts={drafts} navigation={navigation} onCloseInline={id => setInlineBranch(old => old?.sourceCard.cardId === id ? null : old)} onInlineChanged={() => { void refreshSync(); }} onInlineDrag={(dx, dy) => setInlineBranch(old => old ? { ...old, position: { x: old.position.x + dx, y: old.position.y + dy } } : old)} theme={theme} settings={prefs} cardSize={cardSize} wheelZoomMode={prefs.wheelZoomMode} sessions={graph.sessions} cards={visibleCards} edges={graph.edges} positions={positions} camera={camera} viewportSize={viewportSize} collapsed={collapsed} hiddenCounts={collapse.hiddenCountByCardId} updatedParents={updatedParents} selectedId={selected?.cardId} highlightedCardId={highlightedCardId} onHighlight={setHighlightedCardId} onOpenBranch={targetId => navigation?.openAgent({ agentId: targetId })} onCreateBranch={card => openInlineBranch(card)} olderSession={olderSession} olderLoading={olderSession ? data.loadingOlder[olderSession.agentId] : false} olderError={olderSession ? data.olderErrors[olderSession.agentId] : undefined} onLoadOlder={() => { if (olderSession) void data.loadOlder(olderSession); }} onSelect={card => { setSelected(card); setHighlightedCardId(card.cardId); }} onToggle={toggleCollapse} onCamera={updateCamera} onResize={size => setViewportSize(old => old.width === size.width && old.height === size.height ? old : size)} onDrag={(id, dx, dy) => { const old = positionsRef.current, p = old[id]; if (p) { const next = { ...old, [id]: { x: p.x + dx, y: p.y + dy } }; positionsRef.current = next; setPositions(next); } }} onDragEnd={id => { const p = positionsRef.current[id]; if (p) persistence.queuePatch({ positions: { [id]: p } }); }} onReset={resetZoom} onFit={fitView} onLocate={locate} />}
        {selected && <View style={{ flex: 1, minWidth: 320, maxWidth: layout.compact ? undefined : 560 }}><DetailDrawer key={currentCard!.cardId} hasPendingPermission={!!olderSession?.hasPendingPermission} canFollowUp={canFollowUp} followUpDisabledReason={followUpDisabledReason} genUiRenderMode={prefs.genUiRenderMode} onFollowUp={openInlineFollowUp} onCreateBranch={() => openInlineBranch(currentCard!, true)} onQuoteBranch={text => openInlineBranch(currentCard!, true, text)} card={currentCard!} theme={theme} navigation={navigation} loading={data.detail.isPending} error={data.detail.error} detail={data.detail.data} retry={() => { void data.detail.refetch(); }} close={() => setSelected(null)} /></View>}
      </View>
    </>}
  </View>;
}
