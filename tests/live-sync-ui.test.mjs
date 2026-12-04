import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { applyWorkspaceEvent, updateProtectedDetail, releaseProtectedDetail } = await import('../client/state/liveSync.ts');
const card = (id, order=0, epoch='e1', agentId='a') => ({cardId:id,agentId,anchorKind:'provider_turn_id',providerTurnId:`t${order}`,epoch,seqStart:order+1,seqEnd:order+1,displayOrder:order,userPreview:`question ${order}`,assistantPreview:'answer',modelId:null,modelScope:'unknown',toolCallCount:0,toolCountPartial:false,toolStatus:'idle',turnStatus:'completed',sourceKind:'user',hasRichContent:false});
const session = {agentId:'a',title:'title',providerId:'pi',currentModelId:null,lifecycleStatus:'idle',isArchived:false,hasUnknownParent:false,hostParentAgentId:null,hasOlderHistory:false,olderCursor:null};
const first=card('old1'), second=card('old2',1);
const graph={hostId:'h',workspaceId:'w',schemaVersion:1,metaRevision:0,metaHealth:'ok',sessions:[session],cards:[first,second],edges:[{edgeId:'old-edge',kind:'sequential',fromCardId:'old1',toCardId:'old2',fromAgentId:'a',toAgentId:'a',evidenceSource:'timeline_sequence'}],layout:{positions:{},collapsedCardIds:[]},camera:null,indexingProgress:{completed:1,total:1,status:'completed'}};
function state() {return {graph:structuredClone(graph),agentId:'a',positions:{old1:{x:4,y:5},old2:{x:400,y:5}},collapsed:new Set(),updatedParents:new Set(),selectedCardId:'old2',camera:{x:11,y:12,zoom:0.8},notice:null,warning:null,priorEpochCards:[]};}

test('upsert and retire merge by id while preserving camera, positions and selected reading',()=>{
 const before=state(), updated={...second,assistantPreview:'changed'};
 let s=applyWorkspaceEvent(before,{type:'turn_upsert',card:updated});
 assert.equal(s.graph.cards.length,2); assert.equal(s.graph.cards[1].assistantPreview,'changed');
 assert.deepEqual(s.positions.old2,before.positions.old2); assert.equal(s.camera,before.camera);
 s=applyWorkspaceEvent(s,{type:'turn_retire',agentId:'a',cardIds:['old2']});
 assert.deepEqual(s.graph.cards.map(c=>c.cardId),['old1']); assert.equal(s.selectedCardId,'old2'); assert.match(s.notice,/移除/);
 const out=applyWorkspaceEvent(s,{type:'turn_upsert',card:card('other',0,'e1','b')}); assert.equal(out,s);
});

test('epoch reset retains old anchor candidates and migrates matching positions as cards arrive',()=>{
 let s=state(); s=applyWorkspaceEvent(s,{type:'agent_epoch_reset',agentId:'a',epoch:'e2'});
 assert.equal(s.graph.cards.length,0); assert.equal(s.priorEpochCards.length,2);
 const next=card('new1',0,'e2'); s=applyWorkspaceEvent(s,{type:'turn_upsert',card:next});
 assert.deepEqual(s.positions.new1,{x:4,y:5}); assert.equal(s.selectedCardId,'old2'); assert.deepEqual(s.camera,{x:11,y:12,zoom:.8});
});

test('folded descendants mark parent silently without changing fold or camera',()=>{
 let s=state(); s.collapsed.add('old1'); const beforeCamera=s.camera;
 s=applyWorkspaceEvent(s,{type:'turn_upsert',card:{...second,assistantPreview:'streaming'}});
 assert.ok(s.updatedParents.has('old1')); assert.ok(s.collapsed.has('old1')); assert.equal(s.camera,beforeCamera);
 s=applyWorkspaceEvent(s,{type:'turn_upsert',card:card('third',2)});
 assert.ok(s.updatedParents.has('old1')); assert.ok(s.graph.edges.some(e=>e.kind==='sequential'&&e.toCardId==='third'));
});

test('edge and permission/archive updates preserve user selection and camera',()=>{
 let s=state(); const initial=s.camera;
 const edge={edgeId:'branch',kind:'branch',fromCardId:'old1',toCardId:'b1',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'lineage'};
 s=applyWorkspaceEvent(s,{type:'edge_upsert',edge}); assert.ok(s.graph.edges.some(e=>e.edgeId==='branch'));
 s=applyWorkspaceEvent(s,{type:'session_status',session:{...session,isArchived:true,hasPendingPermission:true,lifecycleStatus:'running'}});
 assert.equal(s.graph.sessions[0].isArchived,true); assert.equal(s.graph.sessions[0].hasPendingPermission,true); assert.equal(s.selectedCardId,'old2'); assert.equal(s.camera,initial);
 const grandchild={...edge,edgeId:'grandchild',fromAgentId:'b',toAgentId:'c',fromCardId:'b1',toCardId:'c1'};
 s=applyWorkspaceEvent(s,{type:'edge_upsert',edge:grandchild}); assert.ok(s.graph.edges.some(e=>e.edgeId==='grandchild'));
 const irrelevant={...edge,edgeId:'unrelated',fromAgentId:'x',toAgentId:'y'}; assert.equal(applyWorkspaceEvent(s,{type:'edge_upsert',edge:irrelevant}),s);
});

test('real branch turn replaces pending root and preserves position and edge',()=>{
 let s=state();
 const pending={...card('b:root',0,'pending','b'),anchorKind:'seq_fallback',turnStatus:'streaming'};
 const edge={edgeId:'branch',kind:'branch',fromCardId:'old1',toCardId:'b:root',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'lineage'};
 s.graph.cards.push(pending); s.graph.edges.push(edge); s.positions['b:root']={x:721,y:315};
 s=applyWorkspaceEvent(s,{type:'turn_upsert',card:card('b:real',0,'epoch','b')});
 assert.equal(s.graph.cards.some(c=>c.cardId==='b:root'),false); assert.ok(s.graph.cards.some(c=>c.cardId==='b:real'));
 assert.deepEqual(s.positions['b:real'],{x:721,y:315}); assert.equal(s.positions['b:root'],undefined);
 assert.equal(s.graph.edges.find(e=>e.edgeId==='branch').toCardId,'b:real');
 // A subsequent raw L1 edge_upsert with ':root' must not overwrite the resolved real card target
 s=applyWorkspaceEvent(s,{type:'edge_upsert',edge});
 assert.equal(s.graph.edges.find(e=>e.edgeId==='branch').toCardId,'b:real');
});

test('selected text defers body updates and release applies only the newest value',()=>{
 let value={shown:'original',pending:undefined};
 value=updateProtectedDetail(value,'first',true); value=updateProtectedDetail(value,'latest',true);
 assert.equal(value.shown,'original'); assert.equal(value.pending,'latest');
 value=releaseProtectedDetail(value); assert.deepEqual(value,{shown:'latest',pending:undefined});
 assert.equal(updateProtectedDetail(value,'immediate',false).shown,'immediate');
});
