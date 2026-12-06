/// <reference types="node" />
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { RichBlockSummary, ToolDetailItem, TurnImageItem } from "../shared/models.js";
import { fetchPage } from "./index-loader.js";
import { extractDisplayUserText, extractInheritedBadge } from "./projector.js";
import { inheritedContextSummary } from "../shared/inherited-context.js";

type Input = { workspaceId: string; agentId: string; cardId: string; epoch: string; seqStart: number; seqEnd: number };
type Detail = { userContent: string; assistantContent: string; tools: ToolDetailItem[]; richBlocks: RichBlockSummary[]; images?: TurnImageItem[]; hasGenUiPlugin?: boolean; isPartial: boolean; unavailableReason?: string };
const MAX_DETAIL_IMAGES = 8;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};

async function loadLocalImageDataUri(rawPath: string, mimeHint?: string): Promise<string | null> {
  let filePath = rawPath.trim();
  if (filePath.startsWith("file://")) {
    try { filePath = fileURLToPath(filePath); } catch { return null; }
  }
  if (!filePath.startsWith("/")) return null;
  const ext = extname(filePath).toLowerCase();
  const mime = mimeHint && mimeHint.startsWith("image/") ? mimeHint : IMAGE_MIME_BY_EXT[ext];
  if (!mime) return null;
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size <= 0 || info.size > MAX_IMAGE_BYTES) return null;
    const data = await readFile(filePath);
    return `data:${mime};base64,${data.toString("base64")}`;
  } catch {
    return null;
  }
}

