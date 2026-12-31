import {
  Background,
  BaseEdge,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  NodeResizeControl,
  ReactFlowProvider,
  ViewportPortal,
  useInternalNode,
  useViewport,
  useReactFlow,
  type FinalConnectionState,
  type NodeChangeset,
  type SelectionChange,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { connectionPoints } from '@abstractify/layout/points';
import { ARROW_KEYS, nextShape, type Direction } from './neighbor';
import { toPng } from 'html-to-image';
import { pictureSvg } from './picture';
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { segmentHandles, slideSegment, snapSegment, type Pt } from './bends';
import { cramped, GAP, handlesOf } from './selection';
import { GRID, linksOf, snapBox, snapResize, type Box, type Gap, type Guide, type Link } from './snap';
import { dropParent, key, type Anchor, type Arrow, type ConnectionInfo, type ElementInfo, type View, type ViewNode, type ViewerBundle } from './data';
import { blockColors, shapeColors } from './shape-look';
import { portFlows, portTurn, type PortFlow } from './ports';
import { touchShapes } from './touch';
import { CLASS_ICONS, classType, farSize, isTable, looseHeads, shownBox } from './class-look';
import { FRAME_RADIUS, labelInsets, ShapeOutline, SILENT_SHAPES } from './shapes';
import { LineList } from './LineList';
import { IconGlyph, ImageGlyph, imageSrc, isImagePath } from './icons';

interface CanvasActions {
  open(nodeId: string): void;
  /** Reading: expands a closed container in place, or closes it again (ADR-0011). */
  expand?: { can(nodeId: string): boolean; toggle(nodeId: string): void };
  select(nodeId: string | undefined): void;
}

const Actions = createContext<CanvasActions | null>(null);

/**
 * Editing on the canvas (the editor passes this; the viewer doesn't). Node ids
 * are view node ids; positions are view coordinates.
 */
export interface CanvasEditing {
  /**
   * Drawing a sequence by hand (ADR-0027): a message drawn from one lifeline to
   * another (or the same, or to empty space for a new participant) at a place in
   * time; a message dragged to another place.
   */
  sequence?: {
    addMessage(from: string, to: string | { x: number }, at: SequenceSlot): void;
    moveMessage(id: string, at: SequenceSlot): void;
  };
  /** The line (a connection, a message or a loose arrow) whose label is being typed. */
  labeling?: string | undefined;
  /** The text that started with, when it started by typing. */
  labelText?: string | undefined;
  /** The line's new label ('' removes it), or undefined when typing was cancelled. */
  setLineLabel?(id: string, label: string | undefined): void;
  startLabel?(id: string): void;
  /** A class box's rows were edited in place (ADR-0026): the whole new list of that part. */
  editRows?(nodeId: string, part: 'fields' | 'methods', rows: string[]): void;
  /** Asks a class box to open a new row at the end of a part (the menu, Ctrl+Enter); `seq` tells requests apart. */
  addRow?: { node: string; part: 'fields' | 'methods'; seq: number } | undefined;
  requestRow?(nodeId: string, part: 'fields' | 'methods'): void;
  /** Nodes were dragged to these top-left corners. `into`: one node was dropped into another container (its element path, or the view's). */
  move(moves: { id: string; x: number; y: number }[], into?: { node: string; parent: string }): void;
  /**
   * The view as it would be with these moves (nothing is kept): drawn while
   * nodes are dragged, so connections keep their points and follow them.
   */
  previewMove(moves: { id: string; x: number; y: number }[]): View | undefined;
  /**
   * A connection was dragged from one node to another; an anchor is set where it
   * starts or ends on a connection point, a port where it starts or ends on a
   * module's declared port (the module instance's own points).
   */
  connect(source: string, target: string, anchors: { source?: Anchor | undefined; target?: Anchor | undefined }, ports?: { source?: string | undefined; target?: string | undefined }): void;
  /** A node was resized to this rectangle (view coordinates). */
  resize(nodeId: string, rect: { x: number; y: number; width: number; height: number }): void;
  /** An end of a selected edge was dragged: onto a connection point (anchor), a module's port, or a node's body (floating). */
  rewire(edgeId: string, end: 'source' | 'target', node: string, anchor: Anchor | undefined, port?: string): void;
  /** A kind was dropped from the library (drag data `application/x-abstractify-kind`). */
  dropKind(kind: string, at: { x: number; y: number }, parent: string): void;
  /** Picture files dragged in from the computer (draw.io): each becomes an Icon showing it. */
  dropFiles?(files: File[], at: { x: number; y: number }, parent: string): void;
  /** A loose arrow was dropped from the library (drag data `application/x-abstractify-arrow`), starting here. */
  dropArrow(at: { x: number; y: number }, relation?: string): void;
  /** An end of a loose arrow was dragged: onto a node (at a connection point, or floating), or to a point. */
  moveArrowEnd(arrowId: string, end: 'source' | 'target', to: DropTarget | { x: number; y: number }): void;
  /** A loose arrow was dragged by its line. */
  moveArrow(arrowId: string, dx: number, dy: number): void;
  selectedArrow?: string | undefined;
  selectArrow(arrowId: string | undefined): void;
  /** Double-click on empty canvas. */
  paneDoubleClick(at: { x: number; y: number }, parent: string, screen: { x: number; y: number }): void;
  /** Node whose label is being edited in place. */
  renaming?: string | undefined;
  /** The text editing started with, when it started by typing on the shape (it replaces the label, as in draw.io). */
  renameText?: string | undefined;
  /** The new label, or undefined when editing was cancelled. */
  rename(nodeId: string, label: string | undefined): void;
  startRename(nodeId: string): void;
  selectedEdge?: string | undefined;
  selectEdge(edgeId: string | undefined): void;
  /** A segment of the selected edge was slid (ADR-0024): the whole route as it is now drawn. */
  bend(edgeId: string, points: { x: number; y: number }[]): void;
  /** Every selected node (the first is the main one, shown in the properties). */
  selection: string[];
  /** The canvas changed the selection: a click, a Ctrl+click or Shift+click, or a selection box. */
  setSelection(nodeIds: string[]): void;
  toggleCollapse(nodeId: string): void;
  /**
   * A shape was picked at a quick-add arrow: add a part of that kind beside the
   * node, or where the arrow was dropped (`at`), connected from the node.
   */
  quickAdd(nodeId: string, side: Anchor['side'], opts?: { kind?: string; at?: { x: number; y: number } }): void;
  /** A quick-add arrow was clicked, or dropped on empty canvas (`at`): show the shape picker there. */
  quickMenu(target: { node: string; side: Anchor['side']; screen: { x: number; y: number }; at?: { x: number; y: number } }): void;
  /** Right-click: on a node, a connection, a loose arrow, or empty canvas (`at` in view coordinates, inside `parent`). */
  contextMenu(target: ContextTarget, screen: { x: number; y: number }): void;
  /** Where the pointer is on the canvas (view coordinates), or undefined once it left: where Paste puts things. */
  pointer?(at: { x: number; y: number } | undefined): void;
}

export type ContextTarget = { kind: 'node'; id: string } | { kind: 'frame'; element: string } | { kind: 'edge'; id: string } | { kind: 'arrow'; id: string } | { kind: 'pane'; at: { x: number; y: number }; parent: string };

export const KIND_MIME = 'application/x-abstractify-kind';
export const ARROW_MIME = 'application/x-abstractify-arrow';

/**
 * Whether a shape connects only through its ports: a module instance whose
 * module declares some (ADR-0006). One without ports has nothing else to
 * connect to, so it connects like any other shape.
 */
export const portsOnly = (instance: boolean, ports: readonly { explicit: boolean }[]): boolean => instance && ports.some((p) => p.explicit);

export { connectionPoints };
const handleId = (a: Anchor) => `${a.side}:${a.at}`;
/** A module instance's declared port, as a connection point. */
const portHandleId = (port: string) => `port:${port}`;
const portOf = (id: string | null | undefined): string | undefined => (id?.startsWith('port:') ? id.slice(5) : undefined);
/** A quick-add arrow beside a shape (draw.io's blue arrows): a connection from it starts at that side's middle. */
const quickHandleId = (side: Anchor['side']) => `quick:${side}`;
const quickSideOf = (id: string | null | undefined): Anchor['side'] | undefined => (id?.startsWith('quick:') ? (id.slice(6) as Anchor['side']) : undefined);
/** Whether a drop is on the handle the drag began at. */
const sameHandle = (id: string | null | undefined, anchor: Anchor | undefined, port: string | undefined): boolean => id === (port ? portHandleId(port) : anchor ? handleId(anchor) : undefined);
const anchorOf = (id: string | null | undefined): Anchor | undefined => {
  const quick = quickSideOf(id);
  if (quick) return { side: quick, at: 0.5 };
  const [side, at] = (id ?? '').split(':');
  return side && at && ['left', 'right', 'top', 'bottom'].includes(side) ? { side: side as Anchor['side'], at: Number(at) } : undefined;
};
export interface DropTarget {
  node: string;
  anchor: Anchor | undefined;
  /** A module instance's declared port. */
  port?: string;
}
/**
 * What a connection end dropped at a screen position attaches to: a node, at
 * the connection point under the pointer if any. Not a frame's empty inside
 * (releasing there must not connect to the frame), nor a stub.
 */
function dropTargetAt(clientX: number, clientY: number): DropTarget | undefined {
  // The topmost shape or point under the pointer, through whatever is drawn over
  // it: connections (their wide hit areas run along the ports they leave),
  // arrows, the dragged end's own dot.
  const hit = document.elementsFromPoint(clientX, clientY).find((e) => e.closest('.react-flow__node'));
  const el = hit?.closest('.react-flow__node');
  const node = el?.getAttribute('data-id');
  if (!el || !node) return undefined;
  const handle = hit?.closest('.abs-point');
  if (handle) {
    const id = handle.getAttribute('data-handleid');
    const port = portOf(id);
    return port ? { node, anchor: undefined, port } : { node, anchor: anchorOf(id) };
  }
  if (el.querySelector(':scope > .role-frame') || el.querySelector(':scope > .role-stub')) return undefined;
  return { node, anchor: undefined };
}

const SIDE_POS: Record<Anchor['side'], Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };

interface Rewire {
  /** A connection's edge, or a loose arrow. */
  kind: 'edge' | 'arrow';
  edge: string;
  end: 'source' | 'target';
  /** The end that stays, and where the dragged one is now (view coordinates). */
  fixed: { x: number; y: number };
  at: { x: number; y: number };
}

export type SequenceSlot = { y: number; owner: string; before?: string };

const Editing = createContext<{
  editing: CanvasEditing | undefined;
  dropTarget: string | undefined;
  viewId: string;
  startRewire?: StartRewire;
  /** The box a resize ended at, as snapping left it (view coordinates); read once. */
  resized?: (id: string) => Box | undefined;
  /** A sequence's view: shapes are renamed, but not moved or quick-added (ADR-0027). */
  inSequence?: boolean;
  /** Reading: shows what a line for several connections stands for (ADR-0048). */
  openLine?: ((edgeId: string, e: { clientX: number; clientY: number }) => void) | undefined;
}>({ editing: undefined, dropTarget: undefined, viewId: '' });

type NodeData = {
  node: ViewNode;
  info?: ElementInfo;
  /** The URL of the picture its `icon:` names, when that is a picture of the project. */
  image?: string | undefined;
  /** Reading: focus highlight around the focused node. Editing: `selected` marks the selection, nothing dims. */
  state: 'normal' | 'dim' | 'lit' | 'focus' | 'selected';
  interactive: boolean;
  /** Its ports whose lines all go one way. */
  flows?: Record<string, PortFlow>;
  /** The only selected node: it shows resize handles. */
  solo?: boolean;
  /** A sequence participant's activation bars (ADR-0027). */
  bars?: { x: number; y: number; width: number; height: number }[];
  /** A connection end is aimed at this node: at one of its points (handle id), or its body (true). */
  over?: string | true;
};

/** What a left-drag on the canvas does: select (a box over empty space) or pan (hand). */
export type CanvasTool = 'select' | 'hand';
type EdgeData = {
  points: { x: number; y: number }[];
  label?: string;
  labelBox?: { x: number; y: number; width: number; height: number };
  info?: ConnectionInfo;
  state: 'normal' | 'dim' | 'lit' | 'selected';
  /** What a line for several connections stands for, one per row (ADR-0048). */
  several?: string;
  /** A sequence's message: the lifelines it passes do not run through its words. */
  overLines?: boolean;
};

/** What a menu bar asks of the canvas (draw.io's View menu, File > Export). */
export interface CanvasHandle {
  /** The middle of what it shows (view coordinates) and the frame there: where File > Import puts pictures. */
  center(): { at: { x: number; y: number }; parent: string } | undefined;
  zoomIn(): void;
  zoomOut(): void;
  /** Zoom to 100 %. */
  actualSize(): void;
  /** Fit the whole view in the window. */
  fit(): void;
  grid(): boolean;
  toggleGrid(): void;
  /** The whole view as a picture (a data URL), on the sheet's background; selection marks left out. */
  image(format: 'svg' | 'png'): Promise<string | undefined>;
}

/** What a status bar shows of the canvas. `at`: the pointer, in view coordinates, while it is over the canvas. */
export interface CanvasStatus {
  zoom: number;
  /** The grid's step, when the grid is on. */
  grid: number | undefined;
  at: { x: number; y: number } | undefined;
}

/** What a presentation step lights: one shape (with its contents), one connection, or everything. */
export type Spotlight = 'all' | { nodes: string[]; edges: string[] };

export interface CanvasProps {
  bundle: ViewerBundle;
  view: View;
  /** Selected node (sticky focus). */
  selected?: string | undefined;
  interactive?: boolean;
  actions?: CanvasActions;
  /** Node to center on after the view loads (search result, stub jump). */
  centerOn?: string | undefined;
  /** How much of the right side something lies over (the viewer's details). */
  covered?: number;
  /** A container just expanded: the view moves, only if it must, to show all of it. */
  expanded?: { id: string } | undefined;
  /** Presenting (ADR-0031): what is lit instead of the focus; the view moves to it. */
  spotlight?: Spotlight | undefined;
  editing?: CanvasEditing | undefined;
  /** Filled in while the canvas is shown: zoom, grid, the middle, a picture of it. */
  handle?: { current: CanvasHandle | undefined } | undefined;
  /** Told of every zoom and pointer move: must not redraw the canvas. */
  onStatus?: ((s: Partial<CanvasStatus>) => void) | undefined;
  /** The app's own buttons in the tool strip, between the grid and Fit. */
  tools?: React.ReactNode;
}

export function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

const nodeTypes = { abs: memo(AbsNode) };
const edgeTypes = { abs: memo(AbsEdge) };

/**
 * An edit makes every object of a view anew. Hands back the ones from before
 * that say the same, so React Flow draws again only what changed.
 */
export function keepSame<T extends { id: string; data?: unknown }>(): (next: T[]) => T[] {
  let before = new Map<string, { item: T; text: string; image: unknown }>();
  return (next) => {
    const now: typeof before = new Map();
    const out = next.map((item) => {
      // A picture's bytes are compared as they are, not written out.
      const image = (item.data as { image?: unknown } | undefined)?.image;
      const text = JSON.stringify(item, (k, v: unknown) => (k === 'image' ? undefined : v));
      const old = before.get(item.id);
      const kept = old && old.text === text && old.image === image ? old : { item, text, image };
      now.set(item.id, kept);
      return kept.item;
    });
    before = now;
    return out;
  };
}

/** The editor's commands as they are when used, in one object that stays. */
function latestOf(ref: { current: CanvasEditing | undefined }): CanvasEditing {
  const calls = new Map<PropertyKey, unknown>();
  return new Proxy({} as CanvasEditing, {
    get(_, k) {
      const v = (ref.current as unknown as Record<PropertyKey, unknown> | undefined)?.[k];
      if (typeof v !== 'function') return v;
      if (!calls.has(k)) calls.set(k, (...args: unknown[]) => (ref.current as unknown as Record<PropertyKey, (...a: unknown[]) => unknown> | undefined)?.[k]?.(...args));
      return calls.get(k);
    },
  });
}

