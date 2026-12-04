import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&specifier.endsWith('.js')&&context.parentURL?.includes('/paseo-threadMap/')&&!context.parentURL.includes('/node_modules/'))return next(specifier.slice(0,-3)+'.ts',context);return next(specifier,context);}});
const {createBranch}=await import('../server/branch-orchestrator.ts');
const {BranchContextStore,BranchOpStore,FileL1MetaStore,workspaceDataDir}=await import('../server/storage.ts');
const {getWorkspaceGraph}=await import('../server/index-loader.ts');
const {createBranchRpc}=await import('../shared/contracts.ts');
const entry=(seq,type,text,turnId)=>({seqStart:seq,seqEnd:seq,turnId,item:{type,text}});
const entries=Array.from({length:4},(_,i)=>[entry(i*2+1,'user_message',`question-${i+1}`,`t${i+1}`),entry(i*2+2,'assistant_message',`answer-${i+1}`,`t${i+1}`)]).flat();
const input={workspaceId:'w',clientOperationId:'op1',sourceAgentId:'a',sourceCardId:'a:ep:tid:t3',cutPoint:{sourceAgentId:'a',sourceCardId:'a:ep:tid:t3',sourceEpoch:'ep',sourceSeqEnd:6},targetConfig:{provider:'pi',model:'deepseek/deepseek-flash',modeId:'mode',thinkingOptionId:'high'},handoffScope:'full_until_turn',newPrompt:'private-new-prompt',newTitle:'分支'};
function mock({available=true,window=64000,active,sendFail=false,metadataFail=false,createFail=false,sourceProvider='pi'}={}){
 const events=[], agent={id:'a',workspaceId:'w',title:'来源标题',provider:sourceProvider,status:active?'running':'idle',activeTurn:active?{turnId:active}:null,archivedAt:null,updatedAt:'2026-01-01'};
 const ref={refresh:async()=>({agent}),timeline:{refetch:async o=>({epoch:'ep',entries:o.direction==='tail'?entries:[],error:null,gap:false,staleCursor:false,reset:false,hasOlder:false,startCursor:{epoch:'ep',seq:1}})}};
 const newAgent={id:'child',timeline:{refetch:async()=>({entries:[]}),append:async item=>{events.push(['append',item]);}},setMetadata:async x=>{events.push(['metadata',x]);if(metadataFail)throw Error('metadata failure');},send:async x=>{events.push(['send',x]);if(sendFail)throw Error('secret text must never escape');}};
 const ctx={paseo:{hosts:{list:async()=>({self:{serverId:'h'}})},workspaces:{ref:()=>({refresh:async()=>({id:'w',workspaceDirectory:'/work/w'})})},providers:{listAvailable:async()=>({providers:[{provider:'pi',available},{provider:'better-paseo-antigravity',available}]}),listModels:async provider=>({provider,models:[{provider,id:provider==='pi'?'deepseek/deepseek-flash':'gemini-4-neon',contextWindowMaxTokens:window}]})},agents:{list:async()=>({entries:[],pageInfo:{nextCursor:null}}),ref:()=>ref,create:async x=>{events.push(['create',x]);if(createFail)throw Error('unknown failure');return newAgent;}}}};
 return {ctx,events,agent,newAgent};
}
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'tm-branch-create-'));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
function deps(root,events){const ops=new BranchOpStore(root), store=new FileL1MetaStore(root);return {ops,store,contexts:new BranchContextStore(root),l1:{addBranchEdge:async(...args)=>{events.push(['edge']);return store.addBranchEdge(...args);}}};}

