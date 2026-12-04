/// <reference types="node" />
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { BranchCutPointSchema, CameraStateSchema, GraphEdgeSchema, LayoutStateSchema, TurnCardSchema } from "../shared/models.js";
import type { CameraState, GraphEdge, LayoutState, MetaHealth } from "../shared/models.js";

const PreviewIndexSchema = z.object({ schemaVersion: z.literal(1), cards: z.array(TurnCardSchema) }).strict();
export type PreviewIndex = z.infer<typeof PreviewIndexSchema>;

export interface L1MetaStore {
  read(hostId: string, workspaceId: string, agentId?: string): Promise<{
    layout: LayoutState; camera: CameraState | null; branchEdges: GraphEdge[];
    metaRevision: number; metaHealth: MetaHealth;
  }>;
}

export const emptyL1MetaStore: L1MetaStore = {
  async read() {
    return { layout: { positions: {}, collapsedCardIds: [] }, camera: null, branchEdges: [], metaRevision: 0, metaHealth: "ok" };
  },
};

const MetaSchema = z.object({
  schemaVersion: z.literal(1), metaRevision: z.number().int().nonnegative(), updatedAt: z.string().min(1),
  layout: LayoutStateSchema, camera: CameraStateSchema.nullable(),
  branchEdges: z.array(GraphEdgeSchema.refine(edge => edge.kind === "branch")),
}).strict();
type Meta = z.infer<typeof MetaSchema>;
export type LayoutPatch = { positions?: LayoutState["positions"]; collapsedCardIds?: string[]; focusAgentId?: string | null; layoutBackup?: LayoutState["layoutBackup"] | null; camera?: CameraState };
const PatchSchema = z.object({
  positions: LayoutStateSchema.shape.positions.optional(), collapsedCardIds: LayoutStateSchema.shape.collapsedCardIds.optional(),
  focusAgentId: LayoutStateSchema.shape.focusAgentId, layoutBackup: LayoutStateSchema.shape.layoutBackup.nullable(),
  camera: CameraStateSchema.optional(),
}).strict();
const queues = new Map<string, Promise<void>>();
let lastStamp = 0;
function stamp(): string { lastStamp = Math.max(Date.now(), lastStamp + 1); return String(lastStamp); }
function storageError(code: "STORAGE_READONLY" | "REVISION_CONFLICT", revision?: number): Error & { code: string; currentRevision?: number } {
  return Object.assign(new Error(code), { code, ...(revision === undefined ? {} : { currentRevision: revision }) });
}
function isPermissionError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && ["EACCES", "EPERM", "EROFS"].includes(String(error.code));
}
async function atomicWrite(dir: string, filename: string, data: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = join(dir, `.graph-meta.${randomUUID()}.tmp`);
  try {
    const file = await open(tmp, "wx", 0o600);
    try { await file.writeFile(data, "utf8"); await file.sync(); } finally { await file.close(); }
    await rename(tmp, join(dir, filename));
    const directory = await open(dir, "r");
    try { await directory.sync(); } finally { await directory.close(); }
  } finally { await unlink(tmp).catch(() => {}); }
}
function emptyMeta(): Meta {
  return { schemaVersion: 1, metaRevision: 0, updatedAt: new Date(0).toISOString(), layout: { positions: {}, collapsedCardIds: [] }, camera: null, branchEdges: [] };
}
function parseMeta(raw: string): Meta | null {
  try { const result = MetaSchema.safeParse(JSON.parse(raw)); return result.success ? result.data : null; } catch { return null; }
}

