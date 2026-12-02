import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { workspaceDataDir, readPreviewIndex, writePreviewIndex, emptyL1MetaStore } = await import('../server/storage.ts');

test('L2 atomic write, permissions, isolated paths and corrupt-file fallback', async () => {
  const root = await mkdtemp(join(tmpdir(), 'threadmap-'));
  try {
    const dir = workspaceDataDir('../host', '../workspace', root);
    assert.notEqual(dir, workspaceDataDir('host', '../workspace', root));
    assert.ok(dir.startsWith(root + '/'));
    assert.equal(await readPreviewIndex('../host', '../workspace', root), null);
    const index = { schemaVersion: 1, cards: [] };
    await writePreviewIndex('../host', '../workspace', index, root);
    assert.deepEqual(await readPreviewIndex('../host', '../workspace', root), index);
    const path = join(dir, 'preview-index.v1.json');
    assert.equal((await stat(dir)).mode & 0o777, 0o700);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(dir), ['preview-index.v1.json']);
    await writeFile(path, '{broken');
    assert.equal(await readPreviewIndex('../host', '../workspace', root), null);
    await writePreviewIndex('../host', '../workspace', index, root);
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), index);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('default L1 store has no layout or lineage', async () => {
  assert.deepEqual(await emptyL1MetaStore.read('h', 'w'), {layout: {positions: {}, collapsedCardIds: []}, camera: null, branchEdges: [], metaRevision: 0, metaHealth: 'ok'});
});

const { getWorkspaceGraph, loadOlderTurns } = await import('../server/index-loader.ts');
const { getTurnDetail, DetailCache } = await import('../server/detail-loader.ts');
const entry = (seq, type, data={}, turnId=`t${Math.ceil(seq/2)}`) => ({seqStart:seq,seqEnd:seq,turnId,item:{type,...data}});
function mock() {
  const calls=[];
  const agents=['a','b','c','arch'].map((id,i)=>({id, workspaceId:'w', title:id, provider:'pi',model:'m',status:'idle',updatedAt:`2026-01-0${4-i}`,archivedAt:id==='arch'?'date':null,...(id==='b'?{parent:'a'}:{})}));
  const pages={}; for(const a of agents) pages[a.id]=Array.from({length:6},(_,i)=>entry(i+1,i%2?'assistant_message':'user_message',{text:`${a.id}-${i+1}`}));
  const paseo={hosts:{list:async()=>({self:{serverId:'host'}})},agents:{list:async()=>({entries:agents.map(agent=>({agent})),pageInfo:{nextCursor:null}}),ref:(id)=>({refresh:async()=>({agent:agents.find(a=>a.id===id)}),timeline:{refetch:async opts=>{calls.push([id,opts]); const all=pages[id]; const selected=opts.direction==='tail'?all.slice(-4):all.filter(e=>e.seqEnd<opts.cursor.seq).slice(-opts.limit); const first=selected[0]?.seqStart; return {epoch:'epoch-1',entries:selected,error:null,gap:false,staleCursor:false,reset:false,hasOlder:first>1,startCursor:first?{epoch:'epoch-1',seq:first}:null};}}})}};
  return {ctx:{paseo},agents,pages,calls};
}
test('graph priority, archive filter, three sessions, paging and unknown parent', async()=>{
  const root=await mkdtemp(join(tmpdir(),'tm-')); try { const m=mock(); const g=await getWorkspaceGraph({workspaceId:'w',priorityAgentId:'c'},m.ctx,{baseDir:root});
    assert.equal(m.calls[0][0],'c'); assert.deepEqual(g.sessions.map(s=>s.agentId),['c','a','b']); assert.equal(g.cards.length,6); assert.equal(g.edges.filter(e=>e.kind==='sequential').length,3);
    assert.ok(g.sessions.every(s=>s.hasOlderHistory&&s.olderCursor.seq===3)); assert.equal(g.edges.filter(e=>e.kind==='session_parent_unknown_turn').length,1);
    const older=await loadOlderTurns({workspaceId:'w',agentId:'a',cursor:g.sessions[1].olderCursor,limit:10},m.ctx,{baseDir:root}); assert.equal(older.cards.length,1); assert.equal(older.hasOlder,false);
    await assert.rejects(loadOlderTurns({workspaceId:'w',agentId:'missing',cursor:{epoch:'epoch-1',seq:3},limit:10},m.ctx,{baseDir:root}),{code:'HISTORY_UNAVAILABLE'});
  } finally {await rm(root,{recursive:true,force:true});}
});
test('wholeTurns unsupported fallback and abort',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {const m=mock(), original=m.ctx.paseo.agents.ref; m.ctx.paseo.agents.ref=id=>{const ref=original(id), f=ref.timeline.refetch; ref.timeline.refetch=async o=>{if(o.wholeTurns) throw Error('wholeTurns unsupported'); return f(o);};return ref;};
 const graph=await getWorkspaceGraph({workspaceId:'w'},m.ctx,{baseDir:root}); assert.equal(graph.cards.length,6); const controller=new AbortController();controller.abort(); await assert.rejects(getWorkspaceGraph({workspaceId:'w'},m.ctx,{baseDir:root,signal:controller.signal}),{name:'AbortError'});
 } finally {await rm(root,{recursive:true,force:true});}
});
test('detail text, deduplicated tools, bounded output, rich blocks and epoch mismatch',async()=>{
 const m=mock(); m.pages.a=[entry(1,'user_message',{text:'question',images:[{}]},'t'),entry(2,'tool_call',{callId:'call',name:'shell',status:'running',detail:{type:'shell',command:'pwd'}},'t'),entry(3,'tool_call',{callId:'call',name:'shell',status:'completed',detail:{type:'shell',command:'pwd',output:'x'.repeat(9000)}},'t'),entry(4,'plugin',{kind:'gen-ui'},'t'),entry(5,'compaction',{},'t'),entry(6,'todo',{items:[]},'t'),entry(7,'assistant_message',{text:'answer'},'t')];
 const input={workspaceId:'w',agentId:'a',cardId:'id',epoch:'epoch-1',seqStart:1,seqEnd:7}; const result=await getTurnDetail(input,m.ctx,{cache:new DetailCache()}); assert.equal(result.userContent,'question');assert.equal(result.assistantContent,'answer');assert.equal(result.tools.length,1);assert.equal(result.tools[0].truncated,true);assert.equal(result.tools[0].outputSummary.length,8192);assert.deepEqual(result.richBlocks.map(b=>b.kind),['images','plugin','compaction','todo']);
 const mismatch=await getTurnDetail({...input,epoch:'old'},m.ctx,{cache:new DetailCache()});assert.equal(mismatch.isPartial,true);assert.match(mismatch.unavailableReason,/版本/);
});
test('LRU entry and byte limits evict least recently used',()=>{
 const val=x=>({userContent:x,assistantContent:'',tools:[],richBlocks:[],isPartial:false}); const c=new DetailCache(10000,2);c.set('a','w',val('a'));c.set('b','w',val('b'));c.get('a');c.set('c','w',val('c'));assert.equal(c.get('b'),undefined);assert.ok(c.get('a'));c.clear('w');assert.equal(c.get('a'),undefined);
 const small=new DetailCache(160,128);small.set('a','w',val('x'.repeat(20)));small.set('b','w',val('y'.repeat(20)));assert.equal(small.get('a'),undefined);assert.ok(small.get('b'));
});
