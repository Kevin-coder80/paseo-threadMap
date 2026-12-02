import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type Step = { step: string; ok: boolean; durationMs: number; errorCode?: string; detail?: string };
type State = { state: "idle" | "running" | "finished"; batchId?: string; steps: Step[] };
let state: State = { state: "idle", steps: [] };
const randomUUID = () => `${Date.now().toString(36)}-${Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join("")}`;
const timeout = 45000;
const cwd = "/Users/liuwei/work/GPT/软件开发/paseo-threadMap";
const better = "better-paseo-antigravity/gemini-4-neon";
const pi = "pi/deepseek/deepseek-flash";
type Agent = Awaited<ReturnType<PluginHandlerContext["paseo"]["agents"]["create"]>>;

export function testBranch({ action }: { action: "start" | "status" }, ctx: PluginHandlerContext): State {
  if (action === "start" && state.state !== "running") {
    const run: State = { state: "running", batchId: randomUUID(), steps: [] };
    state = run;
    void execute(ctx, run).catch(() => { run.steps.push({ step: "fatal", ok: false, durationMs: 0, errorCode: "UNEXPECTED" }); }).finally(() => { run.state = "finished"; });
  }
  return { ...state, steps: [...state.steps] };
}
async function execute({ paseo }: PluginHandlerContext, run: State) {
  const ids = new Set<string>();
  const pending = new Set<Promise<unknown>>();
  const batchId = run.batchId!;
  const label = { "threadmap-stage0-test": "true", "threadmap-batch": batchId };
  const step = async <T>(name: string, fn: () => Promise<T>, ms = timeout): Promise<T> => {
    const t = Date.now(); let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([fn(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("TIMEOUT")), ms); })]);
      run.steps.push({ step: name, ok: true, durationMs: Date.now() - t });
      return result;
    } catch (e) {
      run.steps.push({ step: name, ok: false, durationMs: Date.now() - t, errorCode: e instanceof Error && e.message === "TIMEOUT" ? "TIMEOUT" : "FAILED" });
      throw e;
    } finally { if (timer) clearTimeout(timer); }
  };
  const assert = (name: string, ok: boolean, detail?: string) => { run.steps.push({ step: name, ok, durationMs: 0, ...(detail ? { detail } : {}) }); if (!ok) throw new Error("ASSERT"); };
  const create = async (name: string, provider: string, opId = randomUUID()) => {
    // Keep late create resolutions tracked. Cleanup waits for them before final verification.
    const p = paseo.agents.create({ cwd, config: { provider }, background: true, labels: { ...label, "threadmap-op-id": opId } }).then(a => { ids.add(a.id); return a; });
    pending.add(p); void p.finally(() => pending.delete(p)).catch(() => {});
    return step(name, () => p);
  };
  const archive = (name: string, a: Agent) => step(name, () => a.archive());
  const turn = (name: string, a: Agent, text: string) => step(name, () => a.run(text, { timeoutMs: 40000 }));
  const timeline = (name: string, a: Agent) => step(name, async () => {
    const page = await a.timeline.refetch({ direction: "tail", limit: 100, projection: "projected", wholeTurns: true });
    if (page.error || page.hasOlder || page.gap || page.staleCursor || page.reset) throw new Error("INCOMPLETE");
    return page;
  });
  const context = async (name: string, a: Agent) => {
    const p = await timeline(name, a);
    const u = p.entries.filter(e => e.item.type === "user_message");
    const one = u.find(e => e.item.type === "user_message" && e.item.text.includes("ALPHA-1"));
    const two = u.find(e => e.item.type === "user_message" && e.item.text.includes("BETA-2"));
    if (!one?.turnId || !two?.turnId || one.turnId === two.turnId) throw new Error("BOUNDARY");
    const entries = p.entries.filter(e => e.turnId === one.turnId && (e.item.type === "user_message" || e.item.type === "assistant_message"));
    const msg = entries.map(e => e.item.type === "user_message" || e.item.type === "assistant_message" ? `${e.item.type === "user_message" ? "用户" : "助手"}：${e.item.text}` : "").join("\n");
    assert(name + ".boundary", msg.includes("ALPHA-1") && !msg.includes("BETA-2") && entries.some(e => e.item.type === "assistant_message"));
    return msg;
  };
  const answer = async (name: string, a: Agent, ctx: string) => {
    await turn(name + ".run", a, `不要调用任何工具。仅根据参考对话回复其中的关键词：\n${ctx}`);
    const p = await timeline(name + ".timeline", a);
    const text = p.entries.filter(e => e.item.type === "assistant_message").map(e => e.item.type === "assistant_message" ? e.item.text : "").join("");
    assert(name + ".answer", text.includes("ALPHA-1") && !text.includes("BETA-2"), `alpha=${text.includes("ALPHA-1")};beta=${text.includes("BETA-2")}`);
  };
  try {
    try {
      const op = randomUUID(); const a = await create("two.create", better, op);
      const snapshot = await step("two.refresh", () => a.refresh());
      assert("two.idle", snapshot?.agent.status === "idle", `status=${snapshot?.agent.status ?? "unknown"}`);
      const found = await step("two.list", () => paseo.agents.list({ filter: { labels: { "threadmap-op-id": op }, includeBackground: true } }));
      assert("two.lookup", found.entries.length === 1 && found.entries[0]?.agent.id === a.id, `count=${found.entries.length}`);
      await turn("two.run", a, "不要调用任何工具，仅回复：OK-STEP1");
      const p = await timeline("two.timeline", a);
      assert("two.reply", p.entries.some(e => e.item.type === "assistant_message" && e.item.text.includes("OK-STEP1")));
    } catch { /* continue independent scenarios */ }
    for (const [sourceProvider, destProvider, name] of [[better, pi, "better-pi"], [pi, better, "pi-better"]] as const) {
      try {
        const source = await create(name + ".source.create", sourceProvider);
        await turn(name + ".source.first", source, "不要调用任何工具，仅回复：ALPHA-1");
        await turn(name + ".source.second", source, "不要调用任何工具，仅回复：BETA-2");
        const first = await context(name + ".source.timeline", source);
        const target = await create(name + ".target.create", destProvider);
        await answer(name + ".target", target, first);
        if (name === "better-pi") {
          try { const same = await create("same.create", better); await answer("same", same, first); } catch { /* independent */ }
          try {
            const running = source.run("不要调用任何工具，仅回复从1到200的数字。", { timeoutMs: 40000 });
            void running.catch(() => {});
            let active = false;
            for (let n = 0; n < 30; n++) { const snap = await step("running.refresh", () => source.refresh(), 5000); if (snap?.agent.status === "running") { active = true; break; } await new Promise<void>(r => setTimeout(r, 100)); }
            assert("running.observed", active);
            const during = await context("running.timeline", source);
            const branch = await create("running.create", pi);
            const after = await step("running.refresh-after-create", () => source.refresh());
            assert("running.overlap", after?.agent.status === "running", `status=${after?.agent.status ?? "unknown"}`);
            await answer("running.branch", branch, during);
            await step("running.finish", () => running);
          } catch { /* independent */ }
        }
        await archive(name + ".source.archive", source);
        const alive = await step(name + ".target.refresh", () => target.refresh());
        assert(name + ".independent", !!alive && !alive.agent.archivedAt, `status=${alive?.agent.status ?? "unknown"}`);
      } catch { /* continue other provider */ }
    }
  } finally {
    // A timeout does not cancel an in-flight create. Do not claim clean while unresolved.
    if (pending.size) { try { await step("cleanup.pending-create", () => Promise.allSettled([...pending]), 60000); } catch { /* report ambiguity */ } }
    for (const id of ids) { try { await archive("cleanup.archive-known", paseo.agents.ref(id)); } catch { /* try discovery too */ } }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        let cursor: string | undefined;
        do {
          const result = await step("cleanup.list", () => paseo.agents.list({ filter: { labels: label, includeBackground: true }, page: { limit: 100, ...(cursor ? { cursor } : {}) } }));
          for (const { agent } of result.entries) { try { await archive("cleanup.archive-found", paseo.agents.ref(agent.id)); } catch { /* surfaced in steps */ } }
          cursor = result.pageInfo.nextCursor ?? undefined;
        } while (cursor);
      } catch { /* surfaced in steps */ }
    }
    try {
      const remain = await step("cleanup.verify", () => paseo.agents.list({ filter: { labels: label, includeBackground: true }, page: { limit: 100 } }));
      assert("cleanup.empty", remain.entries.length === 0 && !remain.pageInfo.nextCursor && pending.size === 0, `remaining=${remain.entries.length};pending=${pending.size}`);
    } catch { /* surfaced in steps */ }
  }
}
