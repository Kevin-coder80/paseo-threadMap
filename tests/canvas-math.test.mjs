import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0,-3)+'.ts',context); return next(specifier,context);}});
const {cardsInViewport}=await import('../client/state/canvasMath.ts');

test('viewport culling includes one screen buffer, accounts for zoom and never alters source',()=>{
  const cards=['a','b','c','d'].map(cardId=>({cardId}));
  const positions={a:{x:0,y:0},b:{x:1500,y:0},c:{x:4000,y:0},d:{x:-1100,y:0}};
  assert.deepEqual(cardsInViewport(cards,positions,{x:0,y:0,zoom:1},{width:800,height:600}).map(x=>x.cardId),['a','b']);
  assert.deepEqual(cardsInViewport(cards,positions,{x:0,y:0,zoom:0.5},{width:800,height:600}).map(x=>x.cardId),['a','b','d']);
  assert.deepEqual(cardsInViewport(cards,positions,{x:0,y:0,zoom:1},{width:0,height:600}),[]);
  assert.equal(cards.length,4);assert.equal(positions.c.x,4000);
});
