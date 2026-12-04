import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('/paseo-threadMap/')&&!c.parentURL.includes('/node_modules/'))return n(s.slice(0,-3)+'.ts',c);return n(s,c);}});
const {BranchContextStore}=await import('../server/storage.ts');
const {registerBranchContextHook}=await import('../server/branch-context-hook.ts');
const {buildBranchHandoff}=await import('../server/branch-orchestrator.ts');
const {extractDisplayUserText,extractInheritedBadge,projectTimeline}=await import('../server/projector.ts');
const hash=x=>createHash('sha256').update(x).digest('hex');
const entry=(seq,type,text)=>({seqStart:seq,seqEnd:seq,turnId:'t',item:{type,text}});

test('protected context persists across instances with private permissions and host isolation',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-context-')); try {
  const s=new BranchContextStore(root); await s.save('host','op','隐私历史');
  const dir=join(root,hash('host'),'branch-contexts'), path=join(dir,hash('op')+'.txt');
  assert.equal((await stat(dir)).mode&0o777,0o700); assert.equal((await stat(path)).mode&0o777,0o600);
  assert.equal(await readFile(path,'utf8'),'隐私历史'); assert.deepEqual(await readdir(dir),[hash('op')+'.txt']);
  const restarted=new BranchContextStore(root); assert.equal(await restarted.get('host','op'),'隐私历史'); assert.equal(await restarted.get('other','op'),null); assert.equal(await restarted.getByOperationId('op'),'隐私历史');
  await assert.rejects(restarted.save('host','op','changed'),/already in use/); assert.equal(await restarted.get('host','op'),'隐私历史');
  await restarted.save('other','op','different'); await assert.rejects(restarted.getByOperationId('op'),/Ambiguous/);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('agent open hook returns appended instructions without mutating prior prompt',async()=>{
 let hook; registerBranchContextHook({addHook:(name,fn)=>{assert.equal(name,'agent.open.before');hook=fn;return ()=>{};}},{get:async(h,op)=>h==='host'&&op==='op'?'secret context':null});
 const ctx={paseo:{hosts:{list:async()=>({self:{serverId:'host'}})}}}; const request={labels:{'threadmap-op-id':'op'},appendSystemPrompt:['existing'],reason:'resume'};
 const result=await hook({request},ctx); assert.deepEqual(result.appendSystemPrompt,['existing','secret context']); assert.deepEqual(request.appendSystemPrompt,['existing']);
 assert.equal(await hook({request:{labels:{}}},ctx),undefined); assert.equal(await hook({request:{labels:{'threadmap-op-id':'missing'}}},ctx),undefined);
});
test('legacy and current inheritance wrappers are removed and badge stays separate',()=>{
 const legacy='以下为截至第 1 轮的参考对话记录\n参考记录（JSON）：\n[]\n参考记录结束。\n\n用户的新问题：\n你好';
 const modern='> 📎 已继承前 2 轮对话上下文\n\n你好';
 assert.equal(extractDisplayUserText(legacy),'你好'); assert.equal(extractDisplayUserText(modern),'你好'); assert.equal(extractInheritedBadge(modern),'📎 已继承前 2 轮对话上下文'); assert.equal(extractInheritedBadge(legacy),null);
 assert.equal(projectTimeline({agentId:'a',epoch:'e',entries:[entry(1,'user_message',modern)],isLatestTurn:true,sessionCurrentModelId:null}).cards[0].userPreview,'你好');
});
test('standalone inheritance plugin produces no ghost card or rich-content flag',()=>{
 const notice={seqStart:1,seqEnd:1,item:{type:'plugin',id:'n',pluginId:'paseo-threadmap',kind:'inherited-context',version:1,data:{summary:'📎 已继承前 1 轮对话上下文',includedTurns:1}}};
 const options={agentId:'a',epoch:'e',isLatestTurn:true,sessionCurrentModelId:null};
 assert.equal(projectTimeline({...options,entries:[notice]}).cards.length,0);
 const graph=projectTimeline({...options,entries:[notice,entry(2,'user_message','你好'),entry(3,'assistant_message','回答')]});
 assert.equal(graph.cards.length,1); assert.equal(graph.cards[0].userPreview,'你好'); assert.equal(graph.cards[0].hasRichContent,false);
});
test('grandchild inherits one flattened structured record list without user prompt in system context',()=>{
 const base=buildBranchHandoff({entries:[entry(1,'user_message','祖先问题'),entry(2,'assistant_message','祖先回答')],cards:[{seqStart:1}],cutPoint:{sourceSeqEnd:2},newPrompt:'父问题',sourceTurnLabel:'第 1 轮'});
 const child=buildBranchHandoff({entries:[entry(1,'user_message',base.firstUserMessage),entry(2,'assistant_message','父回答')],cards:[{seqStart:1}],cutPoint:{sourceSeqEnd:2},newPrompt:'孙问题',sourceTurnLabel:'第 1 轮',ancestorContext:base.contextPrompt});
 assert.equal((child.contextPrompt.match(/参考记录（JSON）：/g)||[]).length,1); assert.doesNotMatch(child.contextPrompt,/📎|孙问题/); for(const text of ['祖先问题','祖先回答','父问题','父回答']) assert.ok(child.contextPrompt.includes(text));
 assert.equal(child.firstUserMessage,'孙问题');
 const old=buildBranchHandoff({entries:[entry(1,'user_message',base.handoff),entry(2,'assistant_message','父回答')],cards:[{seqStart:1}],cutPoint:{sourceSeqEnd:2},newPrompt:'孙问题',sourceTurnLabel:'第 1 轮'});
 const deep=buildBranchHandoff({entries:[entry(1,'user_message','新问题')],cards:[{seqStart:1}],cutPoint:{sourceSeqEnd:1},newPrompt:'末问题',sourceTurnLabel:'第 1 轮',ancestorContext:old.contextPrompt});
 assert.equal((deep.contextPrompt.match(/参考记录（JSON）：/g)||[]).length,1); assert.ok(deep.contextPrompt.includes('祖先问题')); assert.ok(deep.contextPrompt.includes('父问题'));
});
