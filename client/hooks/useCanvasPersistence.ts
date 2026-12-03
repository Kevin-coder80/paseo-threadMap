import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveLayoutRpc } from "../../shared/contracts";
import type { CameraState, CardPosition, MetaHealth } from "../../shared/models";

type Patch = { positions?: Record<string, CardPosition>; collapsedCardIds?: string[]; focusAgentId?: string | null; layoutBackup?: Record<string, CardPosition> | null; camera?: CameraState };
function merge(a: Patch, b: Patch): Patch { return { ...a, ...b, ...(a.positions || b.positions ? { positions: { ...a.positions, ...b.positions } } : {}) }; }
function describe(error: unknown): string { return error instanceof Error ? error.message : typeof error === "string" ? error : JSON.stringify(error) || "保存失败"; }

/** One in-flight write per panel. Pending edits survive failures and subsequent edits. */
export function useCanvasPersistence(workspaceId: string, agentId: string, revision: number | undefined, health: MetaHealth | undefined) {
  const save = useRpc(saveLayoutRpc);
  const saveRef = useRef(save); saveRef.current = save;
  const rev = useRef<number | undefined>(undefined), pending = useRef<Patch>({}), inflight = useRef(false), blocked = useRef(false), healthRef = useRef(health);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), mounted = useRef(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasPending, setHasPending] = useState(false);
  const pumpRef = useRef<() => void>(() => {});
  healthRef.current = health;
  if (rev.current === undefined && revision !== undefined) rev.current = revision;
  const schedule = useCallback((delay = 400) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; pumpRef.current(); }, delay);
  }, []);
  pumpRef.current = () => {
    if (inflight.current || blocked.current || healthRef.current !== "ok" || rev.current === undefined || !Object.keys(pending.current).length) return;
    const patch = pending.current; pending.current = {}; inflight.current = true;
    void saveRef.current({ workspaceId, agentId, expectedRevision: rev.current, patch }).then(result => {
      rev.current = result.metaRevision;
      if (mounted.current) { setSaveError(null); setHasPending(Object.keys(pending.current).length > 0); }
    }).catch(error => {
      // The failed patch is older than edits made while the request was in flight.
      pending.current = merge(patch, pending.current); blocked.current = true;
      if (mounted.current) { setSaveError(describe(error)); setHasPending(true); }
    }).finally(() => { inflight.current = false; if (!blocked.current && Object.keys(pending.current).length) pumpRef.current(); });
  };
  const queuePatch = useCallback((patch: Patch, delay = 400) => {
    pending.current = merge(pending.current, patch); setHasPending(true); schedule(delay);
  }, [schedule]);
  const retrySave = useCallback(() => { blocked.current = false; setSaveError(null); pumpRef.current(); }, []);
  const syncRevision = useCallback((nextRevision: number) => { rev.current = nextRevision; }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); timer.current = null; pumpRef.current(); };
  }, []);
  useEffect(() => { if (health === "ok" && !blocked.current && Object.keys(pending.current).length) schedule(0); }, [health, schedule]);
  return { queuePatch, retrySave, syncRevision, saveError, hasPending };
}
