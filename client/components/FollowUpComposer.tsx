import { useRpc } from "@getpaseo/plugin/client";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { sendFollowUpRpc } from "../../shared/contracts";
import type { DraftStore } from "../state/draftStore";
import { bindComposerSubmit, webVerticalResizeStyle } from "../web";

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
  const canSend = !busy && !!text.trim();
  return <View style={{ padding: 12, gap: 8, backgroundColor: c.surface1, borderTopWidth: 1, borderColor: c.border }}>
    {displayOrder < latestDisplayOrder && <Text style={{ color: c.statusWarning, fontSize: 11.5 }}>追问将追加到当前会话末尾（第 {latestDisplayOrder + 1} 轮之后），不改写当前轮历史</Text>}
    <TextInput ref={input} multiline value={text} onChangeText={value => { drafts.setFollowUpDraft(agentId, value); setText(value); }} editable={!busy} placeholder="向当前会话继续追问…" placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 10, minHeight: 60, maxHeight: 360, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, ...webVerticalResizeStyle() }} />
    {!!message && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><Text style={{ flex: 1, color: c.statusWarning, fontSize: 12 }}>{message}</Text>{navigation && <Pressable accessibilityRole="button" onPress={() => navigation.openAgent({ agentId })}><Text style={{ color: c.accent, fontSize: 12 }}>打开原生会话</Text></Pressable>}</View>}
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 11.5 }}>Ctrl/⌘ + Enter 发送</Text>
      <Pressable accessibilityRole="button" disabled={!canSend} onPress={() => submitRef.current()} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: canSend ? c.accent : c.surface0, borderWidth: 1, borderColor: canSend ? c.accent : c.border }}>
        <Text style={{ color: canSend ? c.surface1 : c.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{busy ? "发送中…" : "发送追问"}</Text>
      </Pressable>
    </View>
  </View>;
}
