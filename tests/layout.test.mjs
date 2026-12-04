import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCollapsedState, computeFocusedAgentIds, computeTreeLayout, placeNewCards, computeFitCamera, computeWrappedRowLayout, placeNewWrappedCards, computeHorizontalTreeLayout, placeNewTreeCards, DEFAULT_CARD_WIDTH, DEFAULT_CARD_HEIGHT } from '../shared/layout.ts';

const card = (cardId, agentId, displayOrder) => ({ cardId, agentId, displayOrder });
const edge = (kind, fromCardId, toCardId, fromAgentId, toAgentId) => ({ kind, fromCardId, toCardId, fromAgentId, toAgentId });
const cards = [card('a1','a',1),card('a2','a',2),card('a3','a',3),card('b1','b',1),card('b2','b',2),card('c1','c',1),card('d1','d',1),card('e1','e',1)];
const edges = [edge('sequential','a1','a2','a','a'),edge('sequential','a2','a3','a','a'),edge('branch','a1','b1','a','b'),edge('sequential','b1','b2','b','b'),edge('branch','b1','c1','b','c'),edge('branch','a2','d1','a','d'),edge('branch','a3','e1','a','e')];
const sorted = set => [...set].sort();

test('nested collapse hides later turns and all branch levels, deduplicated, without mutating collapse state', () => {
  const collapsed = new Set(['a1','b1']);
  const duplicate = edge('branch','a2','c1','a','c');
  const cycle = edge('branch','c1','a1','c','a');
  const result = computeCollapsedState(cards, [...edges, duplicate], collapsed);
  assert.deepEqual(sorted(result.hiddenCardIds), ['a2','a3','b1','b2','c1','d1','e1']);
  assert.equal(result.hiddenCountByCardId.a1, 7);
  assert.deepEqual(sorted(computeCollapsedState(cards, [...edges, cycle], ['a1']).hiddenCardIds), ['a2','a3','b1','b2','c1','d1','e1']);
  assert.deepEqual(sorted(collapsed), ['a1','b1']);
  const expanded = computeCollapsedState(cards, edges, new Set(['b1']));
  assert.deepEqual(sorted(expanded.hiddenCardIds), ['b2','c1']);
  assert.equal(expanded.hiddenCountByCardId.b1, 2);
  assert.equal(expanded.hiddenCardIds.has('b1'), false);
  assert.deepEqual(sorted(computeCollapsedState(cards, edges, []).hiddenCardIds), []);
});

test('focus follows branch and collaboration descendants only, with cycles', () => {
  const sessions = ['a','b','c','d','e','f'].map(agentId => ({agentId}));
  const links = [...edges,edge('collaboration','c1','f1','c','f'),edge('branch','f1','b1','f','b')];
  assert.deepEqual(sorted(computeFocusedAgentIds(sessions, links, 'b')), ['b','c','f']);
  assert.deepEqual(sorted(computeFocusedAgentIds(sessions, links, null)), ['a','b','c','d','e','f']);
  assert.deepEqual(sorted(computeFocusedAgentIds(sessions, links)), ['a','b','c','d','e','f']);
});

const noOverlap = positions => {
  const ps = Object.values(positions);
  for (let i=0;i<ps.length;i++) for(let j=i+1;j<ps.length;j++) {
    const a=ps[i], b=ps[j];
    assert.ok(a.x+DEFAULT_CARD_WIDTH<=b.x || b.x+DEFAULT_CARD_WIDTH<=a.x || a.y+DEFAULT_CARD_HEIGHT<=b.y || b.y+DEFAULT_CARD_HEIGHT<=a.y, `overlap ${JSON.stringify([a,b])}`);
  }
};

test('tree layout only rearranges visible cards, separates branches and roots, and terminates on cycles', () => {
  const visible = new Set(cards.filter(c => c.cardId !== 'd1').map(c => c.cardId));
  const old = {a1:{x:500,y:600},d1:{x:42,y:-900},orphan:{x:8,y:9}};
  const copy = structuredClone(old);
  const result = computeTreeLayout(cards, [...edges,edge('branch','c1','b1','c','b')], {existingPositions:old,visibleCardIds:visible});
  assert.deepEqual(old, copy);
  assert.deepEqual(result.d1, old.d1); assert.deepEqual(result.orphan, old.orphan);
  noOverlap(Object.fromEntries([...visible].map(id => [id,result[id]])));
  assert.equal(result.a1.y,result.a2.y); assert.ok(result.a2.x > result.a1.x);
  assert.ok(result.b1.x > result.a1.x && result.b1.y > result.a1.y);
  assert.ok(result.c1.y > result.b1.y);
  const roots = computeTreeLayout([card('x','x',1),card('y','y',1)], [], {sessionGapY:100});
  assert.ok(roots.y.y >= roots.x.y + 156 + 100);
});

