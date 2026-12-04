import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCollapsedState, computeFitCamera, computeHorizontalTreeLayout, placeNewTreeCards, DEFAULT_CARD_WIDTH, DEFAULT_CARD_HEIGHT } from '../shared/layout.ts';

const card = (cardId, agentId, seqStart, displayOrder = seqStart) => ({ cardId, agentId, anchorKind: 'entry_seq_start', providerTurnId: null, epoch: '1', seqStart, seqEnd: seqStart, displayOrder, userPreview: '', assistantPreview: '', modelId: null, modelScope: 'unknown', toolCallCount: 0, toolCountPartial: false, toolStatus: 'idle', turnStatus: 'completed', sourceKind: 'user', hasRichContent: false });
const edge = (kind, fromCardId, toCardId, fromAgentId, toAgentId) => ({ edgeId: `${kind}:${fromCardId}->${toCardId}`, kind, fromCardId, toCardId, fromAgentId, toAgentId, evidenceSource: 'test', ...(kind === 'branch' ? { branchMode: 'context_branch' } : {}) });
const sorted = s => [...s].sort();

const cards = [card('a1','a',1),card('a2','a',2),card('a3','a',3),card('b1','b',1),card('b2','b',2),card('c1','c',1),card('d1','d',1)];
const edges = [edge('sequential','a1','a2','a','a'),edge('sequential','a2','a3','a','a'),edge('branch','a1','b1','a','b'),edge('sequential','b1','b2','b','b'),edge('branch','b1','c1','b','c'),edge('branch','a2','d1','a','d')];

test('nested collapse hides descendants recursively, keeps source visible, and deduplicates shared descendants', () => {
  const one = computeCollapsedState(cards, edges, ['a1']);
  assert.deepEqual(sorted(one.hiddenCardIds), ['a2','a3','b1','b2','c1','d1']);
  assert.equal(one.hiddenCountByCardId.a1, 6);
  const two = computeCollapsedState(cards, edges, ['a1','b1']);
  assert.equal(two.hiddenCountByCardId.a1, 6);
  assert.equal(two.hiddenCountByCardId.b1, 2);
  const expanded = computeCollapsedState(cards, edges, ['b1']);
  assert.deepEqual(sorted(expanded.hiddenCardIds), ['b2','c1']);
  const diamond = [edge('sequential','a1','a2','a','a'),edge('branch','a1','b1','a','b'),edge('branch','a2','c1','a','c'),edge('branch','b1','c1','b','c')];
  assert.equal(computeCollapsedState(cards, diamond, ['a1']).hiddenCountByCardId.a1, 3);
});

test('horizontal subtrees and newly placed branch cards start in the next column and ignore archived ghosts', () => {
  const layout = computeHorizontalTreeLayout(cards, edges, { rootAgentId: 'a' });
  assert.equal(layout.b1.x, layout.a1.x + 400); assert.equal(layout.c1.x, layout.b1.x + 400); assert.equal(layout.d1.x, layout.a2.x + 400);
  assert.ok(layout.b1.y > layout.a1.y); assert.equal(layout.b2.x, layout.b1.x + 400);
  const moved = { a1: { x: 100, y: 200 }, a2: { x: 500, y: 200 }, obstacle: { x: 500, y: 504 }, archivedGhost: { x: 500, y: 808 } };
  const added = placeNewTreeCards(moved, [card('a1','a',1),card('a2','a',2),card('obstacle','x',1),card('b1','b',1)], [edge('branch','a1','b1','a','b')], 'a');
  assert.deepEqual(added.b1, { x: 500, y: 808 }); assert.deepEqual(added.a1, moved.a1);
  const ignoringArchived = placeNewTreeCards({ a1: { x: 100, y: 200 }, a2: { x: 500, y: 200 }, archivedGhost: { x: 500, y: 504 } }, [card('a1','a',1),card('a2','a',2),card('b1','b',1)], [edge('branch','a1','b1','a','b')], 'a');
  assert.deepEqual(ignoringArchived.b1, { x: 500, y: 504 });
});

test('fit camera centers card bounds, respects padding and zoom limits, and handles empty view', () => {
  assert.deepEqual(computeFitCamera({}, { width: 800, height: 600 }), { x: 0, y: 0, zoom: 1 });
  const camera = computeFitCamera({ a: { x: 0, y: 0 }, b: { x: 400, y: 200 } }, { width: 800, height: 600 }, { padding: 40 });
  assert.ok(camera.zoom >= 0.2 && camera.zoom <= 1.5);
  assert.ok(camera.x >= 40 - 1e-9 && camera.y >= 40 - 1e-9);
  assert.ok(camera.x + (400 + DEFAULT_CARD_WIDTH) * camera.zoom <= 760 + 1e-9);
  assert.ok(camera.y + (200 + DEFAULT_CARD_HEIGHT) * camera.zoom <= 560 + 1e-9);
  assert.equal(computeFitCamera({ a: { x: 0, y: 0 } }, { width: 10000, height: 10000 }).zoom, 1.5);
  assert.equal(computeFitCamera({ a: { x: 0, y: 0 }, b: { x: 10000, y: 10000 } }, { width: 200, height: 200 }).zoom, 0.2);
});
