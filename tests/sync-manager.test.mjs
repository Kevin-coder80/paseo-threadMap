import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { migrateAnchoredPositions, projectTimeline } = await import('../server/projector.ts');

function cards(epoch, texts) {
  return projectTimeline({ agentId: 'a', epoch, entries: texts.map((text, i) => ({ seqStart: i + 1, seqEnd: i + 1, item: { type: 'user_message', text } })), isLatestTurn: true, sessionCurrentModelId: null }).cards;
}

test('epoch anchor migration copies matching positions without mutating source', () => {
  const old = cards('old', ['one', 'two']);
  const next = cards('new', ['one', 'two']);
  const positions = { [old[0].cardId]: { x: 4, y: 9 } };
  const result = migrateAnchoredPositions(old, next, positions);
  assert.deepEqual(result[next[0].cardId], { x: 4, y: 9 });
  assert.notEqual(result[next[0].cardId], positions[old[0].cardId]);
  assert.equal(positions[next[0].cardId], undefined);
  assert.equal(result[next[1].cardId], undefined);
});

test('epoch anchor migration does not copy a position for changed content or another agent', () => {
  const old = cards('old', ['one']);
  const next = cards('new', ['changed']);
  const positions = { [old[0].cardId]: { x: 4, y: 9 } };
  assert.equal(migrateAnchoredPositions(old, next, positions)[next[0].cardId], undefined);
  const other = { ...cards('new', ['one'])[0], agentId: 'b', cardId: 'b:new:seq:1' };
  assert.equal(migrateAnchoredPositions(old, [other], positions)[other.cardId], undefined);
});


const { SyncManager } = await import('../server/sync-manager.ts');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(condition, message = 'timed out') {
  for (let i = 0; i < 200; i++) { if (condition()) return; await sleep(5); }
  assert.fail(message);
}
function fake(options = {}) {
  const agents = ['a','b'].map(id => ({ id, workspaceId:'w', title:id, provider:'pi', model:'m', status:'idle', updatedAt:'2026-01-01', archivedAt:null, activeTurn:null }));
  const epoch = {a:'e1',b:'e1'};
  const rows = {a:[{seqStart:1,seqEnd:1,turnId:'t1',item:{type:'user_message',text:'one'}}],b:[{seqStart:1,seqEnd:1,turnId:'b1',item:{type:'user_message',text:'other'}}]};
  const handlers = new Map(), calls = [], hooks = new Map(), releases = [], counts = { directory:0, timeline:0, cleared:[] };
  let directoryObserver, holdAfter;
  const directory = { ready:Promise.resolve({}), subscribe(o) { directoryObserver=o; return () => {directoryObserver=undefined}; }, async release(){releases.push('directory')} };
  const paseo = { hosts:{list:async()=>({self:{serverId:'threadmap-sync-test-host'}})}, agents:{
    list:async opts => { if(opts?.subscribe) { counts.directory++; return {subscription:directory,entries:agents.map(agent=>({agent})),pageInfo:{nextCursor:null}}; } return {entries:agents.map(agent=>({agent})),pageInfo:{nextCursor:null}}; },
    ref:id => ({ timeline:{
      subscribe(fn) { counts.timeline++; handlers.set(id,fn); const unsub=()=>{ releases.push(id); handlers.delete(id); }; unsub.ready=options.timelineReady ?? Promise.resolve(); return unsub; },
      async refetch(o) {
        calls.push({id,...o});
        if(o.direction==='after' && holdAfter) { const f=holdAfter; holdAfter=undefined; await f(); }
        let all=rows[id], selected;
        if(o.direction==='after') selected=all.filter(e=>e.seqEnd>o.cursor.seq).slice(0,1);
        else if(o.direction==='before') selected=all.filter(e=>e.seqStart<o.cursor.seq).slice(-o.limit);
        else selected=all.slice(-o.limit);
        const first=selected[0]?.seqStart, last=selected.at(-1)?.seqEnd;
        return {epoch:epoch[id],entries:selected,error:null,gap:false,staleCursor:o.cursor ? o.cursor.epoch!==epoch[id] : false,reset:false,hasOlder: first!==undefined && all.some(e=>e.seqEnd<first),hasNewer: last!==undefined && all.some(e=>e.seqStart>last),startCursor:first===undefined?null:{epoch:epoch[id],seq:first},endCursor:last===undefined?null:{epoch:epoch[id],seq:last}};
      }
    } })
  }};
  const manager = new SyncManager({ graceMs:25, throttleMs:5, clearCache:id=>counts.cleared.push(id), loadEdges:async()=>options.edges ?? [] });
  manager.attachHooks({addHook(name, fn){hooks.set(name,fn);return ()=>hooks.delete(name)}});
  function subscribe(agentId) { const abort = new AbortController(), events=[]; manager.subscribe({workspaceId:'w',...(agentId?{agentId}:{})},{paseo,signal:abort.signal,push:async e=>{events.push(structuredClone(e))}}); return {abort,events}; }
  return {agents,epoch,rows,handlers,calls,hooks,releases,counts,manager,subscribe, emit:(id,event)=>handlers.get(id)?.({agentId:id,event}), directoryUpdate:()=>directoryObserver?.update({}), hold:(fn)=>{holdAfter=fn}};
}
const item = (seq, text, turnId=`t${seq}`) => ({seqStart:seq,seqEnd:seq,turnId,item:{type:'user_message',text}});

