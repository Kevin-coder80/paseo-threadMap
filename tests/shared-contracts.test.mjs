import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Node strips TS but does not map TypeScript's emitted .js import back to .ts.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === './models.js' && context.parentURL?.endsWith('/shared/contracts.ts')) {
    return nextResolve('./models.ts', context);
  }
  return nextResolve(specifier, context);
} });
const c = await import('../shared/contracts.ts');
const m = await import('../shared/models.ts');
const rpcs = [c.getGraphRpc, c.loadOlderTurnsRpc, c.getTurnDetailRpc, c.saveLayoutRpc, c.sendFollowUpRpc, c.previewBranchRpc, c.createBranchRpc, c.recoverBranchRpc, c.recoverMetaRpc];
const cutPoint = { sourceAgentId: 'a', sourceCardId: 'c', sourceEpoch: "1", sourceSeqEnd: 2 };
const card = { cardId: 'c', agentId: 'a', anchorKind: 'provider_turn_id', providerTurnId: 't', epoch: "1", seqStart: 1, seqEnd: 2, displayOrder: 0, userPreview: '', assistantPreview: '', modelId: null, modelScope: 'unknown', toolCallCount: 0, toolCountPartial: false, toolStatus: 'idle', turnStatus: 'completed', sourceKind: 'uncertain', hasRichContent: false };
const edge = { edgeId: 'e', kind: 'branch', fromCardId: 'c', toCardId: 'd', fromAgentId: 'a', toAgentId: 'b', branchMode: 'context_branch', evidenceSource: 'lineage' };
const session = { agentId: 'a', title: '', providerId: 'pi', currentModelId: null, lifecycleStatus: 'idle', isArchived: false, hasUnknownParent: false, hostParentAgentId: null, hasOlderHistory: false, olderCursor: null };
const progress = { completed: 0, total: 1, status: 'indexing' };
const inputs = [
  { workspaceId: 'w' }, { workspaceId: 'w', agentId: 'a', cursor: {epoch: "1", seq: 2}, limit: 20 },
  { workspaceId: 'w', agentId: 'a', cardId: 'c', epoch: "1", seqStart: 1, seqEnd: 2 },
  { workspaceId: 'w', expectedRevision: 0, patch: {} }, { workspaceId: 'w', agentId: 'a', clientOperationId: 'op', prompt: 'hello' },
  { workspaceId: 'w', sourceAgentId: 'a', sourceCardId: 'c', targetProvider: 'pi', targetModel: 'model', newPrompt: 'hello', handoffScope: 'full_until_turn' },
  { workspaceId: 'w', clientOperationId: 'op', sourceAgentId: 'a', sourceCardId: 'c', cutPoint, targetConfig: {provider: 'pi', model: 'model'}, handoffScope: 'full_until_turn', newPrompt: 'hello' },
  { workspaceId: 'w', clientOperationId: 'op', newAgentId: 'b', action: 'register_lineage' },
  { workspaceId: 'w', action: 'restore_backup' },
];
const outputs = [
  { hostId: 'h', workspaceId: 'w', schemaVersion: 1, metaRevision: 0, metaHealth: 'ok', sessions: [session], cards: [card], edges: [edge], layout: {positions: {}, collapsedCardIds: []}, camera: null, indexingProgress: progress },
  {cards: [card], edges: [edge], nextCursor: null, hasOlder: false, retirements: []},
  {userContent: '', assistantContent: '', tools: [], richBlocks: [], isPartial: false},
  {metaRevision: 1, savedAt: 'now'}, {status: 'accepted'},
  {branchMode: 'context_branch', cutPoint, includedTurns: 1, missingItems: [], budget: {estimatedTokens: 20, limitTokens: null, isEstimated: true, exceedsLimit: false}, sharedCwdWarning: 'shared', targetSupportStatus: 'verified', hasUnreadEarlierHistory: false, blockedReason: null},
  {phase: 'completed', newAgentId: 'b', branchEdge: edge}, {phase: 'completed', branchEdge: edge},
  {metaRevision: 2, savedAt: 'now'},
];
test('all exact names follow Paseo naming rules', () => {
  assert.deepEqual([...rpcs, c.watchWorkspaceSubscription].map(x => x.name), ['threadmap.get-graph','threadmap.load-older-turns','threadmap.get-turn-detail','threadmap.save-layout','threadmap.send-follow-up','threadmap.preview-branch','threadmap.create-branch','threadmap.recover-branch','threadmap.recover-meta','threadmap.watch-workspace']);
  for (const x of [...rpcs, c.watchWorkspaceSubscription]) assert.match(x.name, /^[a-z][a-z0-9.-]*$/);
});
for (const [i, rpc] of rpcs.entries()) test(`${rpc.name} validates both directions`, () => {
  assert.equal(rpc.input.safeParse(inputs[i]).success, true);
  assert.equal(rpc.output.safeParse(outputs[i]).success, true);
  assert.equal(rpc.input.safeParse({...inputs[i], workspaceId: undefined}).success, false);
  assert.equal(rpc.output.safeParse({}).success, false);
});
test('recover-meta accepts only explicit recovery actions and layout backup can be cleared', () => {
  assert.equal(c.recoverMetaRpc.input.safeParse({workspaceId:'w',action:'reset_meta'}).success,true);
  assert.equal(c.recoverMetaRpc.input.safeParse({workspaceId:'w',action:'erase'}).success,false);
  assert.equal(c.saveLayoutRpc.input.safeParse({workspaceId:'w',expectedRevision:0,patch:{layoutBackup:null}}).success,true);
});
test('models reject invalid enums, invalid edges and invalid cursors', () => {
  assert.equal(m.TurnCardSchema.safeParse({...card, modelScope: 'invented'}).success, false);
  assert.equal(m.TurnCardSchema.safeParse({...card, sourceKind: 'invented'}).success, false);
  assert.equal(m.TurnCardSchema.safeParse({...card, seqStart: 3}).success, false);
  assert.equal(m.GraphEdgeSchema.safeParse({...edge, kind: 'invalid'}).success, false);
  assert.equal(m.GraphEdgeSchema.safeParse({...edge, branchMode: 'fork'}).success, false);
  assert.equal(m.GraphEdgeSchema.safeParse({edgeId:'e', kind:'session_parent_unknown_turn', fromAgentId:'a', toAgentId:'b', fromCardId:'c', evidenceSource:'parent'}).success, false);
  assert.equal(m.TimelineCursorSchema.safeParse({epoch: "0", seq: -1}).success, false);
});
test('session history pagination fields are required and validated', () => {
  assert.equal(m.SessionGroupSchema.safeParse({...session, hasOlderHistory: true, olderCursor: {epoch: "1", seq: 2}}).success, true);
  assert.equal(m.SessionGroupSchema.safeParse({...session, hasOlderHistory: undefined}).success, false);
  assert.equal(m.SessionGroupSchema.safeParse({...session, olderCursor: undefined}).success, false);
  assert.equal(m.SessionGroupSchema.safeParse({...session, olderCursor: {epoch: "1", seq: -1}}).success, false);
  assert.equal(m.SessionGroupSchema.safeParse({...session, hasOlderHistory: 'yes'}).success, false);
});
test('branch edge accepts and validates optional archived source summary', () => {
  assert.equal(m.GraphEdgeSchema.safeParse({...edge, sourceSessionTitle: '父会话', sourceTurnOrder: 3, sourceArchived: true}).success, true);
  for (const invalid of [{sourceSessionTitle: 1}, {sourceTurnOrder: -1}, {sourceTurnOrder: 1.5}, {sourceArchived: 'yes'}]) {
    assert.equal(m.GraphEdgeSchema.safeParse({...edge, ...invalid}).success, false);
  }
});
test('branch inputs validate optional recent turn count', () => {
  for (const [rpc, input] of [[c.previewBranchRpc, inputs[5]], [c.createBranchRpc, inputs[6]]]) {
    assert.equal(rpc.input.safeParse({...input, handoffScope: 'recent_k_turns', recentTurnCount: 3}).success, true);
    assert.equal(rpc.input.safeParse({...input, handoffScope: 'recent_k_turns'}).success, true);
    for (const recentTurnCount of [0, -1, 1.5, '3']) assert.equal(rpc.input.safeParse({...input, handoffScope: 'recent_k_turns', recentTurnCount}).success, false);
  }
});
test('branch preview requires and validates blocking fields', () => {
  const schema = c.previewBranchRpc.output;
  assert.equal(schema.safeParse({...outputs[5], hasUnreadEarlierHistory: true, blockedReason: '历史尚未读完'}).success, true);
  for (const patch of [{hasUnreadEarlierHistory: undefined}, {blockedReason: undefined}, {hasUnreadEarlierHistory: 'yes'}, {blockedReason: false}]) {
    assert.equal(schema.safeParse({...outputs[5], ...patch}).success, false);
  }
});
test('subscription validates each projected event and rejects malformed events', () => {
  assert.equal(c.watchWorkspaceSubscription.input.safeParse({workspaceId:'w'}).success, true);
  assert.equal(c.watchWorkspaceSubscription.input.safeParse({}).success, false);
  const events = [{type:'agent_epoch_reset', agentId:'a', epoch:"1"}, {type:'turn_upsert',card}, {type:'turn_retire',agentId:'a',cardIds:['c']}, {type:'session_status',session}, {type:'edge_upsert',edge}, {type:'index_progress',indexingProgress:progress}, {type:'meta_conflict',metaRevision:1}, {type:'sync_warning',message:'reconnecting'}];
  for (const e of events) assert.equal(c.watchWorkspaceSubscription.event.safeParse(e).success, true, e.type);
  assert.equal(c.watchWorkspaceSubscription.event.safeParse({type:'turn_upsert'}).success, false);
  assert.equal(c.watchWorkspaceSubscription.event.safeParse({type:'rewind'}).success, false);
});
