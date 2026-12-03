import { Linking, Platform } from "react-native";
import type { ViewStyle } from "react-native";
import type { CameraState, CardPosition, GraphEdge } from "../shared/models.js";

// DOM surface is deliberately local: tsconfig does not include lib.dom.
type Listener = (event: WebEvent) => void;
type WebEvent = {
  target: WebNode | null; key?: string; keyCode?: number; isComposing?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean;
  button: number; pointerId: number; clientX: number; clientY: number; deltaX: number; deltaY: number; deltaMode: number;
  preventDefault(): void;
};
type WebNode = {
  style: Record<string, string>; parentElement: WebNode | null; tagName?: string; isContentEditable?: boolean;
  scrollTop: number; scrollLeft: number; scrollHeight: number; scrollWidth: number; clientHeight: number; clientWidth: number;
  ownerDocument: WebDocument; firstChild: WebNode | null;
  getAttribute(name: string): string | null; setAttribute(name: string, value: string): void;
  appendChild(child: WebNode): unknown; insertBefore(child: WebNode, before: WebNode | null): unknown; removeChild(child: WebNode): unknown;
  addEventListener(type: string, listener: Listener, options?: unknown): void; removeEventListener(type: string, listener: Listener, options?: unknown): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  setPointerCapture?(id: number): void; releasePointerCapture?(id: number): void; hasPointerCapture?(id: number): boolean;
};
type WebDocument = { createElementNS(namespace: string, name: string): WebNode; activeElement: WebNode | null };
type ResizeHandle = { observe(node: WebNode): void; disconnect(): void };
declare const window: {
  open(url: string, target: string, features: string): unknown;
  addEventListener(type: string, listener: Listener): void; removeEventListener(type: string, listener: Listener): void;
  ResizeObserver?: new (callback: () => void) => ResizeHandle;
};

type Ref = { current: unknown };
export type CanvasColors = { accent: string; foregroundMuted: string; border?: string };
export type CanvasCallbacks = {
  onCameraChange?: (camera: CameraState) => void;
  /** dx/dy are incremental world-space deltas since the previous pointer event. */
  onCardDrag?: (cardId: string, dx: number, dy: number) => void;
  onCardDragEnd?: (cardId: string) => void;
  onCardPointerDown?: (cardId: string) => void;
  onViewportResize?: (size: { width: number; height: number }) => void;
};
export type CanvasOptions = { camera?: CameraState; colors?: CanvasColors; sessionPositions?: Readonly<Record<string, CardPosition>> };
type CardSize = { width: number; height: number };
export type CanvasController = {
  setCamera(camera: CameraState): void;
  renderEdges(edges: readonly GraphEdge[], positions: Readonly<Record<string, CardPosition>>, cardSize: CardSize): void;
  setTheme(colors: CanvasColors): void;
  getViewportSize(): { width: number; height: number };
  cleanup(): void;
};
const svgNamespace = "http://www.w3.org/2000/svg";
const noopController = (): CanvasController => ({ setCamera() {}, renderEdges() {}, setTheme() {}, getViewportSize: () => ({ width: 0, height: 0 }), cleanup() {} });

export function webDataProps(attrs: Record<string, string>): { dataSet?: Record<string, string> } {
  if (Platform.OS !== "web") return {};
  return { dataSet: attrs };
}

export function webElevatedStyle(elevated: boolean, accentColor: string) {
  if (Platform.OS !== "web" || !elevated) return {};
  return { boxShadow: `0px 6px 18px ${accentColor}` };
}

export function webDragHandleStyle() {
  if (Platform.OS !== "web") return {};
  return { cursor: "grab" } as unknown as ViewStyle;
}

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS !== "web") { await Linking.openURL(url); return; }
  window.open(url, "_blank", "noopener,noreferrer");
}