export class FileL1MetaStore implements L1MetaStore {
  private readonly baseDir?: string;
  constructor(baseDir?: string) { this.baseDir = baseDir; }
  private directory(hostId: string, workspaceId: string, agentId?: string) { return workspaceDataDir(hostId, agentId ? `${workspaceId}::agent::${agentId}` : workspaceId, this.baseDir); }
  private async serialized<T>(dir: string, operation: () => Promise<T>): Promise<T> {
    const previous = queues.get(dir) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    const tail = current.then(() => {}, () => {});
    queues.set(dir, tail);
    try { return await current; } finally { if (queues.get(dir) === tail) queues.delete(dir); }
  }
  private async load(dir: string): Promise<{ meta: Meta; health: MetaHealth; raw: string | null }> {
    let raw: string;
    try { raw = await readFile(join(dir, "graph-meta.v1.json"), "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { meta: emptyMeta(), health: "ok", raw: null };
      if (isPermissionError(error)) return { meta: emptyMeta(), health: "readonly_degraded", raw: null };
      throw error;
    }
    const meta = parseMeta(raw);
    if (meta) return { meta, health: "ok", raw };
    // Never replace the damaged source. Failure to isolate it must not prevent read-only access.
    try {
      const names = await readdir(dir);
      let found = false;
      for (const name of names.filter(name => /^graph-meta\.v1\.corrupted\..*\.json$/.test(name))) {
        if (await readFile(join(dir, name), "utf8") === raw) { found = true; break; }
      }
      if (!found) await atomicWrite(dir, `graph-meta.v1.corrupted.${stamp()}-${randomUUID()}.json`, raw);
    } catch { /* Source remains untouched even on a read-only filesystem. */ }
    return { meta: emptyMeta(), health: "corrupted", raw };
  }
  async read(hostId: string, workspaceId: string, agentId?: string) {
    const { meta, health } = await this.load(this.directory(hostId, workspaceId, agentId));
    return { layout: meta.layout, camera: meta.camera, branchEdges: meta.branchEdges, metaRevision: meta.metaRevision, metaHealth: health };
  }
  private async backup(dir: string, raw: string): Promise<void> {
    await atomicWrite(dir, `graph-meta.v1.bak.${stamp()}-${randomUUID()}.json`, raw);
    const files = (await readdir(dir)).filter(name => /^graph-meta\.v1\.bak\.\d+-.*\.json$/.test(name)).sort().reverse();
    for (const file of files.slice(5)) await unlink(join(dir, file));
  }
  private async update(dir: string, transform: (meta: Meta) => Meta): Promise<{ metaRevision: number; savedAt: string }> {
    try {
      const current = await this.load(dir);
      if (current.health !== "ok") throw storageError("STORAGE_READONLY");
      const next = MetaSchema.parse(transform(current.meta));
      if (current.raw !== null) await this.backup(dir, current.raw);
      await atomicWrite(dir, "graph-meta.v1.json", JSON.stringify(next));
      return { metaRevision: next.metaRevision, savedAt: next.updatedAt };
    } catch (error) { if (isPermissionError(error)) throw storageError("STORAGE_READONLY"); throw error; }
  }
  async savePatch(hostId: string, workspaceId: string, expectedRevision: number, patch: LayoutPatch, agentId?: string) {
    const validated = PatchSchema.parse(patch);
    const dir = this.directory(hostId, workspaceId, agentId);
    return this.serialized(dir, () => this.update(dir, meta => {
      if (meta.metaRevision !== expectedRevision) throw storageError("REVISION_CONFLICT", meta.metaRevision);
      const { camera, positions, layoutBackup, ...fields } = validated;
      const layout = { ...meta.layout, ...fields, ...(positions === undefined ? {} : { positions: { ...meta.layout.positions, ...positions } }) };
      if (layoutBackup === null) delete layout.layoutBackup;
      else if (layoutBackup !== undefined) layout.layoutBackup = layoutBackup;
      return { ...meta, metaRevision: meta.metaRevision + 1, updatedAt: new Date().toISOString(), layout, camera: camera ?? meta.camera };
    }));
  }
  async addBranchEdge(hostId: string, workspaceId: string, edge: GraphEdge) {
    const validated = GraphEdgeSchema.parse(edge);
    if (validated.kind !== "branch") throw new Error("Expected a branch edge");
    const dir = this.directory(hostId, workspaceId);
    return this.serialized(dir, () => this.update(dir, meta => ({ ...meta, metaRevision: meta.metaRevision + 1, updatedAt: new Date().toISOString(), branchEdges: [...meta.branchEdges.filter(e => e.edgeId !== validated.edgeId), validated] })));
  }
  async resetMeta(hostId: string, workspaceId: string, agentId?: string) {
    const dir = this.directory(hostId, workspaceId, agentId);
    return this.serialized(dir, async () => {
      try {
        const current = await this.load(dir);
        if (current.health === "readonly_degraded") throw storageError("STORAGE_READONLY");
        if (current.raw !== null) {
          if (current.health === "ok") await this.backup(dir, current.raw);
          else await atomicWrite(dir, `graph-meta.v1.corrupted.${stamp()}-${randomUUID()}.json`, current.raw);
        }
        const next = { ...emptyMeta(), metaRevision: Math.max(Date.now(), current.meta.metaRevision + 1), updatedAt: new Date().toISOString() };
        await atomicWrite(dir, "graph-meta.v1.json", JSON.stringify(next));
        return { metaRevision: next.metaRevision, savedAt: next.updatedAt };
      } catch (error) { if (isPermissionError(error)) throw storageError("STORAGE_READONLY"); throw error; }
    });
  }
  async restoreLatestBackup(hostId: string, workspaceId: string, agentId?: string) {
    const dir = this.directory(hostId, workspaceId, agentId);
    return this.serialized(dir, async () => {
      try {
        const current = await this.load(dir);
        const names = (await readdir(dir)).filter(name => /^graph-meta\.v1\.bak\.\d+-.*\.json$/.test(name)).sort().reverse();
        for (const name of names) {
          const meta = parseMeta(await readFile(join(dir, name), "utf8"));
          if (!meta) continue;
          // A damaged current file is never backed up as healthy; load() already isolated it.
          if (current.health === "readonly_degraded") throw storageError("STORAGE_READONLY");
          if (current.health === "ok" && current.raw !== null) await this.backup(dir, current.raw);
          const restored = { ...meta, metaRevision: Math.max(meta.metaRevision + 2, current.meta.metaRevision + 1), updatedAt: new Date().toISOString() };
          await atomicWrite(dir, "graph-meta.v1.json", JSON.stringify(restored));
          return { metaRevision: restored.metaRevision, savedAt: restored.updatedAt };
        }
        throw new Error("No healthy L1 backup available");
      } catch (error) { if (isPermissionError(error)) throw storageError("STORAGE_READONLY"); throw error; }
    });
  }
}
export const fileL1MetaStore = new FileL1MetaStore();

const BranchOpSchema = z.object({
  clientOperationId: z.string().min(1),
  phase: z.enum(["pending", "created_unregistered", "created_send_failed", "completed", "ambiguous_timeout"]),
  cutPoint: BranchCutPointSchema.strict(),
  newAgentId: z.string().min(1).optional(),
  branchEdge: GraphEdgeSchema.refine(edge => edge.kind === "branch").optional(),
  updatedAt: z.string().min(1),
}).strict();
const BranchOpsSchema = z.object({ schemaVersion: z.literal(1), records: z.array(BranchOpSchema).max(50) }).strict();
export type BranchOpRecord = z.infer<typeof BranchOpSchema>;

/** Process-local serialization and atomic file replacement; unresolved intents are never evicted. */
export class BranchOpStore {
  private readonly baseDir?: string;
  constructor(baseDir?: string) { this.baseDir = baseDir; }
  private directory(hostId: string, workspaceId: string): string { return workspaceDataDir(hostId, workspaceId, this.baseDir); }
  private async serialized<T>(dir: string, fn: () => Promise<T>): Promise<T> {
    const key = `${dir}::branch-ops`;
    const previous = queues.get(key) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(fn);
    const tail = current.then(() => {}, () => {}); queues.set(key, tail);
    try { return await current; } finally { if (queues.get(key) === tail) queues.delete(key); }
  }
  private async load(dir: string): Promise<BranchOpRecord[]> {
    let raw: string;
    try { raw = await readFile(join(dir, "branch-ops.v1.json"), "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    try { return BranchOpsSchema.parse(JSON.parse(raw)).records; }
    catch { throw new Error("BRANCH_OPS_CORRUPTED: 意图日志不可读取，禁止创建分支"); }
  }
  async get(hostId: string, workspaceId: string, opId: string): Promise<BranchOpRecord | undefined> {
    const dir = this.directory(hostId, workspaceId);
    return (await this.load(dir)).find(record => record.clientOperationId === opId);
  }
  private async write(dir: string, records: BranchOpRecord[], record: BranchOpRecord): Promise<void> {
    const next = records.filter(v => v.clientOperationId !== record.clientOperationId);
    next.push(BranchOpSchema.parse(record));
    while (next.length > 50) {
      const index = next.findIndex(v => v.phase === "completed");
      if (index < 0) throw new Error("BRANCH_OPS_FULL: 待核对操作过多，禁止创建分支");
      next.splice(index, 1);
    }
    await atomicWrite(dir, "branch-ops.v1.json", JSON.stringify(BranchOpsSchema.parse({ schemaVersion: 1, records: next })));
  }
  async upsert(hostId: string, workspaceId: string, record: BranchOpRecord): Promise<void> {
    const validated = BranchOpSchema.parse(record), dir = this.directory(hostId, workspaceId);
    await this.serialized(dir, async () => { await this.write(dir, await this.load(dir), validated); });
  }
  async claim(hostId: string, workspaceId: string, record: BranchOpRecord): Promise<{ created: boolean; record: BranchOpRecord }> {
    const validated = BranchOpSchema.parse(record), dir = this.directory(hostId, workspaceId);
    return this.serialized(dir, async () => {
      const records = await this.load(dir), existing = records.find(v => v.clientOperationId === validated.clientOperationId);
      if (existing) return { created: false, record: existing };
      await this.write(dir, records, validated); return { created: true, record: validated };
    });
  }
}
export const branchOpStore = new BranchOpStore();

/** Sensitive inherited history is kept separately from the content-free intent log. */
export class BranchContextStore {
  private readonly cache = new Map<string, string>();
  private readonly baseDir: string;
  constructor(baseDir = join(homedir(), ".paseo", "plugin-data", "paseo-threadmap")) { this.baseDir = baseDir; }
  private directory(hostId: string): string { return join(this.baseDir, safeId(hostId), "branch-contexts"); }
  private key(hostId: string, operationId: string): string { return JSON.stringify([hostId, operationId]); }
  async save(hostId: string, operationId: string, text: string): Promise<void> {
    const dir = this.directory(hostId), filename = `${safeId(operationId)}.txt`, queueKey = join(dir, filename);
    const previous = queues.get(queueKey) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(async () => {
      let existing: string | null = null;
      try { existing = await readFile(join(dir, filename), "utf8"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (existing !== null && existing !== text) throw new Error("Branch context operation ID already in use");
      if (existing === null) await atomicWrite(dir, filename, text);
      this.cache.set(this.key(hostId, operationId), text);
    });
    const tail = current.then(() => {}, () => {}); queues.set(queueKey, tail);
    try { await current; } finally { if (queues.get(queueKey) === tail) queues.delete(queueKey); }
  }
  async get(hostId: string, operationId: string): Promise<string | null> {
    const key = this.key(hostId, operationId), cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    try { const text = await readFile(join(this.directory(hostId), `${safeId(operationId)}.txt`), "utf8"); this.cache.set(key, text); return text; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  }
  async getByOperationId(operationId: string): Promise<string | null> {
    const filename = `${safeId(operationId)}.txt`;
    let hosts: string[];
    try { hosts = await readdir(this.baseDir); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
    let found: string | null = null;
    for (const host of hosts.filter(name => /^[a-f0-9]{64}$/.test(name))) {
      try {
        const text = await readFile(join(this.baseDir, host, "branch-contexts", filename), "utf8");
        if (found !== null && found !== text) throw new Error("Ambiguous branch context operation ID");
        found = text;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    return found;
  }
}
export const branchContextStore = new BranchContextStore();

// Hashing makes path components non-traversable and prevents sanitization collisions.
function safeId(id: string): string {
  if (!id) throw new Error("Storage identifier must not be empty");
  return createHash("sha256").update(id).digest("hex");
}
export function workspaceDataDir(hostId: string, workspaceId: string, baseDir = join(homedir(), ".paseo", "plugin-data", "paseo-threadmap")): string {
  return join(baseDir, safeId(hostId), safeId(workspaceId));
}
export async function readPreviewIndex(hostId: string, workspaceId: string, baseDir?: string): Promise<PreviewIndex | null> {
  try {
    const parsed = PreviewIndexSchema.safeParse(JSON.parse(await readFile(join(workspaceDataDir(hostId, workspaceId, baseDir), "preview-index.v1.json"), "utf8")));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}
export async function writePreviewIndex(hostId: string, workspaceId: string, index: PreviewIndex, baseDir?: string): Promise<void> {
  const validated = PreviewIndexSchema.parse(index);
  const dir = workspaceDataDir(hostId, workspaceId, baseDir);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = join(dir, `.preview-index.${randomUUID()}.tmp`);
  const target = join(dir, "preview-index.v1.json");
  try {
    const file = await open(tmp, "wx", 0o600);
    try { await file.writeFile(JSON.stringify(validated), "utf8"); await file.sync(); } finally { await file.close(); }
    await rename(tmp, target);
    const directory = await open(dir, "r");
    try { await directory.sync(); } finally { await directory.close(); }
  } finally { await unlink(tmp).catch(() => {}); }
}
