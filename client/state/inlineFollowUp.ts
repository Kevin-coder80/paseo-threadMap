import type { DraftStore } from "./draftStore";

let sequence = 0;
type Send = (input: { workspaceId: string; agentId: string; clientOperationId: string; prompt: string }) => Promise<{ status: "accepted" | "rejected_running" | "ambiguous" }>;
export async function sendInlineFollowUp(drafts: DraftStore, workspaceId: string, agentId: string, send: Send): Promise<"accepted" | "rejected_running" | "ambiguous" | "skipped"> {
  const prompt = drafts.getFollowUpDraft(agentId);
  if (!prompt.trim() || !drafts.beginSending(agentId)) return "skipped";
  const clientOperationId = `followup-inline-${Date.now()}-${++sequence}-${Math.random().toString(36).slice(2)}`;
  try {
    const result = await send({ workspaceId, agentId, clientOperationId, prompt });
    if (result.status === "accepted" && drafts.getFollowUpDraft(agentId) === prompt) drafts.clearFollowUpDraft(agentId);
    return result.status;
  } catch { return "ambiguous"; }
  finally { drafts.endSending(agentId); }
}