test('intent, create without parent or prompt, lineage, send: order and L1 readback',()=>fixture(async root=>{
 const m=mock({metadataFail:true}), d=deps(root,m.events); const contexts=d.contexts; d.contexts={get:contexts.get.bind(contexts),save:async (...args)=>{await contexts.save(...args);m.events.push(['context']);}}; const out=await createBranch(input,m.ctx,d);
 assert.equal(createBranchRpc.output.safeParse(out).success,true);assert.equal(out.phase,'completed');assert.equal(out.newAgentId,'child');
 const create=m.events.find(e=>e[0]==='create')[1]; assert.deepEqual(create,{cwd:'/work/w',config:{provider:'pi/deepseek/deepseek-flash',modeId:'mode',thinkingOptionId:'high'},title:'分支',labels:{'threadmap-op-id':'op1'}});assert.ok(!('prompt' in create)&&!('parent' in create));
 assert.ok(m.events.findIndex(e=>e[0]==='context')<m.events.findIndex(e=>e[0]==='create')); assert.ok(m.events.findIndex(e=>e[0]==='create')<m.events.findIndex(e=>e[0]==='edge')); assert.ok(m.events.findIndex(e=>e[0]==='edge')<m.events.findIndex(e=>e[0]==='send'));
 const handoff=m.events.find(e=>e[0]==='send')[1]; assert.equal(handoff,input.newPrompt);
 assert.deepEqual(m.events.find(e=>e[0]==='append')[1],{type:'plugin',id:'threadmap-inherited-op1',kind:'inherited-context',version:1,data:{summary:'📎 已继承前 3 轮对话上下文',includedTurns:3}}); assert.ok(m.events.findIndex(e=>e[0]==='append')<m.events.findIndex(e=>e[0]==='send'));
 const context=await d.contexts.get('h','op1'); assert.match(context,/question-1/); assert.match(context,/answer-3/); assert.doesNotMatch(context,/question-4|answer-4|private-new-prompt/);
 const stored=await d.ops.get('h','w','op1');assert.equal(stored.phase,'completed');assert.equal(stored.branchEdge.edgeId,out.branchEdge.edgeId);assert.equal(stored.branchEdge.sourceSessionTitle,undefined);
 const path=join(workspaceDataDir('h','w',root),'branch-ops.v1.json'), raw=await readFile(path,'utf8');assert.equal((await stat(path)).mode&0o777,0o600);assert.doesNotMatch(raw,/private-new-prompt|question-1|answer-3|来源标题/);
 const graph=await getWorkspaceGraph({workspaceId:'w',agentId:'a'},m.ctx,{baseDir:root,l1:d.store});assert.deepEqual(graph.edges.filter(e=>e.kind==='branch'),[out.branchEdge]);
}));

test('notice append failure never blocks the pure user prompt',()=>fixture(async root=>{
 const m=mock(),d=deps(root,m.events); m.newAgent.timeline.append=async()=>{throw Error('not supported');};
 const result=await createBranch(input,m.ctx,d); assert.equal(result.phase,'completed'); assert.equal(m.events.find(e=>e[0]==='send')[1],input.newPrompt);
}));
test('lineage write failure leaves recoverable created_unregistered and does not send',()=>fixture(async root=>{
 const m=mock(), d=deps(root,m.events);d.l1={addBranchEdge:async()=>{m.events.push(['edge']);throw Error('disk error');}};
 const out=await createBranch(input,m.ctx,d);assert.equal(out.phase,'created_unregistered');assert.equal(out.newAgentId,'child');assert.equal(out.errorCode,'STORAGE_READONLY');assert.equal(m.events.some(e=>e[0]==='send'),false);assert.equal((await d.ops.get('h','w','op1')).phase,'created_unregistered');
}));

test('send failure preserves agent and branch edge without leaking exception text',()=>fixture(async root=>{
 const m=mock({sendFail:true}),d=deps(root,m.events);const out=await createBranch(input,m.ctx,d);
 assert.equal(out.phase,'created_send_failed');assert.equal(out.newAgentId,'child');assert.equal(out.branchEdge.kind,'branch');assert.doesNotMatch(JSON.stringify(out),/secret text/);assert.equal((await d.ops.get('h','w','op1')).phase,'created_send_failed');assert.equal((await d.store.read('h','w')).branchEdges.length,1);
}));

test('preconditions stop before creation; only explicit overflow confirmation allows it',()=>fixture(async root=>{
 for(const [opts,request,code] of [[{available:false},input,'PROVIDER_UNAVAILABLE'],[{window:20},input,'BUDGET_EXCEEDED'],[{active:'t3'},input,'INVALID_CUT_POINT'],[{}, {...input,cutPoint:{...input.cutPoint,sourceSeqEnd:7}},'INVALID_CUT_POINT']]){
  const m=mock(opts), d=deps(root,m.events);await assert.rejects(createBranch(request,m.ctx,d),{code});assert.equal(m.events.some(e=>e[0]==='create'),false);assert.equal(await d.ops.get('h','w','op1'),undefined);
 }
 const m=mock({window:20}),d=deps(root,m.events);assert.equal((await createBranch({...input,confirmedOverflowAction:'confirm_send'},m.ctx,d)).phase,'completed');
}));

