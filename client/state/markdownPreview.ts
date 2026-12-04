export type InlineSegment =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; text: string };

export type MarkdownBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "bullet"; marker: string; text: string }
  | { kind: "quote"; text: string }
  | { kind: "paragraph"; text: string };

/** Parse lightweight inline Markdown without regex backtracking risks. */
export function parseInlineMarkdown(input: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[([^\]\n]+)\]\([^)\s]+\)|\*[^*\n]+\*)/g;
  let last = 0;
  for (const m of input.matchAll(pattern)) {
    const index = m.index ?? 0;
    if (index > last) segments.push({ kind: "text", text: input.slice(last, index) });
    const token = m[0];
    if ((token.startsWith("**") && token.endsWith("**")) || (token.startsWith("__") && token.endsWith("__"))) {
      segments.push({ kind: "bold", text: token.slice(2, -2) });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      segments.push({ kind: "code", text: token.slice(1, -1) });
    } else if (token.startsWith("[")) {
      segments.push({ kind: "link", text: m[2] ?? token });
    } else if (token.startsWith("*") && token.endsWith("*")) {
      segments.push({ kind: "italic", text: token.slice(1, -1) });
    } else {
      segments.push({ kind: "text", text: token });
    }
    last = index + token.length;
  }
  if (last < input.length) segments.push({ kind: "text", text: input.slice(last) });
  return segments.length ? segments : [{ kind: "text", text: input }];
}

/** Parse bounded card preview text into lightweight Markdown blocks. */
export function parseCardMarkdown(input: string, maxBlocks = 32): MarkdownBlock[] {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (!paragraph.length || blocks.length >= maxBlocks) { paragraph = []; return; }
    blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (const raw of lines) {
    if (blocks.length >= maxBlocks) break;
    const line = raw.trim();
    if (!line) { flushParagraph(); continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) { flushParagraph(); if (blocks.length < maxBlocks) blocks.push({ kind: "heading", level: heading[1]!.length, text: heading[2]! }); continue; }
    const bullet = line.match(/^([-*+]|\d+\.)\s+(.+)$/);
    if (bullet) { flushParagraph(); if (blocks.length < maxBlocks) blocks.push({ kind: "bullet", marker: /^\d+\./.test(bullet[1]!) ? bullet[1]! : "•", text: bullet[2]! }); continue; }
    const quote = line.match(/^>\s*(.+)$/);
    if (quote) { flushParagraph(); if (blocks.length < maxBlocks) blocks.push({ kind: "quote", text: quote[1]! }); continue; }
    paragraph.push(line);
  }
  flushParagraph();
  return blocks;
}

/** Clean Paseo inline UI blocks and broken local image links before passing Markdown to DetailDrawer. */
export function sanitizeDetailMarkdown(text: string, hasInlineAssistantImages: boolean): string {
  let out = text.replace(/\r\n?/g, "\n")
    .replace(/(?:^|\n)\s*`{3,}(?:ui|app)\b[^\n]*\n[\s\S]*?(?:\n\s*`{3,}\s*(?=\n|$)|$)/gi, "\n\n> （含交互卡片，请在原生会话查看）\n\n");
  if (hasInlineAssistantImages) {
    out = out.replace(/!\[[^\]]*\]\((?:file:\/\/)?\/[^)\s]+(?:\s+"[^"]*")?\)/g, "");
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}
