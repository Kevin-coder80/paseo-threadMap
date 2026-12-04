export type UiValue =
  | string
  | number
  | boolean
  | null
  | UiValue[]
  | { [key: string]: UiValue }
  | UiCallNode;

export interface UiCallNode {
  __uiCall: true;
  name: string;
  args: UiValue[];
  named: Record<string, UiValue>;
}

export type DetailSegment =
  | { kind: "markdown"; text: string }
  | { kind: "ui"; nodes: UiCallNode[] }
  | { kind: "unsupported_ui"; label: string };

export function isUiCall(v: UiValue | undefined): v is UiCallNode {
  return !!v && typeof v === "object" && !Array.isArray(v) && "__uiCall" in v;
}

class Parser {
  private pos = 0;
  private readonly src: string;
  constructor(src: string) { this.src = src; }

  parseProgram(): UiCallNode[] | null {
    const nodes: UiCallNode[] = [];
    this.skipSpace();
    while (this.pos < this.src.length) {
      if (this.peek() === ";") { this.pos++; this.skipSpace(); continue; }
      const val = this.parseValue();
      if (!isUiCall(val)) return null;
      nodes.push(val);
      this.skipSpace();
    }
    return nodes.length ? nodes : null;
  }

  private peek(): string { return this.src[this.pos] ?? ""; }
  private skipSpace(): void {
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos]!;
      if (/\s/.test(ch)) { this.pos++; continue; }
      if (ch === "/" && this.src[this.pos + 1] === "/") {
        while (this.pos < this.src.length && this.src[this.pos] !== "\n") this.pos++;
        continue;
      }
      break;
    }
  }

  private parseValue(): UiValue {
    this.skipSpace();
    const ch = this.peek();
    if (ch === '"' || ch === "'") return this.parseString();
    if (ch === "[") return this.parseArray();
    if (ch === "{") return this.parseObject();
    if (ch === "-" || (ch >= "0" && ch <= "9")) return this.parseNumber();
    const ident = this.parseIdent();
    if (!ident) throw new Error("unexpected token");
    if (ident === "true") return true;
    if (ident === "false") return false;
    if (ident === "null") return null;
    this.skipSpace();
    if (this.peek() === "(") return this.parseCall(ident);
    throw new Error(`unsupported identifier: ${ident}`);
  }

  private parseString(): string {
    const quote = this.src[this.pos++]!;
    let out = "";
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos++]!;
      if (ch === quote) return out;
      if (ch === "\\") {
        const next = this.src[this.pos++];
        if (next === "n") out += "\n";
        else if (next === "t") out += "\t";
        else if (next === "r") out += "\r";
        else if (next !== undefined) out += next;
      } else {
        out += ch;
      }
    }
    throw new Error("unterminated string");
  }

  private parseNumber(): number {
    const start = this.pos;
    if (this.peek() === "-") this.pos++;
    while (this.pos < this.src.length && /[0-9.]/.test(this.src[this.pos]!)) this.pos++;
    const num = Number(this.src.slice(start, this.pos));
    if (!Number.isFinite(num)) throw new Error("invalid number");
    return num;
  }

  private parseIdent(): string {
    const start = this.pos;
    if (!/[A-Za-z_$]/.test(this.peek())) return "";
    this.pos++;
    while (this.pos < this.src.length && /[A-Za-z0-9_$]/.test(this.src[this.pos]!)) this.pos++;
    return this.src.slice(start, this.pos);
  }

  private parseArray(): UiValue[] {
    this.pos++; // [
    const list: UiValue[] = [];
    this.skipSpace();
    while (this.pos < this.src.length && this.peek() !== "]") {
      list.push(this.parseValue());
      this.skipSpace();
      if (this.peek() === ",") { this.pos++; this.skipSpace(); }
      else break;
    }
    if (this.peek() !== "]") throw new Error("expected ]");
    this.pos++;
    return list;
  }

  private parseObject(): { [key: string]: UiValue } {
    this.pos++; // {
    const obj: { [key: string]: UiValue } = {};
    this.skipSpace();
    while (this.pos < this.src.length && this.peek() !== "}") {
      const key = this.peek() === '"' || this.peek() === "'" ? this.parseString() : this.parseIdent();
      if (!key) throw new Error("expected object key");
      this.skipSpace();
      if (this.peek() !== ":") throw new Error("expected :");
      this.pos++;
      obj[key] = this.parseValue();
      this.skipSpace();
      if (this.peek() === ",") { this.pos++; this.skipSpace(); }
      else break;
    }
    if (this.peek() !== "}") throw new Error("expected }");
    this.pos++;
    return obj;
  }

  private parseCall(name: string): UiCallNode {
    this.pos++; // (
    const args: UiValue[] = [];
    const named: Record<string, UiValue> = {};
    this.skipSpace();
    while (this.pos < this.src.length && this.peek() !== ")") {
      const saved = this.pos;
      const maybeKey = this.parseIdent();
      this.skipSpace();
      if (maybeKey && this.peek() === ":") {
        this.pos++;
        named[maybeKey] = this.parseValue();
      } else {
        this.pos = saved;
        args.push(this.parseValue());
      }
      this.skipSpace();
      if (this.peek() === ",") { this.pos++; this.skipSpace(); }
      else break;
    }
    if (this.peek() !== ")") throw new Error("expected )");
    this.pos++;
    return { __uiCall: true, name, args, named };
  }
}

export function parseInlineUiSpec(spec: string): UiCallNode[] | null {
  try {
    return new Parser(spec).parseProgram();
  } catch {
    return null;
  }
}

const FENCE_RE = /(?:^|\n)[ \t]*(`{3,})(ui|app)\b[^\n]*\n([\s\S]*?)(?:\n[ \t]*\1[ \t]*(?=\n|$)|$)/gi;

/** Split assistant Markdown into ordered Markdown chunks and parsed inline UI blocks. */
export function splitDetailSegments(text: string, stripLocalImageLinks = false): DetailSegment[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const segments: DetailSegment[] = [];
  const pushMarkdown = (raw: string) => {
    let cleaned = raw;
    if (stripLocalImageLinks) {
      cleaned = cleaned.replace(/!\[[^\]]*\]\((?:file:\/\/)?\/[^)\s]+(?:\s+"[^"]*")?\)/g, "");
    }
    cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();
    if (cleaned) segments.push({ kind: "markdown", text: cleaned });
  };

  let last = 0;
  for (const m of normalized.matchAll(FENCE_RE)) {
    const index = m.index ?? 0;
    if (index > last) pushMarkdown(normalized.slice(last, index));
    const lang = (m[2] ?? "").toLowerCase();
    const body = m[3] ?? "";
    if (lang === "app") {
      segments.push({ kind: "unsupported_ui", label: "交互网页组件（请在原生会话查看）" });
    } else {
      const parsed = parseInlineUiSpec(body);
      if (parsed) segments.push({ kind: "ui", nodes: parsed });
      else segments.push({ kind: "unsupported_ui", label: "动态交互卡片（请在原生会话查看）" });
    }
    last = index + m[0].length;
  }
  if (last < normalized.length) pushMarkdown(normalized.slice(last));
  return segments;
}
