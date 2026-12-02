/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

export async function testStorage(_input: Record<string, never>, { paseo }: PluginHandlerContext) {
  const batchId = randomUUID();
  const labels = { "threadmap-stage0-test": "true", "threadmap-batch": batchId };
  const directory = join(homedir(), ".paseo", "plugin-data", "paseo-threadmap");
  const temp = join(directory, `.stage0-${batchId}.tmp`);
  const target = join(directory, `.stage0-${batchId}.json`);
  const lineage = { v: 1, sourceAgentId: "test-src", sourceCardId: "test-card", branchMode: "context_branch" };
  let storage = false, metadata = false, cleanup = false, error = false;
  let id: string | undefined;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = await open(temp, "wx", 0o600);
    try { await file.writeFile(JSON.stringify(lineage)); await file.sync(); } finally { await file.close(); }
    await rename(temp, target);
    const dir = await open(directory, "r");
    try { await dir.sync(); } finally { await dir.close(); }
    storage = JSON.stringify(JSON.parse(await readFile(target, "utf8"))) === JSON.stringify(lineage);
    const agent = await paseo.agents.create({ cwd: process.cwd(), config: { provider: "pi/deepseek/deepseek-flash" }, background: true, labels });
    id = agent.id;
    await agent.setMetadata({ "paseo-threadmap.lineage": lineage });
    const snapshot = await agent.refresh();
    const actual = snapshot?.agent.metadata?.["paseo-threadmap.lineage"];
    metadata = !!actual && typeof actual === "object" && !Array.isArray(actual) && actual.v === 1 && actual.sourceAgentId === "test-src" && actual.sourceCardId === "test-card" && actual.branchMode === "context_branch";
  } catch { error = true; }
  finally {
    let clean = true;
    for (const path of [temp, target]) {
      try { await unlink(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") clean = false; }
    }
    if (id) { try { await paseo.agents.ref(id).archive(); } catch { clean = false; } }
    try {
      // Discover even an agent whose create succeeded server-side but failed before returning.
      const found = await paseo.agents.list({ filter: { labels, includeBackground: true }, page: { limit: 100 } });
      if (found.pageInfo.nextCursor) clean = false;
      for (const { agent } of found.entries) { try { await paseo.agents.ref(agent.id).archive(); } catch { clean = false; } }
      const remaining = await paseo.agents.list({ filter: { labels, includeBackground: true }, page: { limit: 100 } });
      cleanup = clean && remaining.entries.length === 0 && !remaining.pageInfo.nextCursor;
    } catch { cleanup = false; }
  }
  return { batchId, storage, metadata, cleanup, error };
}
