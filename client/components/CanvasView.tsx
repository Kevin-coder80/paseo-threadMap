import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import { DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../../shared/layout";
import type { CameraState, CardPosition, GraphEdge, SessionGroup, TurnCard } from "../../shared/models";
import { bindCanvasShortcuts, mountInfiniteCanvas, webDataProps } from "../web";
import { cardsInViewport } from "../state/canvasMath";
import type { CanvasController } from "../web";
import { TurnCardNode } from "./TurnCardNode";

type Props = { theme: PluginWorkspacePanelProps["theme"]; cards: TurnCard[]; edges: GraphEdge[]; positions: Record<string, CardPosition>; camera: CameraState; viewportSize: { width: number; height: number }; collapsed: Set<string>; hiddenCounts: Record<string, number>; selectedId?: string; highlightedCardId?: string; onHighlight(id: string): void; onOpenBranch(agentId: string): void; onCreateBranch(card: TurnCard): void; olderSession?: SessionGroup; olderLoading?: boolean; olderError?: string; onLoadOlder(): void; onSelect(card: TurnCard): void; onToggle(id: string): void; onCamera(camera: CameraState): void; onResize(size: { width: number; height: number }): void; onDrag(id: string, dx: number, dy: number): void; onDragEnd(id: string): void; onReset(): void; onFit(): void; onLocate(): void };
export function CanvasView(props: Props) {
  const { theme, camera, viewportSize, cards, positions, edges } = props, c = theme.colors;
  const viewport = useRef<View>(null), world = useRef<View>(null), controller = useRef<CanvasController | null>(null);
  const latest = useRef(props); latest.current = props;
  useEffect(() => {
    const canvas = mountInfiniteCanvas(viewport, world, { onCameraChange: x => latest.current.onCamera(x), onViewportResize: x => latest.current.onResize(x), onCardDrag: (id, dx, dy) => latest.current.onDrag(id, dx, dy), onCardDragEnd: id => latest.current.onDragEnd(id), onCardPointerDown: id => latest.current.onHighlight(id) }, { camera: latest.current.camera, colors: latest.current.theme.colors });
    const unbind = bindCanvasShortcuts(viewport, { resetZoom: () => latest.current.onReset(), fitView: () => latest.current.onFit(), locateSelected: () => latest.current.onLocate() });
    controller.current = canvas; return () => { unbind(); canvas.cleanup(); controller.current = null; };
  }, []);
  useEffect(() => { controller.current?.setCamera(camera); }, [camera]);
  useEffect(() => { controller.current?.setTheme(c); }, [c]);
  const mounted = useMemo(() => cardsInViewport(cards, positions, camera, viewportSize), [cards, positions, camera, viewportSize]);
  const visibleIds = useMemo(() => new Set(cards.map(card => card.cardId)), [cards]);
  const visibleEdges = useMemo(() => edges.filter(edge => edge.kind === "sequential" && visibleIds.has(edge.fromCardId) && visibleIds.has(edge.toCardId)), [edges, visibleIds]);
  useEffect(() => { controller.current?.renderEdges(visibleEdges, positions, { width: DEFAULT_CARD_WIDTH, height: DEFAULT_CARD_HEIGHT }); }, [visibleEdges, positions]);
  return <View style={{ flex: 1, minHeight: 180 }}>
    <View ref={viewport} focusable {...webDataProps({ threadmapCanvas: "true" })} style={{ flex: 1, overflow: "hidden", backgroundColor: c.surface0 }}>
      <View ref={world} {...webDataProps({ threadmapCanvas: "true" })} style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, overflow: "visible" }}>
        {mounted.map(card => <TurnCardNode key={card.cardId} card={card} position={positions[card.cardId]} theme={theme} zoom={camera.zoom} selected={props.selectedId === card.cardId} highlighted={props.highlightedCardId === card.cardId} isCollapsed={props.collapsed.has(card.cardId)} hiddenCount={props.hiddenCounts[card.cardId] ?? 0} branches={edges.filter((e): e is Extract<GraphEdge, { kind: "branch" }> => e.kind === "branch" && e.fromCardId === card.cardId)} onOpenBranch={props.onOpenBranch} onCreateBranch={() => props.onCreateBranch(card)} onSelect={() => props.onSelect(card)} onToggleCollapse={() => props.onToggle(card.cardId)} />)}
      </View>
    </View>
    {props.olderSession?.hasOlderHistory && <View style={{ padding: 6, backgroundColor: c.surface1 }}><Pressable accessibilityRole="button" disabled={!props.olderSession.olderCursor || props.olderLoading} onPress={props.onLoadOlder}><Text style={{ color: c.accent }}>{props.olderLoading ? "正在加载更早历史…" : props.olderSession.olderCursor ? `加载 ${props.olderSession.title || "会话"} 的更早历史` : "源历史游标不可用"}</Text></Pressable>{!!props.olderError && <Text style={{ color: c.statusWarning }}>源历史不可用：{props.olderError}</Text>}</View>}
  </View>;
}