test('same operation cannot create twice concurrently or after an uncertain create',()=>fixture(async root=>{
 const m=mock(),d=deps(root,m.events);const results=await Promise.all([createBranch(input,m.ctx,d),createBranch(input,m.ctx,d)]);assert.equal(m.events.filter(e=>e[0]==='create').length,1);assert.ok(results.some(x=>x.phase==='completed'));assert.ok(results.every(x=>['completed','ambiguous_timeout','created_unregistered'].includes(x.phase)));
 const m2=mock({createFail:true}),d2=deps(root,m2.events), x={...input,clientOperationId:'op2'};assert.equal((await createBranch(x,m2.ctx,d2)).phase,'ambiguous_timeout');assert.equal((await createBranch(x,m2.ctx,d2)).phase,'ambiguous_timeout');assert.equal(m2.events.filter(e=>e[0]==='create').length,1);
}));

test('failed intent writes never start or repeat a potentially sent task',()=>fixture(async root=>{
 const first=mock(), d=deps(root,first.events), real=d.ops;
 d.ops={get:real.get.bind(real),claim:async()=>{throw Error('disk');},upsert:real.upsert.bind(real)};
 await assert.rejects(createBranch(input,first.ctx,d));assert.equal(first.events.some(e=>e[0]==='create'),false);
 const m=mock(), d2=deps(root,m.events), real2=d2.ops;
 d2.ops={get:real2.get.bind(real2),claim:real2.claim.bind(real2),upsert:async(...args)=>{if(args[2].phase==='completed')throw Error('disk');return real2.upsert(...args);}};
 const out=await createBranch(input,m.ctx,d2);assert.equal(out.phase,'ambiguous_timeout');assert.equal((await real2.get('h','w','op1')).phase,'ambiguous_timeout');
 assert.equal((await createBranch(input,m.ctx,d2)).phase,'ambiguous_timeout');assert.equal(m.events.filter(e=>e[0]==='send').length,1);assert.equal(m.events.filter(e=>e[0]==='create').length,1);
}));

for (const [sourceProvider, targetProvider, model] of [['pi','pi','deepseek/deepseek-flash'],['better-paseo-antigravity','pi','deepseek/deepseek-flash'],['pi','better-paseo-antigravity','gemini-4-neon']]) test(`branch ${sourceProvider} → ${targetProvider} is independent of parent linkage`,()=>fixture(async root=>{
 const m=mock({sourceProvider}), d=deps(root,m.events);
 const out=await createBranch({...input,targetConfig:{provider:targetProvider,model}},m.ctx,d);
 assert.equal(out.phase,'completed'); const create=m.events.find(e=>e[0]==='create')[1];
 assert.equal(create.config.provider,`${targetProvider}/${model}`);assert.equal('parent' in create,false);assert.equal('prompt' in create,false);
 m.agent.archivedAt='2026-01-02'; assert.equal(m.newAgent.id,out.newAgentId);assert.equal((await d.store.read('h','w')).branchEdges[0].toAgentId,m.newAgent.id);
}));

test('intent store bounds history, refuses corrupt state, and never stores arbitrary fields',()=>fixture(async root=>{
 const s=new BranchOpStore(root);const record=i=>({clientOperationId:`op${i}`,phase:'completed',cutPoint:input.cutPoint,updatedAt:new Date(i*1000).toISOString()});
 for(let i=0;i<55;i++)await s.upsert('h','w',record(i));assert.equal(await s.get('h','w','op0'),undefined);assert.ok(await s.get('h','w','op54'));
 await assert.rejects(s.upsert('h','w',{...record(80),prompt:'secret'}));
 const path=join(workspaceDataDir('h','w',root),'branch-ops.v1.json');await writeFile(path,'{broken');await assert.rejects(s.upsert('h','w',record(90)),/BRANCH_OPS_CORRUPTED/);assert.equal(await readFile(path,'utf8'),'{broken');
}));
