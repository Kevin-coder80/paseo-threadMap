import { DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../../shared/layout.js";
import type { CameraState, CardPosition, TurnCard } from "../../shared/models.js";

type Size = { width: number; height: number };
export function cardsInViewport(cards: readonly TurnCard[], positions: Readonly<Record<string, CardPosition>>, camera: CameraState, size: Size, bufferScreens = 1): TurnCard[] {
  if (size.width <= 0 || size.height <= 0 || camera.zoom <= 0) return [];
  const left = (-camera.x - size.width * bufferScreens) / camera.zoom;
  const right = (-camera.x + size.width * (1 + bufferScreens)) / camera.zoom;
  const top = (-camera.y - size.height * bufferScreens) / camera.zoom;
  const bottom = (-camera.y + size.height * (1 + bufferScreens)) / camera.zoom;
  return cards.filter(card => { const p = positions[card.cardId]; return !!p && p.x + DEFAULT_CARD_WIDTH >= left && p.x <= right && p.y + DEFAULT_CARD_HEIGHT >= top && p.y <= bottom; });
}
