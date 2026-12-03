import type { CardPosition, TurnCard } from "./models.js";

/** Conservatively copy anchors across epochs without changing the original layout. */
export function migrateAnchoredPositions(
  oldCards: readonly TurnCard[],
  newCards: readonly TurnCard[],
  positions: Readonly<Record<string, CardPosition>>,
): Record<string, CardPosition> {
  const result: Record<string, CardPosition> = { ...positions };
  const used = new Set<string>();
  for (const next of newCards) {
    if (Object.prototype.hasOwnProperty.call(result, next.cardId)) continue;
    const candidates = oldCards.filter(old => old.agentId === next.agentId && !used.has(old.cardId) &&
      Object.prototype.hasOwnProperty.call(positions, old.cardId) &&
      ((old.providerTurnId && old.providerTurnId === next.providerTurnId) ||
       (!!old.userPreview && old.userPreview === next.userPreview && old.displayOrder === next.displayOrder)));
    if (candidates.length !== 1) continue;
    const old = candidates[0];
    used.add(old.cardId);
    result[next.cardId] = { ...positions[old.cardId] };
  }
  return result;
}

