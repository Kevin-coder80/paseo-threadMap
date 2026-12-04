import { computeFocusLatestCamera, DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../../shared/layout.js";
import type { CameraState, CardPosition, GraphEdge, TurnCard } from "../../shared/models.js";

type Size = { width: number; height: number };
export type InlineMode = "branch" | "followup";
export function inlineModeForCard(cardId: string, edges: readonly GraphEdge[], explicitBranch = false): InlineMode {
  return explicitBranch || edges.some(e => e.kind !== "session_parent_unknown_turn" && e.fromCardId === cardId) ? "branch" : "followup";
}
export function inlinePosition(source: CardPosition, mode: InlineMode, positions: Readonly<Record<string, CardPosition>>, visibleCardIds?: ReadonlySet<string>, cardSize?: Size): CardPosition {
  const width = cardSize?.width ?? DEFAULT_CARD_WIDTH, height = cardSize?.height ?? DEFAULT_CARD_HEIGHT;
  const p = { x: source.x + width + 80, y: source.y + (mode === "branch" ? height + 64 : 0) };
  const occupied = visibleCardIds ? Object.entries(positions).filter(([id]) => visibleCardIds.has(id)).map(([, q]) => q) : Object.values(positions);
  while (occupied.some(q => p.x < q.x + width && p.x + width > q.x && p.y < q.y + height && p.y + 400 > q.y)) p.y += height + 64;
  return p;
}
export function cameraForInlineCard(camera: CameraState, size: Size, source: CardPosition, target: CardPosition, estimatedHeight = 280, padding = 24, cardSize?: Size): CameraState | null {
  if (size.width <= 0 || size.height <= 0 || camera.zoom <= 0) return null;
  const width = cardSize?.width ?? DEFAULT_CARD_WIDTH, height = cardSize?.height ?? DEFAULT_CARD_HEIGHT;
  const z = camera.zoom;
  const left = camera.x + target.x * z, right = camera.x + (target.x + width) * z;
  const top = camera.y + target.y * z, bottom = camera.y + (target.y + estimatedHeight) * z;
  if (left >= padding && right <= size.width - padding && top >= padding && bottom <= size.height - padding) return null;
  let x = camera.x, y = camera.y;
  if (right > size.width - padding) x -= right - (size.width - padding);
  else if (left < padding) x += padding - left;
  if (bottom > size.height - padding || top < padding) {
    const groupTop = Math.min(source.y, target.y), groupBottom = Math.max(source.y + height, target.y + estimatedHeight);
    y = size.height / 2 - ((groupTop + groupBottom) / 2) * z;
    if (y + (target.y + estimatedHeight) * z > size.height - padding) y = size.height - padding - (target.y + estimatedHeight) * z;
  }
  return x === camera.x && y === camera.y ? null : { x, y, zoom: z };
}
export function parentCardIds(edges: readonly GraphEdge[], collapsed: ReadonlySet<string>): Set<string> {
  const ids = new Set(collapsed);
  for (const edge of edges) if (edge.kind === "sequential" || edge.kind === "branch") ids.add(edge.fromCardId);
  return ids;
}
export function locateCamera(cards: readonly TurnCard[], positions: Readonly<Record<string, CardPosition>>, size: Size, rootAgentId: string, selectedCardId?: string, cardSize?: Size): CameraState | null {
  const width = cardSize?.width ?? DEFAULT_CARD_WIDTH, height = cardSize?.height ?? DEFAULT_CARD_HEIGHT;
  if (!selectedCardId) return cards.some(c => c.agentId === rootAgentId && positions[c.cardId]) ? computeFocusLatestCamera(cards, positions, size, { rootAgentId, cardWidth: width, cardHeight: height }) : null;
  const card = cards.find(c => c.cardId === selectedCardId), p = card && positions[card.cardId];
  return p ? { x: size.width / 2 - p.x - width / 2, y: size.height / 2 - p.y - height / 2, zoom: 1 } : null;
}
export function cardsInViewport(cards: readonly TurnCard[], positions: Readonly<Record<string, CardPosition>>, camera: CameraState, size: Size, bufferScreens = 1, cardSize?: Size): TurnCard[] {
  if (size.width <= 0 || size.height <= 0 || camera.zoom <= 0) return [];
  const width = cardSize?.width ?? DEFAULT_CARD_WIDTH, height = cardSize?.height ?? DEFAULT_CARD_HEIGHT;
  const left = (-camera.x - size.width * bufferScreens) / camera.zoom;
  const right = (-camera.x + size.width * (1 + bufferScreens)) / camera.zoom;
  const top = (-camera.y - size.height * bufferScreens) / camera.zoom;
  const bottom = (-camera.y + size.height * (1 + bufferScreens)) / camera.zoom;
  return cards.filter(card => { const p = positions[card.cardId]; return !!p && p.x + width >= left && p.x <= right && p.y + height >= top && p.y <= bottom; });
}