function CanvasInner({ bundle, view, selected, interactive = true, actions, centerOn, covered = 0, expanded, spotlight, editing, handle, onStatus, tools }: CanvasProps) {
  const flow = useReactFlow();
  // Embedded in another page, the wheel scrolls that page until the reader
  // clicks into the canvas (as embedded maps do); pinch and Ctrl+wheel still zoom.
  const [wheelZoom, setWheelZoom] = useState(() => window.self === window.top);
  // The focus highlight is for reading. While editing, a selection is what the
  // next action applies to: it is outlined, and the rest of the diagram stays as it is.
  const spot = spotlight === 'all' ? undefined : spotlight;
  const focus = editing ? undefined : spot ? (spot.nodes[0] ?? spot.edges[0]) : selected;
  const { lit, litEdges } = useMemo(() => (spot ? spotSets(view, spot) : focusSets(view, focus)), [view, focus, spot]);

  // Tools (draw.io, Figma): select draws a box over empty space, hand pans. The
  // wheel button pans in both, Space+drag pans while held, V and H switch.
  const [tool, setTool] = useState<CanvasTool>('select');
  const soleSelected = useRef(false);
  soleSelected.current = editing?.selection.length === 1;
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyG' && !t?.closest('input, textarea, .dsl-editor')) return (e.preventDefault(), toggleGrid());
      if (e.ctrlKey || e.metaKey || e.altKey || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
      // Typing on a selected shape edits its label (draw.io): V and H are letters then.
      if (soleSelected.current) return;
      if (e.key === 'v' || e.key === 'V') setTool('select');
      if (e.key === 'h' || e.key === 'H') setTool('hand');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [!!editing]);
  const selecting = !!editing && tool === 'select';

  // While a connection is drawn, or an edge's or arrow's end is dragged: the shape
  // under the pointer (it shows its points) and the point the end would take.
  // React state, drawn by the nodes themselves: classes added to React Flow's
  // elements by hand are lost whenever it redraws them.
  const [aiming, setAiming] = useState(false);
  const [over, setOver] = useState<{ node: string; handle?: string }>();
  const aimAt = useCallback((x: number, y: number) => {
    const t = dropTargetAt(x, y);
    const handle = t?.port ? portHandleId(t.port) : t?.anchor ? handleId(t.anchor) : undefined;
    setOver((o) => (!t ? undefined : o?.node === t.node && o.handle === handle ? o : { node: t.node, ...(handle ? { handle } : {}) }));
  }, []);
  const byId = useMemo(() => new Map(view.nodes.map((n) => [n.id, n])), [view]);
  const selectionKey = editing?.selection.join('\n') ?? '';
  const chosen = useMemo(() => new Set(selectionKey ? selectionKey.split('\n') : []), [selectionKey]);

  // Draw order: the view's `order` (the user's, kept by the layout) or else the
  // nodes' own order, both a container before its contents. Containers stay below
  // the lines and parts above them, each in that order.
  const zOf = useMemo(() => {
    const rank = new Map((view.order ?? []).map((id, i) => [id, i]));
    const ordered = view.nodes.map((n, i) => ({ n, r: rank.get(n.id) ?? view.nodes.length + i })).sort((a, b) => a.r - b.r).map((x) => x.n);
    const frames = ordered.filter((n) => n.role === 'frame');
    return new Map([...frames.map((n, i) => [n.id, Math.min(i, 49)] as const), ...ordered.filter((n) => n.role !== 'frame').map((n, i) => [n.id, 100 + i] as const)]);
  }, [view, byId]);

  // Bumped after a head is dragged in a sequence: the nodes are rebuilt at their places from the view.
  const [epoch, setEpoch] = useState(0);
  const flows = useMemo(() => portFlows(view), [view]);
  const sameNode = useRef(keepSame<Node<NodeData>>());
  const sameEdge = useRef(keepSame<Edge<EdgeData>>());
  const nodes: Node<NodeData>[] = useMemo(
    () =>
      sameNode.current(view.nodes.map((n) => {
        // Sub-flows: a node inside a frame is positioned relative to it, so moving a frame moves its contents.
        const parent = n.parent ? byId.get(n.parent) : undefined;
        const picked = !!editing && chosen.has(n.id);
        const state = editing ? (picked ? 'selected' : 'normal') : !focus ? 'normal' : n.id === focus || spot?.nodes.includes(n.id) ? 'focus' : lit.has(n.id) ? 'lit' : 'dim';
        const data: NodeData = { node: n, state, interactive };
        const ways = flows.get(n.id);
        if (ways) data.flows = ways;
        if (picked && chosen.size === 1) data.solo = true;
        if (over?.node === n.id) data.over = over.handle ?? true;
        const info = n.element ? bundle.elements[key(view.diagram, n.element)] : undefined;
        if (info) data.info = info;
        if (info && isImagePath(info.icon)) data.image = imageSrc(bundle.images, info.icon);
        // A participant's activation bars, in its own coordinates (ADR-0027).
        if (n.lifeline && view.sequence) data.bars = view.sequence.activations.filter((a) => a.participant === n.id).map((a) => ({ x: a.x - n.x, y: a.y - n.y, width: a.width, height: a.height }));
        return {
          id: n.id,
          type: 'abs',
          position: parent ? { x: n.x - parent.x, y: n.y - parent.y } : { x: n.x, y: n.y },
          ...(parent ? { parentId: parent.id } : {}),
          width: n.width,
          height: n.height,
          data,
          zIndex: zOf.get(n.id) ?? 100,
          // Per node, these override the canvas's own settings: they follow the tool too.
          // In a sequence only a participant's head moves, sideways: its column (ADR-0027).
          draggable: selecting && (!view.sequence || !!n.lifeline),
          connectable: selecting && !view.sequence,
          // Stubs stand for parts elsewhere, and the frame of the open level is its background.
          selectable: selecting && n.role !== 'stub' && n.element !== view.id,
          selected: picked,
        };
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, byId, flows, bundle, focus, lit, interactive, editing, chosen, selecting, over, zOf, epoch],
  );

  // Dragging moves the nodes here; the drop is laid out by the editor and comes back as a new view.
  const [live, setLive] = useState(nodes);
  /** A drag: the dragged ids (with what they carry), where the dragged ones started, and for snapping their box, the boxes around and the connections to them. */
  const drag = useRef<{ ids: Set<string>; start: Map<string, { x: number; y: number }>; box?: Box; others: Box[]; links: Link[] } | undefined>(undefined);
  // Snapping (draw.io, Figma): smart guides always, the grid when it is on; Alt held while dragging turns both off.
  const [grid, setGrid] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem('abstractify.grid') === 'on');
  const toggleGrid = useCallback(() => setGrid((g) => (localStorage.setItem('abstractify.grid', g ? 'off' : 'on'), !g)), []);
  const [hints, setHints] = useState<{ guides: Guide[]; gaps: Gap[] }>({ guides: [], gaps: [] });
  const noHints = useCallback(() => setHints((h) => (h.guides.length || h.gaps.length ? { guides: [], gaps: [] } : h)), []);
  /** A resize: the node, its box when it started, the boxes around, and the box snapping last gave it. */
  const resizing = useRef<{ id: string; start: Box; others: Box[]; last?: Box } | undefined>(undefined);
  const alt = useRef(false);
  useEffect(() => {
    const track = (e: KeyboardEvent | PointerEvent) => (alt.current = e.altKey);
    addEventListener('keydown', track);
    addEventListener('keyup', track);
    addEventListener('pointermove', track);
    return () => (removeEventListener('keydown', track), removeEventListener('keyup', track), removeEventListener('pointermove', track));
  }, []);
  // While nodes are dragged: the view as the editor would lay it out with them
  // where they are now. Its connections and arrows are drawn instead of the
  // view's, and it stays until the view laid out from the drop arrives.
  const [preview, setPreview] = useState<View>();
  const previewFrame = useRef(0);
  useEffect(() => setPreview(undefined), [view]);
  const shown = preview ?? view;
  const [dropTarget, setDropTarget] = useState<string>();
  useEffect(() => {
    const d = drag.current;
    // A re-render mid-drag (hover, focus) must not snap dragged nodes back.
    // Fresh node objects must keep what React Flow measured, or it hides their edges until they are measured again.
    setLive((prev) => {
      const old = new Map(prev.map((p) => [p.id, p]));
      return nodes.map((n) => {
        const o = old.get(n.id);
        if (!o) return n;
        // Nothing new about it, and not dragged from its place: the same object, which React Flow does not draw again.
        if (o.measured && o.data === n.data && o.width === n.width && o.height === n.height && o.zIndex === n.zIndex && o.parentId === n.parentId && o.position.x === n.position.x && o.position.y === n.position.y && o.selected === n.selected && o.draggable === n.draggable && o.connectable === n.connectable && o.selectable === n.selectable) return o;
        const keep = o.measured && o.width === n.width && o.height === n.height ? { measured: o.measured } : {};
        return d?.ids.has(n.id) ? { ...n, ...keep, position: o.position } : { ...n, ...keep };
      });
    });
  }, [nodes]);
  const subtree = (id: string): string[] => [id, ...view.nodes.filter((n) => n.parent === id).flatMap((n) => subtree(n.id))];
  const absolute = (id: string) => flow.getInternalNode(id)?.internals.positionAbsolute;
  /**
   * Snaps a drag as React Flow reports it: where the dragged box would be, by
   * the first dragged node's move, gets one correction that every dragged node
   * takes, so a multi-selection keeps its shape. React Flow places them from
   * the pointer each time, so corrections never add up.
   */
  const snapDrag = (c: NodeChangeset<Node<NodeData>>) => {
    const d = drag.current!;
    const moves = [...c].filter((x): x is Extract<typeof x, { type: 'position' }> => x.type === 'position' && !!x.position && d.start.has(x.id));
    const first = moves[0];
    if (!first || alt.current) return noHints();
    const parent = view.nodes.find((n) => n.id === first.id)?.parent;
    const base = parent ? absolute(parent) : undefined;
    const s0 = d.start.get(first.id)!;
    const dx = first.position!.x + (base?.x ?? 0) - s0.x;
    const dy = first.position!.y + (base?.y ?? 0) - s0.y;
    const box = { ...d.box!, x: d.box!.x + dx, y: d.box!.y + dy };
    const links = d.links.map((l) => ({ ...l, mine: { x: l.mine.x + dx, y: l.mine.y + dy } }));
    const snap = snapBox(box, d.others, 6 / flow.getZoom(), grid ? GRID : undefined, links);
    for (const m of moves) {
      m.position = { x: m.position!.x + snap.dx, y: m.position!.y + snap.dy };
      if (m.positionAbsolute) m.positionAbsolute = { x: m.positionAbsolute.x + snap.dx, y: m.positionAbsolute.y + snap.dy };
    }
    setHints({ guides: snap.guides, gaps: snap.gaps });
  };
  /** The boxes a drag or resize of these nodes may line up with: all shown but them, what they hold, and the frames they sit in. */
  const boxesAround = (ids: string[]): Box[] => {
    const skip = new Set(ids.flatMap((id) => subtree(id)));
    for (const id of ids) for (let p = view.nodes.find((n) => n.id === id)?.parent; p; p = view.nodes.find((n) => n.id === p)?.parent) skip.add(p);
    return view.nodes.filter((n) => !skip.has(n.id) && n.role !== 'stub').flatMap((n) => rectOf(n.id) ?? []);
  };
  const rectOf = (id: string): Box | undefined => {
    const n = flow.getInternalNode(id);
    const p = n?.internals.positionAbsolute;
    const w = n?.measured.width ?? n?.width;
    const h = n?.measured.height ?? n?.height;
    return p && w && h ? { x: p.x, y: p.y, width: w, height: h } : undefined;
  };
  /**
   * Snaps a resize as React Flow reports it: the edge being dragged goes to
   * other shapes' lines or the grid. The box is kept for the resize's end,
   * which React Flow reports unsnapped.
   */
  const snapResizing = (c: NodeChangeset<Node<NodeData>>) => {
    const dims = [...c].find((x): x is Extract<typeof x, { type: 'dimensions' }> => x.type === 'dimensions' && !!x.resizing && !!x.dimensions);
    if (!dims) {
      if ([...c].some((x) => x.type === 'dimensions' && x.resizing === false)) noHints();
      return;
    }
    const id = dims.id;
    if (resizing.current?.id !== id || !resizing.current.start) {
      const start = rectOf(id);
      if (!start) return;
      resizing.current = { id, start, others: boxesAround([id]) };
    }
    const r = resizing.current;
    const pos = [...c].find((x): x is Extract<typeof x, { type: 'position' }> => x.type === 'position' && x.id === id && !!x.position);
    const parent = view.nodes.find((n) => n.id === id)?.parent;
    const base = (parent ? absolute(parent) : undefined) ?? { x: 0, y: 0 };
    const now = absolute(id) ?? r.start;
    const box = { x: pos ? pos.position!.x + base.x : now.x, y: pos ? pos.position!.y + base.y : now.y, width: dims.dimensions!.width, height: dims.dimensions!.height };
    if (alt.current) {
      r.last = box;
      return noHints();
    }
    const snap = snapResize(box, r.start, r.others, 6 / flow.getZoom(), grid ? GRID : undefined, { width: 40, height: 24 });
    dims.dimensions = { width: snap.box.width, height: snap.box.height };
    const rel = { x: snap.box.x - base.x, y: snap.box.y - base.y };
    if (pos) pos.position = rel;
    else if (snap.box.x !== box.x || snap.box.y !== box.y) c.add({ id, type: 'position', position: rel });
    r.last = snap.box;
    setHints({ guides: snap.guides, gaps: [] });
  };
  const resized = useCallback((id: string) => {
    const r = resizing.current;
    resizing.current = undefined;
    noHints();
    return r?.id === id ? r.last : undefined;
  }, [noHints]);
  const pointer = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  /** Module instances (and what is inside them) take no new contents. */
  const accepts = (element: string) => {
    const segs = element.split('.');
    for (let i = 1; i <= segs.length; i++) if (bundle.elements[key(view.diagram, segs.slice(0, i).join('.'))]?.instanceOf) return false;
    return true;
  };
  const reparentTarget = (id: string, at: { x: number; y: number }) => {
    const n = byId.get(id);
    // A lane changes places with the others, it never goes into one (ADR-0041).
    if (!n?.element || n.role === 'stub' || n.lane || n.element === view.id) return undefined;
    const parent = dropParent(view, at, id, accepts);
    const current = n.element.includes('.') ? n.element.slice(0, n.element.lastIndexOf('.')) : '';
    return parent === current ? undefined : parent;
  };
  const clientOf = (e: MouseEvent | TouchEvent) => ('touches' in e ? (e.changedTouches[0] ?? { clientX: 0, clientY: 0 }) : e);

  // Dragging an end of the selected edge (draw.io: move an end to another point or node).
  // One drag at a time, owned by the dot that started it (pointer capture): a
  // lost or cancelled pointer, Escape, or unmounting ends it without an edit.
  const [rewire, setRewire] = useState<Rewire>();
  const rewireCtx = useRef({ view, editing, pointer, aimAt });
  rewireCtx.current = { view, editing, pointer, aimAt };
  const endRewire = useRef<() => void>(undefined);
  useEffect(() => () => endRewire.current?.(), []);
  const startRewire = useCallback((kind: 'edge' | 'arrow', edgeId: string, end: 'source' | 'target', e: React.PointerEvent) => {
    const { view: v, editing: ed, pointer: at } = rewireCtx.current;
    const ve = kind === 'edge' ? v.edges.find((x) => x.id === edgeId) : undefined;
    const arrow = kind === 'arrow' ? v.arrows?.find((x) => x.id === edgeId) : undefined;
    if (!(ve || arrow) || !ed || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    endRewire.current?.();
    const dot = e.currentTarget as HTMLElement;
    dot.setPointerCapture(e.pointerId);
    const fixed = ve ? (end === 'source' ? ve.points[ve.points.length - 1]! : ve.points[0]!) : arrow![end === 'source' ? 'target' : 'source'];
    setRewire({ kind, edge: edgeId, end, fixed: { x: fixed.x, y: fixed.y }, at: at(e) });
    // What a release here would attach to, shown while dragging (hover doesn't
    // reach other elements while the handle holds the pointer).
    const move = (m: PointerEvent) => {
      rewireCtx.current.aimAt(m.clientX, m.clientY);
      setRewire((r) => (r ? { ...r, at: rewireCtx.current.pointer(m) } : r));
    };
    const stop = () => {
      dot.removeEventListener('pointermove', move);
      dot.removeEventListener('pointerup', up);
      dot.removeEventListener('pointercancel', stop);
      dot.removeEventListener('lostpointercapture', stop);
      removeEventListener('keydown', key, true);
      endRewire.current = undefined;
      setOver(undefined);
      setRewire(undefined);
    };
    const up = (u: PointerEvent) => {
      stop();
      const t = dropTargetAt(u.clientX, u.clientY);
      const ed2 = rewireCtx.current.editing;
      // A loose arrow's end goes wherever it is dropped: onto a shape, or onto empty canvas.
      if (arrow) {
        const p = rewireCtx.current.pointer(u);
        return ed2?.moveArrowEnd(edgeId, end, t ?? { x: Math.round(p.x), y: Math.round(p.y) });
      }
      // Onto the edge's other end only at one of its points: that makes a loop (as with connect).
      const other = end === 'source' ? ve!.target : ve!.source;
      if (t && (t.node !== other || t.anchor || t.port)) ed2?.rewire(edgeId, end, t.node, t.anchor, t.port);
    };
    const key = (k: KeyboardEvent) => k.key === 'Escape' && (k.stopPropagation(), stop());
    dot.addEventListener('pointermove', move);
    dot.addEventListener('pointerup', up);
    dot.addEventListener('pointercancel', stop);
    dot.addEventListener('lostpointercapture', stop);
    addEventListener('keydown', key, true);
    endRewire.current = stop;
  }, []);
  // In a sequence, places come from time (ADR-0027): its shapes are renamed, but not dragged, resized or quick-added.
  const inSequence = !!view.sequence;
  // The nodes and lines get the same commands from one edit to the next: a new set would draw all of them again.
  const latestEditing = useRef(editing);
  latestEditing.current = editing;
  const commands = useMemo(
    () => (editing ? latestOf(latestEditing) : undefined),
    // What they show of it, besides the commands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [!!editing, editing?.renaming, editing?.renameText, editing?.addRow, editing?.labeling],
  );
  /** Reading: the line whose connections are listed, and where on the canvas. */
  const [lineOpen, setLineOpen] = useState<{ id: string; x: number; y: number }>();
  const listsLines = interactive && !editing;
  const openLine = useCallback((id: string, e: { clientX: number; clientY: number }) => {
    const r = wrap.current?.getBoundingClientRect();
    if (r) setLineOpen({ id, x: Math.max(8, Math.min(e.clientX - r.left, r.width - 316)), y: Math.max(8, Math.min(e.clientY - r.top + 10, r.height - 160)) });
  }, []);
  const editingCtx = useMemo(() => ({ editing: commands, dropTarget, viewId: view.id, startRewire, resized, inSequence, openLine: listsLines ? openLine : undefined }), [commands, dropTarget, view.id, startRewire, resized, inSequence, listsLines, openLine]);

  const edges: Edge<EdgeData>[] = useMemo(
    () => {
      const nodes = new Map(shown.nodes.map((n) => [n.id, n]));
      const end = (id: string) => {
        const n = nodes.get(id);
        // Everything but a single part is a box.
        return n?.role === 'element' && !n.lifeline ? { shape: bundle.elements[key(view.diagram, n.element ?? '')]?.shape ?? '', box: n } : undefined;
      };
      return sameEdge.current(shown.edges.map((e) => {
        const all = e.connections?.map((c) => bundle.connections[key(view.diagram, c)]).filter((c): c is ConnectionInfo => !!c);
        // A line for several connections looks like a plain one, unless they all have the same style.
        const info = all?.length ? lineOf(all, e) : bundle.connections[key(view.diagram, e.connection)];
        const state = !focus ? 'normal' : litEdges.has(e.id) ? 'lit' : 'dim';
        const color = state === 'lit' ? 'var(--accent)' : String(info?.style?.stroke ?? 'var(--edge)');
        const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 };
        // Heads come from the line's relation, direction and style (ADR-0026); `arrow` is the classic closed head.
        const look = info?.look ?? { source: e.direction === 'both' ? 'arrow' : 'none', target: e.direction === 'none' ? 'none' : 'arrow', dashed: false };
        const head = (h: string) => (h === 'none' ? undefined : h === 'arrow' ? marker : `abs-head-${h}`);
        const sel = editing?.selectedEdge === e.id;
        const data: EdgeData = { points: touchShapes(e.points, end(e.source), end(e.target)), state: sel ? 'selected' : state };
        const label = e.text ?? e.label;
        if (label) data.label = label;
        if (view.sequence) data.overLines = true;
        if (e.labelBox) data.labelBox = e.labelBox;
        if (info) data.info = info;
        if (all) data.several = all.map((c) => c.label ?? 'no label').join('\n');
        const edge: Edge<EdgeData> = { id: e.id, source: e.source, target: e.target, type: 'abs', data, zIndex: sel ? 60 : 50, selectable: false, focusable: false };
        const atEnd = head(look.target);
        const atStart = head(look.source);
        if (atEnd) edge.markerEnd = atEnd;
        if (atStart) edge.markerStart = atStart;
        return edge;
      }));
    },
    [view, shown, bundle, focus, litEdges, editing?.selectedEdge],
  );

  // Fit when a view opens (the parent remounts the canvas per view) or a part is
  // centred, and when the canvas is resized until the reader pans or zooms. An
  // edit gives a new view object for the same view: the viewport stays where the
  // user put it.
  const wrap = useRef<HTMLDivElement>(null);
  const userMoved = useRef(false);
  const latest = useRef(view);
  latest.current = view;
  // A picture shows all of a large drawing, however small; so does Fit.
  const minZoom = 0.004;
  const coveredNow = useRef(covered);
  coveredNow.current = covered;
  /** The part of the canvas that is free to show something in; all of it where next to nothing is left. */
  const room = () => {
    const r = wrap.current?.getBoundingClientRect();
    const width = (r?.width ?? 0) - coveredNow.current;
    return r && { width: width < 200 ? r.width : width, height: r.height };
  };
  /** Fit the view; one with no shapes yet (a sequence with only a frame) fits its own size. */
  const fitAll = (duration = 0) => {
    const v = latest.current;
    // In a viewer: room for its hint line at the bottom. In the editor: room for the tools (or a message) at the top, and for the open/close button outside a container's top right corner.
    const r = room();
    // Measured here, not by React Flow: it hears of a new size of the canvas later than this does.
    if (v.nodes.length && r?.width && r.height) {
      const side = { x: Math.max(24, r.width * 0.03), y: Math.max(24, r.height * 0.03) };
      const pad = editing || onStatus ? { top: 72, right: 40, bottom: side.y, left: side.x } : { top: side.y, right: side.x, bottom: interactive && !spotlight ? Math.max(side.y, HINT_ROOM) : side.y, left: side.x };
      void flow.setViewport(fitTo(contentBox(v), r, pad, minZoom, spotlight ? PRESENT_ZOOM : 1.1), { duration });
    }
    else if (v.width && v.height) void flow.fitBounds({ x: 0, y: 0, width: v.width, height: v.height }, { padding: 0.06 });
    // Nothing to fit: at its actual size, so the first shape is as large as any other.
    else void flow.setViewport({ x: 0, y: 0, zoom: 1 });
  };
  /** Presenting: centres what the step lights, with room around it, never smaller than the whole level fits. */
  const showSpot = (duration = 0) => {
    const v = latest.current;
    const size = wrap.current?.getBoundingClientRect();
    const boxes = spot ? spotBoxes(v, spot) : [];
    if (!boxes.length || !size?.width || !size.height) return fitAll(duration);
    const whole = Math.min(size.width / Math.max(v.width, 1), size.height / Math.max(v.height, 1)) * 0.94;
    const zoomFor = (b: Box) => Math.min(PRESENT_ZOOM, Math.max(whole, Math.min((size.width * 0.7) / Math.max(b.width, 1), (size.height * 0.7) / Math.max(b.height, 1))));
    // The first that can still be read, else the last.
    const box = boxes.find((b) => zoomFor(b) >= 0.8) ?? boxes.at(-1)!;
    const zoom = zoomFor(box);
    void flow.setCenter(box.x + box.width / 2, box.y + box.height / 2, { zoom, duration });
  };
  const showSpotNow = useRef(showSpot);
  showSpotNow.current = showSpot;
  const spotKey = spotlight && JSON.stringify(spotlight);
  const spotShown = useRef(spotKey);
  useEffect(() => {
    // The first one is shown as the level opens (below); the next ones are moved to.
    if (!spotKey || spotShown.current === spotKey) return;
    spotShown.current = spotKey;
    showSpotNow.current(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400);
  }, [spotKey]);
  useEffect(() => {
    if (!handle) return;
    handle.current = {
      center() {
        const r = wrap.current?.getBoundingClientRect();
        if (!r) return undefined;
        const at = flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
        return { at, parent: dropParent(latest.current, at, undefined, accepts) };
      },
      zoomIn: () => void flow.zoomIn({ duration: 150 }),
      zoomOut: () => void flow.zoomOut({ duration: 150 }),
      actualSize: () => void flow.zoomTo(1, { duration: 150 }),
      fit: () => ((userMoved.current = false), fitAll()),
      grid: () => grid,
      toggleGrid,
      image: (format) => (wrap.current ? viewImage(wrap.current, latest.current, format) : Promise.resolve(undefined)),
    };
    return () => void (handle.current = undefined);
  });
  useEffect(() => {
    const fit = (animate: boolean) => {
      if (spotShown.current) return showSpotNow.current();
      const target = centerOn ? latest.current.nodes.find((n) => n.id === centerOn) : undefined;
      const r = room();
      if (target && interactive && r) {
        const side = { x: r.width * 0.29, y: r.height * 0.29 };
        void flow.setViewport(fitTo(target, r, { top: side.y, right: side.x, bottom: side.y, left: side.x }, minZoom, 1.1), { duration: animate ? 250 : 0 });
      }
      else fitAll();
    };
    const t = setTimeout(() => fit(true), 30);
    const ro = new ResizeObserver(() => !userMoved.current && fit(false));
    if (wrap.current) ro.observe(wrap.current);
    return () => (clearTimeout(t), ro.disconnect());
  }, [view.id, centerOn, flow, interactive]);

  useEffect(() => {
    const n = expanded && latest.current.nodes.find((x) => x.id === expanded.id);
    const r = room();
    if (!n || !r) return;
    const { x, y, zoom } = flow.getViewport();
    const [left, top] = [n.x * zoom + x, n.y * zoom + y];
    if (left >= 0 && top >= 0 && left + n.width * zoom <= r.width && top + n.height * zoom <= r.height) return;
    userMoved.current = true;
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300;
    void flow.setViewport(fitTo(n, r, { top: 40, right: 40, bottom: HINT_ROOM, left: 40 }, minZoom, Math.max(zoom, 0.3)), { duration });
  }, [expanded, flow]);

  // What was chosen slides out from under what covers it, no further than it must. Centring it (above) does that already.
  const centred = useRef(centerOn);
  useEffect(() => {
    const already = centred.current !== centerOn;
    centred.current = centerOn;
    const n = covered && !already ? latest.current.nodes.find((x) => x.id === selected) : undefined;
    const r = room();
    if (!n || !r) return;
    const { x, y, zoom } = flow.getViewport();
    const left = n.x * zoom + x;
    const by = Math.min(left + n.width * zoom + 24 - r.width, left - 24);
    if (by <= 0) return;
    userMoved.current = true;
    void flow.setViewport({ x: x - by, y, zoom }, { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250 });
  }, [covered, selected, centerOn, flow]);

  // Alt+Arrow (DrillFlow): the next shape that way is selected, and the view moves only if it must.
  const jump = useRef<(dir: Direction) => void>(() => undefined);
  jump.current = (dir) => {
    const id = nextShape(view.nodes, editing?.selection[0] ?? selected, dir);
    const n = view.nodes.find((x) => x.id === id);
    if (!n) return;
    if (editing) editing.setSelection([n.id]);
    else actions?.select(n.id);
    const r = room();
    if (!r) return;
    const { x, y, zoom } = flow.getViewport();
    const by = (at: number, size: number, space: number) => (at < 24 ? 24 - at : Math.min(0, Math.max(24 - at, space - 24 - at - size)));
    const dx = by(n.x * zoom + x, n.width * zoom, r.width);
    const dy = by(n.y * zoom + y, n.height * zoom, r.height);
    if (!dx && !dy) return;
    userMoved.current = true;
    void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200 });
  };
  const showing = spotlight !== undefined;
  useEffect(() => {
    if (!interactive || showing) return;
    const onKey = (e: KeyboardEvent) => {
      const dir = ARROW_KEYS[e.key];
      if (!dir || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], .dsl-editor, [role="menu"], [role="menubar"]')) return;
      if (wrap.current?.closest('[inert]') || document.querySelector('[aria-modal="true"]')) return;
      // Before the browser takes Alt+Left and Alt+Right as Back and Forward, and before anything else moves.
      e.preventDefault();
      e.stopPropagation();
      jump.current(dir);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [interactive, showing]);

  return (
    <Actions.Provider value={actions ?? null}>
      <Editing.Provider value={editingCtx}>
      <div
        ref={wrap}
        className={editing ? `editing tool-${tool}${rewire || aiming ? ' aiming' : ''}` : undefined}
        style={{ width: '100%', height: '100%' }}
        onDoubleClick={(e) => {
          if (!editing || !(e.target as Element).classList.contains('react-flow__pane')) return;
          const at = pointer(e);
          editing.paneDoubleClick(at, dropParent(view, at, undefined, accepts), { x: e.clientX, y: e.clientY });
        }}
        onDragOver={(e) => {
          if (editing && e.dataTransfer.types.includes(ARROW_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            return;
          }
          if (editing && (e.dataTransfer.types.includes(KIND_MIME) || (editing.dropFiles && e.dataTransfer.types.includes('Files')))) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            const t = dropParent(view, pointer(e), undefined, accepts);
            setDropTarget(t === view.id ? undefined : t);
          }
        }}
        onDragLeave={() => setDropTarget(undefined)}
        onDrop={(e) => {
          if (editing && e.dataTransfer.types.includes(ARROW_MIME)) {
            e.preventDefault();
            const at = pointer(e);
            // A palette's line may bring its meaning (`one-to-many`).
            const line = e.dataTransfer.getData(ARROW_MIME);
            return editing.dropArrow({ x: Math.round(at.x), y: Math.round(at.y) }, line === 'arrow' ? undefined : line);
          }
          const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
          if (editing?.dropFiles && files.length) {
            e.preventDefault();
            setDropTarget(undefined);
            const at = pointer(e);
            return editing.dropFiles(files, at, dropParent(view, at, undefined, accepts));
          }
          const kind = e.dataTransfer.getData(KIND_MIME);
          setDropTarget(undefined);
          if (!editing || !kind) return;
          e.preventDefault();
          const at = pointer(e);
          editing.dropKind(kind, at, dropParent(view, at, undefined, accepts));
        }}
        onPointerDown={() => setWheelZoom(true)}
        onPointerMove={(e) => editing?.pointer?.(pointer(e))}
        onPointerLeave={() => {
          editing?.pointer?.(undefined);
          if (window.self !== window.top) setWheelZoom(false);
        }}
      >
      <HeadMarkers />
        <ReactFlow
        onMoveStart={(e) => {
          if (e) (userMoved.current = true), setLineOpen(undefined);
        }}
        nodes={live}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={selecting}
        elevateNodesOnSelect={false}
        // Every height is ours (zOf): otherwise a line to a part in a container is raised by that part's, over its own label.
        zIndexMode="manual"
        nodesConnectable={selecting}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={8}
        deleteKeyCode={null}
        onNodesChange={(c: NodeChangeset<Node<NodeData>>) => {
          // The selection is the editor's: React Flow reports what the user did
          // (click, Ctrl+click, Shift+click, a box), and the result comes back through `selection`.
          const picks = [...c].filter((x): x is SelectionChange => x.type === 'select');
          if (picks.length) {
            for (const p of picks) c.remove(p);
            if (editing) {
              const next = new Set(chosen);
              for (const p of picks) {
                if (p.selected) next.add(p.id);
                else next.delete(p.id);
              }
              const ids = [...next];
              if (ids.join('\n') !== selectionKey) editing.setSelection(ids);
            }
          }
          if (drag.current?.box) snapDrag(c);
          else if (editing) snapResizing(c);
          if (!c.isEmpty()) setLive((ns) => c.applyTo(ns));
        }}
        onNodeDragStart={(_, node, dragging) => {
          const ids = new Set(dragging.flatMap((d) => subtree(d.id)));
          const start = new Map(dragging.map((d) => [d.id, absolute(d.id) ?? { x: 0, y: 0 }]));
          const boxes = dragging.flatMap((d) => rectOf(d.id) ?? []);
          const box = boxes.length === dragging.length && boxes.length ? union(boxes) : undefined;
          // Line up with anything shown but what moves and the frames it sits in (their padding is not a line to keep).
          const others = boxesAround(dragging.map((d) => d.id));
          drag.current = { ids, start, box, others, links: view.sequence ? [] : linksOf(view.edges, ids) };
          void node;
        }}
        onNodeDrag={(e, node, dragging) => {
          // Lay the connections out for where the nodes are now, once per frame.
          if (editing && !previewFrame.current) {
            previewFrame.current = requestAnimationFrame(() => {
              previewFrame.current = 0;
              if (!drag.current) return;
              const moves = dragging.flatMap((n) => {
                const p = absolute(n.id);
                return p ? [{ id: n.id, x: Math.round(p.x), y: Math.round(p.y) }] : [];
              });
              setPreview(editing.previewMove(moves));
            });
          }
          if (dragging.length !== 1) return;
          const t = reparentTarget(node.id, pointer(clientOf(e)));
          setDropTarget(t && t !== view.id ? t : undefined);
        }}
        onNodeDragStop={(e, node, dragging) => {
          const d = drag.current;
          drag.current = undefined;
          noHints();
          setDropTarget(undefined);
          cancelAnimationFrame(previewFrame.current);
          previewFrame.current = 0;
          if (!d || !editing) return setPreview(undefined);
          if (view.sequence) {
            // A participant's head: its column is where the pointer let go, not where snapping left it (ADR-0027).
            // The heads are then redrawn from the view, so one dropped where nothing changes goes back.
            setEpoch((x) => x + 1);
            const vn = view.nodes.find((x) => x.id === node.id);
            if (!vn?.lifeline) return;
            const p = pointer(clientOf(e));
            if (Math.abs(p.x - (vn.x + vn.width / 2)) < 8) return;
            return editing.move([{ id: node.id, x: Math.round(p.x - vn.width / 2), y: vn.y }]);
          }
          const moves = dragging.flatMap((n) => {
            const p = absolute(n.id);
            const s0 = d.start.get(n.id);
            return p && (!s0 || Math.round(p.x) !== Math.round(s0.x) || Math.round(p.y) !== Math.round(s0.y)) ? [{ id: n.id, x: Math.round(p.x), y: Math.round(p.y) }] : [];
          });
          if (!moves.length) return setPreview(undefined);
          const parent = dragging.length === 1 ? reparentTarget(node.id, pointer(clientOf(e))) : undefined;
          editing.move(moves, parent !== undefined ? { node: node.id, parent } : undefined);
        }}
        onConnectStart={() => {
          // Drawing a new connection: follow the pointer as a rewire does.
          const follow = (m: PointerEvent) => aimAt(m.clientX, m.clientY);
          const done = () => (removeEventListener('pointermove', follow), removeEventListener('pointerup', done, true), setAiming(false), setOver(undefined));
          addEventListener('pointermove', follow);
          addEventListener('pointerup', done, true);
          setAiming(true);
        }}
        onConnectEnd={(e, state: FinalConnectionState) => {
          if (!editing || !state.fromNode) return;
          // On a connection point: fixed there. On a node's body: floating (draw.io).
          let to = state.toNode?.id;
          let toAnchor = anchorOf(state.toHandle?.id);
          let toPort = portOf(state.toHandle?.id);
          if (!to) {
            const c = clientOf(e);
            const t = dropTargetAt(c.clientX, c.clientY);
            to = t?.node;
            toAnchor = t?.anchor;
            toPort = t?.port;
          }
          const quick = quickSideOf(state.fromHandle?.id);
          // From a quick-add arrow onto empty canvas: the shape picker there (Lucidchart).
          if (!to && quick) {
            const c = clientOf(e);
            return editing.quickMenu({ node: state.fromNode.id, side: quick, screen: { x: c.clientX, y: c.clientY }, at: pointer(c) });
          }
          // Back onto the same node only from one of its points to another: a loop. Let go over its body, nothing was meant.
          const self = to === state.fromNode.id;
          if (self && (quick || (!toAnchor && !toPort) || state.toHandle?.id === state.fromHandle?.id || sameHandle(state.fromHandle?.id, toAnchor, toPort))) return;
          if (to) editing.connect(state.fromNode.id, to, { source: anchorOf(state.fromHandle?.id), target: toAnchor }, { source: portOf(state.fromHandle?.id), target: toPort });
        }}
        connectOnClick={false}
        onEdgeClick={(e, edge) => (view.edges.find((x) => x.id === edge.id)?.connections ? listsLines && openLine(edge.id, e) : setLineOpen(undefined), editing?.selectArrow(undefined), editing?.selectEdge(edge.id))}
        onEdgeDoubleClick={(_, edge) => editing?.startLabel?.(edge.id)}
        onNodeContextMenu={(e, n) => {
          if (!editing) return;
          e.preventDefault();
          editing.contextMenu({ kind: 'node', id: n.id }, { x: e.clientX, y: e.clientY });
        }}
        onEdgeContextMenu={(e, edge) => {
          if (!editing) return;
          e.preventDefault();
          editing.contextMenu({ kind: 'edge', id: edge.id }, { x: e.clientX, y: e.clientY });
        }}
        onPaneContextMenu={(e) => {
          if (!editing) return;
          e.preventDefault();
          const at = pointer(e);
          editing.contextMenu({ kind: 'pane', at, parent: dropParent(view, at, undefined, accepts) }, { x: e.clientX, y: e.clientY });
        }}
        elementsSelectable={selecting}
        selectionOnDrag={selecting}
        selectionKeyCode={null}
        multiSelectionKeyCode={ADD_KEYS}
        // Reading pans with the left button; editing pans with the wheel button, or the left one with the hand tool.
        panOnDrag={!editing ? interactive : tool === 'hand' ? true : [1]}
        zoomOnScroll={interactive && wheelZoom}
        zoomOnPinch={interactive}
        zoomOnDoubleClick={false}
        preventScrolling={interactive && wheelZoom}
        minZoom={minZoom}
        maxZoom={3}
        proOptions={{ hideAttribution: true }}
        onPaneClick={() => (setLineOpen(undefined), actions?.select(undefined), editing?.selectEdge(undefined), editing?.selectArrow(undefined))}
        onNodeClick={(e, n) => {
          // Editing: React Flow's selection (click, Ctrl+click, Shift+click, box) is the selection; a stub still goes to its part.
          if (editing && (tool === 'hand' || (n.data as NodeData).node.role !== 'stub')) return (editing.selectEdge(undefined), editing.selectArrow(undefined));
          if (!adding(e)) actions?.select(n.id);
        }}
        onNodeDoubleClick={(e, n) => {
          // Two quick clicks that add and take out a shape are not a double-click.
          if (editing && adding(e)) return;
          // Inside the frame this view shows (a module's, a container's): add a shape there, as on the canvas.
          if (editing && n.id === view.id) return editing.paneDoubleClick(pointer(e), view.id, { x: e.clientX, y: e.clientY });
          if ((n.data as NodeData).node.drillable) actions?.open(n.id);
          else if ((n.data as NodeData).node.role !== 'stub') {
            // In a class box, below its name: a new field or method in the part under the pointer.
            const { node, info } = n.data as NodeData;
            const y = pointer(e).y - node.y;
            if (editing?.requestRow && info?.classBox && y > classRowsFrom(info.classBox)) return editing.requestRow(n.id, isTable(info.shape) || y < info.classBox.divider || (!info.classBox.fields.length && !info.classBox.methods.length) ? 'fields' : 'methods');
            editing?.startRename(n.id);
          }
        }}
      >
        {/* With the grid on, it is drawn as lines (draw.io): what is snapped to is what is seen. */}
        {interactive && <Paper lines={!!editing && grid} />}
        <FarMark />
        {/* The editor zooms from its status bar. */}
        {interactive && !editing && !onStatus && <Controls showInteractive={false} position="bottom-left" onFitView={() => !latest.current.nodes.length && fitAll()} />}
        {editing && <ToolBar tool={tool} onTool={setTool} grid={grid} onGrid={toggleGrid} onFit={() => ((userMoved.current = false), fitAll())} extra={tools} />}
        {onStatus && <StatusReport onStatus={onStatus} grid={grid} wrap={wrap} />}
        {(hints.guides.length > 0 || hints.gaps.length > 0) && <Guides guides={hints.guides} gaps={hints.gaps} />}
        {selecting && !view.sequence && editing && <QuickArrows editing={editing} chosen={chosen.size === 1 ? [...chosen][0] : undefined} isClass={(id) => nodes.some((n) => n.id === id && n.data.node.role !== 'stub' && !!n.data.info?.classBox)} hasMethods={(id) => !nodes.some((n) => n.id === id && isTable(n.data.info?.shape))} />}
        {/* Stays mounted while an end is dragged: the handle holds the pointer capture. */}
        {view.sequence && editing?.sequence && <SequenceTools view={view} tools={editing.sequence} pointer={pointer} selectEdge={editing.selectEdge} menu={editing.contextMenu} startLabel={editing.startLabel} />}
        {editing?.labeling && <LineLabel key={editing.labeling} view={shown} editing={editing} />}
        {selecting && !view.sequence && editing?.selectedEdge && !editing.labeling && !rewire && <SegmentHandles edge={shown.edges.find((e) => e.id === editing.selectedEdge)} pointer={pointer} grid={grid} onPreview={(id, pts) => setPreview(pts ? { ...view, edges: view.edges.map((e) => (e.id === id ? { ...e, points: pts } : e)) } : undefined)} onDone={(id, pts) => editing.bend(id, pts)} onLabel={editing.startLabel} />}
        {!view.sequence && editing?.selectedEdge && <EdgeEnds edge={shown.edges.find((e) => e.id === editing.selectedEdge)} start={startRewire} dragging={rewire?.edge === editing.selectedEdge ? rewire.end : undefined} />}
        {view.sequence && <SequenceFrames frames={view.sequence.fragments} groups={view.sequence.groups} editing={editing} infoOf={(element) => bundle.elements[key(view.diagram, element)]} selected={selected} onSelect={editing ? (element) => editing.setSelection([element]) : undefined} onMenu={editing ? (element, screen) => editing.contextMenu({ kind: 'frame', element }, screen) : undefined} />}
        {shown.arrows?.length ? <Arrows arrows={shown.arrows} editing={selecting ? editing : undefined} rewire={rewire?.kind === 'arrow' ? rewire : undefined} start={startRewire} pointer={pointer} /> : null}
        {rewire?.kind === 'edge' && (
          <ViewportPortal>
            <svg className="rewire-line" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
              <line x1={rewire.fixed.x} y1={rewire.fixed.y} x2={rewire.at.x} y2={rewire.at.y} />
            </svg>
          </ViewportPortal>
        )}
      </ReactFlow>
      {lineOpen && (
        <div className="line-popup" role="dialog" aria-label="Connections on this line" style={{ left: lineOpen.x, top: lineOpen.y }}>
          <LineList
            lines={(view.edges.find((e) => e.id === lineOpen.id)?.connections ?? []).flatMap((c) => bundle.connections[key(view.diagram, c)] ?? [])}
            nameOf={(path) => bundle.elements[key(view.diagram, path)]?.label.replace(/\n/g, ' ') ?? path}
          />
        </div>
      )}
      </div>
      </Editing.Provider>
    </Actions.Provider>
  );
}

/** Where a double-click is on a class's rows; the name of a class without any stands a little lower. */
const classRowsFrom = (box: NonNullable<ElementInfo['classBox']>) => box.head + (box.fields.length || box.methods.length ? 0 : 6);

/** Below this zoom a class's rows are too small to read: its name is shown large instead (ADR-0040). */
const FAR = 0.5;
/** Marks the canvas as seen from far. An attribute, so that crossing the line redraws no shape. */
function FarMark() {
  const here = useRef<HTMLSpanElement>(null);
  const far = useViewport().zoom < FAR;
  useEffect(() => void here.current?.closest('.react-flow')?.toggleAttribute('data-far', far), [far]);
  return <span ref={here} hidden />;
}

/** The sheet: a grid of lines while things snap to it, else of dots. Zoomed far out it would be a grey haze that is slow to draw. */
function Paper({ lines }: { lines: boolean }) {
  const far = useViewport().zoom < 0.15;
  if (far) return null;
  if (lines) return <Background variant={BackgroundVariant.Lines} gap={GRID} lineWidth={0.5} color="color-mix(in srgb, var(--grid) 60%, transparent)" bgColor="var(--bg)" />;
  return <Background variant={BackgroundVariant.Dots} gap={GRID} size={1.2} color="var(--grid)" bgColor="var(--bg)" />;
}

/** Everything a view draws: shapes, lines (some go around the outside) and their labels. */
function contentBox(v: View): Box {
  const boxes = [
    ...v.nodes,
    ...v.edges.flatMap((e) => [...e.points.map((p) => ({ ...p, width: 0, height: 0 })), ...(e.labelBox ? [e.labelBox] : [])]),
    ...(v.arrows ?? []).flatMap((a) => [a.source, a.target].map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 }))),
    ...(v.sequence?.fragments ?? []),
    ...(v.sequence?.groups ?? []),
  ];
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