function zoomAt(camera: CameraState, x: number, y: number, delta: number): CameraState {
  const zoom = Math.max(0.2, Math.min(2, camera.zoom * Math.exp(-delta * 0.0015)));
  const ratio = zoom / camera.zoom;
  return { x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio, zoom };
}
function edgePath(from: CardPosition, to: CardPosition, size: CardSize): string {
  if (to.y > from.y && to.x <= from.x && to.y >= from.y + size.height) {
    const x1 = from.x + size.width / 2, y1 = from.y + size.height, x2 = to.x + size.width / 2, y2 = to.y;
    const middle = (y1 + y2) / 2;
    return `M ${x1} ${y1} L ${x1} ${middle} L ${x2} ${middle} L ${x2} ${y2}`;
  }
  const x1 = from.x + size.width, y1 = from.y + size.height / 2, x2 = to.x, y2 = to.y + size.height / 2;
  const bend = Math.max(40, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}
function ancestors(node: WebNode | null, stop?: WebNode): WebNode[] {
  const result: WebNode[] = [];
  for (let n = node; n; n = n.parentElement) { result.push(n); if (n === stop) break; }
  return result;
}
function isEditable(node: WebNode | null): boolean {
  return ancestors(node).some(n => n.tagName === "INPUT" || n.tagName === "TEXTAREA" || !!n.isContentEditable || (typeof n.getAttribute?.("contenteditable") === "string" && n.getAttribute("contenteditable") !== "false"));
}
function isInteractive(node: WebNode): boolean {
  return node.tagName === "BUTTON" || node.tagName === "INPUT" || node.tagName === "TEXTAREA" || node.tagName === "SELECT" || node.tagName === "A" || node.getAttribute?.("role") === "button" || node.isContentEditable === true;
}
function canScroll(node: WebNode, e: WebEvent): boolean {
  const y = e.deltaY, x = e.deltaX;
  return (y < 0 && node.scrollTop > 0) || (y > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1) ||
    (x < 0 && node.scrollLeft > 0) || (x > 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
}

export function mountInfiniteCanvas(viewportRef: Ref, worldRef: Ref, callbacks: CanvasCallbacks = {}, options: CanvasOptions = {}): CanvasController {
  if (Platform.OS !== "web") return noopController();
  const viewport = viewportRef.current as WebNode | null, world = worldRef.current as WebNode | null;
  if (!viewport || !world) return noopController();
  const svg = viewport.ownerDocument.createElementNS(svgNamespace, "svg");
  svg.setAttribute("aria-hidden", "true");
  Object.assign(svg.style, { position: "absolute", left: "0", top: "0", width: "0", height: "0", overflow: "visible", pointerEvents: "none", transformOrigin: "0 0" });
  viewport.insertBefore(svg, viewport.firstChild);
  const previousTransform = world.style.transform, previousOrigin = world.style.transformOrigin;
  let camera = { ...(options.camera ?? { x: 0, y: 0, zoom: 1 }) };
  let colors = options.colors;
  let latestEdges: readonly GraphEdge[] = [], latestPositions: Readonly<Record<string, CardPosition>> = {}, latestSize: CardSize = { width: 280, height: 156 };
  let disposed = false, space = false, composing = false;
  let drag: { pointerId: number; x: number; y: number; cardId?: string } | null = null;
  const applyCamera = () => {
    const transform = `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`;
    world.style.transformOrigin = "0 0"; world.style.transform = transform; svg.style.transform = transform;
  };
  const size = () => { const rect = viewport.getBoundingClientRect(); return { width: rect.width, height: rect.height }; };
  const resize = () => { if (!disposed) callbacks.onViewportResize?.(size()); };
  const paint = () => {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (!colors) return;
    for (const edge of latestEdges) {
      // Unknown-turn relationships are drawn only from caller-supplied session anchors, never guessed from turns.
      const from = edge.kind === "session_parent_unknown_turn" ? options.sessionPositions?.[edge.fromAgentId] : latestPositions[edge.fromCardId];
      const to = edge.kind === "session_parent_unknown_turn" ? options.sessionPositions?.[edge.toAgentId] : latestPositions[edge.toCardId];
      if (!from || !to) continue;
      const path = viewport.ownerDocument.createElementNS(svgNamespace, "path");
      path.setAttribute("d", edgePath(from, to, latestSize)); path.setAttribute("fill", "none");
      path.setAttribute("stroke", edge.kind === "branch" ? colors.accent : edge.kind === "sequential" ? colors.foregroundMuted : (colors.border ?? colors.foregroundMuted));
      path.setAttribute("stroke-width", edge.kind === "sequential" ? "2.5" : "2");
      if (edge.kind !== "sequential") path.setAttribute("stroke-dasharray", edge.kind === "branch" ? "6 4" : "2 4");
      if (edge.kind === "session_parent_unknown_turn" || edge.kind === "collaboration") path.setAttribute("opacity", "0.6");
      svg.appendChild(path);
    }
  };
  const wheel: Listener = e => {
    if (ancestors(e.target, viewport).some(n => n.getAttribute?.("data-threadmap-scroll") === "true" && canScroll(n, e))) return;
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1);
    camera = zoomAt(camera, e.clientX - rect.left, e.clientY - rect.top, delta);
    applyCamera(); callbacks.onCameraChange?.({ ...camera });
  };
  const down: Listener = e => {
    if (drag || (e.button !== 0 && e.button !== 1)) return;
    const path = ancestors(e.target, viewport);
    if (!path.includes(viewport)) return;
    const pressed = path.find(n => typeof n.getAttribute?.("data-threadmap-card") === "string")?.getAttribute("data-threadmap-card");
    if (pressed) callbacks.onCardPointerDown?.(pressed);
    if (path.some(n => isInteractive(n) || n.getAttribute?.("data-threadmap-selectable") === "true")) return;
    const handle = path.find(n => typeof n.getAttribute?.("data-threadmap-drag-handle") === "string");
    const cardId = handle?.getAttribute("data-threadmap-drag-handle") || undefined;
    if (!cardId && e.button !== 1 && !space && e.target !== viewport && e.target !== world && e.target?.getAttribute?.("data-threadmap-canvas") !== "true") return;
    drag = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, ...(cardId ? { cardId } : {}) };
    viewport.setPointerCapture?.(e.pointerId); e.preventDefault();
  };
  const move: Listener = e => {
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.cardId) callbacks.onCardDrag?.(drag.cardId, dx / camera.zoom, dy / camera.zoom);
    else { camera = { ...camera, x: camera.x + dx, y: camera.y + dy }; applyCamera(); callbacks.onCameraChange?.({ ...camera }); }
  };
  const finish = () => {
    if (!drag) return;
    const ended = drag; drag = null;
    if (viewport.hasPointerCapture?.(ended.pointerId)) viewport.releasePointerCapture?.(ended.pointerId);
    if (ended.cardId) callbacks.onCardDragEnd?.(ended.cardId);
  };
  const up: Listener = e => { if (drag?.pointerId === e.pointerId) finish(); };
  const keydown: Listener = e => { if (e.key === " " && !e.isComposing && e.keyCode !== 229 && !composing && !isEditable(e.target)) space = true; };
  const keyup: Listener = e => { if (e.key === " ") space = false; };
  const blur: Listener = () => { space = false; finish(); };
  const compositionStart: Listener = () => { composing = true; space = false; };
  const compositionEnd: Listener = () => { composing = false; };
  viewport.addEventListener("wheel", wheel, { passive: false });
  viewport.addEventListener("pointerdown", down); viewport.addEventListener("pointermove", move);
  viewport.addEventListener("pointerup", up); viewport.addEventListener("pointercancel", up); viewport.addEventListener("lostpointercapture", up);
  window.addEventListener("keydown", keydown); window.addEventListener("keyup", keyup); window.addEventListener("blur", blur);
  window.addEventListener("compositionstart", compositionStart); window.addEventListener("compositionend", compositionEnd);
  window.addEventListener("resize", resize);
  const observer = window.ResizeObserver ? new window.ResizeObserver(resize) : null;
  observer?.observe(viewport); applyCamera(); resize();
  return {
    setCamera(next) { if (!disposed) { camera = { ...next, zoom: Math.max(0.2, Math.min(2, next.zoom)) }; applyCamera(); } },
    renderEdges(edges, positions, cardSize) { if (!disposed) { latestEdges = edges; latestPositions = positions; latestSize = cardSize; paint(); } },
    setTheme(next) { if (!disposed) { colors = next; paint(); } },
    getViewportSize() { return disposed ? { width: 0, height: 0 } : size(); },
    cleanup() {
      if (disposed) return; finish(); disposed = true; observer?.disconnect();
      viewport.removeEventListener("wheel", wheel, { passive: false }); viewport.removeEventListener("pointerdown", down); viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerup", up); viewport.removeEventListener("pointercancel", up); viewport.removeEventListener("lostpointercapture", up);
      window.removeEventListener("keydown", keydown); window.removeEventListener("keyup", keyup); window.removeEventListener("blur", blur);
      window.removeEventListener("compositionstart", compositionStart); window.removeEventListener("compositionend", compositionEnd); window.removeEventListener("resize", resize);
      viewport.removeChild(svg); world.style.transform = previousTransform; world.style.transformOrigin = previousOrigin;
    },
  };
}

