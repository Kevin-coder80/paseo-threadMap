import type { CameraState, CardPosition, GraphEdge, TurnCard } from "./models.js";

export const DEFAULT_CARD_WIDTH = 320;
export const DEFAULT_CARD_HEIGHT = 240;

export interface LayoutOptions {
  existingPositions?: Readonly<Record<string, CardPosition>>;
  visibleCardIds?: ReadonlySet<string>;
  cardWidth?: number;
  cardHeight?: number;
  gapX?: number;
  gapY?: number;
}

const orderedCards = (cards: readonly TurnCard[]) => [...cards].sort((a, b) => a.displayOrder - b.displayOrder || a.seqStart - b.seqStart || a.cardId.localeCompare(b.cardId));

type CardEdge = Extract<GraphEdge, { kind: "sequential" | "branch" }>;
const isTreeEdge = (edge: GraphEdge): edge is CardEdge => edge.kind === "sequential" || edge.kind === "branch";

export function computeCollapsedState(cards: readonly TurnCard[], edges: readonly GraphEdge[], collapsedCardIds: Iterable<string>): {
  hiddenCardIds: Set<string>; hiddenCountByCardId: Record<string, number>;
} {
  const ids = new Set(cards.map(card => card.cardId));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) if (isTreeEdge(edge) && ids.has(edge.fromCardId) && ids.has(edge.toCardId)) {
    const list = outgoing.get(edge.fromCardId) ?? [];
    list.push(edge.toCardId);
    outgoing.set(edge.fromCardId, list);
  }
  const hiddenCardIds = new Set<string>();
  const hiddenCountByCardId: Record<string, number> = {};
  for (const id of collapsedCardIds) {
    if (!ids.has(id)) continue;
    const visited = new Set([id]);
    const pending = [...(outgoing.get(id) ?? [])];
    while (pending.length) {
      const next = pending.pop()!;
      if (visited.has(next)) continue;
      visited.add(next);
      hiddenCardIds.add(next);
      pending.push(...(outgoing.get(next) ?? []));
    }
    hiddenCountByCardId[id] = visited.size - 1;
  }
  return { hiddenCardIds, hiddenCountByCardId };
}

export interface HorizontalTreeOptions extends LayoutOptions { rootAgentId: string }

/** Lay out whole sessions as rows, reserving a separate row for each subtree. */
export function computeHorizontalTreeLayout(cards: readonly TurnCard[], edges: readonly GraphEdge[], options: HorizontalTreeOptions): Record<string, CardPosition> {
  const width = options.cardWidth ?? DEFAULT_CARD_WIDTH, height = options.cardHeight ?? DEFAULT_CARD_HEIGHT;
  const gapX = options.gapX ?? 80, gapY = options.gapY ?? 64;
  const result = { ...options.existingPositions };
  const visible = orderedCards(cards.filter(c => !options.visibleCardIds || options.visibleCardIds.has(c.cardId)));
  const groups = new Map<string, TurnCard[]>();
  for (const card of visible) { const group = groups.get(card.agentId) ?? []; group.push(card); groups.set(card.agentId, group); }
  const visited = new Set<string>(); let row = 0;
  const visit = (agentId: string, x: number) => {
    if (visited.has(agentId)) return;
    visited.add(agentId);
    const group = groups.get(agentId) ?? [];
    if (!group.length) return;
    const y = row++ * (height + gapY);
    for (const [i, card] of group.entries()) result[card.cardId] = { x: x + i * (width + gapX), y };
    for (const card of group) for (const edge of edges) if (edge.kind === 'branch' && edge.fromAgentId === agentId && edge.fromCardId === card.cardId) visit(edge.toAgentId, result[card.cardId]!.x + width + gapX);
  };
  visit(options.rootAgentId, 0);
  for (const card of visible) visit(card.agentId, 0);
  return result;
}

