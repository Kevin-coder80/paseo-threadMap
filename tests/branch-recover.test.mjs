import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('/paseo-threadMap/')&&!c.parentURL.includes('/node_modules/'))return n(s.slice(0,-3)+'.ts',c);return n(s,c);}});
const {createBranch,recoverBranch}=await import('../server/branch-orchestrator.ts');
const {BranchOpStore,FileL1MetaStore,workspaceDataDir}=await import('../server/storage.ts');
const {recoverBranchRpc}=await import('../shared/contracts.ts');
const cut={sourceAgentId:'a',sourceCardId:'a:ep:tid:t1',sourceEpoch:'ep',sourceSeqEnd:2};
const request={workspaceId:'w',clientOperationId:'op',sourceAgentId:'a',sourceCardId:cut.sourceCardId,cutPoint:cut,targetConfig:{provider:'pi',model:'deepseek/deepseek-flash'},handoffScope:'full_until_turn',newPrompt:'secret-prompt'};
const recovery={workspaceId:'w',clientOperationId:'op',newAgentId:'child',action:'register_lineage'};
const entry=(seq,type,text)=>({seqStart:seq,seqEnd:seq,turnId:'t1',item:{type,text}});
const source=[entry(1,'user_message','private-history'),entry(2,'assistant_message','private-answer')];
function mock({exists=true,entries=[],status='idle',timeout=false}={}){
 let present=exists, sends=0, creates=0; const target={id:'child',workspaceId:'w',provider:'pi',model:'deepseek/deepseek-flash',labels:{'threadmap-op-id':'op'},status,title:'private-title'};
 const origin={id:'a',workspaceId:'w',provider:'pi',status:'idle',title:'private-title'};
 const page=items=>({epoch:'ep',entries:items,error:null,gap:false,staleCursor:false,reset:false,hasOlder:false,startCursor:{epoch:'ep',seq:1}});
 const refs={a:{refresh:async()=>({agent:origin}),timeline:{refetch:async()=>page(source)}},child:{id:'child',refresh:async()=>present?{agent:target}:null,timeline:{refetch:async()=>page(entries)},setMetadata:async()=>{},send:async()=>{sends++;entries.push(entry(1,'user_message','sent'));}}};
 const ctx={paseo:{hosts:{list:async()=>({self:{serverId:'h'}})},workspaces:{ref:()=>({refresh:async()=>({id:'w',workspaceDirectory:'/work'})})},providers:{listAvailable:async()=>({providers:[{provider:'pi',available:true}]}),listModels:async()=>({provider:'pi',models:[{id:'deepseek/deepseek-flash',contextWindowMaxTokens:64000}]})},agents:{list:async()=>({entries:present?[{agent:target}]:[],pageInfo:{nextCursor:null}}),ref:id=>refs[id],create:async()=>{creates++;present=true;if(timeout)throw Error('private-history');return refs.child;}}}};
 return {ctx,get sends(){return sends},get creates(){return creates},target};
}
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'tm-recover-'));try{const ops=new BranchOpStore(root),l1=new FileL1MetaStore(root);await fn({root,ops,l1});}finally{await rm(root,{recursive:true,force:true});}}
async function seed(d,phase='created_unregistered',id='child'){await d.ops.upsert('h','w',{clientOperationId:'op',phase,cutPoint:cut,...(id?{newAgentId:id}:{}),updatedAt:new Date().toISOString()});}
test('create timeout finds created agent and retry never duplicates',()=>fixture(async d=>{const m=mock({exists:false,timeout:true});const out=await createBranch(request,m.ctx,d);assert.equal(out.phase,'created_unregistered');assert.equal(out.newAgentId,'child');assert.equal(m.creates,1);assert.equal((await createBranch(request,m.ctx,d)).newAgentId,'child');assert.equal(m.creates,1);assert.equal(m.sends,0);}));
for(const phase of ['pending','ambiguous_timeout']) test(`existing ${phase} reconciles without create or send`,()=>fixture(async d=>{await seed(d,phase,null);const m=mock();const out=await createBranch(request,m.ctx,d);assert.equal(out.phase,'created_unregistered');assert.equal(out.newAgentId,'child');assert.equal(m.creates,0);assert.equal(m.sends,0);}));
for(const [label,entries,phase] of [['empty',[],'created_send_failed'],['occupied',[entry(1,'user_message','already')],'completed']]) test(`register lineage: ${label}`,()=>fixture(async d=>{await seed(d);const m=mock({entries});const out=await recoverBranch(recovery,m.ctx,d);assert.equal(out.phase,phase);assert.equal(recoverBranchRpc.output.safeParse(out).success,true);assert.equal((await d.l1.read('h','w')).branchEdges.length,1);assert.equal(m.sends,0);}));
test('register lineage read-only',()=>fixture(async d=>{await seed(d);const m=mock();const l1={read:d.l1.read.bind(d.l1),addBranchEdge:async()=>{throw Error('readonly')}};const out=await recoverBranch(recovery,m.ctx,{...d,l1});assert.equal(out.phase,'created_unregistered');assert.equal(out.errorCode,'STORAGE_READONLY');assert.equal(m.sends,0);}));
test('explicit retry validates history and sends once without leaking intent content',()=>fixture(async d=>{await seed(d);const m=mock();const req={...recovery,action:'retry_initial_prompt',newPrompt:'secret-prompt',handoffScope:'full_until_turn'};const [a,b]=await Promise.all([recoverBranch(req,m.ctx,d),recoverBranch(req,m.ctx,d)]);assert.equal(a.phase,'completed');assert.equal(b.phase,'completed');assert.equal(m.sends,1);const raw=await readFile(join(workspaceDataDir('h','w',d.root),'branch-ops.v1.json'),'utf8');assert.doesNotMatch(raw,/secret-prompt|private-history|private-title|sourceSessionTitle/);}));
for(const [label,entries,status,phase] of [['occupied',[entry(1,'user_message','already')],'idle','completed'],['running',[],'running','ambiguous_timeout']]) test(`retry ${label} never sends`,()=>fixture(async d=>{await seed(d);const m=mock({entries,status});const out=await recoverBranch({...recovery,action:'retry_initial_prompt',newPrompt:'secret-prompt',handoffScope:'full_until_turn'},m.ctx,d);assert.equal(out.phase,phase);assert.ok(out.errorMessage);assert.equal(m.sends,0);}));
test('unrecorded agent must have matching operation label and workspace',()=>fixture(async d=>{await seed(d,'ambiguous_timeout',null);const m=mock();m.target.labels={};await assert.rejects(recoverBranch(recovery,m.ctx,d),{code:'INVALID_CUT_POINT'});assert.equal(m.sends,0);}));