export function bindComposerSubmit(inputRef: Ref, onSubmit: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const input = inputRef.current as WebNode | null;
  if (!input || typeof input.addEventListener !== "function") return () => {};
  let composing = false;
  const start: Listener = () => { composing = true; };
  const end: Listener = () => { composing = false; };
  const key: Listener = e => {
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSubmit(); }
  };
  input.addEventListener("compositionstart", start); input.addEventListener("compositionend", end); input.addEventListener("keydown", key);
  return () => { input.removeEventListener("compositionstart", start); input.removeEventListener("compositionend", end); input.removeEventListener("keydown", key); };
}

export function bindCanvasShortcuts(targetRef: Ref, handlers: { resetZoom?: () => void; fitView?: () => void; locateSelected?: () => void }): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = targetRef.current as WebNode | null;
  if (!target) return () => {};
  let composing = false;
  const start: Listener = () => { composing = true; };
  const end: Listener = () => { composing = false; };
  const key: Listener = e => {
    if (composing || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target) || isEditable(target.ownerDocument.activeElement)) return;
    const action = e.key === "0" ? handlers.resetZoom : e.key?.toLowerCase() === "f" ? handlers.fitView : e.key?.toLowerCase() === "l" ? handlers.locateSelected : undefined;
    if (action) { e.preventDefault(); action(); }
  };
  target.addEventListener("compositionstart", start); target.addEventListener("compositionend", end); target.addEventListener("keydown", key);
  return () => { target.removeEventListener("compositionstart", start); target.removeEventListener("compositionend", end); target.removeEventListener("keydown", key); };
}
