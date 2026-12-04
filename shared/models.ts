import { z } from "zod";

const id = z.string().min(1);
const count = z.number().int().nonnegative();

export const MetaHealthSchema = z.enum(["ok", "readonly_degraded", "corrupted"]);
export const TurnStatusSchema = z.enum(["streaming", "completed", "canceled", "failed", "interrupted"]);
export const ToolStatusSchema = z.enum(["idle", "running", "failed"]);
export const ModelScopeSchema = z.enum(["turn", "session_current", "unknown"]);
export const SourceKindSchema = z.enum(["user", "system", "automated", "uncertain"]);
export const BranchModeSchema = z.enum(["native_fork", "context_branch"]);
export const ErrorCodeSchema = z.enum(["HISTORY_UNAVAILABLE", "REVISION_CONFLICT", "STORAGE_READONLY", "PROVIDER_UNAVAILABLE", "INVALID_CUT_POINT", "AGENT_RUNNING"]);
export const TimelineCursorSchema = z.object({ epoch: id, seq: count });
export const CardPositionSchema = z.object({ x: z.number().finite(), y: z.number().finite() });
export const CameraStateSchema = CardPositionSchema.extend({ zoom: z.number().finite().positive() });
export const LayoutStateSchema = z.object({
  positions: z.record(id, CardPositionSchema),
  collapsedCardIds: z.array(id),
  focusAgentId: id.nullable().optional(),
  layoutBackup: z.record(id, CardPositionSchema).optional(),
});
export const IndexingProgressSchema = z.object({ completed: count, total: count, status: z.enum(["idle", "indexing", "completed", "canceled", "failed"]) });
export const SessionGroupSchema = z.object({
  agentId: id, title: z.string(), providerId: id, currentModelId: z.string().nullable(),
  lifecycleStatus: z.string(), isArchived: z.boolean(), hasPendingPermission: z.boolean().optional(), hasUnknownParent: z.boolean(), hostParentAgentId: id.nullable(),
  hasOlderHistory: z.boolean(), olderCursor: TimelineCursorSchema.nullable(),
});
export const TurnCardSchema = z.object({
  cardId: id, agentId: id, anchorKind: z.enum(["provider_turn_id", "entry_seq_start", "seq_fallback"]), providerTurnId: id.nullable(),
  epoch: id, seqStart: count, seqEnd: count, displayOrder: count,
  userPreview: z.string(), assistantPreview: z.string(), modelId: z.string().nullable(), modelScope: ModelScopeSchema,
  toolCallCount: count, toolCountPartial: z.boolean(), toolStatus: ToolStatusSchema, turnStatus: TurnStatusSchema,
  sourceKind: SourceKindSchema, hasRichContent: z.boolean(),
}).refine(v => v.seqStart <= v.seqEnd, { message: "seqStart must not exceed seqEnd" });
export const GraphEdgeSchema = z.discriminatedUnion("kind", [
  z.object({ edgeId: id, kind: z.literal("sequential"), fromCardId: id, toCardId: id, fromAgentId: id, toAgentId: id, evidenceSource: z.string().min(1) }),
  z.object({ edgeId: id, kind: z.literal("branch"), fromCardId: id, toCardId: id, fromAgentId: id, toAgentId: id, branchMode: BranchModeSchema, evidenceSource: z.string().min(1), sourceSessionTitle: z.string().optional(), sourceTurnOrder: count.optional(), sourceArchived: z.boolean().optional() }),
  z.object({ edgeId: id, kind: z.literal("collaboration"), fromCardId: id, toCardId: id, fromAgentId: id, toAgentId: id, evidenceSource: z.string().min(1) }),
  z.object({ edgeId: id, kind: z.literal("session_parent_unknown_turn"), fromAgentId: id, toAgentId: id, evidenceSource: z.string().min(1) }).strict(),
]);
export const BranchCutPointSchema = z.object({ sourceAgentId: id, sourceCardId: id, sourceEpoch: id, sourceSeqEnd: count });
export const ToolDetailItemSchema = z.object({ callId: id.nullable(), name: z.string(), status: ToolStatusSchema, inputSummary: z.string().nullable(), outputSummary: z.string().nullable(), truncated: z.boolean() });
export const RichBlockSummarySchema = z.object({ kind: z.string().min(1), summary: z.string() });
export const TurnImageItemSchema = z.object({
  id: id,
  source: z.enum(["user", "assistant"]),
  uri: z.string().min(1),
  alt: z.string().optional(),
  fileName: z.string().optional(),
});
export const BranchBudgetSchema = z.object({ estimatedTokens: count, limitTokens: count.nullable(), isEstimated: z.boolean(), exceedsLimit: z.boolean() });
export const WorkspaceGraphSchema = z.object({
  hostId: id, workspaceId: id, schemaVersion: count, metaRevision: count, metaHealth: MetaHealthSchema,
  sessions: z.array(SessionGroupSchema), cards: z.array(TurnCardSchema), edges: z.array(GraphEdgeSchema),
  layout: LayoutStateSchema, camera: CameraStateSchema.nullable(), indexingProgress: IndexingProgressSchema,
});

export type MetaHealth = z.infer<typeof MetaHealthSchema>;
export type TurnStatus = z.infer<typeof TurnStatusSchema>;
export type ToolStatus = z.infer<typeof ToolStatusSchema>;
export type ModelScope = z.infer<typeof ModelScopeSchema>;
export type SourceKind = z.infer<typeof SourceKindSchema>;
export type BranchMode = z.infer<typeof BranchModeSchema>;
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export type TimelineCursor = z.infer<typeof TimelineCursorSchema>;
export type CardPosition = z.infer<typeof CardPositionSchema>;
export type CameraState = z.infer<typeof CameraStateSchema>;
export type LayoutState = z.infer<typeof LayoutStateSchema>;
export type IndexingProgress = z.infer<typeof IndexingProgressSchema>;
export type SessionGroup = z.infer<typeof SessionGroupSchema>;
export type TurnCard = z.infer<typeof TurnCardSchema>;
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;
export type BranchCutPoint = z.infer<typeof BranchCutPointSchema>;
export type ToolDetailItem = z.infer<typeof ToolDetailItemSchema>;
export type RichBlockSummary = z.infer<typeof RichBlockSummarySchema>;
export type TurnImageItem = z.infer<typeof TurnImageItemSchema>;
export type BranchBudget = z.infer<typeof BranchBudgetSchema>;
export type WorkspaceGraph = z.infer<typeof WorkspaceGraphSchema>;