/** The viewport that shows all of `b`, centred in the room the paddings leave. */
export function fitTo(b: Box, size: { width: number; height: number }, pad: Record<'top' | 'right' | 'bottom' | 'left', number>, minZoom: number, maxZoom: number): { x: number; y: number; zoom: number } {
  const [w, h] = [Math.max(1, size.width - pad.left - pad.right), Math.max(1, size.height - pad.top - pad.bottom)];
  const zoom = Math.min(maxZoom, Math.max(minZoom, Math.min(w / Math.max(b.width, 1), h / Math.max(b.height, 1))));
  return { x: pad.left + w / 2 - (b.x + b.width / 2) * zoom, y: pad.top + h / 2 - (b.y + b.height / 2) * zoom, zoom };
}

/** Which nodes and edges stay lit around the focused node (ADR in design: focus highlight). */
function focusSets(view: View, focus: string | undefined): { lit: Set<string>; litEdges: Set<string> } {
  const lit = new Set<string>();
  const litEdges = new Set<string>();
  if (!focus) return { lit, litEdges };
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  // A frame counts as everything inside it.
  const group = new Set([focus]);
  for (const n of view.nodes) for (let p = n.parent; p; p = byId.get(p)?.parent) if (p === focus) group.add(n.id);
  for (const id of group) lit.add(id);
  for (const e of view.edges) {
    if (group.has(e.source) || group.has(e.target)) {
      litEdges.add(e.id);
      lit.add(e.source);
      lit.add(e.target);
    }
  }
  // Frames around lit nodes stay readable.
  for (const id of [...lit]) for (let p = byId.get(id)?.parent; p; p = byId.get(p)?.parent) lit.add(p);
  return { lit, litEdges };
}

