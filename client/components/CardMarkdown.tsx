import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { fontMetricsForSize, type ThreadMapSettings } from "../../shared/settings";
import { parseCardMarkdown, parseInlineMarkdown } from "../state/markdownPreview";

type Props = { text: string; theme: PluginWorkspacePanelProps["theme"]; fontSize?: ThreadMapSettings["fontSize"] };

export function CardMarkdown({ text, theme, fontSize = "md" }: Props) {
  const c = theme.colors;
  const m = fontMetricsForSize(fontSize);
  const blocks = parseCardMarkdown(text);
  const renderInline = (content: string, baseColor: string, boldDefault = false) =>
    parseInlineMarkdown(content).map((seg, i) => {
      if (seg.kind === "bold") return <Text key={i} style={{ color: c.foreground, fontWeight: "700" }}>{seg.text}</Text>;
      if (seg.kind === "italic") return <Text key={i} style={{ color: baseColor, fontStyle: "italic" }}>{seg.text}</Text>;
      if (seg.kind === "code") return <Text key={i} style={{ color: c.foreground, backgroundColor: c.surface0, fontSize: m.codeFontSize }}>{` ${seg.text} `}</Text>;
      if (seg.kind === "link") return <Text key={i} style={{ color: c.accent }}>{seg.text}</Text>;
      return <Text key={i} style={boldDefault ? { color: baseColor, fontWeight: "600" } : { color: baseColor }}>{seg.text}</Text>;
    });

  return <View style={{ gap: 4 }}>
    {blocks.map((block, index) => {
      if (block.kind === "heading") {
        return <Text key={index} style={{ color: c.foreground, fontSize: m.headingFontSize, lineHeight: m.bodyLineHeight, fontWeight: "700" }}>{renderInline(block.text, c.foreground, true)}</Text>;
      }
      if (block.kind === "bullet") {
        return <View key={index} style={{ flexDirection: "row", alignItems: "flex-start", gap: 5 }}>
          <Text style={{ color: c.accent, fontSize: m.bodyFontSize, lineHeight: m.bodyLineHeight }}>{block.marker}</Text>
          <Text style={{ flex: 1, color: c.foregroundMuted, fontSize: m.bodyFontSize, lineHeight: m.bodyLineHeight }}>{renderInline(block.text, c.foregroundMuted)}</Text>
        </View>;
      }
      if (block.kind === "quote") {
        return <View key={index} style={{ borderLeftWidth: 2, borderLeftColor: c.border, paddingLeft: 7 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: m.bodyFontSize, lineHeight: m.bodyLineHeight }}>{renderInline(block.text, c.foregroundMuted)}</Text>
        </View>;
      }
      return <Text key={index} style={{ color: c.foregroundMuted, fontSize: m.bodyFontSize, lineHeight: m.bodyLineHeight }}>{renderInline(block.text, c.foregroundMuted)}</Text>;
    })}
  </View>;
}
