import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { createBranchRpc, previewBranchRpc, recoverBranchRpc } from "../../shared/contracts";
import type { TurnCard } from "../../shared/models";
import type { DraftStore } from "../state/draftStore";
import { canCreate, recoveryActions, verifiedCombination } from "../state/branchFlow";
import type { BranchDraft, BranchPreview, BranchResult } from "../state/branchFlow";
import { bindComposerSubmit } from "../web";

type Props = { workspaceId: string; card: TurnCard; drafts: DraftStore; theme: PluginWorkspacePanelProps["theme"]; navigation: PluginWorkspacePanelProps["navigation"]; onClose(): void; onChanged(): void };
type Model = NonNullable<Awaited<ReturnType<ReturnType<typeof usePaseo>["providers"]["listModels"]>>["models"]>[number];
type Mode = NonNullable<Awaited<ReturnType<ReturnType<typeof usePaseo>["providers"]["listModes"]>>["modes"]>[number];
let nextOperation = 0;
const operationId = () => `branch-${Date.now()}-${++nextOperation}-${Math.random().toString(36).slice(2)}`;
export function BranchModal({ workspaceId, card, drafts, theme, navigation, onClose, onChanged }: Props) {
  const paseo = usePaseo(), previewRpc = useRpc(previewBranchRpc), createRpc = useRpc(createBranchRpc), recoverRpc = useRpc(recoverBranchRpc), c = theme.colors;
  const [draft, setDraft] = useState(() => drafts.getBranchOptions(card.cardId));
  const [providers, setProviders] = useState<string[]>([]), [models, setModels] = useState<Model[]>([]), [modes, setModes] = useState<Mode[]>([]);
  const [preview, setPreview] = useState<BranchPreview | null>(null), [message, setMessage] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false), [busy, setBusy] = useState(() => drafts.isSending(`branch:${card.cardId}`));
  const [completed, setCompleted] = useState<BranchResult | null>(null);
  const input = useRef<React.ElementRef<typeof TextInput>>(null), submitRef = useRef<() => void>(() => {}), generation = useRef(0);
  useEffect(() => bindComposerSubmit(input, () => submitRef.current()), []);
  useEffect(() => drafts.subscribe(() => { setDraft(drafts.getBranchOptions(card.cardId)); setBusy(drafts.isSending(`branch:${card.cardId}`)); }), [drafts, card.cardId]);
  useEffect(() => { let active = true; void paseo.providers.listAvailable().then(r => { if (active) { if (r.error) setMessage("无法获取可用 Provider"); else setProviders(r.providers.filter(p => p.available && !p.error).map(p => p.provider)); } }).catch(() => { if (active) setMessage("无法获取可用 Provider"); }); return () => { active = false; }; }, [paseo]);
  useEffect(() => { let active = true; setModels([]); setModes([]); if (!draft.provider) return; void Promise.allSettled([paseo.providers.listModels(draft.provider), paseo.providers.listModes(draft.provider)]).then(([m, d]) => { if (!active) return; if (m.status === "fulfilled" && !m.value.error) setModels((m.value.models ?? []).filter(x => x.isSelectable !== false)); else setMessage("无法获取目标模型"); if (d.status === "fulfilled" && !d.value.error) setModes(d.value.modes ?? []); }); return () => { active = false; }; }, [paseo, draft.provider]);
  function save(next: BranchDraft) { drafts.setBranchOptions(card.cardId, next); setDraft(next); }
  function update(patch: Partial<BranchDraft>) { if (draft.operationId || busy || completed) return; generation.current++; setPreview(null); setMessage(""); save({ ...draft, ...patch, confirmed: false }); }
  async function refreshPreview() {
    if (!draft.prompt.trim() || !draft.provider || !draft.model || draft.operationId || loadingPreview) return;
    const id = ++generation.current; setPreview(null); setLoadingPreview(true); setMessage("");
    try { const result = await previewRpc({ workspaceId, sourceAgentId: card.agentId, sourceCardId: card.cardId, targetProvider: draft.provider, targetModel: draft.model, newPrompt: draft.prompt, handoffScope: draft.scope, recentTurnCount: draft.recentTurnCount }); if (id === generation.current) setPreview(result); }
    catch { if (id === generation.current) setMessage("预览失败，请检查来源轮次和宿主连接后重试"); }
    finally { setLoadingPreview(false); }
  }
  function finish(result: BranchResult, current: BranchDraft) {
    if (result.phase === "completed") { drafts.clearBranchDraft(card.cardId); setCompleted(result); onChanged(); }
    else { const next = { ...current, result }; save(next); if (result.branchEdge) onChanged(); }
  }
  async function create(recheck = false) {
    if (busy || (!recheck && !canCreate(draft, preview))) return;
    const current = recheck ? draft : { ...draft, operationId: operationId(), cutPoint: preview!.cutPoint };
    if (!current.operationId || !current.cutPoint || !drafts.beginSending(`branch:${card.cardId}`)) return;
    save(current); setBusy(true); setMessage("");
    try { const result = await createRpc({ workspaceId, clientOperationId: current.operationId, sourceAgentId: card.agentId, sourceCardId: card.cardId, cutPoint: current.cutPoint, targetConfig: { provider: current.provider, model: current.model, ...(current.modeId ? { modeId: current.modeId } : {}), ...(current.thinkingOptionId ? { thinkingOptionId: current.thinkingOptionId } : {}) }, handoffScope: current.scope, recentTurnCount: current.recentTurnCount, newPrompt: current.prompt, ...(current.confirmed ? { confirmedOverflowAction: "confirm_send" } : {}) }); finish(result, current); }
    catch { save({ ...current, result: { phase: "ambiguous_timeout", errorMessage: "创建状态不明确，请先核验，不会自动重发" } }); }
    finally { drafts.endSending(`branch:${card.cardId}`); setBusy(false); }
  }
  async function recover(action: "register_lineage" | "retry_initial_prompt") {
    const current = drafts.getBranchOptions(card.cardId), id = current.result?.newAgentId;
    if (!id || !current.operationId || !drafts.beginSending(`branch:${card.cardId}`)) return;
    setBusy(true); setMessage("");
    try { const result = await recoverRpc({ workspaceId, clientOperationId: current.operationId, newAgentId: id, action, ...(action === "retry_initial_prompt" ? { newPrompt: current.prompt, handoffScope: current.scope, recentTurnCount: current.recentTurnCount, ...(current.confirmed ? { confirmedOverflowAction: "confirm_send" } : {}) } : {}) }); finish({ ...result, newAgentId: id }, current); }
    catch { save({ ...current, result: { ...current.result!, phase: "ambiguous_timeout", errorMessage: "恢复状态不明确，请去原生会话核对" } }); }
    finally { drafts.endSending(`branch:${card.cardId}`); setBusy(false); }
  }
  submitRef.current = () => { void create(); };
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={{ padding: 6, borderWidth: 1, borderColor: c.border }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  const choices = (values: { id: string; label: string }[], selected: string, choose: (id: string) => void) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{values.map(v => <Pressable key={v.id} accessibilityRole="button" accessibilityState={{ selected: v.id === selected, disabled: !!draft.operationId || busy || !!completed }} disabled={!!draft.operationId || busy || !!completed} onPress={() => choose(v.id)} style={{ padding: 6, borderWidth: 1, borderColor: v.id === selected ? c.accent : c.border }}><Text style={{ color: v.id === selected ? c.accent : c.foreground }}>{v.label}</Text></Pressable>)}</View>;
  const shown = completed ?? draft.result, locked = !!draft.operationId || busy || !!completed;
  return <Modal title={`基于第 ${card.displayOrder + 1} 轮上下文新建分支`} open onOpenChange={open => { if (!open && !busy) onClose(); }}><Modal.Content>
    <Text style={{ color: c.foregroundMuted }}>新建独立对话，携带所选历史作为上下文；不是原生 fork。</Text>
    <Text style={{ color: c.foreground }}>目标 Provider</Text>{choices(providers.map(id => ({ id, label: id })), draft.provider, provider => update({ provider, model: "", modeId: "", thinkingOptionId: "" }))}
    <Text style={{ color: c.foreground }}>模型 {draft.model ? `· ${verifiedCombination(draft.provider, draft.model) ? "已验证" : "未验证组合"}` : ""}</Text>{choices(models.map(m => ({ id: m.id, label: m.label || m.id })), draft.model, model => update({ model, thinkingOptionId: "" }))}
    {!!modes.length && <><Text style={{ color: c.foreground }}>模式（可选）</Text>{choices([{ id: "", label: "默认" }, ...modes.map(m => ({ id: m.id, label: m.label }))], draft.modeId, modeId => update({ modeId }))}</>}
    {!!models.find(m => m.id === draft.model)?.thinkingOptions?.length && <><Text style={{ color: c.foreground }}>思考选项（可选）</Text>{choices([{ id: "", label: "默认" }, ...models.find(m => m.id === draft.model)!.thinkingOptions!.map(x => ({ id: x.id, label: x.label }))], draft.thinkingOptionId, thinkingOptionId => update({ thinkingOptionId }))}</>}
    <Text style={{ color: c.foreground }}>交接范围</Text>{choices([{ id: "full_until_turn", label: "完整历史至此轮" }, { id: "recent_k_turns", label: "最近 K 轮" }], draft.scope, scope => update({ scope: scope as BranchDraft["scope"] }))}
    {draft.scope === "recent_k_turns" && choices([3, 5, 10].map(n => ({ id: String(n), label: `最近 ${n} 轮` })), String(draft.recentTurnCount), n => update({ recentTurnCount: Number(n) }))}
    <Text style={{ color: c.foreground }}>新任务</Text><TextInput ref={input} multiline value={draft.prompt} editable={!locked} onChangeText={prompt => update({ prompt })} placeholder="输入新任务" placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, borderColor: c.border, borderWidth: 1, minHeight: 80, padding: 8 }} />
    <Text style={{ color: c.foregroundMuted }}>Ctrl/⌘ + Enter 提交，Enter 换行</Text>
    {!shown && <>{button(loadingPreview ? "正在预览…" : "刷新预览", () => { void refreshPreview(); }, locked || loadingPreview || !draft.prompt.trim() || !draft.model || !draft.provider)}
      {preview && <View style={{ gap: 6, borderColor: c.border, borderWidth: 1, padding: 8 }}><Text style={{ color: c.foreground }}>基于第 {card.displayOrder + 1} 轮上下文新建分支 · 包含 {preview.includedTurns} 轮</Text><Text style={{ color: c.foreground }}>预算估算：{preview.budget.estimatedTokens} / {preview.budget.limitTokens} tokens（估算值）</Text><Text style={{ color: c.statusWarning }}>{preview.sharedCwdWarning}</Text>{preview.hasUnreadEarlierHistory && <Text style={{ color: c.statusWarning }}>存在未读取的更早历史，请核对范围。</Text>}{preview.missingItems.map((item, i) => <Text key={i} style={{ color: c.statusWarning }}>未迁移：{item}</Text>)}{!!preview.blockedReason && <Text style={{ color: c.statusWarning }}>{preview.blockedReason}</Text>}{preview.budget.exceedsLimit && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft.confirmed }} onPress={() => save({ ...draft, confirmed: !draft.confirmed })}><Text style={{ color: c.statusWarning }}>{draft.confirmed ? "☑" : "☐"} 我已确认超出预算并继续发送</Text></Pressable>}</View>}
      {button(busy ? "正在创建…" : "创建分支", () => { void create(); }, busy || loadingPreview || !canCreate(draft, preview))}</>}
    {!!message && <Text style={{ color: c.statusWarning }}>{message}</Text>}
    {shown && <View style={{ gap: 8 }}><Text style={{ color: shown.phase === "completed" ? c.foreground : c.statusWarning }}>阶段：{shown.phase}</Text>{!!shown.errorMessage && <Text style={{ color: c.statusWarning }}>{shown.errorMessage}</Text>}{!!shown.errorCode && <Text style={{ color: c.statusWarning }}>{shown.errorCode}</Text>}{shown.newAgentId && <Text style={{ color: c.foregroundMuted }}>会话 ID：{shown.newAgentId}</Text>}{shown.newAgentId && button(shown.phase === "completed" ? "打开新分支聊天" : "去原生会话核对", () => navigation?.openAgent({ agentId: shown.newAgentId! }), !navigation)}{!completed && recoveryActions(shown).map(action => <View key={action}>{button(action === "retry_initial_prompt" ? "重试发送首条任务" : shown.phase === "ambiguous_timeout" ? "核验并补登记血缘" : "补登记血缘", () => { void recover(action); }, busy)}</View>)}{!completed && shown.phase === "ambiguous_timeout" && !shown.newAgentId && button("核验创建状态（不自动重发）", () => { void create(true); }, busy)}</View>}
    {button("关闭", onClose, busy)}
  </Modal.Content></Modal>;
}
