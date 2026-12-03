import type { RpcOutput } from "@getpaseo/plugin";
import type { createBranchRpc, previewBranchRpc } from "../../shared/contracts";

export type BranchPreview = RpcOutput<typeof previewBranchRpc>;
export type BranchResult = RpcOutput<typeof createBranchRpc>;
export type BranchDraft = { prompt: string; provider: string; model: string; scope: "full_until_turn" | "recent_k_turns"; recentTurnCount: number; modeId: string; thinkingOptionId: string; confirmed: boolean; operationId?: string; cutPoint?: BranchPreview["cutPoint"]; result?: BranchResult };
export const emptyBranchDraft = (): BranchDraft => ({ prompt: "", provider: "", model: "", scope: "full_until_turn", recentTurnCount: 5, modeId: "", thinkingOptionId: "", confirmed: false });
export function parseRecentTurnCount(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const count = Number(text);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}
export function formatQuote(text: string): string {
  return text.trim().split(/\r?\n/).map(line => `> ${line}`).join("\n") + "\n\n";
}
export function verifiedCombination(provider: string, model: string): boolean {
  const path = model.startsWith(`${provider}/`) ? model : `${provider}/${model}`;
  return path === "better-paseo-antigravity/gemini-4-neon" || path === "pi/deepseek/deepseek-flash";
}
export function canCreate(draft: BranchDraft, preview: BranchPreview | null): boolean {
  if (!draft.prompt.trim() || !draft.provider || !draft.model || !preview || draft.operationId || preview.targetSupportStatus === "unavailable") return false;
  const blockers = (preview.blockedReason ?? "").split("；").filter(Boolean).filter(x => x !== "交接内容超过目标模型上下文预算，请缩小范围");
  return blockers.length === 0 && (!preview.budget.exceedsLimit || draft.confirmed);
}
export async function previewThenCreate<T>(draft: BranchDraft, preview: () => Promise<BranchPreview>, create: (preview: BranchPreview) => Promise<T>): Promise<{ preview: BranchPreview; result?: T }> {
  const checked = await preview();
  if (!canCreate(draft, checked)) return { preview: checked };
  return { preview: checked, result: await create(checked) };
}
export function recoveryActions(result?: BranchResult): Array<"register_lineage" | "retry_initial_prompt"> {
  if (result?.phase === "created_unregistered" || result?.phase === "ambiguous_timeout") return result.newAgentId ? ["register_lineage"] : [];
  if (result?.phase === "created_send_failed") return result.newAgentId ? ["retry_initial_prompt"] : [];
  return [];
}