/** The closest a presentation step comes: a small shape stays a shape in its diagram. */
const PRESENT_ZOOM = 1.6;

/** What a presentation step lights: a shape, its contents and its lines, or a message with its two ends. */
function spotSets(view: View, spot: Exclude<Spotlight, 'all'>): { lit: Set<string>; litEdges: Set<string> } {
  const lit = new Set<string>();
  const litEdges = new Set<string>();
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  for (const id of spot.edges) {
    litEdges.add(id);
    const e = view.edges.find((x) => x.id === id);
    if (e) lit.add(e.source).add(e.target);
  }
  for (const node of spot.nodes) {
    focusSets(view, node).litEdges.forEach((e) => litEdges.add(e));
    for (const n of view.nodes) for (let p: ViewNode | undefined = n; p; p = p.parent ? byId.get(p.parent) : undefined) if (p.id === node) lit.add(n.id);
    // The frames around it stay readable.
    for (let p = byId.get(node)?.parent; p; p = byId.get(p)?.parent) lit.add(p);
  }
  return { lit, litEdges };
}

/** What the view should show of a step: its own box, and a smaller one to fall back on when that is too large to read. */
function spotBoxes(view: View, spot: Exclude<Spotlight, 'all'>): Box[] {
  const boxes: Box[] = view.nodes.filter((n) => spot.nodes.includes(n.id));
  const lines: Box[] = [];
  for (const id of spot.edges) {
    const e = view.edges.find((x) => x.id === id);
    if (!e?.points.length) continue;
    const line = e.points.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 }));
    lines.push(...line);
    boxes.push(...line, ...view.nodes.filter((n) => n.id === e.source || n.id === e.target).map((n) => ({ ...n, height: n.lifeline?.head ?? n.height })));
  }
  if (!boxes.length) return [];
  return lines.length ? [around(boxes), around(lines)] : [around(boxes)];
}

function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

// ---------------------------------------------------------------- nodes

function AbsNode(props: NodeProps<Node<NodeData>>) {
  const { data, width, height } = props;
  return (
    <>
      <NodeBody {...props} />
      {/* Beside the shape, not in it: the shape's own look (its opacity too) stays out of the marks, and they out of it. */}
      {data.state === 'selected' && <SelectionMarks id={props.id} data={data} width={width ?? data.node.width} height={height ?? data.node.height} />}
    </>
  );
}

/**
 * A selected shape's marks (draw.io): one thin dashed rectangle just off it,
 * whatever the shape, and round handles when it is the only one selected.
 * The shape itself is drawn as ever. The same size on screen at any zoom. They
 * are in a layer above everything: a line or a shape over a selected one does
 * not cover its handles, and the shape keeps its place in the draw order.
 */
function SelectionMarks({ id, data, width, height }: { id: string; data: NodeData; width: number; height: number }) {
  const { node } = data;
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const { editing, viewId, resized, inSequence } = useContext(Editing);
  const resizable = !!editing && !!data.solo && node.role !== 'stub' && !inSequence && node.element !== viewId;
  const at = useInternalNode(id)?.internals.positionAbsolute;
  if (!at) return null;
  const gap = GAP / zoom;
  const ports = node.ports.map((p) => ({ x: (p.x - node.x + p.width / 2) * zoom, y: (p.y - node.y + p.height / 2) * zoom }));
  return (
    <ViewportPortal>
      <div className="selection-layer" data-node={id} style={{ transform: `translate(${at.x}px, ${at.y}px)`, width, height }}>
      <svg className={`abs-selection${resizable && cramped(width * zoom, height * zoom) ? ' marks-out' : ''}`} width={width} height={height} overflow="visible" aria-hidden="true">
        <rect x={-gap} y={-gap} width={width + 2 * gap} height={height + 2 * gap} strokeWidth={1.25 / zoom} strokeDasharray={`${4 / zoom} ${3 / zoom}`} />
      </svg>
      {resizable &&
        handlesOf(width * zoom, height * zoom, ports).map((h) => (
          <NodeResizeControl
            key={h.at}
            nodeId={id}
            position={h.at}
            minWidth={40}
            minHeight={24}
            autoScale={false}
            className="abs-resize-handle nopan"
            style={{ left: h.x / zoom, top: h.y / zoom, transform: `scale(${1 / zoom})` }}
            onResizeEnd={(_, p) => {
              // Where snapping left it; else p, relative to the parent (which did not move during the resize).
              const parent = node.parent ? flow.getInternalNode(node.parent)?.internals.positionAbsolute : undefined;
              const b = resized?.(id) ?? { x: (parent?.x ?? 0) + p.x, y: (parent?.y ?? 0) + p.y, width: p.width, height: p.height };
              editing!.resize(id, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) });
            }}
          />
        ))}
      </div>
    </ViewportPortal>
  );
}

/** Whether a shape takes a connected one: quick-add arrows and Ctrl+Arrow. A module with ports connects through them; a frame is a group. */
export const quickAddable = (node: ViewNode, instance: boolean, viewId: string): boolean =>
  node.role !== 'stub' && node.role !== 'frame' && !portsOnly(instance, node.ports) && !!node.element && node.element !== viewId;

