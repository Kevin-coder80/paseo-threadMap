import { test } from "node:test";
import assert from "node:assert/strict";
import { FollowUpService } from "../server/followup.ts";
const input = { workspaceId: "w", agentId: "a", clientOperationId: "op", prompt: "private" };
function mock(overrides = {}) {
  let sent = 0;
  const agent = { id: "a", workspaceId: "w", archivedAt: null, status: "idle", ...overrides };
  const ctx = { paseo: { agents: { ref: () => ({ refresh: async () => ({agent}), send: async () => { sent++; if (overrides.fail) throw Error("network"); } }) } } };
  return {ctx, count: () => sent};
}
test("accepted and duplicate operations send once even concurrently", async () => {
  const s = new FollowUpService(), m = mock();
  assert.deepEqual(await Promise.all([s.send(input,m.ctx),s.send(input,m.ctx)]), [{status:"accepted"},{status:"accepted"}]);
  assert.equal(m.count(),1); assert.deepEqual(await s.send(input,m.ctx),{status:"accepted"}); assert.equal(m.count(),1);
  await assert.rejects(s.send({...input, prompt:"different"},m.ctx));
});
test("running is rejected without send", async () => {
  const m = mock({status:"running"}); assert.deepEqual(await new FollowUpService().send(input,m.ctx),{status:"rejected_running"}); assert.equal(m.count(),0);
});
test("send errors are ambiguous and not resent", async () => {
  const m = mock({fail:true}), s = new FollowUpService(); assert.deepEqual(await s.send(input,m.ctx),{status:"ambiguous"}); assert.deepEqual(await s.send(input,m.ctx),{status:"ambiguous"}); assert.equal(m.count(),1);
});
test("cross workspace and archived agents are rejected", async () => {
  for (const extra of [{workspaceId:"other"},{archivedAt:"today"}]) { const m = mock(extra); await assert.rejects(new FollowUpService().send(input,m.ctx)); assert.equal(m.count(),0); }
});
