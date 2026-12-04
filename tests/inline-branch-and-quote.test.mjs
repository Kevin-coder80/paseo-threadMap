import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({resolve(specifier, context, next) {
  if (specifier === 'react-native' && context.parentURL?.endsWith('/client/web.ts')) return {url:'data:text/javascript,export const Platform={OS:"web"};export const Linking={}',shortCircuit:true};
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0,-3)+'.ts',context);
  return next(specifier,context);
}});
const {DraftStore,DEFAULT_QUICK_WORDS,appendQuickWord}=await import('../client/state/draftStore.ts');
const {emptyBranchDraft,previewThenCreate,recoveryActions,formatQuote,parseRecentTurnCount}=await import('../client/state/branchFlow.ts');
const {parentCardIds,inlineModeForCard,inlinePosition}=await import('../client/state/canvasMath.ts');
const {sendInlineFollowUp}=await import('../client/state/inlineFollowUp.ts');
const {mountInfiniteCanvas}=await import('../client/web.ts');
const draft={...emptyBranchDraft(),prompt:'问题',provider:'pi',model:'model'};
const preview={targetSupportStatus:'verified',blockedReason:null,budget:{exceedsLimit:false},cutPoint:{sourceSeqEnd:1}};
test('中间节点与显式分支在右下，末节点追问在正右并避让',()=>{
  const edges=[{kind:'sequential',fromCardId:'middle',toCardId:'tail'},{kind:'branch',fromCardId:'branched',toCardId:'child'}];
  assert.equal(inlineModeForCard('middle',edges),'branch');assert.equal(inlineModeForCard('branched',edges),'branch');assert.equal(inlineModeForCard('tail',edges),'followup');assert.equal(inlineModeForCard('tail',edges,true),'branch');
  const source={x:100,y:200};assert.deepEqual(inlinePosition(source,'branch',{source}),{x:500,y:504});assert.deepEqual(inlinePosition(source,'followup',{source}),{x:500,y:200});
  assert.deepEqual(inlinePosition(source,'followup',{source,occupied:{x:500,y:200}}),{x:500,y:504});
  assert.deepEqual(inlinePosition(source,'branch',{source,archivedGhost:{x:500,y:504}},new Set(['source'])),{x:500,y:504});
});
test('原地追问成功清稿，运行中与不确定状态保留草稿并互斥',async()=>{
  const store=new DraftStore(), agent='a';store.setFollowUpDraft(agent,'你好');let release;
  const pending=sendInlineFollowUp(store,'workspace',agent,async input=>{assert.equal(input.prompt,'你好');assert.ok(input.clientOperationId);return await new Promise(resolve=>{release=resolve;});});
  assert.equal(await sendInlineFollowUp(store,'workspace',agent,async()=>assert.fail('duplicate send')),'skipped');
  release({status:'rejected_running'});assert.equal(await pending,'rejected_running');assert.equal(store.getFollowUpDraft(agent),'你好');
  assert.equal(await sendInlineFollowUp(store,'workspace',agent,async()=>{throw Error('offline')}),'ambiguous');assert.equal(store.getFollowUpDraft(agent),'你好');
  assert.equal(await sendInlineFollowUp(store,'workspace',agent,async()=>({status:'accepted'})),'accepted');assert.equal(store.getFollowUpDraft(agent),'');
  store.setFollowUpDraft(agent,'旧稿');await sendInlineFollowUp(store,'workspace',agent,async()=>{store.setFollowUpDraft(agent,'新稿');return {status:'accepted'};});assert.equal(store.getFollowUpDraft(agent),'新稿');
});
test('最近轮数只接受安全的正整数',()=>{
  assert.equal(parseRecentTurnCount('5'),5);assert.equal(parseRecentTurnCount('37'),37);assert.equal(parseRecentTurnCount('001'),1);
  for (const input of ['', '0', '-1', '1.5', '1e3', 'abc', '9007199254740992']) assert.equal(parseRecentTurnCount(input),null);
});
test('子节点检测包含折叠与隐藏的出边，不把其他关系当子节点',()=>{
  const edges=[{kind:'sequential',fromCardId:'a'},{kind:'branch',fromCardId:'b'},{kind:'collaboration',fromCardId:'c'},{kind:'session_parent_unknown_turn'}];
  const ids=parentCardIds(edges,new Set(['folded']));assert.deepEqual([...ids].sort(),['a','b','folded']);assert.equal(ids.has('leaf'),false);
});
test('快捷词默认值、自定义增删去重和拼接',()=>{
  const store=new DraftStore(); assert.deepEqual(DEFAULT_QUICK_WORDS,['展开说明','举例','通俗易懂','对比解释']);
  store.addQuickWord('  详细推导 ');store.addQuickWord('详细推导');store.addQuickWord('举例');assert.deepEqual(store.getCustomQuickWords(),['详细推导']);
  assert.equal(appendQuickWord('', '举例'),'举例');assert.equal(appendQuickWord('问题','举例'),'问题 举例');assert.equal(appendQuickWord('问题\n\n','举例'),'问题\n\n举例');
  store.removeQuickWord('详细推导');assert.deepEqual(store.getCustomQuickWords(),[]);
});
test('自动先预览再创建，预算超限和其他阻断不能创建',async()=>{
  const calls=[];const p=async()=>{calls.push('preview');return preview},c=async()=>{calls.push('create');return 'ok'};
  assert.equal((await previewThenCreate(draft,p,c)).result,'ok');assert.deepEqual(calls,['preview','create']);
  calls.length=0; const over={...preview,blockedReason:'交接内容超过目标模型上下文预算，请缩小范围',budget:{exceedsLimit:true}};
  assert.equal((await previewThenCreate(draft,async()=>over,c)).result,undefined);assert.deepEqual(calls,[]);
  assert.equal((await previewThenCreate({...draft,confirmed:true},async()=>over,c)).result,'ok');
  assert.equal((await previewThenCreate({...draft,confirmed:true},async()=>({...over,blockedReason:'历史缺口；交接内容超过目标模型上下文预算，请缩小范围'}),c)).result,undefined);
});
test('半失败只提供显式恢复动作，不触发自动重发',()=>{
  assert.deepEqual(recoveryActions({phase:'created_unregistered',newAgentId:'a'}),['register_lineage']);
  assert.deepEqual(recoveryActions({phase:'created_send_failed',newAgentId:'a'}),['retry_initial_prompt']);
  assert.deepEqual(recoveryActions({phase:'ambiguous_timeout'}),[]);
});
test('划词建分支引用格式保留多行',()=>assert.equal(formatQuote(' 片段\n第二行 '),'> 片段\n> 第二行\n\n'));
test('虚线草稿边使用主题颜色并随目标高度连接中点',()=>{
  class Node {constructor(doc){this.ownerDocument=doc;this.style={};this.children=[];this.attrs={};} get firstChild(){return this.children[0]??null} setAttribute(k,v){this.attrs[k]=v} appendChild(n){this.children.push(n)} insertBefore(n){this.children.unshift(n)} removeChild(n){this.children.splice(this.children.indexOf(n),1)} addEventListener(){} removeEventListener(){} getBoundingClientRect(){return {width:800,height:600}}}
  const doc={createElementNS:()=>new Node(doc)}, viewport=new Node(doc),world=new Node(doc);viewport.appendChild(world);
  globalThis.window={addEventListener(){},removeEventListener(){}};
  const controller=mountInfiniteCanvas({current:viewport},{current:world},{},{colors:{accent:'theme-accent',foregroundMuted:'muted'}});
  controller.renderEdges([],{a:{x:0,y:0}},{width:320,height:240},{fromCardId:'a',toPos:{x:0,y:304},toHeight:400,fromOffsetY:36,dashed:true});
  const path=viewport.firstChild.firstChild.firstChild;assert.equal(path.attrs.stroke,'theme-accent');assert.equal(path.attrs['stroke-width'],'2.2');assert.equal(path.attrs['stroke-dasharray'],'6 5');assert.match(path.attrs.d,/^M 320 156 /);assert.match(path.attrs.d,/0 504$/);controller.cleanup();
});
