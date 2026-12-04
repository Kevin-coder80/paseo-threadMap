import type { CameraState, CardPosition, GraphEdge, SessionGroup, TurnCard } from "./models.js";

export const DEFAULT_CARD_WIDTH = 320;
export const DEFAULT_CARD_HEIGHT = 240;

export interface LayoutOptions {
  existingPositions?: Readonly<Record<string, CardPosition>>;
  visibleCardIds?: ReadonlySet<string>;
  cardWidth?: number;
  cardHeight?: number;
  gapX?: number;
  gapY?: number;
  sessionGapY?: number;
}

const dimensions = (o: LayoutOptions) => ({
  width: o.cardWidth ?? DEFAULT_CARD_WIDTH,
  height: o.cardHeight ?? DEFAULT_CARD_HEIGHT,
  gapX: o.gapX ?? 80,
  gapY: o.gapY ?? 48,
  sessionGapY: o.sessionGapY ?? 100,
});

export function collectBranchTreeAgentIds(rootAgentId: string, edges: Iterable<GraphEdge>): Set<string> {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) if (edge.kind === "branch") {
    const children = outgoing.get(edge.fromAgentId) ?? [];
    children.push(edge.toAgentId); outgoing.set(edge.fromAgentId, children);
  }
  const visited = new Set([rootAgentId]), queue = [rootAgentId];
  for (let i = 0; i < queue.length; i++) for (const child of outgoing.get(queue[i]!) ?? []) if (!visited.has(child)) { visited.add(child); queue.push(child); }
  return visited;
}

export interface WrappedLayoutOptions extends LayoutOptions { columns?: number }
const orderedCards = (cards: readonly TurnCard[]) => [...cards].sort((a, b) => a.displayOrder - b.displayOrder || a.seqStart - b.seqStart || a.cardId.localeCompare(b.cardId));

/** Compact sequential rows; omitted cards retain their existing positions. */
export function computeWrappedRowLayout(cards: readonly TurnCard[], options: WrappedLayoutOptions = {}): Record<string, CardPosition> {
  const columns = Math.max(1, Math.floor(options.columns ?? 5));
  const width = options.cardWidth ?? DEFAULT_CARD_WIDTH, height = options.cardHeight ?? DEFAULT_CARD_HEIGHT;
  const gapX = options.gapX ?? 72, gapY = options.gapY ?? 64;
  const result: Record<string, CardPosition> = { ...options.existingPositions };
  orderedCards(cards).filter(card => !options.visibleCardIds || options.visibleCardIds.has(card.cardId)).forEach((card, i) => {
    result[card.cardId] = { x: (i % columns) * (width + gapX), y: Math.floor(i / columns) * (height + gapY) };
  });
  return result;
}

/** Add missing nodes on the same grid without moving saved or manually dragged nodes. */
export function placeNewWrappedCards(existing: Readonly<Record<string, CardPosition>>, cards: readonly TurnCard[]): Record<string, CardPosition> {
  const result = { ...existing }, ordered = orderedCards(cards);
  const grid = computeWrappedRowLayout(ordered);
  const width = DEFAULT_CARD_WIDTH, height = DEFAULT_CARD_HEIGHT;
  const overlaps = (p: CardPosition) => Object.values(result).some(q => p.x < q.x + width && p.x + width > q.x && p.y < q.y + height && p.y + height > q.y);
  for (const [index, card] of ordered.entries()) if (!result[card.cardId]) {
    let slot = index, p = grid[card.cardId];
    while (overlaps(p)) { slot++; p = { x: (slot % 5) * (width + 72), y: Math.floor(slot / 5) * (height + 64) }; }
    result[card.cardId] = p;
  }
  return result;
}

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

export function computeFocusedAgentIds(sessions: readonly SessionGroup[], edges: readonly GraphEdge[], focusAgentId?: string | null): Set<string> {
  const ids = new Set(sessions.map(session => session.agentId));
  if (focusAgentId == null) return ids;
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) if (edge.kind === "branch" || edge.kind === "collaboration") {
    const list = outgoing.get(edge.fromAgentId) ?? [];
    list.push(edge.toAgentId);
    outgoing.set(edge.fromAgentId, list);
  }
  const result = new Set<string>([focusAgentId]);
  const pending = [focusAgentId];
  while (pending.length) {
    for (const child of outgoing.get(pending.pop()!) ?? []) if (!result.has(child)) {
      result.add(child);
      pending.push(child);
    }
  }
  return result;
}