function extractAssistantImageCandidates(text: string): Array<{ src: string; alt?: string }> {
  const candidates: Array<{ src: string; alt?: string }> = [];
  for (const m of text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const src = m[2]?.trim();
    if (src) candidates.push({ src, alt: m[1]?.trim() || undefined });
  }
  for (const m of text.matchAll(/\bImage\(\s*["']([^"']+)["'](?:\s*,\s*["']([^"']*)["'])?/g)) {
    const src = m[1]?.trim();
    if (src) candidates.push({ src, alt: m[2]?.trim() || undefined });
  }
  return candidates;
}

function extractImagePathsFromText(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:file:\/\/)?\/[^\s"'`<>()[\]{},;]+\.(?:png|jpe?g|gif|webp|bmp)\b/gi)) {
    if (m[0]) found.push(m[0]);
  }
  return found;
}
export class DetailCache {
  private entries = new Map<string, { workspaceId: string; value: Detail; size: number }>();
  private bytes = 0;
  private generation = 0;
  private readonly versions = new Map<string, number>();
  version(workspaceId: string): string { return `${this.generation}:${this.versions.get(workspaceId) ?? 0}`; }
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  constructor(maxBytes = 16 * 1024 * 1024, maxEntries = 128) { this.maxBytes = maxBytes; this.maxEntries = maxEntries; }
  get(key: string): Detail | undefined { const hit = this.entries.get(key); if (!hit) return; this.entries.delete(key); this.entries.set(key, hit); return structuredClone(hit.value); }
  set(key: string, workspaceId: string, value: Detail): void {
    const old = this.entries.get(key); if (old) { this.bytes -= old.size; this.entries.delete(key); }
    const copy = structuredClone(value); const size = Buffer.byteLength(JSON.stringify(copy), "utf8") + Buffer.byteLength(key, "utf8") + Buffer.byteLength(workspaceId, "utf8");
    if (size > this.maxBytes || this.maxEntries < 1) return;
    this.entries.set(key, { workspaceId, value: copy, size }); this.bytes += size;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) { const first = this.entries.keys().next().value as string; const item = this.entries.get(first)!; this.entries.delete(first); this.bytes -= item.size; }
  }
  clear(workspaceId?: string): void { if (workspaceId === undefined) { this.generation++; this.versions.clear(); } else this.versions.set(workspaceId, (this.versions.get(workspaceId) ?? 0) + 1); for (const [key, item] of this.entries) if (workspaceId === undefined || item.workspaceId === workspaceId) { this.entries.delete(key); this.bytes -= item.size; } }
}
export const detailCache = new DetailCache();
function limited(value: unknown): { text: string | null; truncated: boolean } {
  if (value === undefined || value === null) return { text: null, truncated: false };
  const raw = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  let result = "", bytes = 0; for (const c of raw) { const n = Buffer.byteLength(c); if (bytes + n > 8192) return { text: result, truncated: true }; result += c; bytes += n; }
  return { text: result, truncated: false };
}
function partial(reason: string): Detail { return { userContent: "", assistantContent: "", tools: [], richBlocks: [], isPartial: true, unavailableReason: reason }; }
export async function getTurnDetail(input: Input, ctx: PluginHandlerContext, deps: { cache?: DetailCache; signal?: AbortSignal } = {}): Promise<Detail> {
  const cache = deps.cache ?? detailCache;
  const version = cache.version(input.workspaceId);
  const host = (await ctx.paseo.hosts.list()).self.serverId;
  const key = JSON.stringify([host, input.workspaceId, input.agentId, input.cardId, input.epoch, input.seqStart, input.seqEnd]);
  const hit = cache.get(key); if (hit) return hit;
  let agent: Awaited<ReturnType<ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>["refresh"]>>;
  try { agent = await ctx.paseo.agents.ref(input.agentId).refresh(); }
  catch { return partial("源会话不可用"); }
  if (!agent || agent.agent.workspaceId !== input.workspaceId) return partial("源会话不存在或不属于该工作区");
  const entries: Awaited<ReturnType<ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>["timeline"]["refetch"]>>["entries"] = [];
  let cursor = { epoch: input.epoch, seq: input.seqEnd + 1 };
  const seen = new Set<string>();
  try {
    while (true) {
      const page = await fetchPage(ctx, input.agentId, { direction: "before", cursor, limit: 100, projection: "projected" }, deps.signal);
      if (page.epoch !== input.epoch || page.staleCursor || page.reset) return partial("历史版本已变化，请刷新图后重试");
      if (page.error || page.gap) return partial("源历史不可用或存在缺失");
      entries.push(...page.entries.filter(e => e.seqEnd >= input.seqStart && e.seqStart <= input.seqEnd));
      if (page.entries.some(e => e.seqStart <= input.seqStart) || !page.hasOlder) break;
      if (!page.startCursor || seen.has(JSON.stringify(page.startCursor))) return partial("历史分页不完整");
      seen.add(JSON.stringify(page.startCursor)); cursor = page.startCursor;
    }
  } catch (error) { if (deps.signal?.aborted) throw error; return partial("源历史不可用"); }
  entries.sort((a,b) => a.seqStart - b.seqStart);
  if (!entries.length || entries[0].seqStart > input.seqStart || entries.at(-1)!.seqEnd < input.seqEnd) return partial("轮次条目缺失，请刷新图后重试");
  const users: string[] = [], assistants: string[] = [], richBlocks: RichBlockSummary[] = [];
  // The notice is a standalone row immediately before the first user turn, outside its card range.
  if (input.seqStart > 0) {
    try {
      const prior = await fetchPage(ctx, input.agentId, { direction: "before", cursor: { epoch: input.epoch, seq: input.seqStart }, limit: 1, projection: "projected" }, deps.signal);
      if (prior.epoch === input.epoch && !prior.error && !prior.gap && !prior.reset && !prior.staleCursor) {
        const last = prior.entries.at(-1);
        const badge = last && last.seqEnd + 1 === input.seqStart ? inheritedContextSummary(last.item) : null;
        if (badge) richBlocks.push({ kind: "inherited_context", summary: badge });
      }
    } catch (error) { if (deps.signal?.aborted) throw error; /* A missing optional notice must not hide the turn. */ }
  }
  const tools = new Map<string, ToolDetailItem>(); let anonymous = 0;
  const images: TurnImageItem[] = [];
  const seenImageKeys = new Set<string>();
  const pendingAssistantCandidates: Array<{ src: string; alt?: string }> = [];
  let hasGenUiPlugin = false;
  for (const entry of entries) {
    const item = entry.item;
    if (item.type === "user_message") {
      users.push(extractDisplayUserText(item.text));
      const badge = extractInheritedBadge(item.text);
      if (badge) richBlocks.unshift({ kind: "inherited_context", summary: badge });
      if (item.images?.length) {
        let failedCount = 0;
        for (const img of item.images) {
          if (images.length >= MAX_DETAIL_IMAGES) { failedCount++; continue; }
          const key = `user:${img.path || img.id}`;
          if (seenImageKeys.has(key)) continue;
          const uri = img.path ? await loadLocalImageDataUri(img.path, img.mimeType) : null;
          if (uri) {
            seenImageKeys.add(key);
            images.push({ id: img.id || `user-img-${images.length}`, source: "user", uri, fileName: img.fileName || undefined });
          } else {
            failedCount++;
          }
        }
        if (failedCount > 0) richBlocks.push({ kind: "images", summary: `另有 ${failedCount} 张图片未能内联显示，请在原生会话查看` });
      }
    }
    else if (item.type === "assistant_message") {
      assistants.push(item.text);
      pendingAssistantCandidates.push(...extractAssistantImageCandidates(item.text));
    }
    else if (item.type === "plugin") {
      const badge = inheritedContextSummary(item);
      const data = item.data && typeof item.data === "object" ? item.data as Record<string, unknown> : null;
      if (badge) richBlocks.unshift({ kind: "inherited_context", summary: badge });
      else if (item.kind === "genui-text" && typeof data?.text === "string") {
        hasGenUiPlugin = true;
        assistants.push(data.text);
        pendingAssistantCandidates.push(...extractAssistantImageCandidates(data.text));
      } else if (item.kind === "genui-block" && typeof data?.code === "string") {
        hasGenUiPlugin = true;
        const lang = data.language === "app" ? "app" : "ui";
        assistants.push(`\`\`\`${lang}\n${data.code}\n\`\`\``);
      } else richBlocks.push({ kind: "plugin", summary: `插件内容：${item.kind}，请在原生会话查看` });
    }
    else if (item.type === "compaction" && !richBlocks.some(b => b.kind === "compaction")) richBlocks.push({ kind: "compaction", summary: "上下文压缩记录，请在原生会话查看" });
    else if (item.type === "todo") richBlocks.push({ kind: "todo", summary: `任务列表：${item.items.length} 项，请在原生会话查看` });
    else if (item.type === "tool_call") {
      const id = item.callId || `anonymous:${anonymous++}`; const previous = tools.get(id);
      const detail = item.detail as unknown as Record<string, unknown>;
      const output = detail.output ?? detail.result ?? (detail.type === "read" ? detail.content : undefined) ?? item.error;
      const inputValue = detail.input ?? (detail.type === "shell" ? detail.command : detail.type === "search" ? detail.query : detail.type === "fetch" ? detail.url : detail.type === "write" ? detail.content : detail.type === "read" || detail.type === "edit" ? detail.filePath : undefined);
      const a = limited(inputValue), b = limited(output);
      if (b.text) for (const path of extractImagePathsFromText(b.text)) pendingAssistantCandidates.push({ src: path });
      tools.set(id, { callId: item.callId || null, name: item.name || previous?.name || "工具", status: item.status === "running" ? "running" : item.status === "failed" ? "failed" : "idle", inputSummary: a.text ?? previous?.inputSummary ?? null, outputSummary: b.text ?? previous?.outputSummary ?? null, truncated: a.truncated || b.truncated || !!previous?.truncated || detail.truncated === true });
    }
  }
  for (const candidate of pendingAssistantCandidates) {
    if (images.length >= MAX_DETAIL_IMAGES) break;
    const key = `assistant:${candidate.src}`;
    if (seenImageKeys.has(key)) continue;
    let uri: string | null = null;
    if (/^https?:\/\//i.test(candidate.src) || /^data:image\//i.test(candidate.src)) {
      uri = candidate.src;
    } else {
      uri = await loadLocalImageDataUri(candidate.src);
    }
    if (uri) {
      seenImageKeys.add(key);
      images.push({ id: `assistant-img-${images.length}`, source: "assistant", uri, alt: candidate.alt });
    }
  }
  const result: Detail = { userContent: users.join("\n"), assistantContent: assistants.join("\n"), tools: [...tools.values()], richBlocks, ...(images.length ? { images } : {}), ...(hasGenUiPlugin ? { hasGenUiPlugin: true } : {}), isPartial: false };
  if (cache.version(input.workspaceId) === version) cache.set(key, input.workspaceId, result); return result;
}
