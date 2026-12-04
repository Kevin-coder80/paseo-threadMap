import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Pressable, Text, View } from "react-native";
import { isUiCall, type UiCallNode, type UiValue } from "../state/inlineUiParser";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type Props = {
  nodes: UiCallNode[];
  theme: PluginWorkspacePanelProps["theme"];
  onActionText?(text: string): void;
  onOpenNative?(): void;
};

const asStr = (v: UiValue | undefined): string => typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
const asArr = (v: UiValue | undefined): UiValue[] => Array.isArray(v) ? v : [];
const asObj = (v: UiValue | undefined): Record<string, UiValue> | null => v && typeof v === "object" && !Array.isArray(v) && !isUiCall(v) ? v : null;

function toneColor(c: Colors, tone?: string): string {
  if (tone === "good") return c.statusSuccess;
  if (tone === "warn") return c.statusWarning;
  if (tone === "bad") return c.statusDanger;
  if (tone === "info") return c.accent;
  return c.foregroundMuted;
}

function extractSendText(action: UiValue | undefined, fallback: string): string {
  if (isUiCall(action) && (action.name === "Send" || action.name === "Queue")) return asStr(action.args[0]) || fallback;
  return fallback;
}

export function InlineUiRenderer({ nodes, theme, onActionText, onOpenNative }: Props) {
  const c = theme.colors;

  const renderNode = (val: UiValue, key: string | number): React.ReactNode => {
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      return <Text key={key} style={{ color: c.foreground, fontSize: 13, lineHeight: 20 }}>{String(val)}</Text>;
    }
    if (!isUiCall(val)) return null;
    const { name, args, named } = val;
    const tone = asStr(named.tone || args[1]);

    if (name === "Card") {
      const title = asStr(args[0]);
      const children = asArr(args[1]);
      return <View key={key} style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, gap: 10 }}>
        {!!title && <Text style={{ color: c.foreground, fontSize: 13.5, fontWeight: "700" }}>{title}</Text>}
        <View style={{ gap: 8 }}>{children.map((child, i) => renderNode(child, `${key}-${i}`))}</View>
      </View>;
    }

    if (name === "Row" || name === "Grid") {
      const children = asArr(args[0]);
      return <View key={key} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {children.map((child, i) => renderNode(child, `${key}-${i}`))}
      </View>;
    }

    if (name === "Stack") {
      const children = asArr(args[0]);
      return <View key={key} style={{ gap: 8 }}>
        {children.map((child, i) => renderNode(child, `${key}-${i}`))}
      </View>;
    }

    if (name === "Metric") {
      const label = asStr(args[0]);
      const value = asStr(args[1]);
      const note = asStr(named.note ?? args[2]);
      const color = named.tone ? toneColor(c, asStr(named.tone)) : c.foreground;
      return <View key={key} style={{ flexGrow: 1, minWidth: 92, backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, gap: 2 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{label}</Text>
        <Text style={{ color, fontSize: 15, fontWeight: "700" }}>{value}</Text>
        {!!note && <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{note}</Text>}
      </View>;
    }

    if (name === "List") {
      const items = asArr(args[0]);
      return <View key={key} style={{ gap: 6 }}>
        {items.map((raw, i) => {
          const item = asObj(raw);
          if (!item) return null;
          const dotColor = toneColor(c, asStr(item.tone));
          const title = asStr(item.title);
          const detail = asStr(item.detail);
          const value = asStr(item.value);
          return <View key={`${key}-${i}`} style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor }} />
                <Text style={{ flex: 1, color: c.foreground, fontSize: 12.5, fontWeight: "600", lineHeight: 19 }}>{title}</Text>
              </View>
              {!!value && <Text style={{ color: dotColor, fontSize: 12, fontWeight: "600" }}>{value}</Text>}
            </View>
            {!!detail && <Text style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 19, paddingLeft: 12 }}>{detail}</Text>}
          </View>;
        })}
      </View>;
    }

    if (name === "Text") {
      const content = asStr(args[0]);
      return <Text key={key} style={{ color: named.tone ? toneColor(c, asStr(named.tone)) : c.foreground, fontSize: 13, lineHeight: 20 }}>{content}</Text>;
    }

    if (name === "Callout") {
      const content = asStr(args[0]);
      const title = asStr(named.title);
      const border = toneColor(c, asStr(named.tone) || "info");
      return <View key={key} style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderLeftWidth: 3, borderLeftColor: border, borderRadius: 8, padding: 10, gap: 4 }}>
        {!!title && <Text style={{ color: c.foreground, fontSize: 12.5, fontWeight: "700" }}>{title}</Text>}
        <Text style={{ color: c.foregroundMuted, fontSize: 12.5, lineHeight: 19 }}>{content}</Text>
      </View>;
    }

    if (name === "Badge") {
      const text = asStr(args[0]);
      const color = toneColor(c, tone);
      return <View key={key} style={{ alignSelf: "flex-start", borderRadius: 999, borderWidth: 1, borderColor: color, paddingHorizontal: 8, paddingVertical: 2 }}>
        <Text style={{ color, fontSize: 11, fontWeight: "600" }}>{text}</Text>
      </View>;
    }

    if (name === "KeyValue") {
      const raw = args[0];
      const pairs: Array<[string, string]> = Array.isArray(raw)
        ? raw.map(r => { const arr = asArr(r); return [asStr(arr[0]), asStr(arr[1])] as [string, string]; })
        : asObj(raw) ? Object.entries(asObj(raw)!).map(([k, v]) => [k, asStr(v)]) : [];
      return <View key={key} style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 10, gap: 6 }}>
        {pairs.map(([k, v], i) => <View key={`${key}-${i}`} style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{k}</Text>
          <Text style={{ flex: 1, textAlign: "right", color: c.foreground, fontSize: 12, fontWeight: "500" }}>{v}</Text>
        </View>)}
      </View>;
    }

    if (name === "Table") {
      const cols = asArr(args[0]).map(asStr);
      const rows = asArr(args[1]).map(asArr);
      return <View key={key} style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 8, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", backgroundColor: c.surface0, borderBottomWidth: 1, borderColor: c.border, paddingHorizontal: 8, paddingVertical: 6, gap: 8 }}>
          {cols.map((col, i) => <Text key={i} style={{ flex: 1, color: c.foregroundMuted, fontSize: 11.5, fontWeight: "700" }}>{col}</Text>)}
        </View>
        {rows.map((row, ri) => <View key={ri} style={{ flexDirection: "row", borderTopWidth: ri ? 1 : 0, borderColor: c.border, paddingHorizontal: 8, paddingVertical: 6, gap: 8, alignItems: "center" }}>
          {row.map((cell, ci) => <View key={ci} style={{ flex: 1 }}>{isUiCall(cell) ? renderNode(cell, `${key}-${ri}-${ci}`) : <Text style={{ color: c.foreground, fontSize: 12, lineHeight: 18 }}>{asStr(cell)}</Text>}</View>)}
        </View>)}
      </View>;
    }

    if (name === "Steps") {
      const items = asArr(args[0]);
      return <View key={key} style={{ gap: 6 }}>
        {items.map((raw, i) => {
          const item = asObj(raw);
          if (!item) return null;
          const status = asStr(item.status);
          const color = status === "done" ? c.statusSuccess : status === "blocked" ? c.statusDanger : c.accent;
          return <View key={`${key}-${i}`} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
            <Text style={{ color, fontSize: 12, fontWeight: "700", width: 18 }}>{i + 1}.</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.foreground, fontSize: 12.5, fontWeight: "600" }}>{asStr(item.title)}</Text>
              {!!asStr(item.detail) && <Text style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{asStr(item.detail)}</Text>}
            </View>
          </View>;
        })}
      </View>;
    }

    if (name === "Button") {
      const label = asStr(args[0]);
      const variant = asStr(named.variant);
      const primary = variant === "primary";
      const sendText = extractSendText(args[1], label);
      return <Pressable key={key} accessibilityRole="button" onPress={() => onActionText?.(sendText)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: primary ? c.accent : c.border, backgroundColor: primary ? c.accent : c.surface1 }}>
        <Text style={{ color: primary ? c.surface1 : c.foreground, fontSize: 12, fontWeight: primary ? "600" : "500" }}>{label}</Text>
      </Pressable>;
    }

    if (name === "FollowUps") {
      const prompts = asArr(args[0]).map(asStr).filter(Boolean);
      return <View key={key} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {prompts.map((prompt, i) => <Pressable key={`${key}-${i}`} accessibilityRole="button" onPress={() => onActionText?.(prompt)} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
          <Text style={{ color: c.accent, fontSize: 12 }}>{prompt}</Text>
        </Pressable>)}
      </View>;
    }

    if (name === "Divider") {
      return <View key={key} style={{ height: 1, backgroundColor: c.border }} />;
    }

    return <View key={key} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>交互组件（{name}）请在原生会话查看</Text>
      {onOpenNative && <Pressable accessibilityRole="button" onPress={onOpenNative}><Text style={{ color: c.accent, fontSize: 12 }}>打开原生会话</Text></Pressable>}
    </View>;
  };

  return <View style={{ gap: 10 }}>{nodes.map((node, i) => renderNode(node, `root-${i}`))}</View>;
}
