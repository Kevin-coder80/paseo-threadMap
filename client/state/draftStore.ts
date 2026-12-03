import type { BranchDraft } from "./branchFlow";

export const DEFAULT_QUICK_WORDS: readonly string[] = ["展开说明", "举例", "通俗易懂", "对比解释"];
export function appendQuickWord(prompt: string, word: string): string { return prompt ? `${prompt}${/\s$/.test(prompt) ? "" : " "}${word}` : word; }

export class DraftStore {
  private followUps = new Map<string, string>();
  private branches = new Map<string, string>();
  private branchOptions = new Map<string, BranchDraft>();
  private sending = new Set<string>();
  private customQuickWords: string[] = [];
  getCustomQuickWords(): string[] { return [...this.customQuickWords]; }
  addQuickWord(value: string): void { const word = value.trim(); if (word && !this.customQuickWords.includes(word) && !DEFAULT_QUICK_WORDS.includes(word)) { this.customQuickWords.push(word); this.notify(); } }
  removeQuickWord(value: string): void { this.customQuickWords = this.customQuickWords.filter(word => word !== value); this.notify(); }
  private listeners = new Set<() => void>();
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private notify(): void { for (const listener of this.listeners) listener(); }
  isSending(agentId: string): boolean { return this.sending.has(agentId); }
  beginSending(agentId: string): boolean { if (this.sending.has(agentId)) return false; this.sending.add(agentId); this.notify(); return true; }
  endSending(agentId: string): void { this.sending.delete(agentId); this.notify(); }
  getFollowUpDraft(agentId: string): string { return this.followUps.get(agentId) ?? ""; }
  setFollowUpDraft(agentId: string, text: string): void { this.followUps.set(agentId, text); this.notify(); }
  clearFollowUpDraft(agentId: string): void { this.followUps.delete(agentId); this.notify(); }
  getBranchDraft(cardId: string): string { return this.branches.get(cardId) ?? ""; }
  setBranchDraft(cardId: string, text: string): void { this.branches.set(cardId, text); const old = this.branchOptions.get(cardId); if (old) this.branchOptions.set(cardId, { ...old, prompt: text }); this.notify(); }
  getBranchOptions(cardId: string): BranchDraft { return this.branchOptions.get(cardId) ?? { prompt: this.getBranchDraft(cardId), provider: "", model: "", scope: "full_until_turn", recentTurnCount: 5, modeId: "", thinkingOptionId: "", confirmed: false }; }
  setBranchOptions(cardId: string, options: BranchDraft): void { this.branchOptions.set(cardId, options); this.branches.set(cardId, options.prompt); this.notify(); }
  clearBranchDraft(cardId: string): void { this.branches.delete(cardId); this.branchOptions.delete(cardId); this.notify(); }
}
// Scoped by host and workspace, surviving panel remounts during session switches.
const scopes = new Map<string, DraftStore>();
export function workspaceDraftStore(hostId: string, workspaceId: string): DraftStore {
  const key = JSON.stringify([hostId, workspaceId]);
  let store = scopes.get(key);
  if (!store) { store = new DraftStore(); scopes.set(key, store); }
  return store;
}
