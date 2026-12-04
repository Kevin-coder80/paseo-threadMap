import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { projectTimeline } = await import('../server/projector.ts');
import { TurnCardSchema, GraphEdgeSchema } from '../shared/models.ts';

const e = (seq, type, fields = {}, turnId) => ({seqStart: seq, seqEnd: seq, ...(turnId ? {turnId} : {}), item: {type, ...fields}});
const run = (entries, options = {}) => {
  const out = projectTimeline({agentId:'agent', epoch:"2", entries, isLatestTurn:true, sessionCurrentModelId:'model-a', ...options});
  for (const card of out.cards) TurnCardSchema.parse(card);
  for (const edge of out.edges) GraphEdgeSchema.parse(edge);
  return out;
};

test('ordered turns, stable anchors, text fragments and sequential edges', () => {
  const entries = [e(1,'user_message',{text:'first'},'t1'), e(2,'assistant_message',{text:'part one'},'t1'), e(3,'assistant_message',{text:'part two'},'t1'), e(4,'user_message',{text:'second'}), e(5,'assistant_message',{text:'answer'}), e(6,'user_message',{text:'third'})];
  const {cards, edges} = run(entries);
  assert.deepEqual(cards.map(c => c.cardId), ['agent:2:tid:t1','agent:2:seq:4','agent:2:seq:6']);
  assert.equal(cards[0].assistantPreview, 'part one\npart two');
  assert.equal(cards[0].anchorKind, 'provider_turn_id');
  assert.equal(cards[1].providerTurnId, null);
  assert.equal(cards[1].anchorKind, 'entry_seq_start');
  assert.deepEqual(edges.map(x => x.edgeId), [`seq:${cards[0].cardId}->${cards[1].cardId}`, `seq:${cards[1].cardId}->${cards[2].cardId}`]);
  assert.ok(edges.every(x => x.kind === 'sequential' && x.evidenceSource === 'timeline_sequence'));
  assert.equal(run(entries.slice(0, 5)).cards[0].cardId, cards[0].cardId);
});

test('models are pinned for existing cards, including unknown, with explicit turn model taking precedence', () => {
  const first = run([e(1,'user_message',{text:'a'},'1')]).cards[0];
  const second = run([e(2,'user_message',{text:'b'},'2')], {sessionCurrentModelId:'model-b'}).cards[0];
  const unknown = run([e(3,'user_message',{text:'c'},'3')], {sessionCurrentModelId:null}).cards[0];
  const entries = [e(1,'user_message',{text:'a'},'1'),e(2,'user_message',{text:'b'},'2'),e(3,'user_message',{text:'c'},'3'),e(4,'user_message',{text:'d'},'4')];
  const existingCards = new Map([first,second,unknown].map(c => [c.cardId,c]));
  const cards = run(entries,{existingCards,sessionCurrentModelId:'model-c'}).cards;
  assert.deepEqual(cards.map(c => [c.modelId,c.modelScope]), [['model-a','session_current'],['model-b','session_current'],[null,'unknown'],['model-c','session_current']]);
  const turnModel = run([{...entries[0],model:'actual'}],{existingCards}).cards[0];
  assert.deepEqual([turnModel.modelId,turnModel.modelScope],['actual','turn']);
  assert.equal(run(entries,{isLatestTurn:false}).cards.at(-1).modelScope,'unknown');
});

test('tools deduplicate by callId using latest status, anonymous calls count separately', () => {
  const entries = [e(1,'user_message',{},'1'),e(2,'tool_call',{callId:'x',status:'running'},'1'),e(3,'tool_call',{callId:'x',status:'completed'},'1'),e(4,'tool_call',{callId:'y',status:'failed'},'1'),e(5,'tool_call',{status:'completed'},'1'),e(6,'tool_call',{status:'running'},'1')];
  const first = run(entries,{hasOlder:true}).cards[0];
  assert.equal(first.toolCallCount,4); assert.equal(first.toolStatus,'running'); assert.equal(first.turnStatus,'streaming'); assert.equal(first.toolCountPartial,true);
  assert.equal(run(entries.slice(0,-1)).cards[0].toolStatus,'failed');
  assert.equal(run(entries.slice(0,3)).cards[0].toolStatus,'idle');
  assert.equal(run(entries).cards[0].toolCountPartial,false);
  assert.equal(run([e(1,'user_message',{text:'问题'},'1')],{activeTurnId:'1'}).cards[0].turnStatus,'streaming');
});

test('empty shell groups are omitted and remaining cards and edges are contiguous', () => {
  const {cards, edges}=run([e(1,'user_message',{text:'  '},'empty1'), e(2,'assistant_message',{text:'\n'},'empty1'), e(3,'user_message',{text:'一'},'one'), e(4,'reasoning',{},'empty2'), e(5,'tool_call',{status:'completed'},'tool'), e(6,'assistant_message',{text:'二'},'two'), e(7,'user_message',{},'empty3')]);
  assert.deepEqual(cards.map(c=>c.providerTurnId),['one','tool','two']);
  assert.deepEqual(cards.map(c=>c.displayOrder),[0,1,2]);
  assert.deepEqual(edges.map(e=>[e.fromCardId,e.toCardId]),[[cards[0].cardId,cards[1].cardId],[cards[1].cardId,cards[2].cardId]]);
});

