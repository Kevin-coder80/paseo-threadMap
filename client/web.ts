import { Platform } from "react-native";
import type { ViewStyle } from "react-native";
import type { CameraState, CardPosition, GraphEdge } from "../shared/models.js";
import { DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../shared/layout.js";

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
  addEventListener(type: string, listener: Listener): void; removeEventListener(type: string, listener: Listener): void;
  ResizeObserver?: new (callback: () => void) => ResizeHandle;
};

type Ref = { current: unknown };

/** Read selection only from the drawer's own document, never from another surface. */
export function hasActiveTextSelection(containerRef: Ref): boolean {
  if (Platform.OS !== "web") return false;
  const container = containerRef.current as { contains(node: unknown): boolean; ownerDocument: { getSelection(): { isCollapsed: boolean; anchorNode: unknown; focusNode: unknown; rangeCount: number; getRangeAt(index: number): { intersectsNode(node: unknown): boolean } } | null } } | null;
  if (!container?.ownerDocument || typeof container.contains !== "function") return false;
  const selection = container.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
  try { return container.contains(selection.anchorNode) || container.contains(selection.focusNode) || selection.getRangeAt(0).intersectsNode(container); } catch { return false; }
}
/** Only quote a selection wholly inside the requested detail surface. */
export function getActiveSelectionText(containerRef: Ref): string {
  if (Platform.OS !== "web") return "";
  const container = containerRef.current as { contains(node: unknown): boolean; ownerDocument?: { getSelection(): { isCollapsed: boolean; anchorNode: unknown; focusNode: unknown; toString(): string } | null } } | null;
  if (!container?.ownerDocument || typeof container.contains !== "function") return "";
  const selection = container.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !container.contains(selection.anchorNode) || !container.contains(selection.focusNode)) return "";
  return selection.toString().trim().slice(0, 1000);
}
/** Prevent the browser from discarding a selected quote before a toolbar click fires. */
export function preserveSelectionOnPress(containerRef: Ref): () => void {
  if (Platform.OS !== "web") return () => {};
  const node = containerRef.current as WebNode | null;
  if (!node?.addEventListener) return () => {};
  const keep: Listener = event => event.preventDefault();
  node.addEventListener("mousedown", keep);
  return () => node.removeEventListener("mousedown", keep);
}
export function observeTextSelection(containerRef: Ref, onSelectionChange: (active: boolean) => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const container = containerRef.current as { ownerDocument?: { addEventListener(type: string, fn: () => void): void; removeEventListener(type: string, fn: () => void): void } } | null;
  const doc = container?.ownerDocument;
  if (!doc) return () => {};
  const listener = () => onSelectionChange(hasActiveTextSelection(containerRef));
  doc.addEventListener("selectionchange", listener);
  return () => doc.removeEventListener("selectionchange", listener);
}

export type CanvasColors = { accent: string; foregroundMuted: string; border?: string };
export type CanvasCallbacks = {
  onCameraChange?: (camera: CameraState) => void;
  /** dx/dy are incremental world-space deltas since the previous pointer event. */
  onCardDrag?: (cardId: string, dx: number, dy: number) => void;
  onCardDragEnd?: (cardId: string) => void;
  onCardPointerDown?: (cardId: string) => void;
  onViewportResize?: (size: { width: number; height: number }) => void;
};
export type WheelZoomMode = "modifier" | "direct";
export type CanvasOptions = { camera?: CameraState; colors?: CanvasColors; sessionPositions?: Readonly<Record<string, CardPosition>>; wheelZoomMode?: WheelZoomMode; wheelDebounceMs?: number };
type CardSize = { width: number; height: number };
export type DraftBranchEdge = { fromCardId: string; toPos: CardPosition; toHeight?: number; fromOffsetY?: number; dashed: true };
export type CanvasController = {
  setCamera(camera: CameraState): void;
  renderEdges(edges: readonly GraphEdge[], positions: Readonly<Record<string, CardPosition>>, cardSize: CardSize, draftEdge?: DraftBranchEdge): void;
  setTheme(colors: CanvasColors): void;
  setWheelZoomMode?(mode: WheelZoomMode): void;
  getViewportSize(): { width: number; height: number };
  cleanup(): void;
};
const svgNamespace = "http://www.w3.org/2000/svg";
const noopController = (): CanvasController => ({ setCamera() {}, renderEdges() {}, setTheme() {}, setWheelZoomMode() {}, getViewportSize: () => ({ width: 0, height: 0 }), cleanup() {} });

export function webDataProps(attrs: Record<string, string>): { dataSet?: Record<string, string> } {
  if (Platform.OS !== "web") return {};
  return { dataSet: attrs };
}

