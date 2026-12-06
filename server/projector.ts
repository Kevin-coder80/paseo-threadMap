import type { GraphEdge, TurnCard, TurnStatus, ToolStatus } from "../shared/models.js";
import { inheritedContextSummary } from "../shared/inherited-context.js";

export { migrateAnchoredPositions } from "../shared/anchor-migration.js";

// A structural subset of a Paseo projected entry. Optional fields permit providers
// that supply extra per-turn metadata without assuming 0.18.2 always supplies it.
export interface TimelineEntry {
  seqStart: number;
  seqEnd: number;
  turnId?: string | null;
  model?: string | null;
  item: { type: string; text?: string; images?: unknown[]; callId?: string | null; status?: string; model?: string | null; kind?: string; pluginId?: string; version?: number; data?: unknown };
}

export interface ProjectTimelineOptions {
  agentId: string;
  epoch: string;
  entries: readonly TimelineEntry[];
  hasOlder?: boolean;
  /** True only when the last projected turn is known to be the session's latest. */
  isLatestTurn: boolean;
  sessionCurrentModelId: string | null;
  existingCards?: ReadonlyMap<string, TurnCard>;
  activeTurnId?: string | null;
  /** Session lifecycle status ("running" | "idle" | "error" | "closed"); non-running sessions never keep stale streaming turns. */
  sessionLifecycleStatus?: string | null;
  /** Explicit lifecycle evidence, keyed by cardId; never inferred from tool cancellation. */
  turnStatuses?: ReadonlyMap<string, TurnStatus>;
}

const HANDOFF_END_MARKER = "\n参考记录结束。\n\n用户的新问题：\n";
export function extractInheritedBadge(text: string): string | null {
  return /^> (📎 已继承[^\r\n]*)\r?\n\r?\n/.exec(text)?.[1] ?? null;
}
export function extractDisplayUserText(text: string): string {
  text = text.replace(/^> 📎 已继承[^\r\n]*\r?\n\r?\n/, "");
  if (!text.startsWith("以下为截至")) return text;
  const idx = text.indexOf(HANDOFF_END_MARKER);
  return idx >= 0 ? text.slice(idx + HANDOFF_END_MARKER.length) : text;
}