export function NodeBody({ id, data, width: liveW, height: liveH }: NodeProps<Node<NodeData>>) {
  const { info, state, interactive } = data;
  // While resizing, React Flow's size leads; the view's is the last saved one.
  const node = liveW && liveH && (liveW !== data.node.width || liveH !== data.node.height) ? { ...data.node, width: liveW, height: liveH } : data.node;
  const actions = useContext(Actions);
  const { editing, dropTarget, viewId, inSequence } = useContext(Editing);
  const cls = `abs-node role-${node.role} state-${state}${dropTarget === node.id ? ' drop-target' : ''}${data.over ? ` drop-over${data.over === true ? ' drop-float' : ''}` : ''}`;
  const style = info?.style ?? {};
  const shape = node.role === 'block' ? 'rectangle' : node.role === 'frame' ? 'rectangle' : (info?.shape ?? 'rectangle');
  const canEdit = !!editing && node.role !== 'stub' && !inSequence;
  // A module instance is connected through its declared ports (ADR-0006): they are its points.
  // Anything else, collapsed or not, a module without ports included, has draw.io's points on its outline.
  const byPort = portsOnly(!!info?.instanceOf, node.ports);
  const points = canEdit && !byPort ? connectionPoints(shape) : [];
  const portPoints = canEdit && byPort ? node.ports.filter((p) => p.explicit) : [];
  const quick = canEdit && quickAddable(node, !!info?.instanceOf, viewId);
  const handles = (
    <>
      {/* React Flow draws edges between handles; ours follow the stored routes, these are only their nominal ends. */}
      <Handle type="target" position={Position.Left} className="abs-handle" isConnectable={false} />
      <Handle type="source" position={Position.Right} className="abs-handle" isConnectable={false} />
      {points.map((a) => (
          <Handle
            key={handleId(a)}
            id={handleId(a)}
            type="source"
            position={SIDE_POS[a.side]}
            className={`abs-point${data.over === handleId(a) ? ' drop-at' : ''}`}
            style={a.side === 'left' || a.side === 'right' ? { top: `${a.at * 100}%` } : { left: `${a.at * 100}%` }}
            title="Drag to connect"
          />
        ))}
      {portPoints.map((p) => (
        <Handle
          key={portHandleId(p.id)}
          id={portHandleId(p.id)}
          type="source"
          position={SIDE_POS[p.side]}
          className={`abs-point abs-port-point${data.over === portHandleId(p.id) ? ' drop-at' : ''}`}
          style={{ left: p.x - node.x + p.width / 2, top: p.y - node.y + p.height / 2, right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)' }}
          title={`${p.label}: drag to connect through this port`}
        />
      ))}
      {quick && (['top', 'right', 'bottom', 'left'] as const).map((side) => <QuickAnchor key={side} side={side} />)}
    </>
  );
  const label = (text: string, className: string, look?: React.CSSProperties) =>
    editing?.renaming === node.id ? <RenameBox initial={node.label} typed={editing.renameText} onDone={(v) => editing.rename(node.id, v)} /> : <span className={className} style={look}>{text}</span>;
  const collapse = editing && node.element && node.element !== viewId && (node.role === 'block' || (node.role === 'frame' && node.drillable)) && (
    <FoldButton id={id} data={data} width={liveW ?? node.width} height={liveH ?? node.height} onToggle={() => editing.toggleCollapse(node.id)} />
  );
  const expand = !editing && interactive && actions?.expand?.can(node.id) && (
    <FoldButton id={id} data={data} width={liveW ?? node.width} height={liveH ?? node.height} onToggle={() => actions.expand!.toggle(node.id)} />
  );

  if (node.role === 'stub') {
    return (
      <div className={cls} title={node.context ? `${node.context} › ${node.label}` : node.label}>
        {handles}
        {node.context && <div className="stub-context">{node.context}</div>}
        <div className="stub-label">{node.label}</div>
      </div>
    );
  }

  if (node.role === 'frame') {
    return (
      <div className={`${cls}${info?.shape === 'fragment' ? ' frame-fragment' : ''}${node.lane ? ' frame-lane' : ''}`} style={frameStyle(style, !!info?.autoColor)}>
        <svg className={`shape${style.shadow ? ' shadow' : ''}`} width={node.width} height={node.height} overflow="visible">
          <ShapeOutline
            shape="rectangle"
            w={node.width}
            h={node.height}
            fill="var(--frame-bg)"
            stroke="var(--frame-line)"
            strokeWidth={Number(style['stroke-width'] ?? 1.2)}
            dash={dashOf(style)}
            radius={Number(style['border-radius'] ?? (info?.shape === 'fragment' || node.lane ? 0 : FRAME_RADIUS))}
          />
        </svg>
        {handles}
        {collapse}
        {expand}
        <div className="frame-title">
          {info?.icon && (
            <svg className="frame-icon" width={18} height={18} aria-hidden="true">
              {isImagePath(info.icon) ? <ImageGlyph src={data.image} w={18} h={18} color="var(--frame-line)" /> : <IconGlyph name={info.icon} size={18} color={String(style.stroke ?? 'var(--ink)')} />}
            </svg>
          )}
          {label(node.label, 'frame-label', textLook(style, info?.autoColor ? undefined : style.fill))}
          {interactive && node.drillable && node.id !== viewId && (
            <OpenLevelButton id={id} data={data} width={node.width} height={node.height} onOpen={() => actions?.open(node.id)} />
          )}
        </div>
        {editing && node.id === viewId && info?.definition && !info.children.length && (
          <div className="frame-empty">Drop shapes here, or double-click to add one</div>
        )}
        <Ports node={node} flows={data.flows} outside />
      </div>
    );
  }

  // Bare text and a fragment's frame have no fill of their own, and text no line, until they are given one.
  const lined = style.stroke !== undefined || style['stroke-width'] !== undefined || style['stroke-dash'] !== undefined;
  // A class box has the colour of what it says it is; a picked line colour takes its place, and a picked fill leaves it out (ADR-0040).
  const type = node.role === 'element' && !node.lifeline && info?.classBox ? classType(shape, info.classBox.stereotype) : undefined;
  const hue = type && style.fill === undefined ? String(style.stroke ?? `var(--class-${type})`) : undefined;
  // Any other shape has the colours of what it is, until one is picked; a closed container keeps its own, calmer (ADR-0042).
  const auto = info?.autoColor ? blockColors(String(style.stroke ?? style.fill)) : node.role === 'element' ? shapeColors(shape === 'lifeline' ? 'rectangle' : shape === 'actor-lifeline' ? 'actor' : shape, style) : undefined;
  const stroke = auto?.stroke ?? String(style.stroke ?? (hue ? 'var(--class-edge)' : shape === 'text' && !lined ? 'transparent' : 'var(--node-stroke)'));
  // The fill is drawn as given, in both themes: a colour the user picked must look like it.
  const fill = auto?.fill ?? (style.fill ? String(style.fill) : shape === 'text' || shape === 'fragment' ? 'transparent' : 'var(--node-fill)');
  const strokeWidth = Number(style['stroke-width'] ?? (node.role === 'block' ? 1.6 : 1.3));
  const dash = dashOf(style);
  const radius = style['border-radius'] !== undefined ? Number(style['border-radius']) : undefined;
  // The name under a figure: its further lines go below, and the figure keeps its size.
  const lines = node.label.split('\n').length - 1;
  const under = shape === 'actor' || shape === 'icon' ? Math.min(lines * 16 + (shape === 'icon' && info?.tech ? 14 : 0), Math.max(0, node.height - 40)) : 0;
  const ins = labelInsets(shape, node.height - under);
  // A class box: its parts come from the layout (ADR-0026).
  const box = node.role === 'element' && info?.classBox ? shownBox(info.classBox, node.height) : undefined;
  const silent = SILENT_SHAPES.has(shape) && editing?.renaming !== node.id;
  // Under the label only the technology, which the user wrote: a kind's or module's name mostly repeats the label (ADR-0034).
  const sub = info?.tech;
  const textStyle: React.CSSProperties = {
    paddingTop: ins.top,
    paddingBottom: ins.bottom,
    paddingLeft: ins.side,
    paddingRight: ins.right ?? ins.side,
    ...(ins.start ? { alignItems: 'flex-start', justifyContent: 'flex-start', textAlign: 'start' } : {}),
  };
  // On the label itself: its own CSS size and weight would win over inherited ones.
  // An Icon's name is on the page, not on its fill.
  const look = textLook(style, auto || shape === 'icon' ? undefined : style.fill);

  if (node.lifeline) {
    // A sequence's participant (ADR-0027): its own shape as the head, a dashed lifeline under it, and its activation bars.
    const head = node.lifeline.head;
    const headShape = shape === 'lifeline' ? 'rectangle' : shape === 'actor-lifeline' ? 'actor' : shape;
    const hi = labelInsets(headShape, head);
    const actorish = headShape === 'actor';
    const lines = node.label.split('\n').length - 1;
    // An icon (a technology) is its picture over its name.
    const pic = headShape === 'icon' ? Math.max(10, head - 16 * (lines + 1) - 6) : 0;
    const below = actorish || !!pic;
    return (
      <div className={`${cls} shape-${headShape} lifeline`} style={{ opacity: style.opacity !== undefined ? Number(style.opacity) : undefined, ['--tint' as string]: fill }} title={info?.tooltip}>
        {handles}
        <svg className="shape" width={node.width} height={node.height} overflow="visible">
          <g className={style.shadow ? 'shadow' : undefined} transform={actorish ? `translate(${(node.width - 44) / 2},0)` : undefined}>
            <ShapeOutline shape={headShape} w={actorish ? 44 : node.width} h={actorish ? head - lines * 16 : head} fill="var(--tint)" stroke={stroke} strokeWidth={strokeWidth} dash={dash} radius={radius} />
          </g>
          {pic > 0 &&
            (isImagePath(info?.icon) ? (
              <ImageGlyph src={data.image} y={2} w={node.width} h={pic} color={stroke} />
            ) : (
              <IconGlyph name={info?.icon ?? ''} x={(node.width - pic) / 2} y={2} size={pic} color={String(style.stroke ?? 'var(--ink)')} />
            ))}
          {/* Any other shape has a small one in the corner, as on every page. */}
          {!pic && info?.icon && (isImagePath(info.icon) ? <ImageGlyph src={data.image} x={6} y={6} w={18} h={18} color={stroke} /> : <IconGlyph name={info.icon} x={6} y={6} size={18} color={stroke} />)}
          <path className="lifeline-line" d={`M${node.width / 2},${head} V${node.height}`} stroke={auto ? 'var(--node-stroke)' : stroke} strokeWidth={1.2} strokeDasharray="6 4" fill="none" />
          {/* Where a message ends it. */}
          {node.lifeline.crosses?.map((y) => <path key={y} className="lifeline-end" d={`M${node.width / 2 - 7},${y - 7} l14,14 m0,-14 l-14,14`} stroke={stroke} strokeWidth={2} fill="none" />)}
          {data.bars?.map((b, i) => <rect key={i} className="activation" x={b.x} y={b.y} width={b.width} height={b.height} fill="var(--node-bg)" stroke={stroke} strokeWidth={1.2} />)}
        </svg>
        <div className="node-text" style={{ height: head, bottom: 'auto', paddingTop: below ? head - 16 * (lines + 1) : hi.top, paddingLeft: 4, paddingRight: hi.right ?? 4, justifyContent: below ? 'flex-start' : 'center' }}>
          {editing?.renaming === node.id ? <RenameBox initial={node.label} typed={editing.renameText} onDone={(v) => editing.rename(node.id, v)} /> : <div className="node-label" style={look}>{node.label}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className={`${cls} shape-${shape}`} style={{ opacity: style.opacity !== undefined ? Number(style.opacity) : undefined, ['--tint' as string]: fill, ...(hue ? { ['--class-hue' as string]: hue } : {}) }} title={info?.tooltip ?? (silent ? node.label : undefined)}>
      {handles}
      <svg className={`shape${style.shadow ? ' shadow' : ''}`} width={node.width} height={node.height} overflow="visible">
        {/* A collapsed block reads as a stack: there is more inside. */}
        {node.role === 'block' && (
          <g transform="translate(4,4)">
            <ShapeOutline shape="rectangle" w={node.width} h={node.height} fill="var(--tint)" stroke={stroke} strokeWidth={1} dash={dash} radius={radius} />
          </g>
        )}
        <ShapeOutline shape={shape} w={node.width} h={node.height - under} fill="var(--tint)" stroke={stroke} strokeWidth={strokeWidth} dash={dash} radius={radius} parts={box && { ...box, ...(hue ? { band: 'var(--class-band)', line: 'var(--class-line)' } : {}) }} />
        {/* Zoomed far out, the band covers the box behind its large name. */}
        {box && hue && <rect className="class-far-band" x={strokeWidth} y={strokeWidth} width={Math.max(0, node.width - 2 * strokeWidth)} height={Math.max(0, node.height - 2 * strokeWidth)} rx={Math.max(0, (radius ?? 4) - strokeWidth / 2)} fill="var(--class-band)" />}
        {type && box && !info?.icon && (
          <svg className="class-icon" x={9} y={Math.min(box.head, node.height) / 2 - 7.5} width={15} height={15} viewBox="0 0 24 24" overflow="visible">
            <path d={CLASS_ICONS[type]} fill="none" stroke={hue ? 'var(--class-hue)' : (look.color ?? stroke)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {/* An icon (D2's `icon`): the whole picture of an Icon, else a small one in the top-left corner. */}
        {shape === 'icon' ? (
          isImagePath(info?.icon) ? (
            <ImageGlyph src={data.image} y={2} w={node.width} h={Math.max(10, node.height - under - 24)} color={stroke} />
          ) : (
            <IconGlyph name={info?.icon ?? ''} x={(node.width - Math.min(56, node.height - under - 22)) / 2} y={2} size={Math.min(56, node.height - under - 22)} color={String(style.stroke ?? 'var(--ink)')} />
          )
        ) : isImagePath(info?.icon) ? (
          <ImageGlyph src={data.image} x={6} y={6} w={18} h={18} color={stroke} />
        ) : (
          info?.icon && <IconGlyph name={info.icon} x={6} y={6} size={18} color={stroke} />
        )}
      </svg>
      {box && (
        <ClassRows
          box={box}
          table={isTable(shape)}
          nodeId={node.id}
          look={look}
          edit={canEdit ? editing?.editRows : undefined}
          request={canEdit && editing?.addRow?.node === node.id ? editing.addRow : undefined}
        />
      )}
      {box && <div className="class-far" style={{ ...look, fontSize: farSize(node.label, node.width, node.height) }}>{node.label}</div>}
      <div className={`node-text ${node.role === 'block' ? 'block-text' : ''}${underPorts(node) ? ' under-ports' : ''}${box ? ' class-head' : ''}`} style={box ? { height: box.head, bottom: 'auto' } : textStyle} hidden={silent}>
        {box?.stereotype && <div className="class-stereo">«{box.stereotype}»</div>}
        {editing?.renaming === node.id ? <RenameBox initial={node.label} typed={editing.renameText} onDone={(v) => editing.rename(node.id, v)} /> : <div className="node-label" style={box?.stereotype === 'abstract' ? { fontStyle: 'italic', ...look } : look}>{node.label}</div>}
        {sub && <div className="node-sub" style={smallLook(style, 11)}>{sub}</div>}
      </div>
      {interactive && node.role === 'block' && node.drillable && collapse}
      {expand}
      {interactive && node.role === 'block' && node.drillable && (
        <div className="block-actions">
          <button className="icon-btn" title="Open (double-click)" onClick={(e) => (e.stopPropagation(), actions?.open(node.id))}>
            <OpenIcon />
          </button>
        </div>
      )}
      <Ports node={node} flows={data.flows} />
    </div>
  );
}

/**
 * A class box's field and method rows, left-aligned under its name (ADR-0026).
 * While editing: double-click a row to change it; Enter saves it and opens the
 * next one (StarUML's Quick Edit, Visual Paradigm), an empty row is removed,
 * Alt+Up/Down moves it, Escape cancels. New rows: `ClassBar`.
 */
function ClassRows({ box, table, nodeId, look, edit, request }: {
  box: NonNullable<ElementInfo['classBox']>;
  /** A table of an entity diagram: its rows have key marks, and no visibility. */
  table: boolean;
  nodeId: string;
  /** How the class's text looks: the rows take its font and colour. Italic and underline stay the name's, as on a row they mean abstract and static. */
  look: React.CSSProperties;
  edit?: ((nodeId: string, part: 'fields' | 'methods', rows: string[]) => void) | undefined;
  /** A new row asked for from outside (the buttons under the class, the menu, Ctrl+Enter). */
  request?: { part: 'fields' | 'methods'; seq: number } | undefined;
}) {
  // The row being edited: an existing one, or a new one at `index` (`fresh`).
  const [at, setAt] = useState<{ part: 'fields' | 'methods'; index: number; fresh: boolean }>();
  useEffect(() => {
    if (request) setAt({ part: request.part, index: box[request.part].length, fresh: true });
    // Only a new request opens a row, not a new layout of the box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.seq]);
  const texts = (part: 'fields' | 'methods') => box[part].map((m) => m.text);
  const top = (part: 'fields' | 'methods') => (part === 'fields' ? box.fieldsTop : box.methodsTop);
  const save = (text: string, then: 'next' | 'stop' | 'up' | 'down') => {
    if (!at || !edit) return;
    const rows = texts(at.part);
    const t = text.trim();
    const before = rows.join('\n');
    if (at.fresh) {
      if (t) rows.splice(at.index, 0, t);
    } else if (t) rows[at.index] = t;
    else rows.splice(at.index, 1);
    let index = at.index;
    if ((then === 'up' || then === 'down') && t) {
      const to = then === 'up' ? index - 1 : index + 1;
      if (to >= 0 && to < rows.length) [rows[index], rows[to]] = [rows[to]!, rows[index]!], (index = to);
    }
    if (rows.join('\n') !== before) edit(nodeId, at.part, rows);
    // Enter on a filled row opens the next one; on an empty one it stops.
    setAt(then === 'next' && t ? { part: at.part, index: at.index + 1, fresh: true } : then === 'up' || then === 'down' ? (t ? { part: at.part, index, fresh: false } : undefined) : undefined);
  };
  // A font or a colour that was picked is the whole row's; else the marks and types keep their own.
  const own: React.CSSProperties = { ...(look.color ? { color: 'inherit' } : {}), ...(look.fontFamily ? { fontFamily: 'inherit' } : {}) };
  const rows = (part: 'fields' | 'methods') =>
    box[part].map((m, i) => {
      const shift = at?.part === part && at.fresh && i >= at.index ? box.row : 0;
      if (at && at.part === part && !at.fresh && at.index === i) return <RowBox key={`${part}${i}`} top={top(part) + i * box.row} height={box.row} initial={m.text} onDone={save} />;
      return (
        <div
          key={`${part}${i}`}
          className={`class-row${m.abstract ? ' abstract' : ''}${m.static ? ' static' : ''}${edit ? ' editable nodrag' : ''}`}
          style={{ top: top(part) + i * box.row + shift, height: box.row }}
          title={edit ? `${m.text}: double-click to edit` : m.text}
          onDoubleClick={edit ? (e) => (e.stopPropagation(), setAt({ part, index: i, fresh: false })) : undefined}
        >
          {!table && <span className="class-vis" style={own}>{m.visibility ?? ''}</span>}
          {!!box.keys && (
            <span className="class-keys" style={{ width: box.keys }}>
              {m.keys?.map((k) => <b key={k}>{k}</b>)}
            </span>
          )}
          <span className="class-name">{m.name}</span>
          {m.type && <span className="class-type" style={own}>{m.type}</span>}
        </div>
      );
    });
  return (
    <div className="class-rows" style={{ color: look.color, fontFamily: look.fontFamily, ...(box.row !== 18 ? { fontSize: box.row / 1.5, lineHeight: `${box.row}px` } : {}) }}>
      {rows('fields')}
      {rows('methods')}
      {at?.fresh && <RowBox key={`new-${at.part}-${at.index}`} top={top(at.part) + at.index * box.row} height={box.row} initial="" placeholder={table ? 'name: type FK' : at.part === 'fields' ? '-name: Type' : '+name(): Type'} onDone={save} />}
    </div>
  );
}

/** The input of a row being edited. */
function RowBox({ top, height, initial, placeholder, onDone }: { top: number; height: number; initial: string; placeholder?: string; onDone: (text: string, then: 'next' | 'stop' | 'up' | 'down') => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (then: 'next' | 'stop' | 'up' | 'down', text = ref.current?.value ?? '') => {
    if (done.current) return;
    done.current = true;
    onDone(text, then);
  };
  return (
    <input
      ref={ref}
      className="class-row-input nodrag nopan"
      style={{ top, height, fontSize: height / 1.5 }}
      defaultValue={initial}
      placeholder={placeholder}
      aria-label="Row"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.preventDefault(), finish('next'));
        else if (e.key === 'Escape') (e.preventDefault(), finish('stop', initial));
        else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) (e.preventDefault(), finish(e.key === 'ArrowUp' ? 'up' : 'down'));
      }}
      onBlur={() => finish('stop')}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  );
}

/** In-place label editor: Enter or leaving the box saves, Escape cancels. */
/** Where a quick-add arrow's connection starts: React Flow draws connections from handles inside the node. The arrow itself is in `QuickArrows`. */
function QuickAnchor({ side }: { side: Anchor['side'] }) {
  return <Handle id={quickHandleId(side)} type="source" position={SIDE_POS[side]} className={`abs-quick abs-quick-${side}`} />;
}

/**
 * Quick-add arrows (draw.io's), beside the hovered shape. They are in a layer
 * above everything, so no shape or line covers them, and the shape itself stays
 * where it is in the draw order: hovering never brings it to the front.
 */
function QuickArrows({ editing, chosen, isClass, hasMethods }: { editing: CanvasEditing; /** The one selected shape. */ chosen: string | undefined; isClass: (id: string) => boolean; hasMethods: (id: string) => boolean }) {
  const here = useRef<HTMLSpanElement>(null);
  // The same size on screen at any zoom (draw.io): small enough to miss at low zoom otherwise, and clear of the resize line.
  const { zoom } = useViewport();
  const [id, setId] = useState<string>();
  useEffect(() => {
    const root = here.current?.closest('.react-flow');
    if (!root) return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const leave = () => (clearTimeout(leaving), (leaving = setTimeout(() => setId(undefined), 120)));
    const over = (e: Event) => {
      const at = e.target as Element;
      if (at.closest('.quick-arrows')) return clearTimeout(leaving);
      // On a selected shape's handles the pointer is still at that shape.
      const marked = at.closest<HTMLElement>('.selection-layer, .above-lines')?.dataset.node;
      const node = marked ? root.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(marked)}"]`) : at.closest<HTMLElement>('.react-flow__node');
      if (!node?.querySelector('.abs-quick')) return leave();
      clearTimeout(leaving);
      setId(node.dataset.id);
    };
    root.addEventListener('pointerover', over);
    root.addEventListener('pointerleave', leave);
    return () => (clearTimeout(leaving), root.removeEventListener('pointerover', over), root.removeEventListener('pointerleave', leave));
  }, []);
  const node = useInternalNode<Node<NodeData>>(id ?? '');
  const mark = <span ref={here} hidden />;
  // The class pointed at, else the selected one. Far out, where rows are not shown, only the selected one.
  const adding = editing.requestRow && (id && isClass(id) && (id === chosen || zoom >= FAR) ? id : chosen && isClass(chosen) ? chosen : undefined);
  const bar = adding && (
    <ViewportPortal>
      <ClassBar id={adding} zoom={zoom} methods={hasMethods(adding)} onAdd={(part) => editing.requestRow!(adding, part)} />
    </ViewportPortal>
  );
  if (!id || !node) return <>{mark}{bar}</>;
  const { x, y } = node.internals.positionAbsolute;
  const [w, h] = [node.measured.width ?? 0, node.measured.height ?? 0];
  const { state, solo } = node.data;
  // A selected shape's round handles sit on its sides: the arrows leave them their room.
  const cls = `quick-arrows${state === 'selected' ? ' of-selected' : ''}${solo && cramped(w * zoom, h * zoom) ? ' marks-out' : ''}${adding === id ? ' over-bar' : ''}`;
  /** A press on an arrow is a press on its anchor in the node, where React Flow starts a connection. */
  const press = (side: Anchor['side'], e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    const anchor = here.current?.closest('.react-flow')?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"] .abs-quick-${side}`);
    const n = e.nativeEvent;
    if (n instanceof MouseEvent) anchor?.dispatchEvent(new MouseEvent(n.type, n));
    else anchor?.dispatchEvent(new TouchEvent(n.type, { bubbles: true, cancelable: true, touches: [...n.touches], targetTouches: [...n.targetTouches], changedTouches: [...n.changedTouches] }));
  };
  return (
    <>
    {mark}
    {bar}
    <ViewportPortal>
      <div className={cls} style={{ transform: `translate(${x}px, ${y}px)`, width: w, height: h, '--qz': zoom } as React.CSSProperties}>
        {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
          <div
            key={side}
            className={`quick-arrow quick-${side} nodrag nopan`}
            title="Click: add a connected shape · Drag: connect"
            onMouseDown={(e) => press(side, e)}
            onTouchStart={(e) => press(side, e)}
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              editing.quickMenu({ node: id, side, screen: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), editing.contextMenu({ kind: 'node', id }, { x: e.clientX, y: e.clientY }))}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4 7.5h7V4l6 6-6 6v-3.5H4z" transform={`rotate(${{ right: 0, bottom: 90, left: 180, top: 270 }[side]} 10 10)`} />
            </svg>
          </div>
        ))}
      </div>
    </ViewportPortal>
    </>
  );
}

/**
 * Under a class: adding a row, by name (StarUML's Add Attribute and Add
 * Operation). In the arrows' layer, above every shape, and the same size on
 * screen at any zoom. It counts as a quick arrow for the pointer: going to it
 * does not leave the class.
 */
function ClassBar({ id, zoom, methods, onAdd }: { id: string; zoom: number; /** A table has none. */ methods: boolean; onAdd: (part: 'fields' | 'methods') => void }) {
  const node = useInternalNode<Node<NodeData>>(id);
  if (!node) return null;
  const { x, y } = node.internals.positionAbsolute;
  const [w, h] = [node.measured.width ?? 0, node.measured.height ?? 0];
  const out = node.data.solo && cramped(w * zoom, h * zoom);
  return (
    <div className={`quick-arrows class-bar nodrag nopan${out ? ' marks-out' : ''}`} style={{ transform: `translate(${x}px, ${y + h}px) scale(${1 / zoom})` }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button title="Add a field (Ctrl+Enter)" onClick={(e) => (e.stopPropagation(), onAdd('fields'))}>
        + Field
      </button>
      {methods && (
        <button title="Add a method (Ctrl+Shift+Enter)" onClick={(e) => (e.stopPropagation(), onAdd('methods'))}>
          + Method
        </button>
      )}
    </div>
  );
}

interface OnShape {
  id: string;
  data: NodeData;
  width: number;
  height: number;
}

/**
 * Where a shape's buttons are drawn: over the shape, above the lines. In the
 * shape itself they would be under them, as an open container is, and a line
 * across a button would take its clicks.
 */
function AboveLines({ id, data, width, height, children }: OnShape & { children: React.ReactNode }) {
  const at = useInternalNode(id)?.internals.positionAbsolute;
  if (!at) return null;
  return (
    <ViewportPortal>
      <div className={`above-lines state-${data.state}`} data-node={id} style={{ transform: `translate(${at.x}px, ${at.y}px)`, width, height }}>
        {children}
      </div>
    </ViewportPortal>
  );
}

/** Goes into an open container, after its name: the name's row keeps its place, wherever that ends. */
function OpenLevelButton({ onOpen, ...shape }: OnShape & { onOpen: () => void }) {
  const place = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>();
  // After every drawing: the name, its size or its icon may have changed.
  useLayoutEffect(() => {
    const p = place.current;
    const row = p?.parentElement;
    if (!p || !row) return;
    const next = { left: row.offsetLeft + p.offsetLeft, top: row.offsetTop + p.offsetTop };
    setAt((was) => (was?.left === next.left && was.top === next.top ? was : next));
  });
  return (
    <>
      <span ref={place} className="icon-place" />
      {at && (
        <AboveLines {...shape}>
          <button className="icon-btn nodrag nopan" style={{ position: 'absolute', ...at }} title="Open this level" onClick={(e) => (e.stopPropagation(), onOpen())} onDoubleClick={(e) => e.stopPropagation()}>
            <OpenIcon />
          </button>
        </AboveLines>
      )}
    </>
  );
}

/**
 * Opens a container in place, or closes it (ADR-0032): always there, outside
 * the shape at its top right corner. Zoomed out it shrinks with the diagram, so
 * it stays at its own corner, within the padding of the frame around it.
 */
function FoldButton({ onToggle, ...shape }: OnShape & { onToggle: () => void }) {
  const { zoom } = useViewport();
  const open = shape.data.node.role === 'frame';
  // Too small to hit or to tell whose it is: the right-click menu still has it.
  if (zoom < 0.3) return null;
  const title = open ? 'Collapse' : 'Expand here';
  return (
    <AboveLines {...shape}>
    <button
      className="fold-btn nodrag nopan"
      style={{ '--u': Math.min(1 / zoom, 1) } as React.CSSProperties}
      title={title}
      aria-label={title}
      aria-expanded={open}
      onClick={(e) => (e.stopPropagation(), onToggle())}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {/* Down into it; and back together. */}
        <path d={open ? 'M13.5 2.5 9.5 6.5M9.5 3v3.5H13M2.5 13.5l4-4M6.5 13V9.5H3' : 'M3 4h4.5a3 3 0 0 1 3 3v5.5M7.2 9.4l3.3 3.3 3.3-3.3'} />
      </svg>
    </button>
    </AboveLines>
  );
}

/** Edits a label in place. Started by typing, it holds what was typed, caret at the end; otherwise the label, all selected. */
function RenameBox({ initial, typed, placeholder, onDone }: { initial: string; typed?: string | undefined; placeholder?: string | undefined; onDone: (label: string | undefined) => void }) {
  const done = useRef(false);
  const finish = (v: string | undefined) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  // As high as its text.
  const grow = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  };
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => grow(box.current), []);
  return (
    <textarea
      ref={box}
      rows={1}
      className="rename-box nodrag nopan nowheel"
      defaultValue={typed ?? initial}
      placeholder={placeholder}
      aria-label="Label"
      title="Enter saves, Shift+Enter starts a new line, Escape cancels"
      autoFocus
      onInput={(e) => grow(e.currentTarget)}
      onFocus={(e) => (typed === undefined ? e.currentTarget.select() : e.currentTarget.setSelectionRange(typed.length, typed.length))}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), finish(e.currentTarget.value));
        else if (e.key === 'Escape') finish(undefined);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** Edits the label of a line where it shows: at its label, or the middle of a line without one. */
