export type RequestToken = { hostId: string; workspaceId: string; viewGeneration: number };

export class WorkspaceGuard {
  private generation = 0;
  private hostId: string;
  private workspaceId: string;
  constructor(hostId: string, workspaceId: string) { this.hostId = hostId; this.workspaceId = workspaceId; }
  snapshot(): RequestToken { return { hostId: this.hostId, workspaceId: this.workspaceId, viewGeneration: this.generation }; }
  isCurrent(token: RequestToken): boolean { return token.hostId === this.hostId && token.workspaceId === this.workspaceId && token.viewGeneration === this.generation; }
  advance(hostId = this.hostId, workspaceId = this.workspaceId): RequestToken { this.hostId = hostId; this.workspaceId = workspaceId; this.generation++; return this.snapshot(); }
}

// UTF-16 upper bound for JS strings, including keys and JSON structural overhead.
export class ClientDetailCache<T> {
  private entries = new Map<string, { workspaceId: string; value: T; bytes: number }>();
  private bytes = 0;
  private maxBytes: number;
  private maxEntries: number;
  constructor(maxBytes = 8 * 1024 * 1024, maxEntries = 64) { this.maxBytes = maxBytes; this.maxEntries = maxEntries; }
  get(workspaceId: string, cardId: string): T | undefined {
    const key = JSON.stringify([workspaceId, cardId]); const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key); this.entries.set(key, entry); return entry.value;
  }
  set(workspaceId: string, cardId: string, value: T): void {
    const key = JSON.stringify([workspaceId, cardId]); const old = this.entries.get(key);
    if (old) { this.bytes -= old.bytes; this.entries.delete(key); }
    const bytes = (key.length + JSON.stringify(value).length) * 2;
    if (bytes > this.maxBytes || this.maxEntries <= 0) return;
    this.entries.set(key, { workspaceId, value, bytes }); this.bytes += bytes;
    while (this.bytes > this.maxBytes || this.entries.size > this.maxEntries) {
      const first = this.entries.keys().next().value as string | undefined;
      if (first === undefined) break;
      this.bytes -= this.entries.get(first)!.bytes; this.entries.delete(first);
    }
  }
  clear(workspaceId?: string): void {
    if (workspaceId === undefined) { this.entries.clear(); this.bytes = 0; return; }
    for (const [key, entry] of this.entries) if (entry.workspaceId === workspaceId) { this.bytes -= entry.bytes; this.entries.delete(key); }
  }
}
