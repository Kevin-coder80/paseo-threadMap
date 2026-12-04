import type { WorkspaceEvent } from '../../shared/contracts.js';
import type { CameraState, CardPosition, GraphEdge, TurnCard, WorkspaceGraph } from '../../shared/models.js';
import { computeCollapsedState, placeNewTreeCards } from '../../shared/layout.js';
import { migrateAnchoredPositions } from '../../shared/anchor-migration.js';

export type LiveState = {
  graph: WorkspaceGraph;
  agentId: string;
  positions: Record<string, CardPosition>;
  collapsed: Set<string>;
  updatedParents: Set<string>;
  selectedCardId: string | null;
  camera: CameraState;
  notice: string | null;
  warning: string | null;
  priorEpochCards: TurnCard[];
};

function sequential(cards: TurnCard[]): GraphEdge[] {
  const sorted = [...cards].sort((a,b) => a.displayOrder - b.displayOrder || a.seqStart - b.seqStart);
  return sorted.slice(1).map((card, i) => ({ edgeId: `seq:${sorted[i].cardId}->${card.cardId}`, kind: 'sequential', fromCardId: sorted[i].cardId, toCardId: card.cardId, fromAgentId: card.agentId, toAgentId: card.agentId, evidenceSource: 'timeline_sequence' }));
}
function updateParents(state: LiveState, graph: WorkspaceGraph, changedId: string): Set<string> {
  const next = new Set(state.updatedParents);
  for (const parent of state.collapsed) {
    const hidden = computeCollapsedState(graph.cards, graph.edges, [parent]).hiddenCardIds;
    if (hidden.has(changedId)) next.add(parent);
  }
  return next;
}
export function applyWorkspaceEvent(state: LiveState, event: WorkspaceEvent): LiveState {
  const agentId = state.agentId;
  const tree = new Set([agentId]);
  if (event.type === 'sync_warning') return { ...state, warning: event.message };
  if (event.type === 'agent_epoch_reset') {
    if (!tree.has(event.agentId)) return state;
    const old = state.graph.cards.filter(c => c.agentId === event.agentId);
    const ids = new Set(old.map(c => c.cardId));
    return { ...state, priorEpochCards: old, graph: { ...state.graph, cards: state.graph.cards.filter(c => c.agentId !== event.agentId), edges: state.graph.edges.filter(e => e.kind !== 'sequential' || !ids.has(e.fromCardId)) } };
  }
  if (event.type === 'turn_upsert') {
    const card = event.card;
    if (!tree.has(card.agentId)) return state;
    if (JSON.stringify(state.graph.cards.find(c => c.cardId === card.cardId)) === JSON.stringify(card)) return state;
    const placeholderId = `${card.agentId}:root`;
    const replacing = card.cardId !== placeholderId && state.graph.cards.some(c => c.cardId === placeholderId && c.epoch === 'pending');
    const positions = { ...state.positions };
    if (replacing && positions[placeholderId]) {
      positions[card.cardId] = positions[placeholderId];
      delete positions[placeholderId];
    }
    const cards = [...state.graph.cards.filter(c => c.cardId !== card.cardId && (!replacing || c.cardId !== placeholderId)), card].sort((a,b) => a.displayOrder-b.displayOrder || a.seqStart-b.seqStart);
    const first = cards.filter(c => c.agentId === card.agentId).sort((a,b) => a.displayOrder-b.displayOrder || a.seqStart-b.seqStart)[0];
    const graph = { ...state.graph, cards, edges: [...state.graph.edges.filter(e => e.kind !== 'sequential' || e.fromAgentId !== card.agentId).map(e => e.kind === 'branch' && replacing && e.toCardId === placeholderId ? { ...e, toCardId: card.cardId } : e.kind === 'branch' && e.toAgentId === card.agentId && first ? { ...e, toCardId: first.cardId } : e), ...sequential(cards.filter(c => c.agentId === card.agentId))] };
    const migrated = migrateAnchoredPositions(state.priorEpochCards, [card], positions);
    return { ...state, graph, positions: placeNewTreeCards(migrated, cards, graph.edges, agentId), updatedParents: updateParents(state, graph, card.cardId) };
  }
  if (event.type === 'turn_retire') {
    if (!tree.has(event.agentId)) return state;
    const ids = new Set(event.cardIds);
    const cards = state.graph.cards.filter(c => !ids.has(c.cardId));
    const graph = { ...state.graph, cards, edges: [...state.graph.edges.filter(e => e.kind !== 'sequential' || e.fromAgentId !== event.agentId), ...sequential(cards.filter(c => c.agentId === event.agentId))] };
    return { ...state, graph, notice: state.selectedCardId && ids.has(state.selectedCardId) ? '当前阅读的轮次已从源历史中移除。' : state.notice };
  }
  if (event.type === 'session_status') {
    if (!tree.has(event.session.agentId)) return state;
    return { ...state, graph: { ...state.graph, sessions: [...state.graph.sessions.filter(s => s.agentId !== event.session.agentId), event.session] } };
  }
  if (event.type === 'edge_upsert') {
    let edge = event.edge;
    if (!tree.has(edge.fromAgentId) || (edge.kind !== 'branch' && !tree.has(edge.toAgentId))) return state;
    if (edge.kind === 'branch') {
      const first = state.graph.cards.filter(c => c.agentId === edge.toAgentId).sort((a, b) => a.displayOrder - b.displayOrder || a.seqStart - b.seqStart)[0];
      if (first) edge = { ...edge, toCardId: first.cardId };
    }
    if (JSON.stringify(state.graph.edges.find(e => e.edgeId === edge.edgeId)) === JSON.stringify(edge)) return state;
    const graph = { ...state.graph, edges: [...state.graph.edges.filter(e => e.edgeId !== edge.edgeId), edge] };
    return { ...state, graph, updatedParents: 'toCardId' in edge ? updateParents(state, graph, edge.toCardId) : state.updatedParents };
  }
  return state;
}

export type ProtectedDetail<T> = { shown: T | undefined; pending: T | undefined };
export function updateProtectedDetail<T>(state: ProtectedDetail<T>, incoming: T | undefined, selecting: boolean): ProtectedDetail<T> {
  if (incoming === undefined && state.shown !== undefined) return state;
  return selecting ? { ...state, pending: incoming } : { shown: incoming, pending: undefined };
}
export function releaseProtectedDetail<T>(state: ProtectedDetail<T>): ProtectedDetail<T> {
  return state.pending === undefined ? state : { shown: state.pending, pending: undefined };
}
