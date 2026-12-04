const selectedByWorkspace = new Map<string, string>();
const listeners = new Set<() => void>();

export function getActiveThreadMapAgent(workspaceId: string): string | undefined {
  return selectedByWorkspace.get(workspaceId);
}

export function setActiveThreadMapAgent(workspaceId: string, agentId: string): void {
  if (selectedByWorkspace.get(workspaceId) === agentId) return;
  selectedByWorkspace.set(workspaceId, agentId);
  for (const listener of listeners) listener();
}

export function subscribeActiveThreadMapAgent(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearActiveThreadMapAgents(): void {
  selectedByWorkspace.clear();
  for (const listener of listeners) listener();
}
