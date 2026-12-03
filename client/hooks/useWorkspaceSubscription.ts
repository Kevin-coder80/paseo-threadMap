import { useSubscription } from '@getpaseo/plugin/client';
import { watchWorkspaceSubscription } from '../../shared/contracts';
import type { WorkspaceEvent } from '../../shared/contracts';

/** The SDK owns the handle and closes it on unmount or scope change. */
export function useWorkspaceSubscription(workspaceId: string, agentId: string, onEvent: (event: WorkspaceEvent) => void) {
  return useSubscription(watchWorkspaceSubscription, { workspaceId, agentId }, onEvent);
}