function preview(text: string, limit: number): string {
  const cleaned = text.replace(/^\s*(?:`{3,}|~{3,})[^\n]*$/gm, " ")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/\s+/gu, " ").trim();
  // Replace malformed input surrogates rather than emit invalid Unicode.
  return Array.from(cleaned, c => /^[\uD800-\uDFFF]$/.test(c) ? "\uFFFD" : c).slice(0, limit).join("");
}

function previewMarkdown(text: string, limit: number): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  const hadUiBlock = /(?:^|\n)\s*`{3,}(?:ui|app)\b/i.test(normalized);
  const cleaned = normalized
    .replace(/(?:^|\n)\s*`{3,}(?:ui|app)\b[^\n]*\n[\s\S]*?(?:\n\s*`{3,}\s*(?=\n|$)|$)/gi, "\n")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => alt.trim() ? `[图片: ${alt.trim()}]` : "[图片]")
    .replace(/^\s*(?:`{3,}|~{3,})[^\n]*$/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const out = cleaned || (hadUiBlock ? "（含交互卡片）" : "");
  return Array.from(out, c => /^[\uD800-\uDFFF]$/.test(c) ? "\uFFFD" : c).slice(0, limit).join("");
}

function withinBytes(text: string, budget: number): string {
  let result = "";
  let used = 0;
  for (const c of text) {
    const bytes = Buffer.byteLength(c, "utf8");
    if (used + bytes > budget) break;
    result += c;
    used += bytes;
  }
  return result;
}

/** Projects one ordered page. The caller decides whether its boundaries are complete. */
export function projectTimeline(options: ProjectTimelineOptions): { cards: TurnCard[]; edges: GraphEdge[] } {
  const groups: TimelineEntry[][] = [];
  const groupsByTurnId = new Map<string, TimelineEntry[]>();
  for (const entry of options.entries) {
    const turnId = entry.turnId || null;
    if (turnId) {
      const existing = groupsByTurnId.get(turnId);
      if (existing) { existing.push(entry); continue; }
      const next = [entry];
      groups.push(next);
      groupsByTurnId.set(turnId, next);
      continue;
    }
    const group = groups[groups.length - 1];
    const currentId = group?.[0].turnId || null;
    if (!group || currentId !== null || entry.item.type === "user_message") {
      groups.push([entry]);
    } else {
      group.push(entry);
    }
  }
  const sessionCanStream = !options.sessionLifecycleStatus || options.sessionLifecycleStatus === "running";

  const cards: TurnCard[] = groups.flatMap((group, index): TurnCard[] => {
    const first = group[0];
    const turnId = first.turnId || null;
    const cardId = `${options.agentId}:${options.epoch}:${turnId ? `tid:${turnId}` : `seq:${first.seqStart}`}`;
    const old = options.existingCards?.get(cardId);
    const model = group.map(e => e.model || e.item.model).find((m): m is string => typeof m === "string" && m.length > 0);
    const modelId = model ?? (old ? old.modelId : options.isLatestTurn && index === groups.length - 1 ? options.sessionCurrentModelId || null : null);
    const modelScope = model ? "turn" : old ? old.modelScope : modelId !== null ? "session_current" : "unknown";
    const calls = new Map<string, string>();
    const anonymous: string[] = [];
    for (const { item } of group) {
      if (item.type !== "tool_call") continue;
      if (item.callId) calls.set(item.callId, item.status ?? "");
      else anonymous.push(item.status ?? "");
    }
    const statuses = [...calls.values(), ...anonymous];
    const toolStatus: ToolStatus = sessionCanStream && statuses.includes("running") ? "running" : statuses.includes("failed") ? "failed" : "idle";
    const userText = group.filter(e => e.item.type === "user_message").map(e => extractDisplayUserText(e.item.text ?? "")).join("\n");
    const assistantText = group.map(e => {
      if (e.item.type === "assistant_message") return e.item.text ?? "";
      if (e.item.type === "plugin" && e.item.kind === "genui-text" && e.item.data && typeof e.item.data === "object") {
        const text = (e.item.data as Record<string, unknown>).text;
        return typeof text === "string" ? text : "";
      }
      return "";
    }).filter(Boolean).join("\n");
    const userPreview = withinBytes(preview(userText, 240), 2048);
    const assistantPreview = withinBytes(previewMarkdown(assistantText, 420), 2048 - Buffer.byteLength(userPreview, "utf8"));
    const explicitStatus = options.turnStatuses?.get(cardId);
    const hasError = group.some(e => e.item.type === "error");
    const hasUserImages = group.some(e => e.item.type === "user_message" && !!e.item.images?.length);
    const hasRichContent = hasUserImages || group.some(e => (e.item.type === "plugin" && inheritedContextSummary(e.item) === null) || ["compaction", "todo"].includes(e.item.type));
    if (!userText.trim() && !assistantText.trim() && statuses.length === 0 && !hasError && !hasUserImages) return [];
    const turnStatus: TurnStatus = explicitStatus === "failed" || (hasError && !assistantText.trim()) ? "failed"
      : explicitStatus === "canceled" || explicitStatus === "interrupted" ? explicitStatus
      : sessionCanStream && (toolStatus === "running" || (!!turnId && options.activeTurnId === turnId)) ? "streaming"
      : explicitStatus ?? "completed";
    return [{
      cardId, agentId: options.agentId, epoch: options.epoch,
      anchorKind: turnId ? "provider_turn_id" : "entry_seq_start", providerTurnId: turnId,
      seqStart: first.seqStart, seqEnd: group.reduce((end, e) => Math.max(end, e.seqEnd), first.seqEnd), displayOrder: index,
      userPreview, assistantPreview, modelId, modelScope,
      toolCallCount: statuses.length, toolCountPartial: !!options.hasOlder && index === 0, toolStatus, turnStatus,
      sourceKind: group.some(e => e.item.type === "user_message") ? "user" : "uncertain",
      hasRichContent,
    }];
  }).map((card, index) => ({ ...card, displayOrder: index }));
  const edges: GraphEdge[] = cards.slice(1).map((card, i) => ({
    edgeId: `seq:${cards[i].cardId}->${card.cardId}`, kind: "sequential",
    fromCardId: cards[i].cardId, toCardId: card.cardId,
    fromAgentId: options.agentId, toAgentId: options.agentId, evidenceSource: "timeline_sequence",
  }));
  return { cards, edges };
}