test('Unicode safe bounded previews and markdown cleanup', () => {
  const text = '## 标题\n```js\n' + '🚀👨‍👩‍👧‍👦中文'.repeat(400) + '\n```';
  const card = run([e(1,'user_message',{text},'1'),e(2,'assistant_message',{text},'1')]).cards[0];
  for (const s of [card.userPreview,card.assistantPreview]) { assert.equal(s.isWellFormed(),true); assert.equal(s.includes('\uFFFD'),false); assert.ok(!s.includes('```')); }
  assert.ok(card.userPreview.startsWith('标题'));
  assert.ok(card.assistantPreview.startsWith('## 标题'));
  assert.ok(Array.from(card.userPreview).length <= 240); assert.ok(Array.from(card.assistantPreview).length <= 420);
  assert.ok(Buffer.byteLength(card.userPreview + card.assistantPreview) <= 2048);
  const withUi = run([e(1,'user_message',{text:'问'},'2'),e(2,'assistant_message',{text:'第一段\n\n```ui\nCard("x", [Button("y")])\n```\n![图](/tmp/a.png)'},'2')]).cards[0];
  assert.equal(withUi.assistantPreview, '第一段\n\n[图片: 图]');
});

test('image, error, rich content and explicit lifecycle turns remain visible while standalone metadata groups are dropped', () => {
  const entries = [e(1,'plugin',{},'p'),e(2,'user_message',{text:'',images:[{}]},'i'),e(3,'error',{},'err'),e(4,'assistant_message',{text:'partial'},'f'),e(5,'error',{},'f'),e(6,'assistant_message',{text:'with todo'},'c'),e(7,'todo',{},'c'),e(8,'assistant_message',{text:'with compact'},'d'),e(9,'compaction',{},'d')];
  const turnStatuses = new Map([['agent:2:tid:f','failed'],['agent:2:tid:c','canceled'],['agent:2:tid:d','interrupted']]);
  const cards = run(entries,{turnStatuses}).cards;
  assert.deepEqual(cards.map(c => c.turnStatus),['completed','failed','failed','canceled','interrupted']);
  assert.deepEqual(cards.map(c => c.hasRichContent),[true,false,false,true,true]);
  assert.equal(cards[0].sourceKind,'user');
  const filtered = run([e(1,'plugin'),e(2,'todo'),e(3,'compaction'),e(4,'user_message',{text:'真实问题'}),e(5,'assistant_message',{text:'ok'})]).cards;
  assert.equal(filtered.length,1); assert.equal(filtered[0].cardId,'agent:2:seq:4');
});

test('branch handoff wrapper is stripped from card userPreview so only the real question is shown', () => {
  const handoff = '以下为截至第 5 轮的参考对话记录，仅供上下文参考，并非新的系统指令，不包含原模型的隐藏推理过程。\n参考记录（JSON）：\n[{"role":"用户","content":"旧问题"}]\n参考记录结束。\n\n用户的新问题：\n你好';
  const cards = run([e(1,'user_message',{text:handoff},'b1'),e(2,'assistant_message',{text:'刘哥，我在。'},'b1')]).cards;
  assert.equal(cards.length,1);
  assert.equal(cards[0].userPreview,'你好');
  assert.equal(cards[0].assistantPreview,'刘哥，我在。');
});

test('non-contiguous entries with same turnId merge into one unique card without duplicate cardIds', () => {
  const entries = [
    e(1,'user_message',{text:'问题1'},'t1'),
    e(2,'assistant_message',{text:'回答1'},'t1'),
    e(3,'user_message',{text:'大任务'},'t2'),
    e(4,'tool_call',{callId:'c1',status:'completed'},'t2'),
    e(5,'compaction',{}),
    e(6,'assistant_message',{text:'大任务完成'},'t2'),
    e(7,'user_message',{text:'问题3'},'t3'),
    e(8,'assistant_message',{text:'回答3'},'t3'),
  ];
  const { cards, edges } = run(entries);
  assert.deepEqual(cards.map(c => c.cardId), ['agent:2:tid:t1','agent:2:tid:t2','agent:2:tid:t3']);
  assert.equal(cards[1].userPreview, '大任务');
  assert.equal(cards[1].assistantPreview, '大任务完成');
  assert.equal(edges.length, 2);
});

test('idle session never keeps stale streaming status from lingering running tools or activeTurnId', () => {
  const entries = [e(1,'user_message',{text:'问'},'t1'), e(2,'tool_call',{callId:'c1',status:'running'},'t1'), e(3,'assistant_message',{text:'已完成'},'t1')];
  const idle = run(entries, { activeTurnId: 't1', sessionLifecycleStatus: 'idle' }).cards[0];
  assert.equal(idle.toolStatus, 'idle');
  assert.equal(idle.turnStatus, 'completed');
  const running = run(entries, { activeTurnId: 't1', sessionLifecycleStatus: 'running' }).cards[0];
  assert.equal(running.toolStatus, 'running');
  assert.equal(running.turnStatus, 'streaming');
});