function LineLabel({ view, editing }: { view: View; editing: CanvasEditing }) {
  const id = editing.labeling!;
  const e = view.edges.find((x) => x.id === id);
  const a = e ? undefined : view.arrows?.find((x) => x.id === id);
  if (!e && !a) return null;
  const pts = e ? e.points : [a!.source, a!.target];
  const mid = middleOf(pts);
  const at = e?.labelBox ? { x: e.labelBox.x + e.labelBox.width / 2, y: e.labelBox.y + e.labelBox.height / 2 } : view.sequence ? { x: mid.x, y: mid.y - 12 } : mid;
  return (
    <ViewportPortal>
      <div className="line-label" style={{ transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`, width: Math.max(140, (e?.labelBox?.width ?? 0) + 30) }}>
        <RenameBox initial={(e ?? a)!.label ?? ''} typed={editing.labelText} placeholder={view.sequence ? 'message' : 'label'} onDone={(v) => editing.setLineLabel?.(id, v?.trim())} />
      </div>
    </ViewportPortal>
  );
}

/** The point halfway along a line. */
function middleOf(pts: { x: number; y: number }[]): { x: number; y: number } {
  let left = pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]!), 0) / 2;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1]!, pts[i]!);
    if (left <= d) return towards(pts[i - 1]!, pts[i]!, left);
    left -= d;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

/** D2's `font` names, as the canvas draws them; any other value is used as a CSS font family. */
const FONT_FAMILIES: Record<string, string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'var(--mono)',
};
function fontFamily(font: unknown): string | undefined {
  return font === undefined ? undefined : (FONT_FAMILIES[String(font)] ?? String(font));
}

/** The text keys of a style (font, size, colour, bold, italic, underline), for a part's or a frame's label. */
let swatch: CanvasRenderingContext2D | null | undefined;
/** Dark or white text, whichever reads on `fill` (any CSS colour); undefined when the colour cannot be read. */
function readableOn(fill: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  swatch ??= document.createElement('canvas').getContext('2d');
  if (!swatch) return undefined;
  swatch.fillStyle = '#000001';
  swatch.fillStyle = fill;
  const c = swatch.fillStyle;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c) ?? /^rgba?\((\d+), (\d+), (\d+)/.exec(c);
  if (!m) return undefined;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((v) => (v.length === 2 && c.startsWith('#') ? parseInt(v, 16) : Number(v)));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 150 ? '#1f1f1f' : '#ffffff';
}

/** `onFill`: the fill the text sits on, so text without its own colour stays readable on it. */
function textLook(style: Record<string, unknown>, onFill?: unknown): React.CSSProperties {
  return {
    color: style['font-color'] ? String(style['font-color']) : onFill ? readableOn(String(onFill)) : undefined,
    fontSize: style['font-size'] ? Number(style['font-size']) : undefined,
    fontFamily: fontFamily(style.font),
    fontWeight: style.bold === false ? 400 : style.bold === true ? 700 : undefined,
    fontStyle: style.italic ? 'italic' : undefined,
    textDecoration: style.underline ? 'underline' : undefined,
  };
}

/** A line's label: in the line's own colour, unless it has one of its own. A lit line's is lit with it. */
export function lineLabelLook(style: Record<string, unknown>, lit = false): React.CSSProperties {
  const { color, ...look } = textLook(style);
  return { ...look, ...(lit ? {} : { color: color ?? (style.stroke !== undefined ? String(style.stroke) : undefined) }) };
}

/** Smaller text under or beside the label: it follows the label's font, size and picked colour. */
function smallLook(style: Record<string, unknown>, size: number): React.CSSProperties {
  return {
    color: style['font-color'] ? String(style['font-color']) : undefined,
    fontSize: style['font-size'] ? (Number(style['font-size']) * size) / 13 : undefined,
    fontFamily: fontFamily(style.font),
  };
}

/** A line's dash pattern; 0 is a solid line, written where it would be dashed otherwise. */
function dashOf(style: Record<string, unknown>): string | undefined {
  const d = style['stroke-dash'];
  return d === undefined || Number(d) === 0 ? undefined : String(d);
}

/**
 * An open container's colours. The ones a container gets by itself are a faint
 * wash, so it matches its collapsed block without shouting; the ones the user
 * picked are drawn as they are.
 */
function frameStyle(style: Record<string, unknown>, auto: boolean): React.CSSProperties {
  const s: Record<string, string | number> = {};
  const tint = style.stroke ?? style.fill;
  if (auto) {
    s['--frame-bg'] = `color-mix(in srgb, ${String(tint)} 5%, transparent)`;
    s['--frame-line'] = `color-mix(in srgb, ${String(tint)} 32%, var(--node-line-soft))`;
    if (style.opacity !== undefined) s.opacity = Number(style.opacity);
    return s as React.CSSProperties;
  }
  if (style.fill) s['--frame-bg'] = String(style.fill);
  else if (tint) s['--frame-bg'] = `light-dark(color-mix(in srgb, ${String(style.fill ?? tint)} 45%, transparent), color-mix(in srgb, ${String(tint)} 9%, transparent))`;
  if (style.stroke) s['--frame-line'] = String(style.stroke);
  if (style.opacity !== undefined) s.opacity = Number(style.opacity);
  return s as React.CSSProperties;
}

/** A block whose name goes below the names of the ports on its top side: when it has some, and the room. */
const underPorts = (n: ViewNode) => n.role === 'block' && n.ports.some((p) => p.side === 'top') && n.height >= (n.ports.some((p) => p.side === 'bottom') ? 86 : 66);

/** The viewer's hint line (`.hint`) with a little room above it. */
const HINT_ROOM = 48;

function Ports({ node, flows, outside = false }: { node: ViewNode; flows?: NodeData['flows']; outside?: boolean }) {
  return (
    <>
      {node.ports.map((p) => {
        const x = p.x - node.x;
        const y = p.y - node.y;
        const side = outside ? flip(p.side) : p.side;
        const flow = flows?.[p.id];
        return (
          <div key={p.id} className="port" style={{ left: x, top: y, width: p.width, height: p.height }} title={flow ? `${p.label} (${flow})` : p.label}>
            <svg viewBox="0 0 10 10" aria-hidden>
              {flow ? <path d="M0.7 0.7H9.3V4.8L5 9.5L0.7 4.8Z" transform={`rotate(${portTurn(p.side, flow)} 5 5)`} /> : <rect x="0.7" y="0.7" width="8.6" height="8.6" rx="1.5" />}
            </svg>
            <span className={`port-label side-${side}`}>{p.label}</span>
          </div>
        );
      })}
    </>
  );
}

function flip(side: string): string {
  return side === 'left' ? 'right' : side === 'right' ? 'left' : side === 'top' ? 'bottom' : 'top';
}

// ---------------------------------------------------------------- edges

/** Reports the zoom, the grid and the pointer. It draws nothing, so following them redraws nothing else. */
function StatusReport({ onStatus, grid, wrap }: { onStatus: (s: Partial<CanvasStatus>) => void; grid: boolean; wrap: React.RefObject<HTMLDivElement | null> }) {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  useEffect(() => onStatus({ zoom }), [zoom, onStatus]);
  useEffect(() => onStatus({ grid: grid ? GRID : undefined }), [grid, onStatus]);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const move = (e: PointerEvent) => onStatus({ at: flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }) });
    const leave = () => onStatus({ at: undefined });
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => (el.removeEventListener('pointermove', move), el.removeEventListener('pointerleave', leave), leave());
  }, [flow, onStatus, wrap]);
  return null;
}

/** Held while clicking, these add a shape to the selection or take it out (Ctrl as in draw.io and Windows; Cmd on a Mac). */
const ADD_KEYS = ['Control', 'Meta', 'Shift'];
const adding = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => e.ctrlKey || e.metaKey || e.shiftKey;

/** The tool strip at the top of the canvas (Altium's Active Bar, Figma): select and hand, the grid, the app's own, Fit. */
function ToolBar({ tool, onTool, grid, onGrid, onFit, extra }: { tool: CanvasTool; onTool: (t: CanvasTool) => void; grid: boolean; onGrid: () => void; onFit: () => void; extra?: React.ReactNode }) {
  const tools: { id: CanvasTool; title: string; icon: React.ReactNode }[] = [
    {
      id: 'select',
      title: 'Select (V): drag over empty space to select several; Ctrl+click or Shift+click adds one',
      icon: <path d="M5 3l14 7.5-6.2 1.6L10 18.5z" />,
    },
    {
      id: 'hand',
      title: 'Hand (H): drag to move the view (or hold Space, or drag with the wheel button)',
      icon: (
        <path d="M8 12V5.5a1.5 1.5 0 013 0V11m0-6.5a1.5 1.5 0 013 0V11m0-5a1.5 1.5 0 013 0v6.5c0 4-2.5 7-6.5 7-2.8 0-4.3-1.5-5.8-4L3.5 13a1.5 1.5 0 012.6-1.5L8 14" />
      ),
    },
  ];
  return (
    <div className="canvas-tools" role="toolbar" aria-label="Canvas tools">
      {tools.map((t) => (
        <button key={t.id} type="button" className={tool === t.id ? 'on' : undefined} aria-pressed={tool === t.id} title={t.title} onClick={() => onTool(t.id)}>
          <svg viewBox="0 0 22 22" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
            {t.icon}
          </svg>
        </button>
      ))}
      <span className="canvas-tools-sep" />
      <button type="button" className={grid ? 'on' : undefined} aria-pressed={grid} title={`Snap to grid (Ctrl+Shift+G): ${grid ? 'on' : 'off'}. Hold Alt while dragging to place freely`} onClick={onGrid}>
        <svg viewBox="0 0 22 22" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M4 8h14M4 14h14M8 4v14M14 4v14" />
        </svg>
      </button>
      {extra && <span className="canvas-tools-sep" />}
      {extra}
      <span className="canvas-tools-sep" />
      <button type="button" title="Fit the diagram in the window (Ctrl+Shift+H)" aria-label="Fit" onClick={onFit}>
        <svg viewBox="0 0 22 22" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 8V4h4M14 4h4v4M18 14v4h-4M8 18H4v-4" />
        </svg>
      </button>
    </div>
  );
}

/** Smart guides while dragging: thin lines in view coordinates, the same width on screen at any zoom. */
function Guides({ guides, gaps }: { guides: Guide[]; gaps: Gap[] }) {
  const { zoom } = useViewport();
  const pad = 12 / zoom;
  const tick = 5 / zoom;
  return (
    <ViewportPortal>
      <svg className="snap-guides" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} strokeWidth={1 / zoom}>
        {guides.map((g, i) => (g.axis === 'x' ? <line key={i} x1={g.at} x2={g.at} y1={g.from - pad} y2={g.to + pad} /> : <line key={i} y1={g.at} y2={g.at} x1={g.from - pad} x2={g.to + pad} />))}
        {/* Spacing hints: each even gap as a measure with end ticks. */}
        {gaps.map((g, i) =>
          g.axis === 'x' ? (
            <path key={`g${i}`} className="snap-gap" d={`M${g.from} ${g.at}H${g.to}M${g.from} ${g.at - tick}v${2 * tick}M${g.to} ${g.at - tick}v${2 * tick}`} />
          ) : (
            <path key={`g${i}`} className="snap-gap" d={`M${g.at} ${g.from}V${g.to}M${g.at - tick} ${g.from}h${2 * tick}M${g.at - tick} ${g.to}h${2 * tick}`} />
          ),
        )}
      </svg>
    </ViewportPortal>
  );
}

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

/**
 * The ends of the selected edge, to drag elsewhere (draw.io). Drawn in the
 * layer above the nodes, so a connection point under an end can't take the
 * press, and at the same size on screen at any zoom.
 */
type StartRewire = (kind: 'edge' | 'arrow', id: string, end: 'source' | 'target', e: React.PointerEvent) => void;

function EdgeEnds({ edge, start, dragging }: { edge: View['edges'][number] | undefined; start: StartRewire; dragging: 'source' | 'target' | undefined }) {
  if (!edge || edge.points.length < 2) return null;
  return (
    <ViewportPortal>
      <EndDots
        ends={{ source: edge.points[0]!, target: edge.points[edge.points.length - 1]! }}
        title="Drag onto a connection point, or a shape's body to float"
        dragging={dragging}
        onStart={(end, e) => start('edge', edge.id, end, e)}
      />
    </ViewportPortal>
  );
}

/**
 * Handles in the middle of the selected edge's segments (draw.io): drag one
 * sideways to slide that segment. The route is drawn as it would be while
 * dragging, and stored on release (ADR-0024). The segment goes in line with the
 * rest of the route when near; otherwise, with the grid on, to a grid line.
 */
function SegmentHandles({ edge, pointer, grid, onPreview, onDone, onLabel }: { onLabel?: ((id: string) => void) | undefined; edge: View['edges'][number] | undefined; pointer: (e: { clientX: number; clientY: number }) => Pt; grid: boolean; onPreview: (id: string, pts: Pt[] | undefined) => void; onDone: (id: string, pts: Pt[]) => void }) {
  const { zoom } = useViewport();
  const [dragging, setDragging] = useState<number>();
  if (!edge || edge.points.length < 2) return null;
  const grab = (k: number, vertical: boolean, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = pointer(e);
    const base = edge.points;
    const at = vertical ? base[k]!.x : base[k]!.y;
    let pts: Pt[] | undefined;
    setDragging(k);
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const p = pointer(m);
      let to = at + (vertical ? p.x - start.x : p.y - start.y);
      // In line with the rest of the route first, then the grid; Alt turns both off, as for shapes.
      if (!m.altKey) to = snapSegment(base, k, to, 6 / zoom) ?? (grid ? Math.round(to / GRID) * GRID : to);
      const by = Math.round(to - at);
      pts = by ? slideSegment(base, k, by) : undefined;
      onPreview(edge.id, pts);
    };
    const up = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      setDragging(undefined);
      if (pts) onDone(edge.id, pts);
      else onPreview(edge.id, undefined);
    };
    // On the window: the handle itself goes away when its segment joins the ones next to it.
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };
  return (
    <ViewportPortal>
      {segmentHandles(edge.points).map((h) => (
        <div
          key={h.k}
          className={`edge-seg nodrag nopan ${h.vertical ? 'vertical' : 'horizontal'}${dragging === h.k ? ' dragging' : ''}`}
          title="Drag to move this part of the line (Reset route in the right-click menu puts it back)"
          style={{ transform: `translate(${h.at.x}px, ${h.at.y}px) scale(${1 / zoom}) translate(-50%, -50%)` }}
          onPointerDown={(e) => grab(h.k, h.vertical, e)}
          onDoubleClick={() => onLabel?.(edge.id)}
        />
      ))}
    </ViewportPortal>
  );
}

/** Two draggable dots at a line's ends, the same size on screen at any zoom. */
function EndDots({ ends, title, dragging, onStart }: { ends: Record<'source' | 'target', { x: number; y: number }>; title: string; dragging: 'source' | 'target' | undefined; onStart: (end: 'source' | 'target', e: React.PointerEvent) => void }) {
  const { zoom } = useViewport();
  return (
    <>
      {(['source', 'target'] as const).map((end) => (
        <div
          key={end}
          className={`edge-end nodrag nopan${dragging === end ? ' dragging' : ''}`}
          title={title}
          style={{ transform: `translate(${ends[end].x}px, ${ends[end].y}px) scale(${1 / zoom}) translate(-50%, -50%)` }}
          onPointerDown={(e) => onStart(end, e)}
        />
      ))}
    </>
  );
}

/**
 * Loose arrows (draw.io's free arrow): drawings kept in the layout, above the
 * shapes. While editing with the select tool, a click selects one; the
 * selected one is moved by its line, and its ends by their dots (onto a
 * shape's connection point or body, or anywhere).
 */
function Arrows({ arrows, editing, rewire, start, pointer }: { arrows: Arrow[]; editing: CanvasEditing | undefined; rewire: Rewire | undefined; start: StartRewire; pointer: (e: { clientX: number; clientY: number }) => { x: number; y: number } }) {
  const [shift, setShift] = useState<{ id: string; dx: number; dy: number }>();
  const grab = (a: Arrow, e: React.PointerEvent) => {
    if (!editing || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    editing.selectEdge(undefined);
    editing.selectArrow(a.id);
    const line = e.currentTarget as SVGLineElement;
    line.setPointerCapture(e.pointerId);
    const from = pointer(e);
    let d = { dx: 0, dy: 0 };
    const move = (m: PointerEvent) => {
      const p = pointer(m);
      d = { dx: Math.round(p.x - from.x), dy: Math.round(p.y - from.y) };
      setShift({ id: a.id, ...d });
    };
    const stop = (commit: boolean) => {
      line.removeEventListener('pointermove', move);
      line.removeEventListener('pointerup', up);
      line.removeEventListener('pointercancel', cancel);
      setShift(undefined);
      if (commit && (d.dx || d.dy)) editing.moveArrow(a.id, d.dx, d.dy);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    line.addEventListener('pointermove', move);
    line.addEventListener('pointerup', up);
    line.addEventListener('pointercancel', cancel);
  };
  const ends = (a: Arrow) => {
    const s = shift?.id === a.id ? shift : undefined;
    const at = (end: 'source' | 'target') =>
      rewire?.edge === a.id && rewire.end === end ? rewire.at : s ? { x: a[end].x + s.dx, y: a[end].y + s.dy } : a[end];
    return { source: at('source'), target: at('target') };
  };
  const selected = arrows.find((a) => a.id === editing?.selectedArrow);
  return (
    <ViewportPortal>
      <svg className={`abs-arrows${editing ? ' editable' : ''}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
        <defs>
          <marker id="abs-arrowhead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
          </marker>
        </defs>
        {arrows.map((a) => {
          const { source: p, target: q } = ends(a);
          const on = a.id === editing?.selectedArrow;
          // Its own look (draw.io's edge style), selected or not: the selection is a line over it.
          const st = a.style ?? {};
          const line = {
            ...(st.stroke !== undefined ? { stroke: String(st.stroke) } : {}),
            ...(st['stroke-width'] !== undefined ? { strokeWidth: Number(st['stroke-width']) } : {}),
            ...(st['stroke-dash'] !== undefined && Number(st['stroke-dash']) > 0 ? { strokeDasharray: `${Number(st['stroke-dash'])} ${Number(st['stroke-dash'])}` } : {}),
            ...(st.opacity !== undefined ? { opacity: Number(st.opacity) } : {}),
          };
          const heads = looseHeads(a.direction ?? 'forward', a.relation);
          const headOf = (h: string) => `url(#abs-${h === 'arrow' ? 'arrowhead' : `head-${h}`})`;
          const { color, ...words } = lineLabelLook(st);
          return (
            <g key={a.id} className={`abs-arrow${on ? ' selected' : ''}`} data-arrow={a.id}>
              <line className="arrow-line" x1={p.x} y1={p.y} x2={q.x} y2={q.y} style={line} {...(heads.target !== 'none' ? { markerEnd: headOf(heads.target) } : {})} {...(heads.source !== 'none' ? { markerStart: headOf(heads.source) } : {})} />
              {on && <SelectedLine path={`M${p.x},${p.y} L${q.x},${q.y}`} />}
              {a.label && editing?.labeling !== a.id && (
                <text className="arrow-label" style={{ ...words, ...(color ? { fill: color } : {}) }} x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 6} textAnchor="middle">
                  {a.label.split('\n').map((l, i, all) => (
                    <tspan key={i} x={(p.x + q.x) / 2} dy={i ? '1.2em' : `${-1.2 * (all.length - 1)}em`}>
                      {l || ' '}
                    </tspan>
                  ))}
                </text>
              )}
              {editing && (
                <line
                  className="arrow-hit nodrag nopan"
                  x1={p.x}
                  y1={p.y}
                  x2={q.x}
                  y2={q.y}
                  onPointerDown={(e) => grab(a, e)}
                  onDoubleClick={() => editing.startLabel?.(a.id)}
                  onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), editing.contextMenu({ kind: 'arrow', id: a.id }, { x: e.clientX, y: e.clientY }))}
                />
              )}
            </g>
          );
        })}
      </svg>
      {selected && editing && (
        // The dragged dot stays where the drag started (hidden, holding the pointer): under the pointer it would hide the drop target.
        <EndDots
          ends={shift?.id === selected.id ? ends(selected) : selected}
          title="Drag onto a shape to attach, or anywhere"
          dragging={rewire?.edge === selected.id ? rewire.end : undefined}
          onStart={(end, e) => start('arrow', selected.id, end, e)}
        />
      )}
    </ViewportPortal>
  );
}