test('watchers share subscriptions, remain alive during grace, and release/cache-clear once', async () => {
 const f=fake(); const a=f.subscribe('a'), b=f.subscribe('a');
 await until(()=>a.events.some(e=>e.type==='turn_upsert') && b.events.some(e=>e.type==='turn_upsert'));
 assert.equal(f.manager.watchers.size,1); assert.equal(f.counts.directory,1); assert.equal(f.counts.timeline,1);
 a.abort.abort(); b.abort.abort(); await sleep(10); assert.equal(f.releases.length,0);
 const c=f.subscribe('a'); await sleep(35); assert.equal(f.counts.directory,1); assert.equal(f.releases.length,0);
 c.abort.abort(); await until(()=>f.counts.cleared.length===1); assert.deepEqual(f.releases.sort(),['a','directory']); assert.deepEqual(f.counts.cleared,['w']);
 await f.manager.dispose(); assert.equal(f.hooks.size,0);
});

test('throttled updates are merged and filtered by agent', async () => {
 const f=fake(); const all=f.subscribe(), a=f.subscribe('a');
 await until(()=>f.handlers.size===2 && all.events.filter(e=>e.type==='turn_upsert').length===2);
 all.events.length=0; a.events.length=0; f.calls.length=0;
 f.rows.a.push(item(2,'new')); f.rows.b.push(item(2,'new b','b2'));
 for(let i=0;i<8;i++){f.emit('a',{type:'timeline'});f.emit('b',{type:'timeline'});}
 await until(()=>all.events.filter(e=>e.type==='turn_upsert').length===2);
 assert.equal(f.calls.filter(c=>c.direction==='after').length,2);
 assert.ok(a.events.every(e=>e.type==='sync_warning'||(e.type==='turn_upsert'?e.card.agentId==='a':e.type==='session_status'?e.session.agentId==='a':e.type==='edge_upsert'?e.edge.fromAgentId==='a'||e.edge.toAgentId==='a':true)));
 assert.equal(a.events.filter(e=>e.type==='turn_upsert').length,1);
 await f.manager.dispose();
});

test('initial sync of an idle historical session keeps the latest turn completed instead of streaming', async () => {
 const f=fake(); f.agents[0].status='idle';
 const s=f.subscribe('a'); await until(()=>s.events.some(e=>e.type==='turn_upsert'));
 const latest=s.events.filter(e=>e.type==='turn_upsert').at(-1).card;
 assert.equal(latest.turnStatus,'completed');
 await f.manager.dispose();
});

test('hooks route only active workspace, idle does not complete a turn, explicit after does', async () => {
 const f=fake(); const s=f.subscribe('a'); await until(()=>s.events.some(e=>e.type==='turn_upsert'));
 const agent={id:'a',workspaceId:'w'}; const other={id:'a',workspaceId:'other'};
 s.events.length=0; f.calls.length=0; await f.hooks.get('agent.turn.before')({agent:other,turnId:'t1'}); await sleep(20); assert.equal(f.calls.length,0);
 await f.hooks.get('agent.turn.before')({agent,turnId:'t1'});
 await f.hooks.get('agent.permission.before')({agent,request:{}}); await f.hooks.get('agent.permission.after')({agent,requestId:'x',resolution:{}});
 f.agents[0].status='idle'; f.agents[0].title='changed'; f.agents[0].archivedAt='date'; await f.hooks.get('agent.archive.after')({agent,archivedAt:'date'});
 await until(()=>s.events.some(e=>e.type==='session_status' && e.session.isArchived));
 assert.ok(!s.events.some(e=>e.type==='turn_upsert'&&e.card.turnStatus==='completed'));
 await f.hooks.get('agent.turn.after')({agent,turnId:'t1',outcome:{kind:'completed'}});
 await until(()=>s.events.some(e=>e.type==='turn_upsert'&&e.card.turnStatus==='completed'));
 await f.manager.dispose();
});

