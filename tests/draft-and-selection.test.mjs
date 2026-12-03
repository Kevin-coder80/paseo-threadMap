import { test } from "node:test";
import assert from "node:assert/strict";
import { DraftStore, workspaceDraftStore } from "../client/state/draftStore.ts";
import { SelectionStore } from "../client/state/selectionStore.ts";

test("reading, native session and composer target remain independent", () => {
  const s = new SelectionStore("a"); s.setComposerTargetAgent("a"); s.selectCard("card-b");
  assert.deepEqual(s.getState(), { selectedCardId: "card-b", nativeActiveAgentId: "a", composerTargetAgentId: "a" });
  s.setNativeActiveAgent("b"); assert.equal(s.getState().selectedCardId, "card-b"); assert.equal(s.getState().composerTargetAgentId, "a");
  s.setComposerTargetAgent("b"); assert.equal(s.getState().nativeActiveAgentId, "b"); assert.equal(s.getState().selectedCardId, "card-b");
});
test("drafts and in-flight lock are isolated by agent and card", () => {
  const d = new DraftStore(); d.setFollowUpDraft("a", "甲"); d.setFollowUpDraft("b", "乙"); d.setBranchDraft("a", "分支甲"); d.setBranchDraft("b", "分支乙");
  assert.equal(d.getFollowUpDraft("a"), "甲"); assert.equal(d.getBranchDraft("a"), "分支甲");
  d.clearFollowUpDraft("a"); d.clearBranchDraft("b"); assert.equal(d.getFollowUpDraft("b"), "乙"); assert.equal(d.getBranchDraft("a"), "分支甲");
  assert.equal(d.beginSending("a"), true); assert.equal(d.beginSending("a"), false); assert.equal(d.beginSending("b"), true); d.endSending("a"); assert.equal(d.isSending("b"), true);
  assert.equal(workspaceDraftStore("h","w"), workspaceDraftStore("h","w")); assert.notEqual(workspaceDraftStore("h","w"), workspaceDraftStore("h2","w"));
});
