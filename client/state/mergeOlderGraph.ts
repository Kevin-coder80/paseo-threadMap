import type { GraphEdge, TurnCard, WorkspaceGraph } from "../../shared/models";

type OlderResult = { cards: TurnCard[]; edges: GraphEdge[]; retirements: string[]; hasOlder: boolean; nextCursor: WorkspaceGraph["sessions"][number]["olderCursor"] };

/** Rebuild only this agent's sequential chain after older cards are merged. */
export function mergeOlderGraph(graph: WorkspaceGraph, agentId: string, result: OlderResult): WorkspaceGraph {
  const retired = new Set(result.retirements);
  const cards = new Map(graph.cards.filter(c => !retired.has(c.cardId)).map(c => [c.cardId, c]));
  for (const card of result.cards) if (card.agentId === agentId) cards.set(card.cardId, card);
  const ordered = [...cards.values()].filter(c => c.agentId === agentId)
    .sort((a, b) => a.seqStart - b.seqStart || a.seqEnd - b.seqEnd || a.cardId.localeCompare(b.cardId))
    .map((card, displayOrder) => ({ ...card, displayOrder }));
  const others = [...cards.values()].filter(c => c.agentId !== agentId);
  const edges = new Map([...graph.edges, ...result.edges].filter(edge => {
    if (edge.kind === "sequential" && edge.fromAgentId === agentId && edge.toAgentId === agentId) return false;
    return !("fromCardId" in edge && (retired.has(edge.fromCardId) || retired.has(edge.toCardId)));
  }).map(edge => [edge.edgeId, edge]));
  for (let i = 1; i < ordered.length; i++) {
    const from = ordered[i - 1], to = ordered[i];
    const edge: GraphEdge = { edgeId: `seq:${from.cardId}->${to.cardId}`, kind: "sequential", fromCardId: from.cardId, toCardId: to.cardId, fromAgentId: agentId, toAgentId: agentId, evidenceSource: "timeline_sequence" };
    edges.set(edge.edgeId, edge);
  }
  return { ...graph, cards: [...others, ...ordered], edges: [...edges.values()], sessions: graph.sessions.map(session => session.agentId === agentId ? { ...session, hasOlderHistory: result.hasOlder, olderCursor: result.nextCursor } : session) };
}