test('replacement resets and rewind retires precisely disappeared cards', async () => {
 const f=fake(), s=f.subscribe('a'); await until(()=>s.events.some(e=>e.type==='turn_upsert')); s.events.length=0;
 f.rows.a.push(item(2,'two')); f.emit('a',{type:'timeline'}); await until(()=>s.events.some(e=>e.type==='turn_upsert'&&e.card.providerTurnId==='t2'));
 s.events.length=0; f.rows.a.pop(); f.emit('a',{type:'timeline'}); await until(()=>s.events.some(e=>e.type==='turn_retire'));
 assert.deepEqual(s.events.find(e=>e.type==='turn_retire').cardIds,['a:e1:tid:t2']);
 s.events.length=0; f.epoch.a='e2'; f.rows.a=[item(1,'one')]; f.emit('a',{type:'replacement',epoch:'e2'});
 await until(()=>s.events.some(e=>e.type==='turn_upsert'&&e.card.epoch==='e2'));
 assert.equal(s.events.filter(e=>e.type==='agent_epoch_reset').length,1); assert.deepEqual(s.events.find(e=>e.type==='turn_retire').cardIds,['a:e1:tid:t1']);
 await f.manager.dispose();
});

test('subscription restoration paginates after cursor while buffering live notifications without duplicates', async () => {
 const f=fake(), s=f.subscribe('a'); await until(()=>s.events.some(e=>e.type==='turn_upsert')); s.events.length=0; f.calls.length=0;
 f.rows.a.push(item(2,'two'),item(3,'three'));
 let release; const gate=new Promise(r=>release=r); f.hold(()=>gate);
 f.emit('a',{type:'subscription_restored'}); await until(()=>f.calls.some(c=>c.direction==='after'));
 f.rows.a.push(item(4,'four')); f.emit('a',{type:'timeline'}); release();
 await until(()=>s.events.filter(e=>e.type==='turn_upsert').some(e=>e.card.providerTurnId==='t4'));
 await sleep(40);
 const ids=s.events.filter(e=>e.type==='turn_upsert').map(e=>e.card.cardId);
 assert.deepEqual(ids.sort(),['a:e1:tid:t2','a:e1:tid:t3','a:e1:tid:t4']);
 assert.ok(f.calls.filter(c=>c.direction==='after').length>=3); assert.deepEqual(f.calls.find(c=>c.direction==='after').cursor,{epoch:'e1',seq:1});
 assert.ok(!s.events.some(e=>e.type==='agent_epoch_reset'||e.type==='turn_retire'));
 await f.manager.dispose();
});


test('cleanup waits for timeline readiness before calling unsubscribe', async () => {
 let ready; const gate=new Promise(r=>ready=r); const f=fake({timelineReady:gate}); const s=f.subscribe('a');
 await until(()=>f.handlers.has('a')); s.abort.abort(); await sleep(35);
 assert.ok(!f.releases.includes('a')); ready(); await until(()=>f.counts.cleared.length===1);
 assert.ok(f.releases.includes('a')); await f.manager.dispose();
});

test('root subscription streams only its own timeline and outgoing branch links', async () => {
 const edge=(id,from,to)=>({edgeId:id,kind:'branch',fromAgentId:from,toAgentId:to,fromCardId:from+'-card',toCardId:to+'-card',branchMode:'context_branch',evidenceSource:'lineage'});
 const f=fake({edges:[edge('incoming','p','a'),edge('outgoing','a','b'),edge('grandchild','b','c'),edge('unrelated','x','y')]});
 for (const id of ['c','p','x','y']) { f.agents.push({...f.agents[0],id}); f.epoch[id]='e1'; f.rows[id]=[item(1,id,id+'1')]; }
 const s=f.subscribe('a');
 await until(()=>s.events.some(e=>e.type==='turn_upsert'&&e.card.agentId==='a'));
 assert.deepEqual(s.events.filter(e=>e.type==='edge_upsert').map(e=>e.edge.edgeId),['outgoing']);
 assert.deepEqual([...f.handlers.keys()],['a']);
 assert.ok(s.events.filter(e=>e.type==='turn_upsert').every(e=>e.card.agentId==='a'));
 await f.manager.dispose();
});

test('stale reconnect cursor triggers a reset followed by authoritative reprojection', async () => {
 const f=fake(), s=f.subscribe('a'); await until(()=>s.events.some(e=>e.type==='turn_upsert')); s.events.length=0;
 f.epoch.a='e2'; f.rows.a=[item(1,'changed')]; f.emit('a',{type:'subscription_restored'});
 await until(()=>s.events.some(e=>e.type==='turn_upsert'&&e.card.epoch==='e2'));
 assert.ok(f.calls.some(c=>c.direction==='after'&&c.cursor.epoch==='e1'));
 assert.equal(s.events.filter(e=>e.type==='agent_epoch_reset').length,1);
 assert.ok(s.events.some(e=>e.type==='turn_retire'&&e.cardIds.includes('a:e1:tid:t1'))); await f.manager.dispose();
});
