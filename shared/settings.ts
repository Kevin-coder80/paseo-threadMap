import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const DEFAULT_QUICK_WORDS: readonly string[] = ["展开说明", "举例", "通俗易懂", "对比解释"];

export const CardFontSizeSchema = z.enum(["sm", "md", "lg", "xl"]);
export const CardSizePresetSchema = z.enum(["compact", "standard", "large"]);
export const WheelZoomModeSchema = z.enum(["modifier", "direct"]);
export const DefaultHandoffScopeSchema = z.enum(["full_until_turn", "recent_k_turns"]);
export const GenUiRenderModeSchema = z.enum(["auto", "always", "markdown"]);

export const ThreadMapSettingsSchema = z.object({
  fontSize: CardFontSizeSchema.default("md"),
  cardSize: CardSizePresetSchema.default("standard"),
  wheelZoomMode: WheelZoomModeSchema.default("modifier"),
  genUiRenderMode: GenUiRenderModeSchema.default("auto"),
  defaultHandoffScope: DefaultHandoffScopeSchema.default("full_until_turn"),
  defaultRecentTurnCount: z.number().int().min(1).max(50).default(3),
  quickWords: z.array(z.string().trim().min(1).max(24)).max(16).default([...DEFAULT_QUICK_WORDS]),
});

export type ThreadMapSettings = z.infer<typeof ThreadMapSettingsSchema>;

export const DEFAULT_THREADMAP_SETTINGS: ThreadMapSettings = ThreadMapSettingsSchema.parse({});

export const threadMapSettings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: ThreadMapSettingsSchema,
});

export function fontMetricsForSize(size: ThreadMapSettings["fontSize"]): {
  bodyFontSize: number;
  bodyLineHeight: number;
  headingFontSize: number;
  titleFontSize: number;
  codeFontSize: number;
} {
  if (size === "sm") return { bodyFontSize: 12, bodyLineHeight: 20, headingFontSize: 12.5, titleFontSize: 13, codeFontSize: 11 };
  if (size === "lg") return { bodyFontSize: 14.5, bodyLineHeight: 24, headingFontSize: 15, titleFontSize: 15, codeFontSize: 13 };
  if (size === "xl") return { bodyFontSize: 16, bodyLineHeight: 26, headingFontSize: 16.5, titleFontSize: 16, codeFontSize: 14.5 };
  return { bodyFontSize: 13, bodyLineHeight: 21, headingFontSize: 13.5, titleFontSize: 14, codeFontSize: 12 };
}

export function cardDimensionsForSize(preset: ThreadMapSettings["cardSize"]): { width: number; height: number } {
  if (preset === "compact") return { width: 280, height: 210 };
  if (preset === "large") return { width: 380, height: 280 };
  return { width: 320, height: 240 };
}
