import { z } from "zod";

export const INHERITED_CONTEXT_KIND = "inherited-context";
export const THREADMAP_PLUGIN_ID = "paseo-threadmap";
export const InheritedContextSchema = z.object({ summary: z.string(), includedTurns: z.number().int().nonnegative() });
export function inheritedContextSummary(item: { type: string; kind?: string; pluginId?: string; version?: number; data?: unknown }): string | null {
  if (item.type !== "plugin" || item.pluginId !== THREADMAP_PLUGIN_ID || (item.kind !== INHERITED_CONTEXT_KIND && item.kind !== "inherited_context") || item.version !== 1) return null;
  const parsed = InheritedContextSchema.safeParse(item.data);
  return parsed.success ? parsed.data.summary : null;
}
