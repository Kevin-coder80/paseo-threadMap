import { Linking, Platform } from "react-native";

export type ProbeStatus = { ref: boolean; scale: number; x: number; y: number; composing: boolean };
type ProbeColors = { background: string; foreground: string; border: string; accent: string };

// Local structural types keep DOM declarations and event handling inside this bridge.
type ProbeEvent = { deltaY: number; button: number; pointerId: number; clientX: number; clientY: number; preventDefault(): void };
type ProbeElement = {
  ownerDocument: ProbeDocument;
  style: { [key: string]: string };
  textContent: string | null;
  appendChild(child: ProbeElement): unknown;
  removeChild(child: ProbeElement): unknown;
  setAttribute(name: string, value: string): void;
  addEventListener(name: string, listener: (event: ProbeEvent) => void, options?: { passive: boolean }): void;
  removeEventListener(name: string, listener: (event: ProbeEvent) => void): void;
  setPointerCapture(id: number): void;
};
type ProbeDocument = {
  createElement(name: string): ProbeElement;
  createElementNS(namespace: string, name: string): ProbeElement;
};

export function mountStage0Probe(ref: unknown, notify: (status: ProbeStatus) => void, colors: ProbeColors): () => void {
  if (Platform.OS !== "web") return () => {};
  const host = ref as ProbeElement | null;
  if (!host || typeof host.appendChild !== "function" || !host.ownerDocument) {
    notify({ ref: false, scale: 1, x: 0, y: 0, composing: false });
    return () => {};
  }
  const doc = host.ownerDocument;
  const root = doc.createElement("div");
  const canvas = doc.createElement("div");
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  const input = doc.createElement("input");
  Object.assign(root.style, { height: "100%", display: "flex", flexDirection: "column", gap: "8px", color: colors.foreground });
  Object.assign(canvas.style, { flex: "1", overflow: "hidden", border: `1px solid ${colors.border}`, background: colors.background, touchAction: "none", cursor: "grab" });
  Object.assign(svg.style, { width: "100%", height: "100%", transformOrigin: "0 0", pointerEvents: "none" });
  Object.assign(input.style, { color: colors.foreground, background: colors.background, border: `1px solid ${colors.border}`, padding: "8px" });
  input.setAttribute("placeholder", "在此输入中文以观察组词状态");
  input.setAttribute("aria-label", "中文输入法探针");
  svg.setAttribute("viewBox", "0 0 400 180");
  svg.setAttribute("preserveAspectRatio", "xMinYMin meet");
  path.setAttribute("d", "M 20 140 C 100 10, 260 170, 370 30");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", colors.accent);
  path.setAttribute("stroke-width", "4");
  svg.appendChild(path);
  canvas.appendChild(svg);
  root.appendChild(canvas);
  root.appendChild(input);
  host.appendChild(root);

  let status: ProbeStatus = { ref: true, scale: 1, x: 0, y: 0, composing: false };
  let drag: { id: number; x: number; y: number } | null = null;
  const update = (patch: Partial<ProbeStatus>) => {
    status = { ...status, ...patch };
    svg.style.transform = `translate3d(${status.x}px, ${status.y}px, 0) scale(${status.scale})`;
    notify(status);
  };
  const wheel = (event: ProbeEvent) => {
    event.preventDefault();
    update({ scale: Math.max(0.25, Math.min(4, status.scale * Math.exp(-event.deltaY * 0.001))) });
  };
  const down = (event: ProbeEvent) => {
    if (event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  };
  const move = (event: ProbeEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const x = status.x + event.clientX - drag.x;
    const y = status.y + event.clientY - drag.y;
    drag = { id: drag.id, x: event.clientX, y: event.clientY };
    update({ x, y });
  };
  const up = (event: ProbeEvent) => { if (drag?.id === event.pointerId) drag = null; };
  const start = () => update({ composing: true });
  const end = () => update({ composing: false });
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("lostpointercapture", up);
  input.addEventListener("compositionstart", start);
  input.addEventListener("compositionend", end);
  update({});
  return () => {
    canvas.removeEventListener("wheel", wheel);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    canvas.removeEventListener("lostpointercapture", up);
    input.removeEventListener("compositionstart", start);
    input.removeEventListener("compositionend", end);
    host.removeChild(root);
  };
}

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}
