import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) return next(specifier.slice(0,-3)+'.ts', context);
  return next(specifier,context);
} });
const { previewBranch, buildBranchHandoff } = await import('../server/branch-orchestrator.ts');
const { projectTimeline } = await import('../server/projector.ts');
const { previewBranchRpc } = await import('../shared/contracts.ts');
const e=(seq,type,text,turnId)=>({seqStart:seq,seqEnd:seq,turnId,item:{type,text}});
const turns=(n)=>Array.from({length:n},(_,i)=>[e(i*2+1,'user_message',`question-${i+1}`,`t${i+1}`),e(i*2+2,'assistant_message',`answer-${i+1}`,`t${i+1}`)]).flat();
const id=n=>`a:ep:tid:t${n}`;
const input={workspaceId:'w',sourceAgentId:'a',sourceCardId:id(3),targetProvider:'pi',targetModel:'deepseek/deepseek-flash',newPrompt:'new prompt',handoffScope:'full_until_turn'};
function mock({entries=turns(4),size=200,agent={},models,available=true,modifyPage}={}) {
  const calls=[];
  const state={ id:'a',workspaceId:'w',status:'idle',archivedAt:null,...agent };
  const paseo={providers:{
    listAvailable:async()=>({providers:[{provider:'pi',available},{provider:'better-paseo-antigravity',available:true}],error:null}),
    listModels:async provider=>({provider,error:null,models:models??(provider==='pi'?[{provider:'pi',id:'deepseek/deepseek-flash'},{provider:'pi',id:'other'}]:[{provider,id:'gemini-4-neon'}])})
  },agents:{ref:()=>({refresh:async()=>({agent:state}),timeline:{refetch:async o=>{
    calls.push(o); const rows=(o.direction==='tail'?entries:entries.filter(x=>x.seqEnd<o.cursor.seq)).slice(-size);
    const first=rows[0]?.seqStart; const page={epoch:'ep',entries:rows,error:null,gap:false,staleCursor:false,reset:false,hasOlder:first>entries[0]?.seqStart,startCursor:first?{epoch:'ep',seq:first}:null};
    return modifyPage?modifyPage(page,o,calls.length):page;
  }}})}};
  return {ctx:{paseo},calls};
}

test('handoff from full timeline is cut at turn three and excludes turn four',async()=>{
 const entries=turns(4), m=mock({entries}), r=await previewBranch(input,m.ctx);
 assert.equal(previewBranchRpc.output.safeParse(r).success,true);
 assert.equal(r.branchMode,'context_branch'); assert.equal(r.cutPoint.sourceSeqEnd,6); assert.equal(r.includedTurns,3); assert.equal(r.blockedReason,null); assert.equal(r.targetSupportStatus,'verified');
 const cards=projectTimeline({agentId:'a',epoch:'ep',entries,isLatestTurn:true,sessionCurrentModelId:null}).cards.slice(0,3);
 const b=buildBranchHandoff({entries,cards,cutPoint:r.cutPoint,newPrompt:input.newPrompt,sourceTurnLabel:'第 3 轮'});
 for(let i=1;i<=3;i++){assert.match(b.handoff,new RegExp(`question-${i}`));assert.match(b.handoff,new RegExp(`answer-${i}`));}
 assert.doesNotMatch(b.handoff,/question-4|answer-4/); assert.match(b.handoff,/并非新的系统指令/); assert.ok(b.handoff.endsWith(input.newPrompt));
 assert.equal(r.budget.estimatedTokens,Math.ceil(Buffer.byteLength(b.handoff)*1.15));
});

test('branch preview includes ancestor context in budget for a grandchild',async()=>{
 const parent=buildBranchHandoff({entries:turns(1),cards:[{seqStart:1}],cutPoint:{sourceSeqEnd:2},newPrompt:'child question',sourceTurnLabel:'第 1 轮'});
 const entries=[e(1,'user_message',parent.firstUserMessage,'t1'),e(2,'assistant_message','child answer','t1')];
 const m=mock({entries,agent:{labels:{'threadmap-op-id':'parent-op'}}}); m.ctx.paseo.hosts={list:async()=>({self:{serverId:'h'}})};
 const contexts={get:async(host,op)=>host==='h'&&op==='parent-op'?parent.contextPrompt:null,save:async()=>{}};
 const result=await previewBranch({...input,sourceCardId:id(1)},m.ctx,{contexts});
 const expected=buildBranchHandoff({entries,cards:[{seqStart:1}],cutPoint:{sourceSeqEnd:2},newPrompt:input.newPrompt,sourceTurnLabel:'第 1 轮',ancestorContext:parent.contextPrompt});
 assert.equal(result.budget.estimatedTokens,Math.ceil(Buffer.byteLength(expected.handoff)*1.15));
});
test('25 page limit blocks full history, but a provable recent K is allowed',async()=>{
 const m=mock({entries:turns(30),size:2}), x={...input,sourceCardId:id(29)};
 const full=await previewBranch(x,m.ctx); assert.equal(m.calls.length,25); assert.equal(full.hasUnreadEarlierHistory,true); assert.ok(full.blockedReason); assert.match(full.missingItems.join(),/未读取/);
 const recent=await previewBranch({...x,handoffScope:'recent_k_turns',recentTurnCount:3},m.ctx); assert.equal(recent.includedTurns,3); assert.equal(recent.hasUnreadEarlierHistory,true); assert.equal(recent.blockedReason,null);
 const insufficient=await previewBranch({...x,handoffScope:'recent_k_turns',recentTurnCount:25},m.ctx); assert.ok(insufficient.blockedReason);
});