/** The mark of a selected line (draw.io): a thin dashed line over it, the same on screen at any zoom. The line keeps its look. */
function SelectedLine({ path }: { path: string }) {
  const { zoom } = useViewport();
  return <path className="abs-line-selection" d={path} strokeWidth={1 / zoom} strokeDasharray={3 / zoom} />;
}

/** How a line for several connections looks: what they have in common. */
function lineOf(all: ConnectionInfo[], e: { direction: ConnectionInfo['direction'] }): ConnectionInfo {
  const { type: _, fromLabel: __, toLabel: ___, ...first } = all[0]!;
  const style = Object.fromEntries(Object.entries(first.style).filter(([k, v]) => all.every((c) => c.style[k] === v)));
  return { ...first, style, look: { source: e.direction === 'both' ? 'arrow' : 'none', target: e.direction === 'none' ? 'none' : 'arrow', dashed: all.every((c) => c.look.dashed) } };
}

export function AbsEdge({ id, data, markerEnd, markerStart }: EdgeProps<Edge<EdgeData>>) {
  const ctx = useContext(Editing);
  const editing = ctx?.editing;
  if (!data) return null;
  const { points, info, state, label, labelBox } = data;
  const path = roundedPath(points, 7);
  const style = info?.style ?? {};
  const stroke = state === 'lit' ? 'var(--accent)' : String(style.stroke ?? 'var(--edge)');
  const width = Number(style['stroke-width'] ?? 1.4) + (state === 'lit' ? 0.8 : 0);
  const dash = style['stroke-dash'] !== undefined ? dashOf(style) : info?.look.dashed ? '6 4' : undefined;
  const ends = endLabels(points, info?.fromLabel, info?.toLabel);
  const words = lineLabelLook(style, state === 'lit');
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={`abs-edge state-${state}`}
        {...(markerEnd ? { markerEnd } : {})}
        {...(markerStart ? { markerStart } : {})}
        style={{ stroke, strokeWidth: width, strokeDasharray: dash }}
      />
      {state === 'selected' && <SelectedLine path={path} />}
      {ends.length > 0 && (
        <EdgeLabelRenderer>
          {ends.map((l) => (
            <div key={l.end} className={`edge-end-label state-${state}`} style={{ ...words, transform: `translate(-50%, -50%) translate(${l.x}px, ${l.y}px)` }}>
              {l.text}
            </div>
          ))}
        </EdgeLabelRenderer>
      )}
      {label && labelBox && editing?.labeling !== id && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label state-${state}${data.several ? ' several' : ''}`}
            style={{ ...words, ...(data.overLines ? { zIndex: 1000 } : {}), transform: `translate(-50%, -50%) translate(${labelBox.x + labelBox.width / 2}px, ${labelBox.y + labelBox.height / 2}px)` }}
            title={data.several ? data.several : info?.type ? `${label} (${info.type})` : label}
            {...(editing
              ? {
                  onClick: () => (editing.selectArrow(undefined), editing.selectEdge(id)),
                  onDoubleClick: () => editing.startLabel?.(id),
                  onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), e.stopPropagation(), editing.contextMenu({ kind: 'edge', id }, { x: e.clientX, y: e.clientY })),
                }
              : data.several && ctx?.openLine
                ? { onClick: (e: React.MouseEvent) => ctx.openLine!(id, e) }
                : {})}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/**
 * Where the text by each end of a line goes (a multiplicity, ADR-0026): a
 * little way along the line from its end, off to one side, clear of the head.
 */
function endLabels(pts: { x: number; y: number }[], from: string | undefined, to: string | undefined) {
  const out: { end: 'from' | 'to'; text: string; x: number; y: number }[] = [];
  if (pts.length < 2) return out;
  // A straight line with text at both ends: each keeps to its own half.
  const shared = pts.length === 2 && !!from && !!to;
  const place = (end: 'from' | 'to', text: string | undefined, a: { x: number; y: number }, b: { x: number; y: number }) => {
    if (!text) return;
    const d = shared ? dist(a, b) / 2 : dist(a, b) || 1;
    const len = dist(a, b) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // Clear of the head, but before the line's first turn, so the text stays beside it.
    const along = Math.max(10, Math.min(22 + text.length * 2, d - 8));
    // To the right of the line as it leaves the end; on a horizontal line, above it.
    const side = Math.abs(uy) > Math.abs(ux) ? { x: 12, y: 0 } : { x: 0, y: -10 };
    out.push({ end, text, x: a.x + ux * along + side.x, y: a.y + uy * along + side.y });
  };
  place('from', from, pts[0]!, pts[1]!);
  place('to', to, pts[pts.length - 1]!, pts[pts.length - 2]!);
  return out;
}

/** The stretches from `top` to `bottom` that none of the boxes cover: a note over a lifeline is itself under the pointer there. */
export function clearOf(top: number, bottom: number, boxes: { y: number; height: number }[]): [number, number][] {
  const out: [number, number][] = [];
  let y = top;
  for (const b of [...boxes].sort((a, c) => a.y - c.y)) {
    if (b.y > y) out.push([y, Math.min(b.y, bottom)]);
    y = Math.max(y, b.y + b.height);
  }
  if (y < bottom) out.push([y, bottom]);
  return out;
}

/**
 * Drawing a sequence by hand (ADR-0027), as sequencediagram.org does: drag from
 * a lifeline to another to add a message at that height, down the same one for
 * a self-message, or to empty space for a new participant; drag a message up or
 * down to move it in time.
 */
function SequenceTools({ view, tools, pointer, selectEdge, menu, startLabel }: {
  startLabel: CanvasEditing['startLabel'];
  view: View;
  tools: NonNullable<CanvasEditing['sequence']>;
  pointer: (e: { clientX: number; clientY: number }) => { x: number; y: number };
  selectEdge: (id: string | undefined) => void;
  menu: CanvasEditing['contextMenu'];
}) {
  const seq = view.sequence!;
  const lanes = view.nodes.filter((n) => n.lifeline);
  const [drag, setDrag] = useState<{ kind: 'draw'; from: string; x: number; y: number; at: { x: number; y: number } } | { kind: 'move'; id: string; y0: number; y: number }>();
  const slotAt = (y: number) => seq.slots.reduce((b, s) => (Math.abs(s.y - y) < Math.abs(b.y - y) ? s : b), seq.slots[0]!);
  const laneAt = (x: number) => lanes.find((n) => Math.abs(n.x + n.width / 2 - x) < Math.max(24, n.width / 2 - 6));
  const follow = (e: React.PointerEvent, start: NonNullable<typeof drag>) => {
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    let cur = start;
    setDrag(cur);
    const move = (m: PointerEvent) => {
      const p = pointer(m);
      cur = cur.kind === 'draw' ? { ...cur, at: p } : { ...cur, y: p.y };
      setDrag(cur);
    };
    const up = (u: PointerEvent) => {
      el.removeEventListener('pointermove', move as EventListener);
      el.removeEventListener('pointerup', up as EventListener);
      setDrag(undefined);
      const p = pointer(u);
      if (cur.kind === 'move') {
        if (Math.abs(p.y - cur.y0) < 8) return selectEdge(cur.id);
        const s = slotAt(p.y);
        return tools.moveMessage(cur.id, s);
      }
      const slot = slotAt(cur.y);
      const lane = laneAt(p.x);
      if (lane && lane.id === cur.from) {
        if (Math.abs(p.y - cur.y) > 14) tools.addMessage(cur.from, cur.from, slot);
      } else if (lane) tools.addMessage(cur.from, lane.id, slot);
      else if (Math.abs(p.x - cur.x) > 40) tools.addMessage(cur.from, { x: p.x }, slot);
    };
    el.addEventListener('pointermove', move as EventListener);
    el.addEventListener('pointerup', up as EventListener);
  };
  return (
    <ViewportPortal>
      <svg className="seq-tools" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
        {lanes.map((n) => {
          const head = n.lifeline!.head;
          return (
            <g
              key={n.id}
              className="seq-lane nodrag nopan"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                const p = pointer(e);
                follow(e, { kind: 'draw', from: n.id, x: n.x + n.width / 2, y: p.y, at: p });
              }}
            >
              <title>Drag to another lifeline: a message here. Down this one: a self-message. To empty space: a new participant.</title>
              {clearOf(n.y + head, n.y + n.height, view.nodes.filter((o) => !o.lifeline && o.x < n.x + n.width / 2 + 12 && o.x + o.width > n.x + n.width / 2 - 12)).map(([from, to]) => (
                <rect key={from} x={n.x + n.width / 2 - 12} y={from} width={24} height={to - from} />
              ))}
            </g>
          );
        })}
        {view.edges.map((e) => {
          const ys = e.points.map((p) => p.y);
          const xs = e.points.map((p) => p.x);
          const x = Math.min(...xs);
          return (
            <rect
              key={e.id}
              className="seq-msg nodrag nopan"
              x={x}
              y={Math.min(...ys) - 7}
              width={Math.max(...xs) - x}
              height={Math.max(...ys) - Math.min(...ys) + 14}
              onPointerDown={(ev) => {
                if (ev.button !== 0) return;
                ev.stopPropagation();
                const p = pointer(ev);
                follow(ev, { kind: 'move', id: e.id, y0: p.y, y: p.y });
              }}
              onDoubleClick={() => startLabel?.(e.id)}
              onContextMenu={(ev) => (ev.preventDefault(), ev.stopPropagation(), selectEdge(e.id), menu({ kind: 'edge', id: e.id }, { x: ev.clientX, y: ev.clientY }))}
            >
              <title>Drag up or down to move it in time; double-click to write on it; right-click for more</title>
            </rect>
          );
        })}
        {drag?.kind === 'draw' && <line className="seq-preview" x1={drag.x} y1={drag.y} x2={drag.at.x} y2={drag.at.y} />}
        {drag?.kind === 'move' && Math.abs(drag.y - drag.y0) >= 8 && <line className="seq-preview" x1={0} y1={slotAt(drag.y).y} x2={view.width} y2={slotAt(drag.y).y} />}
      </svg>
    </ViewportPortal>
  );
}

/**
 * A sequence's fragments (ADR-0027): a frame with its kind in a tab at the top
 * left, the guard of each part in brackets, parts split by a dashed line.
 */
type Fragment = NonNullable<View['sequence']>['fragments'][number];

type Group = NonNullable<View['sequence']>['groups'][number];

function SequenceFrames({ frames, groups, editing, infoOf, selected, onSelect, onMenu }: { frames: Fragment[]; groups: Group[]; editing: CanvasEditing | undefined; infoOf: (element: string) => ElementInfo | undefined; selected?: string | undefined; onSelect?: ((element: string) => void) | undefined; onMenu?: ((element: string, screen: { x: number; y: number }) => void) | undefined }) {
  const layer = { position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' } as const;
  return (
    <ViewportPortal>
      {/* A frame's fill lies under the messages and lifelines; its lines and words over them. */}
      <svg className="seq-fills" style={layer}>
        {groups.map((g) => (
          <SequenceGroup key={g.element} group={g} info={infoOf(g.element)} selected={g.element === selected} renaming={g.element === editing?.renaming} onSelect={onSelect} onMenu={onMenu} onRename={editing?.startRename} />
        ))}
        {frames.map((f) => (
          <SequenceFill key={f.element} frame={f} info={infoOf(f.element)} />
        ))}
      </svg>
      <svg className="seq-frames" style={layer}>
        {frames.map((f) => (
          <SequenceFrame key={f.element} frame={f} info={infoOf(f.element)} selected={f.element === selected} onSelect={onSelect} onMenu={onMenu} />
        ))}
      </svg>
      {groups
        .filter((g) => editing && g.element === editing.renaming)
        .map((g) => (
          <div key={g.element} className="line-label" style={{ transform: `translate(${g.x + g.width / 2}px, ${g.y + 13}px) translate(-50%, -50%)`, width: Math.max(140, g.width - 16) }}>
            <RenameBox initial={g.label} typed={editing!.renameText} onDone={(v) => editing!.rename(g.element, v)} />
          </div>
        ))}
    </ViewportPortal>
  );
}

/**
 * A group of a sequence (ADR-0027): a box around the columns of participants
 * that belong together, its name on top. It looks like any container, and its
 * name is what a click takes.
 */
export function SequenceGroup({ group: g, info, selected, renaming, onSelect, onMenu, onRename }: { group: Group; info: ElementInfo | undefined; selected?: boolean; renaming?: boolean; onSelect?: ((element: string) => void) | undefined; onMenu?: ((element: string, screen: { x: number; y: number }) => void) | undefined; onRename?: ((element: string) => void) | undefined }) {
  const style = info?.style ?? {};
  const own = frameStyle(style, !!info?.autoColor) as Record<string, string | number>;
  const text = textLook(style, info?.autoColor ? undefined : style.fill);
  const out = GAP + Number(style['stroke-width'] ?? 0) / 2;
  const icon = info?.icon;
  return (
    <g className={style.shadow ? 'shadow' : undefined} opacity={own.opacity}>
      <rect
        x={g.x}
        y={g.y}
        width={g.width}
        height={g.height}
        rx={radiusOf(style) ?? FRAME_RADIUS}
        className="seq-group"
        style={{ fill: String(own['--frame-bg'] ?? 'var(--frame-bg)'), stroke: String(own['--frame-line'] ?? 'var(--frame-line)'), ...(style['stroke-width'] !== undefined ? { strokeWidth: Number(style['stroke-width']) } : {}), ...(dashOf(style) ? { strokeDasharray: dashOf(style) } : {}) }}
      />
      {selected && <rect x={g.x - out} y={g.y - out} width={g.width + 2 * out} height={g.height + 2 * out} className="abs-line-selection" strokeWidth={1.25} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
      {icon && !isImagePath(icon) && <IconGlyph name={icon} x={g.x + 7} y={g.y + 6} size={14} color={String(style.stroke ?? 'var(--ink)')} />}
      {icon && isImagePath(icon) && <ImageGlyph src={imageSrc(undefined, icon)} x={g.x + 7} y={g.y + 6} w={14} h={14} />}
      {!renaming && (
        <text x={g.x + g.width / 2} y={g.y + 17} textAnchor="middle" className="seq-group-name" style={{ ...text, ...(text.color ? { fill: text.color } : {}) }}>
          {g.label.replace(/\n/g, ' ')}
        </text>
      )}
      {onSelect && (
        <rect
          x={g.x}
          y={g.y}
          width={g.width}
          height={24}
          className="seq-group-grip nodrag nopan"
          onClick={(e) => (e.stopPropagation(), onSelect(g.element))}
          onDoubleClick={(e) => (e.stopPropagation(), onRename?.(g.element))}
          onContextMenu={onMenu ? (e) => (e.preventDefault(), e.stopPropagation(), onMenu(g.element, { x: e.clientX, y: e.clientY })) : undefined}
        >
          <title>Click to select this group, double-click to rename it, right-click for more</title>
        </rect>
      )}
    </g>
  );
}

/** What was picked for a frame: the colours a container gets by itself are not drawn on it. */
const pickedStyle = (info: ElementInfo | undefined): Record<string, unknown> => {
  if (!info?.autoColor) return info?.style ?? {};
  const { fill: _, stroke: __, ...rest } = info.style;
  return rest;
};
const radiusOf = (style: Record<string, unknown>) => (style['border-radius'] !== undefined ? Number(style['border-radius']) : undefined);

export function SequenceFill({ frame: f, info }: { frame: Fragment; info: ElementInfo | undefined }) {
  const style = pickedStyle(info);
  if (!style.fill) return null;
  return <rect x={f.x} y={f.y} width={f.width} height={f.height} rx={radiusOf(style)} fill={String(style.fill)} opacity={style.opacity !== undefined ? Number(style.opacity) : undefined} />;
}

export function SequenceFrame({ frame: f, info, selected, onSelect, onMenu }: { frame: Fragment; info: ElementInfo | undefined; selected?: boolean; onSelect?: ((element: string) => void) | undefined; onMenu?: ((element: string, screen: { x: number; y: number }) => void) | undefined }) {
  const style = pickedStyle(info);
  const line: React.CSSProperties = {
    ...(style.stroke ? { stroke: String(style.stroke) } : {}),
    ...(style['stroke-width'] !== undefined ? { strokeWidth: Number(style['stroke-width']) } : {}),
    ...(dashOf(style) ? { strokeDasharray: dashOf(style) } : {}),
  };
  const text = textLook(style, style.fill);
  // SVG text takes `fill` for its colour. On a filled frame the guards' halo, which hides the lines behind them, is the fill's.
  const words: React.CSSProperties = { ...text, ...(text.color ? { fill: text.color } : {}) };
  const halo: React.CSSProperties = style.fill ? { stroke: String(style.fill) } : {};
  const base = f.tab.height / 2 + Number(style['font-size'] ?? 11.5) * 0.36;
  // The tab's corner follows the frame's, when that is rounded.
  const r = Math.min(radiusOf(style) ?? 0, f.tab.height - 1, f.tab.width - 8);
  const icon = info?.icon;
  const pic = icon ? 18 : 0;
  const tabW = f.tab.width + pic;
  // Selected, it keeps its own look under a dashed outline, as every shape does.
  const out = GAP + Number(style['stroke-width'] ?? 0) / 2;
  return (
    <g className={style.shadow ? 'shadow' : undefined} opacity={style.opacity !== undefined ? Number(style.opacity) : undefined}>
      <rect x={f.x} y={f.y} width={f.width} height={f.height} rx={radiusOf(style)} className="seq-frame" style={line} />
      {/* The tab is what a click on a frame takes: it selects the frame; its menu switches it (loop, alt, opt…), copies or deletes it. */}
      <path
        d={`M${f.x},${f.y + f.tab.height} H${f.x + tabW - 7} L${f.x + tabW},${f.y + f.tab.height - 7} V${f.y} H${f.x + r}${r ? ` Q${f.x},${f.y} ${f.x},${f.y + r}` : ''} Z`}
        className="seq-tab"
        style={{ ...line, ...(style.fill ? { fill: String(style.fill) } : {}), ...(onMenu ? { pointerEvents: 'all', cursor: 'pointer' } : {}) }}
        onClick={onSelect ? (e) => (e.stopPropagation(), onSelect(f.element)) : undefined}
        onContextMenu={onMenu ? (e) => (e.preventDefault(), e.stopPropagation(), onMenu(f.element, { x: e.clientX, y: e.clientY })) : undefined}
      >
        {onMenu && <title>Click to select this frame, right-click to change it</title>}
      </path>
      {selected && <rect x={f.x - out} y={f.y - out} width={f.width + 2 * out} height={f.height + 2 * out} className="abs-line-selection" strokeWidth={1.25} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
      {icon && !isImagePath(icon) && <IconGlyph name={icon} x={f.x + 5} y={f.y + f.tab.height / 2 - 7} size={14} color={String(style.stroke ?? 'var(--ink)')} />}
      {icon && isImagePath(icon) && <ImageGlyph src={imageSrc(undefined, icon)} x={f.x + 5} y={f.y + f.tab.height / 2 - 7} w={14} h={14} />}
      <text x={f.x + 7 + pic} y={f.y + base} className="seq-kind" style={words}>
        {f.kind}
      </text>
      {f.parts.map((p, i) => (
        <g key={i}>
          {i > 0 && <line x1={f.x} y1={p.y} x2={f.x + f.width} y2={p.y} className="seq-divider" style={style.stroke ? { stroke: String(style.stroke) } : undefined} />}
          {p.guard && (
            <text x={i === 0 ? f.x + tabW + 8 : f.x + 8} y={i === 0 ? f.y + base : p.y + base} className="seq-guard" style={{ ...words, ...halo }}>
              [{p.guard}]
            </text>
          )}
        </g>
      ))}
    </g>
  );
}

/** The heads a line can have besides the classic closed arrow (ADR-0026). Each takes the line's colour. */
function HeadMarkers() {
  const foot = { fill: 'none', stroke: 'context-stroke', strokeWidth: 1.8 };
  const m = (id: string, body: React.ReactNode, size = 16) => (
    <marker id={`abs-head-${id}`} viewBox="0 0 20 20" refX="19" refY="10" markerWidth={size} markerHeight={size} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
      {body}
    </marker>
  );
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {m('open', <path d="M3,3 L19,10 L3,17" fill="none" stroke="context-stroke" strokeWidth="2" />, 14)}
        {m('triangle', <path d="M2,2 L19,10 L2,18 z" style={{ fill: 'var(--bg)' }} stroke="context-stroke" strokeWidth="1.5" />, 18)}
        {m('diamond', <path d="M1,10 L10,4.5 L19,10 L10,15.5 z" style={{ fill: 'var(--bg)' }} stroke="context-stroke" strokeWidth="1.5" />, 22)}
        {m('filled-diamond', <path d="M1,10 L10,4.5 L19,10 L10,15.5 z" fill="context-stroke" stroke="context-stroke" strokeWidth="1.5" />, 22)}
        {/* Crow's feet (ADR-0044): the toes on the table's edge, the mark of "none" or "one" behind them. */}
        {m('crowfoot', <path d="M4,10 L19,3 M4,10 L19,17 M4,10 H19" {...foot} />)}
        {m('cf-one-required', <path d="M9,4 V16 M14,4 V16" {...foot} />)}
        {m('cf-one', <><circle cx="6" cy="10" r="4" style={{ fill: 'var(--bg)' }} stroke="context-stroke" strokeWidth="1.8" /><path d="M14,4 V16" {...foot} /></>)}
        {m('cf-many', <><circle cx="4.5" cy="10" r="3.5" style={{ fill: 'var(--bg)' }} stroke="context-stroke" strokeWidth="1.8" /><path d="M8,10 L19,3 M8,10 L19,17" {...foot} /></>)}
        {m('cf-many-required', <path d="M6,4 V16 M7,10 L19,3 M7,10 L19,17" {...foot} />)}
      </defs>
    </svg>
  );
}

/** Orthogonal polyline with rounded corners. */
function roundedPath(pts: { x: number; y: number }[], r: number): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0]!.x},${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1]!;
    const c = pts[i]!;
    const n = pts[i + 1]!;
    const r1 = Math.min(r, dist(p, c) / 2, dist(c, n) / 2);
    const a = towards(c, p, r1);
    const b = towards(c, n, r1);
    d += ` L${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d} L${last.x},${last.y}`;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
function towards(from: { x: number; y: number }, to: { x: number; y: number }, len: number) {
  const d = dist(from, to) || 1;
  return { x: from.x + ((to.x - from.x) * len) / d, y: from.y + ((to.y - from.y) * len) / d };
}

// ---------------------------------------------------------------- icons

export function OpenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 2.5H2.5v11h11V10M9 2.5h4.5V7M13.2 2.8 7.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Marks of editing, not of the diagram: left out of a picture of it. */
const NOT_IN_PICTURE = ['react-flow__handle', 'react-flow__resize-control', 'abs-selection', 'abs-line-selection', 'abs-handle', 'abs-point', 'abs-quick', 'quick-arrows', 'edge-end', 'edge-seg', 'icon-btn', 'fold-btn', 'snap-guides', 'snap-gap', 'rewire-line', 'seq-tools', 'seq-preview', 'block-actions'];

/**
 * The whole view as a picture at 100 %, on the sheet's background: an SVG of
 * plain shapes and text (picture.ts), or a PNG (React Flow's "download image").
 */
async function viewImage(wrap: HTMLElement, view: View, format: 'svg' | 'png'): Promise<string | undefined> {
  const viewport = wrap.querySelector<HTMLElement>('.react-flow__viewport');
  if (!viewport || !view.nodes.length) return undefined;
  const pad = 24;
  const b = contentBox(view);
  const width = Math.ceil(b.width + 2 * pad);
  const height = Math.ceil(b.height + 2 * pad);
  const opts = {
    width,
    height,
    // As drawn, not `--bg` as written: that is a light and dark pair.
    backgroundColor: getComputedStyle(wrap.querySelector('.react-flow') ?? wrap).backgroundColor,
    style: { width: `${width}px`, height: `${height}px`, transform: `translate(${pad - b.x}px, ${pad - b.y}px) scale(1)` },
    filter: (el: HTMLElement) => !(el.classList && NOT_IN_PICTURE.some((c) => el.classList.contains(c))),
  };
  // The picture is at 100 %, with everything a class holds.
  const canvas = viewport.closest('.react-flow');
  const far = canvas?.hasAttribute('data-far');
  canvas?.removeAttribute('data-far');
  // The selection is drawn as it is not selected: the picture shows the diagram, not the editing.
  const marked = [...viewport.querySelectorAll<HTMLElement | SVGElement>('.state-selected, .state-focus, .selected')].map((el) => [el, el.getAttribute('class') ?? ''] as const);
  for (const [el, cls] of marked) el.setAttribute('class', cls.replace(/\bstate-(selected|focus)\b/, 'state-normal').replace(/(^|\s)selected(?=\s|$)/, ' '));
  try {
    if (format === 'svg') {
      const svg = await pictureSvg(viewport, { x: b.x - pad, y: b.y - pad, width, height }, opts.backgroundColor, (el) => NOT_IN_PICTURE.some((c) => el.classList.contains(c)));
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }
    return await toPng(viewport, { ...opts, pixelRatio: 2 });
  } finally {
    if (far) canvas?.setAttribute('data-far', '');
    for (const [el, cls] of marked) el.setAttribute('class', cls);
  }
}
