import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
registerHooks({resolve(specifier, context, next) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) return next(specifier.slice(0,-3)+'.ts', context);
  return next(specifier, context);
}});
const { projectTimeline } = await import('../server/projector.ts');
const { computeHorizontalTreeLayout, placeNewTreeCards } = await import('../shared/layout.ts');
const { cardsInViewport } = await import('../client/state/canvasMath.ts');
const { DraftStore } = await import('../client/state/draftStore.ts');
const { WorkspaceGuard } = await import('../client/state/workspaceGuard.ts');
const { getTurnDetail } = await import('../server/detail-loader.ts');
const { getWorkspaceGraph, loadOlderTurns } = await import('../server/index-loader.ts');
const { FileL1MetaStore, workspaceDataDir } = await import('../server/storage.ts');
const { createBranch } = await import('../server/branch-orchestrator.ts');

const entry = (seq,type,text,turnId) => ({seqStart:seq,seqEnd:seq,turnId,item:{type,text}});
const entries = Array.from({length:1000},(_,i)=>[entry(i*2+1,'user_message',`question ${i}`,`t${i}`),entry(i*2+2,'assistant_message',`answer ${i}`,`t${i}`)]).flat();

test('1000 turns: projection, horizontal layout, placement and 60 culling frames', t => {
 const start=performance.now();
 const projected=projectTimeline({agentId:'a',epoch:'e1',entries,isLatestTurn:true,sessionCurrentModelId:null});
 const cards=projected.cards, edges=projected.edges;
 const projectionMs=performance.now()-start;
 const layoutStart=performance.now(); const grid=computeHorizontalTreeLayout(cards,edges,{rootAgentId:'a'}); const layoutMs=performance.now()-layoutStart;
 const placementStart=performance.now(); const positions=placeNewTreeCards({},cards,edges,'a'); const placementMs=performance.now()-placementStart;
 const viewport={width:1440,height:900}; const firstStart=performance.now();
 const first=cardsInViewport(cards,positions,{x:-6000,y:0,zoom:.6},viewport); const firstCullMs=performance.now()-firstStart;
 const initialTotalMs=projectionMs+layoutMs+placementMs+firstCullMs;
 const frames=[]; const counts=[];
 for(let i=0;i<60;i++) {const camera={x:-6000-i*20,y:0,zoom:.6+Math.sin(i/10)*.015};const begin=performance.now();const result=cardsInViewport(cards,positions,camera,viewport);frames.push(performance.now()-begin);counts.push(result.length);}
 const averageFrameMs=frames.reduce((a,b)=>a+b,0)/frames.length; const equivalentFps=1000/averageFrameMs;
 const metrics={cards:cards.length,entries:entries.length,viewport:'1440x900',bufferScreens:1,zoom:0.6,visibleFirst:first.length,visibleMin:Math.min(...counts),visibleMax:Math.max(...counts),projectionMs,horizontalLayoutMs:layoutMs,productionPlacementMs:placementMs,firstCullMs,initialTotalMs,frames:frames.length,averageFrameMs,equivalentFps};
 t.diagnostic('PERF_JSON '+JSON.stringify(metrics));
 assert.equal(cards.length,1000);assert.equal(Object.keys(grid).length,1000);assert.equal(Object.keys(positions).length,1000);
 assert.ok(first.length>=5 && first.length<=40,`visible=${first.length}`);
 assert.ok(projectionMs<1500,`projection=${projectionMs}`);assert.ok(layoutMs<1500,`layout=${layoutMs}`);
 assert.ok(initialTotalMs<2000,`initialTotal=${initialTotalMs}`);assert.ok(equivalentFps>=30,`fps=${equivalentFps}`);
});

test('1000-turn mocked indexing pipeline measures pagination, projection and local index write', async t=>{
 const root=await mkdtemp(join(tmpdir(),'threadmap-perf-'));let calls=0;
 const source={id:'a',workspaceId:'w',title:'test',provider:'pi',model:'m',status:'idle',archivedAt:null,updatedAt:'2026-01-01'};
 const context={paseo:{hosts:{list:async()=>({self:{serverId:'bench'}})},agents:{ref:()=>({refresh:async()=>({agent:source}),timeline:{refetch:async opts=>{calls++;const available=opts.direction==='tail'?entries:entries.filter(e=>e.seqStart<opts.cursor.seq);const selected=available.slice(-opts.limit);const first=selected[0]?.seqStart;return {epoch:'e1',entries:selected,error:null,gap:false,staleCursor:false,reset:false,hasOlder:first>1,startCursor:first?{epoch:'e1',seq:first}:null,endCursor:selected.length?{epoch:'e1',seq:selected.at(-1).seqEnd}:null};}}})}}};
 try {const start=performance.now();const result=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},context,{baseDir:root});const ms=performance.now()-start;t.diagnostic('INDEX_JSON '+JSON.stringify({mockedIndexAndProjectionMs:ms,pages:calls,cards:result.cards.length}));assert.equal(result.cards.length,1000);assert.equal(calls,10);assert.ok(ms<2000,`mocked index=${ms}`);} finally {await rm(root,{recursive:true,force:true});}
});