test('visible chain avoids hidden obstacles while preserving hidden coordinates', () => {
  const list = [card('a','a',1), card('b','a',2), card('hidden','h',1), card('hidden2','h',2)];
  const old = {a:{x:90,y:90}, b:{x:500,y:900}, hidden:{x:360,y:0}, hidden2:{x:0,y:204}};
  const snapshot = structuredClone(old);
  const result = computeTreeLayout(list, [edge('sequential','a','b','a','a')], {existingPositions:old, visibleCardIds:new Set(['a','b'])});
  assert.deepEqual(old,snapshot); assert.deepEqual(result.hidden,old.hidden); assert.deepEqual(result.hidden2,old.hidden2);
  assert.equal(result.a.y,result.b.y); assert.ok(result.a.y >= 360); noOverlap(result);
});

test('new cards never move existing positions and avoid occupied rectangles regardless of input order', () => {
  const old = {a1:{x:100,y:200},a2:{x:460,y:200},extra:{x:820,y:200}};
  const snapshot = structuredClone(old);
  const result = placeNewCards(old, [...cards].reverse(), edges);
  assert.deepEqual(old,snapshot);
  for (const id of Object.keys(old)) assert.deepEqual(result[id],old[id]);
  noOverlap(result);
  assert.ok(result.a3.x > result.a2.x);
  assert.ok(result.b1.y > result.a1.y);
});

test('wrapped layout orders five cards per row and retains hidden positions', () => {
  const input = Array.from({length: 7}, (_, i) => ({cardId: `c${i}`, agentId:'a', displayOrder:i, seqStart:i})).reverse();
  const positions=computeWrappedRowLayout(input);
  assert.deepEqual(positions.c0,{x:0,y:0}); assert.deepEqual(positions.c4,{x:1568,y:0}); assert.deepEqual(positions.c5,{x:0,y:304}); assert.deepEqual(positions.c6,{x:392,y:304});
  const old={c2:{x:900,y:900}}, visible=new Set(input.filter(c=>c.cardId!=='c2').map(c=>c.cardId));
  assert.deepEqual(computeWrappedRowLayout(input,{existingPositions:old,visibleCardIds:visible}).c2,old.c2);
  const appended=placeNewWrappedCards(computeWrappedRowLayout(input.filter(c=>c.displayOrder<5)),input); assert.deepEqual(appended.c5,{x:0,y:304});
});

test('horizontal subtrees and newly placed branch cards start in the next column', () => {
  const layout=computeHorizontalTreeLayout(cards,edges,{rootAgentId:'a'});
  assert.equal(layout.b1.x,layout.a1.x+400); assert.equal(layout.c1.x,layout.b1.x+400); assert.equal(layout.d1.x,layout.a2.x+400);
  assert.ok(layout.b1.y>layout.a1.y);assert.equal(layout.b2.x,layout.b1.x+400);
  const moved={a1:{x:100,y:200},a2:{x:500,y:200},obstacle:{x:500,y:504},archivedGhost:{x:500,y:808}};
  const added=placeNewTreeCards(moved,[card('a1','a',1),card('a2','a',2),card('obstacle','x',1),card('b1','b',1)],[edge('branch','a1','b1','a','b')],'a');
  assert.deepEqual(added.b1,{x:500,y:808});assert.deepEqual(added.a1,moved.a1);
  const ignoringArchived=placeNewTreeCards({a1:{x:100,y:200},a2:{x:500,y:200},archivedGhost:{x:500,y:504}},[card('a1','a',1),card('a2','a',2),card('b1','b',1)],[edge('branch','a1','b1','a','b')],'a');
  assert.deepEqual(ignoringArchived.b1,{x:500,y:504});
});

test('fit camera centers card bounds, respects padding and zoom limits, and handles empty view', () => {
  assert.deepEqual(computeFitCamera({}, {width:800,height:600}), {x:0,y:0,zoom:1});
  const camera = computeFitCamera({a:{x:0,y:0},b:{x:400,y:200}}, {width:800,height:600}, {padding:40});
  assert.ok(camera.zoom >= 0.2 && camera.zoom <= 1.5);
  assert.ok(camera.x >= 40 - 1e-9 && camera.y >= 40 - 1e-9);
  assert.ok(camera.x + (400 + DEFAULT_CARD_WIDTH) * camera.zoom <= 760 + 1e-9);
  assert.ok(camera.y + (200 + DEFAULT_CARD_HEIGHT) * camera.zoom <= 560 + 1e-9);
  assert.equal(computeFitCamera({a:{x:0,y:0}}, {width:10000,height:10000}).zoom,1.5);
  assert.equal(computeFitCamera({a:{x:0,y:0},b:{x:10000,y:10000}}, {width:200,height:200}).zoom,0.2);
});