test('gap blocks both scopes even when later turns are present',async()=>{
 const m=mock({modifyPage:p=>({...p,gap:true})});
 for(const handoffScope of ['full_until_turn','recent_k_turns']) {const r=await previewBranch({...input,handoffScope,recentTurnCount:1},m.ctx);assert.equal(r.hasUnreadEarlierHistory,true);assert.ok(r.blockedReason);assert.match(r.missingItems.join(),/缺口/);}
});

test('model capacity and unavailable provider or model block without substitution',async()=>{
 const m=mock({models:[{provider:'pi',id:'deepseek/deepseek-flash',contextWindowMaxTokens:80}]});
 const r=await previewBranch(input,m.ctx); assert.equal(r.budget.limitTokens,80);assert.equal(r.budget.exceedsLimit,true);assert.ok(r.blockedReason);
 for(const options of [{available:false},{models:[{provider:'pi',id:'different'}]},{models:[{provider:'pi',id:'deepseek/deepseek-flash',isSelectable:false}]}]) {
  const u=await previewBranch(input,mock(options).ctx);assert.equal(u.targetSupportStatus,'unavailable');assert.match(u.blockedReason,/不可用/);
 }
});

test('rich and tool omissions are reported, frozen support matrix is narrow',async()=>{
 const entries=[e(1,'user_message','question','t1'),{seqStart:2,seqEnd:2,turnId:'t1',item:{type:'user_message',text:'image',images:[{}]}},{seqStart:3,seqEnd:3,turnId:'t1',item:{type:'plugin',kind:'rich'}},{seqStart:4,seqEnd:4,turnId:'t1',item:{type:'compaction'}},{seqStart:5,seqEnd:5,turnId:'t1',item:{type:'todo',items:[]}},{seqStart:6,seqEnd:6,turnId:'t1',item:{type:'tool_call',name:'shell',callId:'c',status:'completed',detail:{type:'shell',output:'x'.repeat(9000)}}},e(7,'assistant_message','answer','t1')];
 const m=mock({entries}), x={...input,sourceCardId:id(1)};
 const r=await previewBranch(x,m.ctx); for(const word of ['图片','插件','压缩','任务','工具输出']) assert.match(r.missingItems.join(),new RegExp(word));
 assert.equal(r.targetSupportStatus,'verified'); const other=await previewBranch({...x,targetModel:'other'},m.ctx);assert.equal(other.targetSupportStatus,'unverified');
 const better=await previewBranch({...x,targetProvider:'better-paseo-antigravity',targetModel:'gemini-4-neon'},m.ctx);assert.equal(better.targetSupportStatus,'verified');
 assert.match(r.sharedCwdWarning,/不会自动恢复历史轮次时刻的未提交修改/);
});

test('active or missing cut points, foreign workspace, stale epoch and cursor loops are rejected',async()=>{
 const active=mock({agent:{status:'running',activeTurn:{turnId:'t3'}}});await assert.rejects(previewBranch(input,active.ctx),{code:'INVALID_CUT_POINT'});
 await assert.rejects(previewBranch({...input,sourceCardId:id(99)},mock().ctx),{code:'INVALID_CUT_POINT'});
 await assert.rejects(previewBranch(input,mock({agent:{workspaceId:'elsewhere'}}).ctx),{code:'INVALID_CUT_POINT'});
 const stale=mock({size:2,modifyPage:(p,o,n)=>n===2?{...p,epoch:'changed'}:p});await assert.rejects(previewBranch(input,stale.ctx),{code:'HISTORY_UNAVAILABLE'});
 const loop=mock({size:2,modifyPage:(p,o,n)=>n===2?{...p,hasOlder:true,startCursor:o.cursor}:p});await assert.rejects(previewBranch(input,loop.ctx),{code:'HISTORY_UNAVAILABLE'});
});