/** Lay out each sequential chain on one row, placing branch subtrees below it. */
export function computeTreeLayout(cards: readonly TurnCard[], edges: readonly GraphEdge[], options: LayoutOptions = {}): Record<string, CardPosition> {
  const { width, height, gapX, gapY, sessionGapY } = dimensions(options);
  const result: Record<string, CardPosition> = { ...options.existingPositions };
  const visible = cards.filter(card => !options.visibleCardIds || options.visibleCardIds.has(card.cardId));
  const ids = new Set(visible.map(card => card.cardId));
  const outgoing = new Map<string, CardEdge[]>();
  const incoming = new Set<string>();
  for (const edge of edges) if (isTreeEdge(edge) && ids.has(edge.fromCardId) && ids.has(edge.toCardId)) {
    const list = outgoing.get(edge.fromCardId) ?? [];
    list.push(edge);
    outgoing.set(edge.fromCardId, list);
    incoming.add(edge.toCardId);
  }
  const visited = new Set<string>();
  const obstacles = options.visibleCardIds ? Object.entries(options.existingPositions ?? {}).filter(([id]) => !options.visibleCardIds!.has(id)).map(([, position]) => position) : [];
  let nextY = 0;
  const layoutSubtree = (root: string, startX: number) => {
    const tasks = [{ id: root, x: startX }];
    while (tasks.length) {
      const task = tasks.pop()!;
      if (visited.has(task.id)) continue;
      let id = task.id;
      let x = task.x;
      const row: { id: string; x: number }[] = [];
      const branches: { id: string; x: number }[] = [];
      while (!visited.has(id)) {
        visited.add(id);
        row.push({ id, x });
        const children = outgoing.get(id) ?? [];
        const sequential = children.filter(edge => edge.kind === "sequential" && !visited.has(edge.toCardId));
        for (const edge of children) if (edge.kind === "branch" && !visited.has(edge.toCardId)) branches.push({ id: edge.toCardId, x: x + width + gapX });
        for (const edge of sequential.slice(1)) branches.push({ id: edge.toCardId, x: x + width + gapX });
        if (!sequential.length) break;
        id = sequential[0]!.toCardId;
        x += width + gapX;
      }
      let y = nextY;
      for (;;) {
        const hits = obstacles.filter(p => row.some(item => item.x < p.x + width && item.x + width > p.x && y < p.y + height && y + height > p.y));
        if (!hits.length) break;
        y = Math.max(...hits.map(p => p.y + height + Math.max(0, gapY)));
      }
      for (const item of row) result[item.id] = { x: item.x, y };
      nextY = y + height + gapY;
      for (let i = branches.length - 1; i >= 0; i--) tasks.push(branches[i]!);
    }
  };
  for (const card of [...visible.filter(card => !incoming.has(card.cardId)), ...visible]) {
    if (visited.has(card.cardId)) continue;
    if (visited.size) nextY += sessionGapY - gapY;
    layoutSubtree(card.cardId, 0);
  }
  return result;
}

/** Preserve all existing positions, including positions for cards absent from this snapshot. */
export function placeNewCards(existingPositions: Readonly<Record<string, CardPosition>>, cards: readonly TurnCard[], edges: readonly GraphEdge[], options: LayoutOptions = {}): Record<string, CardPosition> {
  const { width, height, gapX, gapY } = dimensions(options);
  const result: Record<string, CardPosition> = { ...existingPositions };
  const pending = cards.filter(card => !result[card.cardId]);
  const overlaps = (p: CardPosition) => Object.values(result).some(q => p.x < q.x + width && p.x + width > q.x && p.y < q.y + height && p.y + height > q.y);
  while (pending.length) {
    let index = pending.findIndex(card => {
      const predecessors = edges.filter(edge => isTreeEdge(edge) && edge.toCardId === card.cardId);
      return predecessors.some(edge => isTreeEdge(edge) && !!result[edge.fromCardId]) || !predecessors.some(edge => isTreeEdge(edge) && pending.some(c => c.cardId === edge.fromCardId));
    });
    if (index < 0) index = 0; // malformed cycle
    const card = pending.splice(index, 1)[0]!;
    const parent = edges.find(edge => isTreeEdge(edge) && edge.toCardId === card.cardId && !!result[edge.fromCardId]);
    const previous = cards.filter(c => c.agentId === card.agentId && c.displayOrder < card.displayOrder && result[c.cardId]).sort((a, b) => b.displayOrder - a.displayOrder)[0];
    const anchor = parent && isTreeEdge(parent) ? result[parent.fromCardId] : previous ? result[previous.cardId] : undefined;
    const p = anchor ? { x: anchor.x + width + gapX, y: anchor.y + (parent?.kind === "branch" ? height + gapY : 0) } : { x: 0, y: 0 };
    while (overlaps(p)) p.y += height + gapY;
    result[card.cardId] = p;
  }
  return result;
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
