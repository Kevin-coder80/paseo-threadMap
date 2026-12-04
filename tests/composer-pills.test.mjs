import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0, -3) + '.ts', context);
  return next(specifier, context);
}});
const { registerComposerPills } = await import('../client/composerPills.ts');
const { getActiveThreadMapAgent, clearActiveThreadMapAgents } = await import('../client/state/activeAgentStore.ts');

const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  let listener, observer, released=0, detached=0;
  const pills=new Map(), opens=[];
  const a={id:'a',workspaceId:'w',archivedAt:null}, b={id:'b',workspaceId:'w2',archivedAt:null};
  const first={entries:[{agent:a}],pageInfo:{nextCursor:'next'}};
  const second={entries:[{agent:b}],pageInfo:{nextCursor:null}};
  const subscription={subscribe(o){observer=o;return ()=>{detached++;};},release:async()=>{released++;}};
  const client={paseo:{agents:{subscribe(fn){listener=fn;return ()=>{listener=undefined;};},async list(o){return o.subscribe?{...first,subscription}:o.page?.cursor?second:first;}}},addComposerPill(x){const key=x.agentId; pills.set(key,x);return {remove(){pills.delete(key);}};},openPanel:(...args)=>opens.push(args)};
  return {client,pills,opens,emit:u=>listener?.(u),snapshot:()=>observer?.snapshot(first),counts:()=>({released,detached}),a,b};
}
test('pills cover paginated agents, navigate to the right agent and follow updates',async()=>{
 clearActiveThreadMapAgents();
 const f=fixture(), cleanup=registerComposerPills(f.client); await tick(); await tick();
 assert.deepEqual([...f.pills.keys()].sort(),['a','b']);
 f.pills.get('a').button.behavior.onPress();
 assert.deepEqual(f.opens,[['threadmap',{workspaceId:'w'}]]);
 assert.equal(getActiveThreadMapAgent('w'),'a');
 f.emit({kind:'upsert',agent:{...f.a,archivedAt:'now'}}); assert.equal(f.pills.has('a'),false);
 f.emit({kind:'upsert',agent:{id:'c',workspaceId:'w3'}}); assert.ok(f.pills.has('c'));
 f.emit({kind:'remove',agentId:'b'}); assert.equal(f.pills.has('b'),false);
 f.emit({kind:'upsert',agent:{id:'c'}}); assert.equal(f.pills.has('c'),false);
 cleanup(); await tick(); assert.deepEqual(f.counts(),{released:1,detached:1}); assert.equal(f.pills.size,0);
});
test('cleanup during initial request releases late subscription without registering pills',async()=>{
 const f=fixture(), list=f.client.paseo.agents.list; let resolve;
 f.client.paseo.agents.list=o=>o.subscribe?new Promise(r=>{resolve=()=>list(o).then(r);}):list(o);
 const cleanup=registerComposerPills(f.client); cleanup(); resolve(); await tick(); await tick();
 assert.equal(f.pills.size,0); assert.equal(f.counts().released,1);
});
test('updates arriving during pagination are applied after the snapshot',async()=>{
 const f=fixture(), list=f.client.paseo.agents.list; let resume;
 f.client.paseo.agents.list=o=>o.page?.cursor?new Promise(r=>{resume=()=>list(o).then(r);}):list(o);
 const cleanup=registerComposerPills(f.client); await tick(); f.emit({kind:'remove',agentId:'a'}); resume(); await tick(); await tick();
 assert.deepEqual([...f.pills.keys()],['b']); cleanup();
});