export function webDotGridStyle(dotColor: string): ViewStyle {
  if (Platform.OS !== "web") return {};
  return { backgroundImage: `radial-gradient(${dotColor} 1px, transparent 1px)`, backgroundSize: "24px 24px" } as unknown as ViewStyle;
}
export function webCardShadowStyle(elevated: boolean, accent: string): ViewStyle {
  if (Platform.OS !== "web") return {};
  return { boxShadow: elevated ? `0 8px 24px ${accent}` : `0 3px 12px ${accent}` } as unknown as ViewStyle;
}

export function webDragHandleStyle() {
  if (Platform.OS !== "web") return {};
  return { cursor: "grab" } as unknown as ViewStyle;
}

export function webVerticalResizeStyle(): ViewStyle {
  if (Platform.OS !== "web") return {};
  return { resize: "vertical", overflow: "auto" } as unknown as ViewStyle;
}

function zoomAt(camera: CameraState, x: number, y: number, delta: number): CameraState {
  // Soft-clamp each wheel tick so trackpad micro-scrolls stay fine-grained and mouse notches never jump abruptly.
  const damped = Math.tanh(delta / 180) * 140;
  const zoom = Math.max(0.2, Math.min(2, camera.zoom * Math.exp(-damped * 0.0008)));
  const ratio = zoom / camera.zoom;
  return { x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio, zoom };
}
function edgePath(from: CardPosition, to: CardPosition, size: CardSize, fromOffsetY = 0): string {
  const x1 = from.x + size.width, y1 = from.y + size.height / 2 + fromOffsetY, x2 = to.x, y2 = to.y + size.height / 2;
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
function hasScrollOverflow(node: WebNode): boolean {
  return node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
}

export function mountInfiniteCanvas(viewportRef: Ref, worldRef: Ref, callbacks: CanvasCallbacks = {}, options: CanvasOptions = {}): CanvasController {
  if (Platform.OS !== "web") return noopController();
  const viewport = viewportRef.current as WebNode | null, world = worldRef.current as WebNode | null;
  if (!viewport || !world) return noopController();
  const svg = viewport.ownerDocument.createElementNS(svgNamespace, "svg");
  svg.setAttribute("aria-hidden", "true");
  Object.assign(svg.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", overflow: "visible", pointerEvents: "none" });
  const edgeGroup = viewport.ownerDocument.createElementNS(svgNamespace, "g");
  svg.appendChild(edgeGroup);
  viewport.insertBefore(svg, viewport.firstChild);
  const previousTransform = world.style.transform, previousOrigin = world.style.transformOrigin, previousCursor = viewport.style.cursor;
  let camera = { ...(options.camera ?? { x: 0, y: 0, zoom: 1 }) };
  let colors = options.colors;
  let wheelZoomMode: WheelZoomMode = options.wheelZoomMode ?? "modifier";
  let latestEdges: readonly GraphEdge[] = [], latestPositions: Readonly<Record<string, CardPosition>> = {}, latestSize: CardSize = { width: DEFAULT_CARD_WIDTH, height: DEFAULT_CARD_HEIGHT }, latestDraft: DraftBranchEdge | undefined;
  let disposed = false, space = false, composing = false;
  let drag: { pointerId: number; x: number; y: number; cardId?: string; moved?: boolean } | null = null;
  const wheelDebounceMs = options.wheelDebounceMs ?? 100;
  let wheelTimer: ReturnType<typeof setTimeout> | null = null;
  const flushWheel = () => {
    if (wheelTimer !== null) { clearTimeout(wheelTimer); wheelTimer = null; callbacks.onCameraChange?.({ ...camera }); }
  };
  const applyCamera = () => {
    const transform = `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`;
    world.style.transformOrigin = "0 0"; world.style.transform = transform;
    edgeGroup.setAttribute("transform", `translate(${camera.x} ${camera.y}) scale(${camera.zoom})`);
  };
  const size = () => { const rect = viewport.getBoundingClientRect(); return { width: rect.width, height: rect.height }; };
  const resize = () => { if (!disposed) callbacks.onViewportResize?.(size()); };
  const paint = () => {
    while (edgeGroup.firstChild) edgeGroup.removeChild(edgeGroup.firstChild);
    if (!colors) return;
    for (const edge of latestEdges) {
      // Unknown-turn relationships are drawn only from caller-supplied session anchors, never guessed from turns.
      const from = edge.kind === "session_parent_unknown_turn" ? options.sessionPositions?.[edge.fromAgentId] : latestPositions[edge.fromCardId];
      const to = edge.kind === "session_parent_unknown_turn" ? options.sessionPositions?.[edge.toAgentId] : latestPositions[edge.toCardId];
      if (!from || !to) continue;
      const path = viewport.ownerDocument.createElementNS(svgNamespace, "path");
      path.setAttribute("d", edgePath(from, to, latestSize, edge.kind === "branch" ? 36 : 0)); path.setAttribute("fill", "none");
      path.setAttribute("stroke", edge.kind === "branch" ? colors.accent : edge.kind === "sequential" ? colors.foregroundMuted : (colors.border ?? colors.foregroundMuted));
      path.setAttribute("stroke-width", edge.kind === "branch" ? "2.2" : "2");
      if (edge.kind !== "sequential" && edge.kind !== "branch") path.setAttribute("stroke-dasharray", "2 4");
      if (edge.kind === "session_parent_unknown_turn" || edge.kind === "collaboration") path.setAttribute("opacity", "0.6");
      edgeGroup.appendChild(path);
    }
    if (latestDraft && latestPositions[latestDraft.fromCardId]) {
      const from = latestPositions[latestDraft.fromCardId], to = latestDraft.toPos;
      const adjustedTo = { x: to.x, y: to.y + ((latestDraft.toHeight ?? latestSize.height) - latestSize.height) / 2 };
      const path = viewport.ownerDocument.createElementNS(svgNamespace, "path");
      path.setAttribute("d", edgePath(from, adjustedTo, latestSize, latestDraft.fromOffsetY ?? 0));
      path.setAttribute("fill", "none"); path.setAttribute("stroke", colors.accent);
      path.setAttribute("stroke-width", "2.2"); path.setAttribute("stroke-dasharray", "6 5");
      edgeGroup.appendChild(path);
    }
  };
  const wheel: Listener = e => {
    if (wheelZoomMode === "modifier" && !e.ctrlKey && !e.metaKey) return;
    if (ancestors(e.target, viewport).some(n => n.getAttribute?.("data-threadmap-scroll") === "true" && hasScrollOverflow(n))) return;
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1);
    camera = zoomAt(camera, e.clientX - rect.left, e.clientY - rect.top, delta);
    applyCamera();
    if (wheelDebounceMs <= 0) {
      callbacks.onCameraChange?.({ ...camera });
    } else {
      if (wheelTimer !== null) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => { wheelTimer = null; if (!disposed) callbacks.onCameraChange?.({ ...camera }); }, wheelDebounceMs);
    }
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
    viewport.style.cursor = "grabbing";
    viewport.setPointerCapture?.(e.pointerId); e.preventDefault();
  };
  const move: Listener = e => {
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (dx === 0 && dy === 0) return;
    drag.moved = true;
    if (drag.cardId) callbacks.onCardDrag?.(drag.cardId, dx / camera.zoom, dy / camera.zoom);
    else { camera = { ...camera, x: camera.x + dx, y: camera.y + dy }; applyCamera(); }
  };
  const finish = () => {
    if (!drag) return;
    const ended = drag; drag = null;
    viewport.style.cursor = previousCursor ?? "";
    if (viewport.hasPointerCapture?.(ended.pointerId)) viewport.releasePointerCapture?.(ended.pointerId);
    if (ended.cardId) callbacks.onCardDragEnd?.(ended.cardId);
    else if (ended.moved) callbacks.onCameraChange?.({ ...camera });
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
    setCamera(next) {
      if (disposed || (drag && !drag.cardId) || wheelTimer !== null) return;
      const zoom = Math.max(0.2, Math.min(2, next.zoom));
      if (camera.x === next.x && camera.y === next.y && camera.zoom === zoom) return;
      camera = { x: next.x, y: next.y, zoom };
      applyCamera();
    },
    renderEdges(edges, positions, cardSize, draftEdge) { if (!disposed) { latestEdges = edges; latestPositions = positions; latestSize = cardSize; latestDraft = draftEdge; paint(); } },
    setTheme(next) { if (!disposed) { colors = next; paint(); } },
    setWheelZoomMode(mode) { if (!disposed) wheelZoomMode = mode; },
    getViewportSize() { return disposed ? { width: 0, height: 0 } : size(); },
    cleanup() {
      if (disposed) return; finish(); flushWheel(); disposed = true; observer?.disconnect();
      viewport.removeEventListener("wheel", wheel, { passive: false }); viewport.removeEventListener("pointerdown", down); viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerup", up); viewport.removeEventListener("pointercancel", up); viewport.removeEventListener("lostpointercapture", up);
      window.removeEventListener("keydown", keydown); window.removeEventListener("keyup", keyup); window.removeEventListener("blur", blur);
      window.removeEventListener("compositionstart", compositionStart); window.removeEventListener("compositionend", compositionEnd); window.removeEventListener("resize", resize);
      viewport.removeChild(svg); world.style.transform = previousTransform; world.style.transformOrigin = previousOrigin; viewport.style.cursor = previousCursor ?? "";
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
