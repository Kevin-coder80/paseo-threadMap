import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { BranchBudgetSchema, BranchCutPointSchema, BranchModeSchema, CameraStateSchema, CardPositionSchema, ErrorCodeSchema, GraphEdgeSchema, IndexingProgressSchema, RichBlockSummarySchema, SessionGroupSchema, TimelineCursorSchema, ToolDetailItemSchema, TurnCardSchema, TurnImageItemSchema, WorkspaceGraphSchema } from "./models.js";

const id = z.string().min(1);
const count = z.number().int().nonnegative();
const workspace = { workspaceId: id };
const handoffScope = z.enum(["full_until_turn", "recent_k_turns"]);
const phase = z.enum(["completed", "created_unregistered", "created_send_failed", "ambiguous_timeout"]);
const layoutPatch = z.object({ positions: z.record(id, CardPositionSchema).optional(), collapsedCardIds: z.array(id).optional(), camera: CameraStateSchema.optional(), focusAgentId: id.nullable().optional(), layoutBackup: z.record(id, CardPositionSchema).nullable().optional() });

export const getGraphRpc = defineRpc({ name: "threadmap.get-graph", input: z.object({ ...workspace, agentId: id.optional(), includeArchived: z.boolean().optional(), priorityAgentId: id.optional() }), output: WorkspaceGraphSchema });
export const loadOlderTurnsRpc = defineRpc({ name: "threadmap.load-older-turns", input: z.object({ ...workspace, agentId: id, cursor: TimelineCursorSchema, limit: z.number().int().positive() }), output: z.object({ cards: z.array(TurnCardSchema), edges: z.array(GraphEdgeSchema), nextCursor: TimelineCursorSchema.nullable(), hasOlder: z.boolean(), retirements: z.array(id) }) });
export const getTurnDetailRpc = defineRpc({ name: "threadmap.get-turn-detail", input: z.object({ ...workspace, agentId: id, cardId: id, epoch: id, seqStart: count, seqEnd: count }).refine(v => v.seqStart <= v.seqEnd), output: z.object({ userContent: z.string(), assistantContent: z.string(), tools: z.array(ToolDetailItemSchema), richBlocks: z.array(RichBlockSummarySchema), images: z.array(TurnImageItemSchema).optional(), hasGenUiPlugin: z.boolean().optional(), isPartial: z.boolean(), unavailableReason: z.string().optional() }) });
export const saveLayoutRpc = defineRpc({ name: "threadmap.save-layout", input: z.object({ ...workspace, agentId: id.optional(), expectedRevision: count, patch: layoutPatch }), output: z.object({ metaRevision: count, savedAt: z.string() }) });
export const recoverMetaRpc = defineRpc({ name: "threadmap.recover-meta", input: z.object({ ...workspace, agentId: id.optional(), action: z.enum(["restore_backup", "reset_meta"]) }), output: z.object({ metaRevision: count, savedAt: z.string() }) });
export const sendFollowUpRpc = defineRpc({ name: "threadmap.send-follow-up", input: z.object({ ...workspace, agentId: id, clientOperationId: id, prompt: z.string().min(1) }), output: z.object({ status: z.enum(["accepted", "rejected_running", "ambiguous"]), turnId: id.optional() }) });
export const previewBranchRpc = defineRpc({ name: "threadmap.preview-branch", input: z.object({ ...workspace, sourceAgentId: id, sourceCardId: id, targetProvider: id, targetModel: id, newPrompt: z.string().min(1), handoffScope, recentTurnCount: z.number().int().positive().optional() }), output: z.object({ branchMode: BranchModeSchema, cutPoint: BranchCutPointSchema, includedTurns: count, missingItems: z.array(z.string()), budget: BranchBudgetSchema, sharedCwdWarning: z.string(), targetSupportStatus: z.enum(["verified", "unverified", "unavailable"]), hasUnreadEarlierHistory: z.boolean(), blockedReason: z.string().nullable() }) });
export const createBranchRpc = defineRpc({ name: "threadmap.create-branch", input: z.object({ ...workspace, clientOperationId: id, sourceAgentId: id, sourceCardId: id, cutPoint: BranchCutPointSchema, targetConfig: z.object({ provider: id, model: id, modeId: id.optional(), thinkingOptionId: id.optional() }), handoffScope, recentTurnCount: z.number().int().positive().optional(), confirmedOverflowAction: z.string().optional(), newPrompt: z.string().min(1), newTitle: z.string().optional() }), output: z.object({ phase, newAgentId: id.optional(), branchEdge: GraphEdgeSchema.optional(), errorCode: ErrorCodeSchema.optional(), errorMessage: z.string().optional() }) });
export const recoverBranchRpc = defineRpc({ name: "threadmap.recover-branch", input: z.object({ ...workspace, clientOperationId: id, newAgentId: id, action: z.enum(["register_lineage", "retry_initial_prompt"]), newPrompt: z.string().min(1).optional(), handoffScope: handoffScope.optional(), recentTurnCount: z.number().int().positive().optional(), confirmedOverflowAction: z.string().optional() }), output: z.object({ phase, branchEdge: GraphEdgeSchema.optional(), errorCode: ErrorCodeSchema.optional(), errorMessage: z.string().optional() }) });

// These are plugin projection events, not claims about the host's raw Timeline protocol.
export const WorkspaceEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("agent_epoch_reset"), agentId: id, epoch: id }),
  z.object({ type: z.literal("turn_upsert"), card: TurnCardSchema }),
  z.object({ type: z.literal("turn_retire"), agentId: id, cardIds: z.array(id) }),
  z.object({ type: z.literal("session_status"), session: SessionGroupSchema }),
  z.object({ type: z.literal("edge_upsert"), edge: GraphEdgeSchema }),
  z.object({ type: z.literal("index_progress"), indexingProgress: IndexingProgressSchema }),
  z.object({ type: z.literal("meta_conflict"), metaRevision: count }),
  z.object({ type: z.literal("sync_warning"), message: z.string() }),
]);
export type WorkspaceEvent = z.infer<typeof WorkspaceEventSchema>;
export const watchWorkspaceSubscription = defineSubscription({ name: "threadmap.watch-workspace", input: z.object({ ...workspace, agentId: id.optional() }), event: WorkspaceEventSchema });