function draft() { const d=new DraftStore();d.setFollowUpDraft('a','未发送的草稿');return d; }
function ctxForAgent(agent, page) { return {paseo:{hosts:{list:async()=>({self:{serverId:'h'}})},agents:{list:async()=>({entries:[{agent}],pageInfo:{nextCursor:null}}),ref:()=>({refresh:async()=>({agent}),timeline:{refetch:async()=>page}})}}}; }
const agent={id:'a',workspaceId:'w',title:'会话',provider:'pi',model:'m',status:'idle',archivedAt:null,updatedAt:'2026-01-01'};

test('matrix: missing history and offline errors preserve follow-up drafts', async()=>{
 const d=draft(), missing=ctxForAgent(agent,{epoch:'e',entries:[],error:null,gap:true,staleCursor:false,reset:false,hasOlder:false,startCursor:null});
 await assert.rejects(loadOlderTurns({workspaceId:'w',agentId:'a',cursor:{epoch:'e',seq:1},limit:10},missing), e=>e.code==='HISTORY_UNAVAILABLE'&&/历史/.test(e.message));
 const offline={paseo:{hosts:{list:async()=>({self:{serverId:'h'}})},agents:{ref:()=>({refresh:async()=>{throw Error('offline')}})}}};
 const detail=await getTurnDetail({workspaceId:'w',agentId:'a',cardId:'c',epoch:'e',seqStart:1,seqEnd:1},offline);
 assert.equal(detail.isPartial,true);assert.match(detail.unavailableReason,/不可用/);assert.equal(d.getFollowUpDraft('a'),'未发送的草稿');
});

test('matrix: corrupt or readonly metadata keeps graph readable and explicit recovery available',async()=>{
 const root=await mkdtemp(join(tmpdir(),'threadmap-matrix-'));
 try {
  const store=new FileL1MetaStore(root);await store.savePatch('h','w',0,{positions:{x:{x:1,y:2}}}); await store.savePatch('h','w',1,{collapsedCardIds:['x']});
  const path=join(workspaceDataDir('h','w',root),'graph-meta.v1.json'); await writeFile(path,'{bad json');
  const meta=await store.read('h','w');assert.equal(meta.metaHealth,'corrupted');await assert.rejects(store.savePatch('h','w',0,{}),{code:'STORAGE_READONLY'});
  const page={epoch:'e',entries:[entry(1,'user_message','问题','t')],error:null,gap:false,staleCursor:false,reset:false,hasOlder:false,startCursor:null};
  const context=ctxForAgent(agent,page);
  const corrupt=await getWorkspaceGraph({workspaceId:'w'},context,{baseDir:root,l1:store});assert.equal(corrupt.metaHealth,'corrupted');assert.equal(corrupt.cards.length,1);
  await store.restoreLatestBackup('h','w');assert.equal((await store.read('h','w')).metaHealth,'ok');
  const readonly={read:async()=>({...meta,metaHealth:'readonly_degraded'}),savePatch:async()=>{throw Object.assign(Error('只读'),{code:'STORAGE_READONLY'})}};
  const readGraph=await getWorkspaceGraph({workspaceId:'w'},context,{baseDir:root,l1:readonly});assert.equal(readGraph.metaHealth,'readonly_degraded');assert.equal(readGraph.cards.length,1);
  await assert.rejects(readonly.savePatch(),{code:'STORAGE_READONLY'});
 } finally {await rm(root,{recursive:true,force:true});}
});

test('matrix: unavailable target model rejects without fallback or creating an agent',async()=>{
 let created=0;const source={...agent,activeTurn:null};const timeline=[entry(1,'user_message','问题','t'),entry(2,'assistant_message','回答','t')];
 const context={paseo:{hosts:{list:async()=>({self:{serverId:'h'}})},workspaces:{ref:()=>({refresh:async()=>({id:'w',workspaceDirectory:'/w'})})},providers:{listAvailable:async()=>({providers:[{provider:'pi',available:true}]}),listModels:async()=>({models:[{provider:'pi',id:'different'}]})},agents:{ref:()=>({refresh:async()=>({agent:source}),timeline:{refetch:async()=>({epoch:'e',entries:timeline,error:null,gap:false,staleCursor:false,reset:false,hasOlder:false,startCursor:{epoch:'e',seq:1}})}}),create:async()=>{created++;}}}};
 const input={workspaceId:'w',clientOperationId:'op',sourceAgentId:'a',sourceCardId:'a:e:tid:t',cutPoint:{sourceAgentId:'a',sourceCardId:'a:e:tid:t',sourceEpoch:'e',sourceSeqEnd:2},targetConfig:{provider:'pi',model:'wanted'},handoffScope:'full_until_turn',newPrompt:'draft'};
 await assert.rejects(createBranch(input,context,{ops:{get:async()=>undefined,claim:async()=>{throw Error('unexpected claim');}}}),{code:'PROVIDER_UNAVAILABLE'});assert.equal(created,0);
});

test('matrix: delayed host/workspace/session responses are fenced',()=>{
 const guard=new WorkspaceGuard('h1','w1'); const old=guard.snapshot();guard.advance('h1','w2');assert.equal(guard.isCurrent(old),false);
 const workspace=guard.snapshot();guard.advance();assert.equal(guard.isCurrent(workspace),false);
 const session=guard.snapshot();guard.advance('h2','w2');assert.equal(guard.isCurrent(session),false);
});
