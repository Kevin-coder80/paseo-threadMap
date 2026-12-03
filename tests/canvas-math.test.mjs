import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0,-3)+'.ts',context); return next(specifier,context);}});
const {cameraForInlineCard,cardsInViewport,locateCamera}=await import('../client/state/canvasMath.ts');

test('locate defaults to latest root turns and centers a selected card at full size',()=>{
  const cards=Array.from({length:5},(_,i)=>({cardId:`a${i}`,agentId:'a',displayOrder:i,seqStart:i}));
  const positions=Object.fromEntries(cards.map((c,i)=>[c.cardId,{x:i*400,y:0}]));
  assert.deepEqual(locateCamera(cards,positions,{width:800,height:600},'a'),{x:-1168,y:180,zoom:1});
  assert.deepEqual(locateCamera(cards,positions,{width:800,height:600},'a','a1'),{x:-160,y:180,zoom:1});
  assert.equal(locateCamera(cards,positions,{width:800,height:600},'a','missing'),null);
});

test('highlighted drag target is located at its current coordinates and selected target takes precedence',async()=>{
  const cards=[{cardId:'selected',agentId:'a',displayOrder:0,seqStart:0},{cardId:'dragged',agentId:'a',displayOrder:1,seqStart:1}];
  const positions={selected:{x:20,y:30},dragged:{x:1350,y:-240}}, viewport={width:1000,height:700};
  const selectedId=undefined, highlightedId='dragged';
  assert.deepEqual(locateCamera(cards,positions,viewport,'a',selectedId ?? highlightedId),{x:-1010,y:470,zoom:1});
  assert.deepEqual(locateCamera(cards,positions,viewport,'a','selected' ?? highlightedId),{x:320,y:200,zoom:1});
  const panel=await readFile(new URL('../client/components/ThreadMapPanel.tsx',import.meta.url),'utf8');
  assert.match(panel,/selected\?\.cardId\s*\?\?\s*highlightedCardId/); assert.match(panel,/locateCamera\([^\n]*positionsRef\.current/);
});

test('viewport culling includes one screen buffer, accounts for zoom and never alters source',()=>{
  const cards=['a','b','c','d'].map(cardId=>({cardId}));
  const positions={a:{x:0,y:0},b:{x:1500,y:0},c:{x:4000,y:0},d:{x:-1140,y:0}};
  assert.deepEqual(cardsInViewport(cards,positions,{x:0,y:0,zoom:1},{width:800,height:600}).map(x=>x.cardId),['a','b']);
  assert.deepEqual(cardsInViewport(cards,positions,{x:0,y:0,zoom:0.5},{width:800,height:600}).map(x=>x.cardId),['a','b','d']);
  assert.deepEqual(cardsInViewport(cards,positions,{x:0,y:0,zoom:1},{width:0,height:600}),[]);
  assert.equal(cards.length,4);assert.equal(positions.c.x,4000);
});

test('inline card camera stays still when visible, nudges left at right edge, and centers group at bottom edge',()=>{
  const viewport={width:1200,height:800};
  // 1. Fits cleanly -> zero movement
  assert.equal(cameraForInlineCard({x:0,y:40,zoom:1},viewport,{x:100,y:0},{x:500,y:304}),null);
  // 2. Clipped at right edge -> minimal leftward nudge only, y unchanged
  assert.deepEqual(cameraForInlineCard({x:0,y:100,zoom:1},viewport,{x:700,y:0},{x:1100,y:0}),{x:-244,y:100,zoom:1});
  // 3. Clipped at bottom edge -> centers combined [source, target] vertically, x unchanged
  const centered=cameraForInlineCard({x:0,y:450,zoom:1},viewport,{x:100,y:0},{x:500,y:304});
  assert.deepEqual(centered,{x:0,y:108,zoom:1});
});