export function placeNewTreeCards(existing: Readonly<Record<string, CardPosition>>, cards: readonly TurnCard[], edges: readonly GraphEdge[], rootAgentId: string, cardSize?: { width: number; height: number }): Record<string, CardPosition> {
  const width = cardSize?.width ?? DEFAULT_CARD_WIDTH, height = cardSize?.height ?? DEFAULT_CARD_HEIGHT;
  const proposed = computeHorizontalTreeLayout(cards, edges, { rootAgentId, cardWidth: width, cardHeight: height });
  const result = { ...existing };
  const activeIds = new Set(cards.map(c => c.cardId));
  const overlaps = (p: CardPosition) => Object.entries(result).some(([id, q]) => activeIds.has(id) && p.x < q.x + width && p.x + width > q.x && p.y < q.y + height && p.y + height > q.y);
  const ordered = [...cards].sort((a, b) => proposed[a.cardId]!.y - proposed[b.cardId]!.y || proposed[a.cardId]!.x - proposed[b.cardId]!.x);
  for (const card of ordered) if (!result[card.cardId]) {
    const previous = orderedCards(cards.filter(c => c.agentId === card.agentId && c.displayOrder < card.displayOrder && result[c.cardId])).at(-1);
    const branch = edges.find(e => e.kind === 'branch' && e.toAgentId === card.agentId && result[e.fromCardId]);
    const parent = branch && branch.kind === 'branch' ? result[branch.fromCardId] : undefined;
    const p = previous ? { x: result[previous.cardId]!.x + width + 80, y: result[previous.cardId]!.y } : parent ? { x: parent.x + width + 80, y: parent.y + height + 64 } : { ...proposed[card.cardId]! };
    while (overlaps(p)) p.y += height + 64;
    result[card.cardId] = p;
  }
  return result;
}

export function computeFocusLatestCamera(cards: readonly TurnCard[], positions: Readonly<Record<string, CardPosition>>, viewport: { width: number; height: number }, options: { rootAgentId: string; zoom?: number; padding?: number; cardWidth?: number; cardHeight?: number }): CameraState {
  const zoom = options.zoom ?? 1, padding = Math.max(0, options.padding ?? 48);
  const width = options.cardWidth ?? DEFAULT_CARD_WIDTH, height = options.cardHeight ?? DEFAULT_CARD_HEIGHT;
  const main = orderedCards(cards.filter(c => c.agentId === options.rootAgentId && positions[c.cardId]));
  if (!main.length) return { x: 0, y: 0, zoom };
  const last = positions[main[main.length - 1]!.cardId]!;
  const left = Math.min(...main.map(c => positions[c.cardId]!.x));
  const right = Math.max(...main.map(c => positions[c.cardId]!.x + width));
  return { x: (right - left) * zoom <= viewport.width - padding * 2 ? padding - left * zoom : viewport.width - padding - right * zoom, y: viewport.height / 2 - (last.y + height / 2) * zoom, zoom };
}

export interface FitCameraOptions { cardWidth?: number; cardHeight?: number; padding?: number; minZoom?: number; maxZoom?: number }
/** Camera uses screen = world * zoom + translation. */
export function computeFitCamera(positions: Readonly<Record<string, CardPosition>>, viewport: { width: number; height: number }, options: FitCameraOptions = {}): CameraState {
  const points = Object.values(positions);
  if (!points.length) return { x: 0, y: 0, zoom: 1 };
  const width = options.cardWidth ?? DEFAULT_CARD_WIDTH;
  const height = options.cardHeight ?? DEFAULT_CARD_HEIGHT;
  const padding = Math.max(0, options.padding ?? 40);
  const minX = Math.min(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y));
  const maxX = Math.max(...points.map(p => p.x + width));
  const maxY = Math.max(...points.map(p => p.y + height));
  const zoom = Math.max(options.minZoom ?? 0.2, Math.min(options.maxZoom ?? 1.5, Math.max(0, viewport.width - padding * 2) / (maxX - minX), Math.max(0, viewport.height - padding * 2) / (maxY - minY)));
  return { x: viewport.width / 2 - (minX + maxX) / 2 * zoom, y: viewport.height / 2 - (minY + maxY) / 2 * zoom, zoom };
}
