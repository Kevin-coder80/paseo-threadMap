import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../../shared/layout";
import type { CameraState, CardPosition, GraphEdge, SessionGroup, TurnCard } from "../../shared/models";
import type { ThreadMapSettings } from "../../shared/settings";
import { bindCanvasShortcuts, mountInfiniteCanvas, webDataProps, webDotGridStyle } from "../web";
import type { WheelZoomMode } from "../web";
import { cardsInViewport, parentCardIds } from "../state/canvasMath";
import type { InlineMode } from "../state/canvasMath";
import type { CanvasController } from "../web";
import { TurnCardNode } from "./TurnCardNode";
import { InlineBranchCard, INLINE_DRAG_ID } from "./InlineBranchCard";
import type { DraftStore } from "../state/draftStore";

type Props = { inlineBranch: { sourceCard: TurnCard; position: CardPosition; mode: InlineMode } | null; workspaceId: string; drafts: DraftStore; navigation: PluginWorkspacePanelProps["navigation"]; onCloseInline(cardId: string): void; onInlineChanged(): void; onInlineDrag(dx: number, dy: number): void; theme: PluginWorkspacePanelProps["theme"]; settings: ThreadMapSettings; cardSize: { width: number; height: number }; wheelZoomMode: WheelZoomMode; rootAgentId: string; sessions: SessionGroup[]; onArchive(agentId: string): Promise<void>; cards: TurnCard[]; edges: GraphEdge[]; positions: Record<string, CardPosition>; camera: CameraState; viewportSize: { width: number; height: number }; collapsed: Set<string>; hiddenCounts: Record<string, number>; updatedParents: Set<string>; hasPendingPermission: boolean; onOpenNative(): void; selectedId?: string; highlightedCardId?: string; onHighlight(id: string): void; onOpenBranch(agentId: string): void; onCreateBranch(card: TurnCard): void; olderSession?: SessionGroup; olderLoading?: boolean; olderError?: string; onLoadOlder(): void; onSelect(card: TurnCard): void; onToggle(id: string): void; onCamera(camera: CameraState): void; onResize(size: { width: number; height: number }): void; onDrag(id: string, dx: number, dy: number): void; onDragEnd(id: string): void; onReset(): void; onFit(): void; onLocate(): void };
export function CanvasView(props: Props) {
  const { theme, camera, viewportSize, cards, positions, edges, cardSize, settings, wheelZoomMode } = props, c = theme.colors;
  const viewport = useRef<View>(null), world = useRef<View>(null), controller = useRef<CanvasController | null>(null);
  const [inlineHeight, setInlineHeight] = useState(cardSize.height || DEFAULT_CARD_HEIGHT);
  const latest = useRef(props); latest.current = props;
  useEffect(() => {
    const canvas = mountInfiniteCanvas(viewport, world, { onCameraChange: x => latest.current.onCamera(x), onViewportResize: x => latest.current.onResize(x), onCardDrag: (id, dx, dy) => id === INLINE_DRAG_ID ? latest.current.onInlineDrag(dx, dy) : latest.current.onDrag(id, dx, dy), onCardDragEnd: id => { if (id !== INLINE_DRAG_ID) latest.current.onDragEnd(id); }, onCardPointerDown: id => { if (id !== INLINE_DRAG_ID) latest.current.onHighlight(id); } }, { camera: latest.current.camera, colors: latest.current.theme.colors, wheelZoomMode: latest.current.wheelZoomMode });
    const unbind = bindCanvasShortcuts(viewport, { resetZoom: () => latest.current.onReset(), fitView: () => latest.current.onFit(), locateSelected: () => latest.current.onLocate() });
    controller.current = canvas; return () => { unbind(); canvas.cleanup(); controller.current = null; };
  }, []);
  useEffect(() => { controller.current?.setCamera(camera); }, [camera]);
  useEffect(() => { controller.current?.setTheme(c); }, [c]);
  useEffect(() => { controller.current?.setWheelZoomMode?.(wheelZoomMode); }, [wheelZoomMode]);
  const mounted = useMemo(() => cardsInViewport(cards, positions, camera, viewportSize, 1, cardSize), [cards, positions, camera, viewportSize, cardSize]);
  const visibleIds = useMemo(() => new Set(cards.map(card => card.cardId)), [cards]);
  const activeAgentIds = useMemo(() => new Set(props.sessions.filter(s => !s.isArchived).map(s => s.agentId)), [props.sessions]);
  const visibleEdges = useMemo(() => edges.filter(edge => (edge.kind === "sequential" || edge.kind === "branch") && visibleIds.has(edge.fromCardId) && visibleIds.has(edge.toCardId)), [edges, visibleIds]);
  const parents = useMemo(() => parentCardIds(edges.filter(e => e.kind !== "branch" || activeAgentIds.has(e.toAgentId)), props.collapsed), [edges, activeAgentIds, props.collapsed]);
  useEffect(() => { controller.current?.renderEdges(visibleEdges, positions, cardSize, props.inlineBranch ? { fromCardId: props.inlineBranch.sourceCard.cardId, toPos: props.inlineBranch.position, toHeight: inlineHeight, fromOffsetY: parents.has(props.inlineBranch.sourceCard.cardId) ? 36 : 0, dashed: true } : undefined); }, [visibleEdges, positions, cardSize, props.inlineBranch, inlineHeight, parents]);
  return <View style={{ flex: 1, minHeight: 180 }}>
    <View ref={viewport} focusable {...webDataProps({ threadmapCanvas: "true" })} style={{ flex: 1, overflow: "hidden", backgroundColor: c.surface0, ...webDotGridStyle(c.border) }}>
      <View ref={world} {...webDataProps({ threadmapCanvas: "true" })} style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, overflow: "visible" }}>
        {props.inlineBranch && <InlineBranchCard key={`${props.inlineBranch.sourceCard.cardId}:${props.inlineBranch.mode}`} mode={props.inlineBranch.mode} workspaceId={props.workspaceId} card={props.inlineBranch.sourceCard} session={props.sessions.find(s => s.agentId === props.inlineBranch!.sourceCard.agentId)} position={props.inlineBranch.position} drafts={props.drafts} settings={settings} theme={theme} navigation={props.navigation} onClose={() => props.onCloseInline(props.inlineBranch!.sourceCard.cardId)} onChanged={props.onInlineChanged} onHeight={setInlineHeight} />}
        {mounted.map(card => <TurnCardNode key={card.cardId} card={card} rootAgentId={props.rootAgentId} onArchive={() => props.onArchive(card.agentId)} position={positions[card.cardId]} cardSize={cardSize} fontSize={settings.fontSize} theme={theme} zoom={camera.zoom} selected={props.selectedId === card.cardId} highlighted={props.highlightedCardId === card.cardId} hasChildren={parents.has(card.cardId)} isCollapsed={props.collapsed.has(card.cardId)} hiddenCount={props.hiddenCounts[card.cardId] ?? 0} hasUpdates={props.updatedParents.has(card.cardId)} hasPendingPermission={!!props.sessions.find(s => s.agentId === card.agentId)?.hasPendingPermission} onOpenNative={() => props.onOpenBranch(card.agentId)} branches={edges.filter((e): e is Extract<GraphEdge, { kind: "branch" }> => e.kind === "branch" && e.fromCardId === card.cardId && activeAgentIds.has(e.toAgentId) && !visibleIds.has(e.toCardId))} onOpenBranch={props.onOpenBranch} onCreateBranch={() => props.onCreateBranch(card)} onSelect={() => props.onSelect(card)} onToggleCollapse={() => props.onToggle(card.cardId)} />)}
      </View>
    </View>
    {props.olderSession?.hasOlderHistory && <View style={{ padding: 6, backgroundColor: c.surface1 }}><Pressable accessibilityRole="button" disabled={!props.olderSession.olderCursor || props.olderLoading} onPress={props.onLoadOlder}><Text style={{ color: c.accent }}>{props.olderLoading ? "正在加载更早历史…" : props.olderSession.olderCursor ? `加载 ${props.olderSession.title || "会话"} 的更早历史` : "源历史游标不可用"}</Text></Pressable>{!!props.olderError && <Text style={{ color: c.statusWarning }}>源历史不可用：{props.olderError}</Text>}</View>}
  </View>;
}
