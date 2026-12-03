import { useRpc } from "@getpaseo/plugin/client";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { sendFollowUpRpc } from "../../shared/contracts";
import type { DraftStore } from "../state/draftStore";
import { bindComposerSubmit } from "../web";

type Props = { workspaceId: string; agentId: string; displayOrder: number; latestDisplayOrder: number; drafts: DraftStore; theme: PluginWorkspacePanelProps["theme"]; navigation: PluginWorkspacePanelProps["navigation"]; onAccepted(): void };
let operationCounter = 0;
export function FollowUpComposer({ workspaceId, agentId, displayOrder, latestDisplayOrder, drafts, theme, navigation, onAccepted }: Props) {
  const send = useRpc(sendFollowUpRpc), c = theme.colors;
  const [text, setText] = useState(() => drafts.getFollowUpDraft(agentId));
  const [busy, setBusy] = useState(() => drafts.isSending(agentId));
  const [message, setMessage] = useState("");
  const input = useRef<TextInput>(null);
  const submitRef = useRef<() => void>(() => {});
  useEffect(() => {
    const sync = () => { setText(drafts.getFollowUpDraft(agentId)); setBusy(drafts.isSending(agentId)); };
    sync(); setMessage(""); return drafts.subscribe(sync);
  }, [drafts, agentId]);
  useEffect(() => bindComposerSubmit(input, () => submitRef.current()), []);
  submitRef.current = () => {
    const prompt = drafts.getFollowUpDraft(agentId);
    if (!prompt.trim()) return;
    if (!drafts.beginSending(agentId)) return;
    setMessage("");
    const clientOperationId = `followup-${Date.now()}-${++operationCounter}-${Math.random().toString(36).slice(2)}`;
    void (async () => {
      try {
        const result = await send({ workspaceId, agentId, prompt, clientOperationId });
        if (result.status === "accepted") {
          if (drafts.getFollowUpDraft(agentId) === prompt) { drafts.clearFollowUpDraft(agentId); }
          onAccepted();
        } else if (result.status === "rejected_running") setMessage("当前会话正在运行中，请稍候或前往原生会话查看");
        else setMessage("发送状态不明确，请去原生会话核对后再决定是否重发");
      } catch {
        setMessage("发送状态不明确，请去原生会话核对后再决定是否重发");
      } finally { drafts.endSending(agentId); }
    })();
  };
  return <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderColor: c.border }}>
    <Text style={{ color: c.foreground, fontWeight: "600" }}>追问目标：当前会话</Text>
    {displayOrder < latestDisplayOrder && <Text style={{ color: c.statusWarning, fontWeight: "600" }}>将追加到当前会话末尾（第 {latestDisplayOrder + 1} 轮之后），不会改写第 {displayOrder + 1} 轮历史</Text>}
    <TextInput ref={input} multiline value={text} onChangeText={value => { drafts.setFollowUpDraft(agentId, value); setText(value); }} editable={!busy} placeholder="输入追问" placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, borderColor: c.border, borderWidth: 1, minHeight: 72, padding: 8 }} />
    {!!message && <View><Text style={{ color: c.statusWarning }}>{message}</Text>{navigation && <Pressable accessibilityRole="button" onPress={() => navigation.openAgent({ agentId })}><Text style={{ color: c.accent }}>打开原生会话</Text></Pressable>}</View>}
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Pressable accessibilityRole="button" disabled={busy || !text.trim()} onPress={() => submitRef.current()}><Text style={{ color: busy || !text.trim() ? c.foregroundMuted : c.accent }}>{busy ? "发送中…" : "发送追问"}</Text></Pressable><Text style={{ color: c.foregroundMuted }}>Ctrl/⌘ + Enter 发送，Enter 换行</Text></View>
  </View>;
}
