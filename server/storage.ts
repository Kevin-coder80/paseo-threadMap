/// <reference types="node" />
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { TurnCardSchema } from "../shared/models.js";
import type { CameraState, GraphEdge, LayoutState, MetaHealth } from "../shared/models.js";

const PreviewIndexSchema = z.object({ schemaVersion: z.literal(1), cards: z.array(TurnCardSchema) }).strict();
export type PreviewIndex = z.infer<typeof PreviewIndexSchema>;

export interface L1MetaStore {
  read(hostId: string, workspaceId: string): Promise<{
    layout: LayoutState; camera: CameraState | null; branchEdges: GraphEdge[];
    metaRevision: number; metaHealth: MetaHealth;
  }>;
}

export const emptyL1MetaStore: L1MetaStore = {
  async read() {
    return { layout: { positions: {}, collapsedCardIds: [] }, camera: null, branchEdges: [], metaRevision: 0, metaHealth: "ok" };
  },
};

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
