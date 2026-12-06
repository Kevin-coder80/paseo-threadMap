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
const { workspaceDataDir, readPreviewIndex, writePreviewIndex, emptyL1MetaStore, FileL1MetaStore } = await import('../server/storage.ts');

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
test('agent graph fetches only the current session and keeps outgoing active branch links', async () => {
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {
  const m=mock(); let lists=0; m.ctx.paseo.agents.list=async()=>{ lists++; throw Error('must not list agents'); };
  const outgoing={edgeId:'out',kind:'branch',fromCardId:'a:old-epoch:tid:t2',toCardId:'child',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'lineage',sourceTurnOrder:2};
  const incoming={...outgoing,edgeId:'in',fromAgentId:'b',toAgentId:'a'};
  const l1={read:async()=>({layout:{positions:{},collapsedCardIds:[]},camera:null,branchEdges:[outgoing,incoming],metaRevision:0,metaHealth:'ok'})};
  const g=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root,l1});
  assert.equal(lists,0); assert.deepEqual(m.calls.map(c=>c[0]),['a','a']); assert.deepEqual(g.sessions.map(s=>s.agentId),['a']); assert.deepEqual([...new Set(g.cards.map(c=>c.agentId))],['a']);
  // Remaps stale pre-restart fromCardId using sourceTurnOrder so the parent card keeps its branch badge.
  assert.deepEqual(g.edges.filter(e=>e.kind==='branch'),[{...outgoing,fromCardId:'a:epoch-1:tid:t2'}]);
  assert.ok(g.edges.every(e=>e.kind==='branch'||e.kind==='sequential'));
  const other=await getWorkspaceGraph({workspaceId:'other',agentId:'a'},m.ctx,{baseDir:root,l1}); assert.equal(other.cards.length,0); assert.equal(m.calls.length,2);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('single agent canvas does not inject child branch cards while keeping jump link',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {
  const m=mock(); m.pages.b=[]; m.agents.find(a=>a.id==='b').title='新问题';
  const edge={edgeId:'e',kind:'branch',fromCardId:'a:epoch-1:tid:t1',toCardId:'b:root',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'lineage'};
  const l1={read:async()=>({layout:{positions:{},collapsedCardIds:[]},camera:null,branchEdges:[edge],metaRevision:0,metaHealth:'ok'})};
  const graph=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root,l1});
  assert.equal(graph.cards.some(c=>c.agentId==='b'),false);
  assert.equal(graph.edges.find(e=>e.edgeId==='e').toAgentId,'b');
  const { WorkspaceGraphSchema } = await import('../shared/models.ts'); assert.equal(WorkspaceGraphSchema.safeParse(graph).success,true);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('single agent reads scoped layout but retains workspace branch lineage',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {
  const m=mock(), store=new FileL1MetaStore(root);
  const edge={edgeId:'e',kind:'branch',fromCardId:'source',toCardId:'child',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'lineage'};
  await store.savePatch('host','w',0,{positions:{legacy:{x:9,y:9}},camera:{x:9,y:9,zoom:1}}); await store.addBranchEdge('host','w',edge);
  await store.savePatch('host','w',0,{positions:{own:{x:1,y:2}},camera:{x:3,y:4,zoom:0.5}},'a');
  const graph=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root});
  assert.deepEqual(graph.layout.positions,{own:{x:1,y:2}}); assert.deepEqual(graph.camera,{x:3,y:4,zoom:0.5}); assert.equal(graph.metaRevision,1); assert.deepEqual(graph.edges.filter(e=>e.kind==='branch'),[edge]);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('single agent reads and deduplicates all pages before projecting consecutive turns',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {
  const m=mock(); m.pages.a=Array.from({length:450},(_,i)=>entry(i+1,i%2?'assistant_message':'user_message',{text:`内容${i+1}`}));
  const original=m.ctx.paseo.agents.ref; m.ctx.paseo.agents.ref=id=>{const ref=original(id); ref.timeline.refetch=async o=>{ m.calls.push([id,o]); const all=m.pages[id], end=o.direction==='tail'?all.length:o.cursor.seq; const start=Math.max(0,end-200); const rows=all.slice(start,end); return {epoch:'epoch-1',entries:rows,error:null,gap:false,staleCursor:false,reset:false,hasOlder:start>0,startCursor:rows.length?{epoch:'epoch-1',seq:rows[0].seqStart}:null}; }; return ref;};
  const graph=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root});
  assert.equal(m.calls.length,3); assert.ok(m.calls.every(([id,o])=>id==='a'&&o.limit===200)); assert.equal(graph.cards.length,225); assert.deepEqual(graph.cards.map(c=>c.displayOrder),Array.from({length:225},(_,i)=>i)); assert.equal(graph.cards[0].seqStart,1); assert.equal(graph.cards.at(-1).seqEnd,450); assert.equal(graph.edges.filter(e=>e.kind==='sequential').length,224); assert.equal(graph.sessions[0].hasOlderHistory,false);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('single agent pagination stops at 25 pages and exposes the remaining cursor',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {
  const m=mock(); const original=m.ctx.paseo.agents.ref; m.ctx.paseo.agents.ref=id=>{const ref=original(id); ref.timeline.refetch=async o=>{m.calls.push([id,o]); const start=o.direction==='tail'?5001:o.cursor.seq-200; return {epoch:'epoch-1',entries:[entry(start,'user_message',{text:'内容'},`t${start}`)],error:null,gap:false,staleCursor:false,reset:false,hasOlder:true,startCursor:{epoch:'epoch-1',seq:start}};}; return ref;};
  const g=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root}); assert.equal(m.calls.length,25); assert.equal(g.sessions[0].hasOlderHistory,true); assert.equal(g.sessions[0].olderCursor.seq,201); assert.equal(g.cards.length,25);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('single agent pagination rejects changing epochs and stalled cursors',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {
  for(const failure of ['epoch','cursor']) { const m=mock(), original=m.ctx.paseo.agents.ref; m.ctx.paseo.agents.ref=id=>{const ref=original(id); ref.timeline.refetch=async o=>{const first=o.direction==='tail'; return {epoch:!first&&failure==='epoch'?'other':'epoch-1',entries:[entry(first?10:9,'user_message',{text:'内容'})],error:null,gap:false,staleCursor:false,reset:false,hasOlder:true,startCursor:{epoch:'epoch-1',seq:first?10:failure==='cursor'?10:9}};};return ref;}; await assert.rejects(getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root}),{code:'HISTORY_UNAVAILABLE'}); }
 } finally {await rm(root,{recursive:true,force:true});}
});
test('wholeTurns unsupported fallback and abort',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-')); try {const m=mock(), original=m.ctx.paseo.agents.ref; m.ctx.paseo.agents.ref=id=>{const ref=original(id), f=ref.timeline.refetch; ref.timeline.refetch=async o=>{if(o.wholeTurns) throw Error('wholeTurns unsupported'); return f(o);};return ref;};
 const graph=await getWorkspaceGraph({workspaceId:'w'},m.ctx,{baseDir:root}); assert.equal(graph.cards.length,6); const controller=new AbortController();controller.abort(); await assert.rejects(getWorkspaceGraph({workspaceId:'w'},m.ctx,{baseDir:root,signal:controller.signal}),{name:'AbortError'});
 } finally {await rm(root,{recursive:true,force:true});}
});
test('detail text, deduplicated tools, bounded output, rich blocks and epoch mismatch',async()=>{
 const m=mock(); m.pages.a=[entry(1,'user_message',{text:'question',images:[{}]},'t'),entry(2,'tool_call',{callId:'call',name:'shell',status:'running',detail:{type:'shell',command:'pwd'}},'t'),entry(3,'tool_call',{callId:'call',name:'shell',status:'completed',detail:{type:'shell',command:'pwd',output:'x'.repeat(9000)}},'t'),entry(4,'plugin',{kind:'gen-ui'},'t'),entry(5,'compaction',{},'t'),entry(6,'compaction',{},'t'),entry(7,'todo',{items:[]},'t'),entry(8,'assistant_message',{text:'answer'},'t')];
 const input={workspaceId:'w',agentId:'a',cardId:'id',epoch:'epoch-1',seqStart:1,seqEnd:8}; const result=await getTurnDetail(input,m.ctx,{cache:new DetailCache()}); assert.equal(result.userContent,'question');assert.equal(result.assistantContent,'answer');assert.equal(result.tools.length,1);assert.equal(result.tools[0].truncated,true);assert.equal(result.tools[0].outputSummary.length,8192);assert.deepEqual(result.richBlocks.map(b=>b.kind),['images','plugin','compaction','todo']);
 const mismatch=await getTurnDetail({...input,epoch:'old'},m.ctx,{cache:new DetailCache()});assert.equal(mismatch.isPartial,true);assert.match(mismatch.unavailableReason,/版本/);
});
test('detail reconstructs genui-text and genui-block plugin items into assistantContent',async()=>{
 const m=mock();
 m.pages.a=[
  entry(1,'user_message',{text:'看报表'},'t'),
  {seqStart:2,seqEnd:2,turnId:'t',item:{type:'plugin',kind:'genui-text',version:1,data:{text:'结果如下：',phase:'complete'}}},
  {seqStart:3,seqEnd:3,turnId:'t',item:{type:'plugin',kind:'genui-block',version:1,data:{language:'ui',code:'Card("汇总",[Metric("总数","42")])',complete:true}}},
 ];
 const result=await getTurnDetail({workspaceId:'w',agentId:'a',cardId:'id',epoch:'epoch-1',seqStart:1,seqEnd:3},m.ctx,{cache:new DetailCache()});
 assert.equal(result.assistantContent,'结果如下：\n```ui\nCard("汇总",[Metric("总数","42")])\n```');
 assert.equal(result.hasGenUiPlugin,true);
 assert.deepEqual(result.richBlocks,[]);
});
test('detail separates inherited badge from clean user question',async()=>{
 const m=mock(); m.pages.a=[entry(1,'user_message',{text:'> 📎 已继承前 2 轮对话上下文\n\n你好'},'t'),entry(2,'assistant_message',{text:'回答'},'t')];
 const result=await getTurnDetail({workspaceId:'w',agentId:'a',cardId:'id',epoch:'epoch-1',seqStart:1,seqEnd:2},m.ctx,{cache:new DetailCache()});
 assert.equal(result.userContent,'你好'); assert.deepEqual(result.richBlocks,[{kind:'inherited_context',summary:'📎 已继承前 2 轮对话上下文'}]);
});
test('detail finds adjacent standalone inherited plugin notice without reporting rich content',async()=>{
 const m=mock(); m.pages.a=[{seqStart:1,seqEnd:1,item:{type:'plugin',id:'notice',pluginId:'paseo-threadmap',kind:'inherited-context',version:1,data:{summary:'📎 已继承前 2 轮对话上下文',includedTurns:2}}},entry(2,'user_message',{text:'你好'},'t'),entry(3,'assistant_message',{text:'回答'},'t')];
 const result=await getTurnDetail({workspaceId:'w',agentId:'a',cardId:'id',epoch:'epoch-1',seqStart:2,seqEnd:3},m.ctx,{cache:new DetailCache()});
 assert.equal(result.userContent,'你好'); assert.deepEqual(result.richBlocks,[{kind:'inherited_context',summary:'📎 已继承前 2 轮对话上下文'}]);
});
test('detail loads user uploaded images and assistant/tool generated images as renderable URIs',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tm-img-'));
 try{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0WQAAAAASUVORK5CYII=','base64');
  const userImg=join(dir,'upload.png'), genImg=join(dir,'generated.png');
  await writeFile(userImg,png); await writeFile(genImg,png);
  const m=mock();
  m.pages.a=[
    entry(1,'user_message',{text:'看看图',images:[{id:'u1',fileName:'upload.png',mimeType:'image/png',size:png.length,path:userImg}]},'t'),
    entry(2,'tool_call',{callId:'img1',name:'image-generator',status:'completed',detail:{type:'unknown',output:`saved to ${genImg}`}},'t'),
    entry(3,'assistant_message',{text:'![远端图](https://example.com/a.png)'},'t'),
  ];
  const result=await getTurnDetail({workspaceId:'w',agentId:'a',cardId:'id',epoch:'epoch-1',seqStart:1,seqEnd:3},m.ctx,{cache:new DetailCache()});
  assert.equal(result.images?.length,3);
  assert.equal(result.images[0].source,'user'); assert.ok(result.images[0].uri.startsWith('data:image/png;base64,')); assert.equal(result.images[0].fileName,'upload.png');
  assert.equal(result.images[1].source,'assistant'); assert.ok(result.images[1].uri.startsWith('data:image/png;base64,'));
  assert.equal(result.images[2].source,'assistant'); assert.equal(result.images[2].uri,'https://example.com/a.png'); assert.equal(result.images[2].alt,'远端图');
 }finally{ await rm(dir,{recursive:true,force:true}); }
});
test('archived child branch edge is omitted from active graph so branch count decrements',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tm-archived-branch-'));
 try{
  const m=mock();
  const l1=new FileL1MetaStore(dir);
  await l1.addBranchEdge('host','w',{edgeId:'b1',kind:'branch',fromCardId:'a:epoch-1:tid:t1',toCardId:'b:root',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'plugin_branch_create'});
  await l1.addBranchEdge('host','w',{edgeId:'b2',kind:'branch',fromCardId:'a:epoch-1:tid:t1',toCardId:'arch:root',fromAgentId:'a',toAgentId:'arch',branchMode:'context_branch',evidenceSource:'plugin_branch_create'});
  const active=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:dir,l1});
  assert.deepEqual(active.edges.filter(e=>e.kind==='branch').map(e=>e.toAgentId),['b']);
  const all=await getWorkspaceGraph({workspaceId:'w',agentId:'a',includeArchived:true},m.ctx,{baseDir:dir,l1});
  assert.deepEqual(all.edges.filter(e=>e.kind==='branch').map(e=>e.toAgentId).sort(),['arch','b']);
 }finally{ await rm(dir,{recursive:true,force:true}); }
});
test('LRU entry and byte limits evict least recently used',()=>{
 const val=x=>({userContent:x,assistantContent:'',tools:[],richBlocks:[],isPartial:false}); const c=new DetailCache(10000,2);c.set('a','w',val('a'));c.set('b','w',val('b'));c.get('a');c.set('c','w',val('c'));assert.equal(c.get('b'),undefined);assert.ok(c.get('a'));c.clear('w');assert.equal(c.get('a'),undefined);
 const small=new DetailCache(160,128);small.set('a','w',val('x'.repeat(20)));small.set('b','w',val('y'.repeat(20)));assert.equal(small.get('a'),undefined);assert.ok(small.get('b'));
});
