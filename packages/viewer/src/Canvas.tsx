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
  ReactFlowProvider,
  getSmoothStepPath,
  useReactFlow,
  type FinalConnectionState,
  type NodeChangeset,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { dropParent, key, type ConnectionInfo, type ElementInfo, type View, type ViewNode, type ViewerBundle } from './data';
import { labelInsets, ShapeOutline } from './shapes';

interface CanvasActions {
  open(nodeId: string): void;
  peek(nodeId: string): void;
  select(nodeId: string | undefined): void;
  hover(nodeId: string | undefined): void;
}

const Actions = createContext<CanvasActions | null>(null);

/**
 * Editing on the canvas (the editor passes this; the viewer doesn't). Node ids
 * are view node ids; positions are view coordinates.
 */
export interface CanvasEditing {
  /** Nodes were dragged to these top-left corners. `into`: one node was dropped into another container (its element path, or the view's). */
  move(moves: { id: string; x: number; y: number }[], into?: { node: string; parent: string }): void;
  /** A connection was dragged from one node to another. */
  connect(source: string, target: string): void;
  /** A kind was dropped from the library (drag data `application/x-abstractify-kind`). */
  dropKind(kind: string, at: { x: number; y: number }, parent: string): void;
  /** Double-click on empty canvas. */
  paneDoubleClick(at: { x: number; y: number }, parent: string, screen: { x: number; y: number }): void;
  /** Node whose label is being edited in place. */
  renaming?: string | undefined;
  /** The new label, or undefined when editing was cancelled. */
  rename(nodeId: string, label: string | undefined): void;
  startRename(nodeId: string): void;
  selectedEdge?: string | undefined;
  selectEdge(edgeId: string | undefined): void;
  toggleCollapse(nodeId: string): void;
}

export const KIND_MIME = 'application/x-abstractify-kind';

const Editing = createContext<{ editing: CanvasEditing | undefined; dropTarget: string | undefined; viewId: string }>({ editing: undefined, dropTarget: undefined, viewId: '' });

type NodeData = {
  node: ViewNode;
  info?: ElementInfo;
  state: 'normal' | 'dim' | 'lit' | 'focus';
  interactive: boolean;
};
type EdgeData = {
  points: { x: number; y: number }[];
  label?: string;
  labelBox?: { x: number; y: number; width: number; height: number };
  info?: ConnectionInfo;
  state: 'normal' | 'dim' | 'lit' | 'selected';
  /** An end is being dragged: drawn straight until the drop is laid out. */
  moving?: boolean;
};

export interface CanvasProps {
  bundle: ViewerBundle;
  view: View;
  /** Selected node (sticky focus). */
  selected?: string | undefined;
  /** Hovered node (preview focus). */
  hovered?: string | undefined;
  interactive?: boolean;
  actions?: CanvasActions;
  /** Node to center on after the view loads (search result, stub jump). */
  centerOn?: string | undefined;
  editing?: CanvasEditing | undefined;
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

function CanvasInner({ bundle, view, selected, hovered, interactive = true, actions, centerOn, editing }: CanvasProps) {
  const flow = useReactFlow();
  // Embedded in another page, the wheel scrolls that page until the reader
  // clicks into the canvas (as embedded maps do); pinch and Ctrl+wheel still zoom.
  const [wheelZoom, setWheelZoom] = useState(() => window.self === window.top);
  const focus = selected ?? hovered;
  const { lit, litEdges } = useMemo(() => focusSets(view, focus), [view, focus]);

  const byId = useMemo(() => new Map(view.nodes.map((n) => [n.id, n])), [view]);
  const nodes: Node<NodeData>[] = useMemo(
    () =>
      view.nodes.map((n) => {
        const depth = depthOf(view, n);
        // Sub-flows: a node inside a frame is positioned relative to it, so moving a frame moves its contents.
        const parent = n.parent ? byId.get(n.parent) : undefined;
        const state = !focus ? 'normal' : n.id === focus ? 'focus' : lit.has(n.id) ? 'lit' : 'dim';
        const data: NodeData = { node: n, state, interactive };
        const info = n.element ? bundle.elements[key(view.diagram, n.element)] : undefined;
        if (info) data.info = info;
        return {
          id: n.id,
          type: 'abs',
          position: parent ? { x: n.x - parent.x, y: n.y - parent.y } : { x: n.x, y: n.y },
          ...(parent ? { parentId: parent.id } : {}),
          width: n.width,
          height: n.height,
          data,
          zIndex: n.role === 'frame' ? depth : 100,
          draggable: !!editing,
          connectable: !!editing,
          selectable: false,
        };
      }),
    [view, byId, bundle, focus, lit, interactive, editing],
  );

  // Dragging moves the nodes here; the drop is laid out by the editor and comes back as a new view.
  const [live, setLive] = useState(nodes);
  const drag = useRef<{ ids: Set<string>; start: Map<string, { x: number; y: number }> } | undefined>(undefined);
  const [dragged, setDragged] = useState<Set<string>>();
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
        const keep = o.measured && o.width === n.width && o.height === n.height ? { measured: o.measured } : {};
        return d?.ids.has(n.id) ? { ...n, ...keep, position: o.position } : { ...n, ...keep };
      });
    });
  }, [nodes]);
  const subtree = (id: string): string[] => [id, ...view.nodes.filter((n) => n.parent === id).flatMap((n) => subtree(n.id))];
  const absolute = (id: string) => flow.getInternalNode(id)?.internals.positionAbsolute;
  const pointer = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  /** Module instances (and what is inside them) take no new contents. */
  const accepts = (element: string) => {
    const segs = element.split('.');
    for (let i = 1; i <= segs.length; i++) if (bundle.elements[key(view.diagram, segs.slice(0, i).join('.'))]?.instanceOf) return false;
    return true;
  };
  const reparentTarget = (id: string, at: { x: number; y: number }) => {
    const n = byId.get(id);
    if (!n?.element || n.role === 'stub' || n.element === view.id) return undefined;
    const parent = dropParent(view, at, id, accepts);
    const current = n.element.includes('.') ? n.element.slice(0, n.element.lastIndexOf('.')) : '';
    return parent === current ? undefined : parent;
  };
  const clientOf = (e: MouseEvent | TouchEvent) => ('touches' in e ? (e.changedTouches[0] ?? { clientX: 0, clientY: 0 }) : e);

  const edges: Edge<EdgeData>[] = useMemo(
    () =>
      view.edges.map((e) => {
        const info = bundle.connections[key(view.diagram, e.connection)];
        const state = !focus ? 'normal' : litEdges.has(e.id) ? 'lit' : 'dim';
        const color = state === 'lit' ? 'var(--accent)' : String(info?.style?.stroke ?? 'var(--edge)');
        const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 };
        const sel = editing?.selectedEdge === e.id;
        const data: EdgeData = { points: e.points, state: sel ? 'selected' : state };
        if (dragged && (dragged.has(e.source) || dragged.has(e.target))) data.moving = true;
        if (e.label) data.label = e.label;
        if (e.labelBox) data.labelBox = e.labelBox;
        if (info) data.info = info;
        const edge: Edge<EdgeData> = { id: e.id, source: e.source, target: e.target, type: 'abs', data, zIndex: sel ? 60 : 50, selectable: false, focusable: false };
        if (e.direction !== 'none') edge.markerEnd = marker;
        if (e.direction === 'both') edge.markerStart = marker;
        return edge;
      }),
    [view, bundle, focus, litEdges, editing?.selectedEdge, dragged],
  );

  // Fit once the nodes are measured (the parent remounts the canvas per view),
  // and again when the canvas is resized, until the reader pans or zooms.
  const wrap = useRef<HTMLDivElement>(null);
  const userMoved = useRef(false);
  useEffect(() => {
    const fit = (animate: boolean) => {
      const target = centerOn ? view.nodes.find((n) => n.id === centerOn) : undefined;
      if (target && interactive) void flow.fitView({ nodes: [{ id: target.id }], padding: 1.4, maxZoom: 1.1, duration: animate ? 250 : 0 });
      else void flow.fitView({ padding: 0.06, maxZoom: 1.1 });
    };
    const t = setTimeout(() => fit(true), 30);
    const ro = new ResizeObserver(() => !userMoved.current && fit(false));
    if (wrap.current) ro.observe(wrap.current);
    return () => (clearTimeout(t), ro.disconnect());
  }, [view, centerOn, flow, interactive]);

  return (
    <Actions.Provider value={actions ?? null}>
      <Editing.Provider value={useMemo(() => ({ editing, dropTarget, viewId: view.id }), [editing, dropTarget, view.id])}>
      <div
        ref={wrap}
        className={editing ? 'editing' : undefined}
        style={{ width: '100%', height: '100%' }}
        onDoubleClick={(e) => {
          if (!editing || !(e.target as Element).classList.contains('react-flow__pane')) return;
          const at = pointer(e);
          editing.paneDoubleClick(at, dropParent(view, at, undefined, accepts), { x: e.clientX, y: e.clientY });
        }}
        onDragOver={(e) => {
          if (editing && e.dataTransfer.types.includes(KIND_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            const t = dropParent(view, pointer(e), undefined, accepts);
            setDropTarget(t === view.id ? undefined : t);
          }
        }}
        onDragLeave={() => setDropTarget(undefined)}
        onDrop={(e) => {
          const kind = e.dataTransfer.getData(KIND_MIME);
          setDropTarget(undefined);
          if (!editing || !kind) return;
          e.preventDefault();
          const at = pointer(e);
          editing.dropKind(kind, at, dropParent(view, at, undefined, accepts));
        }}
        onPointerDown={() => setWheelZoom(true)}
        onPointerLeave={() => window.self !== window.top && setWheelZoom(false)}
      >
      <ReactFlow
        onMoveStart={(e) => {
          if (e) userMoved.current = true;
        }}
        nodes={live}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={!!editing}
        elevateNodesOnSelect={false}
        nodesConnectable={!!editing}
        connectionMode={ConnectionMode.Loose}
        deleteKeyCode={null}
        onNodesChange={(c: NodeChangeset<Node<NodeData>>) => setLive((ns) => c.applyTo(ns))}
        onNodeDragStart={(_, node, dragging) => {
          const ids = new Set(dragging.flatMap((d) => subtree(d.id)));
          const start = new Map(dragging.map((d) => [d.id, absolute(d.id) ?? { x: 0, y: 0 }]));
          drag.current = { ids, start };
          setDragged(ids);
          actions?.hover(undefined);
          void node;
        }}
        onNodeDrag={(e, node, dragging) => {
          if (dragging.length !== 1) return;
          const t = reparentTarget(node.id, pointer(clientOf(e)));
          setDropTarget(t && t !== view.id ? t : undefined);
        }}
        onNodeDragStop={(e, node, dragging) => {
          const d = drag.current;
          drag.current = undefined;
          setDragged(undefined);
          setDropTarget(undefined);
          if (!d || !editing) return;
          const moves = dragging.flatMap((n) => {
            const p = absolute(n.id);
            const s0 = d.start.get(n.id);
            return p && (!s0 || Math.round(p.x) !== Math.round(s0.x) || Math.round(p.y) !== Math.round(s0.y)) ? [{ id: n.id, x: Math.round(p.x), y: Math.round(p.y) }] : [];
          });
          if (!moves.length) return;
          const parent = dragging.length === 1 ? reparentTarget(node.id, pointer(clientOf(e))) : undefined;
          editing.move(moves, parent !== undefined ? { node: node.id, parent } : undefined);
        }}
        onConnectEnd={(e, state: FinalConnectionState) => {
          if (!editing || !state.fromNode) return;
          let to = state.toNode?.id;
          if (!to) {
            // Dropped on a node's body rather than on its handle.
            const c = clientOf(e);
            // Not a frame's empty inside: releasing there should not connect to the frame.
            const hit = document.elementFromPoint(c.clientX, c.clientY)?.closest('.react-flow__node');
            to = hit && !hit.querySelector(':scope > .role-frame') ? (hit.getAttribute('data-id') ?? undefined) : undefined;
          }
          if (to && to !== state.fromNode.id) editing.connect(state.fromNode.id, to);
        }}
        onEdgeClick={(_, edge) => editing?.selectEdge(edge.id)}
        elementsSelectable={false}
        panOnDrag={interactive}
        zoomOnScroll={interactive && wheelZoom}
        zoomOnPinch={interactive}
        zoomOnDoubleClick={false}
        preventScrolling={interactive && wheelZoom}
        minZoom={0.1}
        maxZoom={3}
        proOptions={{ hideAttribution: true }}
        onPaneClick={() => (actions?.select(undefined), editing?.selectEdge(undefined))}
        onNodeClick={(_, n) => actions?.select(n.id)}
        onNodeDoubleClick={(_, n) => ((n.data as NodeData).node.drillable ? actions?.open(n.id) : (n.data as NodeData).node.role !== 'stub' && editing?.startRename(n.id))}
        onNodeMouseEnter={(_, n) => !drag.current && (n.data as NodeData).node.role !== 'frame' && actions?.hover(n.id)}
        onNodeMouseLeave={() => actions?.hover(undefined)}
      >
        {interactive && <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="var(--grid)" bgColor="var(--bg)" />}
        {interactive && <Controls showInteractive={false} position="bottom-left" />}
      </ReactFlow>
      </div>
      </Editing.Provider>
    </Actions.Provider>
  );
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

function depthOf(view: View, n: ViewNode): number {
  let d = 0;
  const byId = new Map(view.nodes.map((x) => [x.id, x]));
  for (let p = n.parent; p; p = byId.get(p)?.parent) d++;
  return d;
}

// ---------------------------------------------------------------- nodes

function AbsNode({ data }: NodeProps<Node<NodeData>>) {
  const { node, info, state, interactive } = data;
  const actions = useContext(Actions);
  const { editing, dropTarget, viewId } = useContext(Editing);
  const cls = `abs-node role-${node.role} state-${state}${dropTarget === node.id ? ' drop-target' : ''}`;
  const style = info?.style ?? {};
  const handles = (
    <>
      <Handle type="target" position={Position.Left} className="abs-handle" isConnectable={!!editing} />
      <Handle type="source" position={Position.Right} className="abs-handle" isConnectable={!!editing} />
    </>
  );
  const label = (text: string, className: string) =>
    editing?.renaming === node.id ? <RenameBox initial={node.label} onDone={(v) => editing.rename(node.id, v)} /> : <span className={className}>{text}</span>;
  const collapse = editing && node.element && node.element !== viewId && (node.role === 'frame' || node.role === 'block') && (
    <button className="icon-btn" title={node.role === 'frame' ? 'Collapse' : 'Expand here'} onClick={(e) => (e.stopPropagation(), editing.toggleCollapse(node.id))}>
      {node.role === 'frame' ? '▾' : '▸'}
    </button>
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
      <div className={cls} style={frameStyle(style)}>
        {handles}
        <div className="frame-title">
          {collapse}
          {label(node.label, 'frame-label')}
          {kindText(info) && <span className="frame-kind">{kindText(info)}</span>}
          {interactive && node.drillable && (
            <button className="icon-btn" title="Open this level" onClick={(e) => (e.stopPropagation(), actions?.open(node.id))}>
              <OpenIcon />
            </button>
          )}
        </div>
        <Ports node={node} outside />
      </div>
    );
  }

  const shape = node.role === 'block' ? 'rectangle' : (info?.shape ?? 'rectangle');
  const stroke = String(style.stroke ?? 'var(--node-stroke)');
  // Light theme: the given fill. Dark theme: a tint of the (stronger) stroke
  // colour, since pale fills mixed into a dark ground all turn the same grey.
  const tintSource = style.stroke ?? style.fill;
  const fill = style.fill
    ? `light-dark(${String(style.fill)}, color-mix(in srgb, ${String(tintSource)} 30%, var(--node-bg)))`
    : 'var(--node-fill)';
  const strokeWidth = Number(style['stroke-width'] ?? (node.role === 'block' ? 1.6 : 1.3));
  const dash = style['stroke-dash'] !== undefined ? String(style['stroke-dash']) : undefined;
  const radius = style['border-radius'] !== undefined ? Number(style['border-radius']) : undefined;
  const ins = labelInsets(shape);
  const sub = [kindText(info), info?.tech].filter(Boolean).join(' · ');
  const textStyle: React.CSSProperties = {
    paddingTop: ins.top,
    paddingBottom: ins.bottom,
    paddingLeft: ins.side,
    paddingRight: ins.side,
    color: style['font-color'] ? String(style['font-color']) : undefined,
    fontSize: style['font-size'] ? Number(style['font-size']) : undefined,
    fontWeight: style.bold === false ? 400 : undefined,
    fontStyle: style.italic ? 'italic' : undefined,
    textDecoration: style.underline ? 'underline' : undefined,
  };

  return (
    <div className={cls} style={{ opacity: style.opacity !== undefined ? Number(style.opacity) : undefined, ['--tint' as string]: fill }} title={info?.tooltip}>
      {handles}
      <svg className="shape" width={node.width} height={node.height} overflow="visible">
        {/* A collapsed block reads as a stack: there is more inside. */}
        {node.role === 'block' && (
          <g transform="translate(4,4)">
            <ShapeOutline shape="rectangle" w={node.width} h={node.height} fill="var(--tint)" stroke={stroke} strokeWidth={1} dash={dash} radius={radius} />
          </g>
        )}
        <ShapeOutline shape={shape} w={node.width} h={node.height} fill="var(--tint)" stroke={stroke} strokeWidth={strokeWidth} dash={dash} radius={radius} />
      </svg>
      <div className={`node-text ${node.role === 'block' ? 'block-text' : ''}`} style={textStyle}>
        {editing?.renaming === node.id ? <RenameBox initial={node.label} onDone={(v) => editing.rename(node.id, v)} /> : <div className="node-label">{node.label}</div>}
        {sub && <div className="node-sub">{sub}</div>}
      </div>
      {interactive && node.role === 'block' && node.drillable && (
        <div className="block-actions">
          {collapse}
          <button className="icon-btn" title="Peek inside" onClick={(e) => (e.stopPropagation(), actions?.peek(node.id))}>
            <PeekIcon />
          </button>
          <button className="icon-btn" title="Open (double-click)" onClick={(e) => (e.stopPropagation(), actions?.open(node.id))}>
            <OpenIcon />
          </button>
        </div>
      )}
      <Ports node={node} />
    </div>
  );
}

/** In-place label editor: Enter or leaving the box saves, Escape cancels. */
function RenameBox({ initial, onDone }: { initial: string; onDone: (label: string | undefined) => void }) {
  const done = useRef(false);
  const finish = (v: string | undefined) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="rename-box nodrag"
      defaultValue={initial}
      aria-label="Label"
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(e.currentTarget.value);
        else if (e.key === 'Escape') finish(undefined);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** Library kinds and modules carry meaning; core shape names ("Rectangle") are noise. */
function kindText(info: ElementInfo | undefined): string | undefined {
  if (!info) return undefined;
  if (info.instanceOf) return info.kindLabel;
  return info.library ? info.kindLabel : undefined;
}

function frameStyle(style: Record<string, unknown>): React.CSSProperties {
  const s: React.CSSProperties = {};
  // A faint wash of the group's colour, so an open frame matches its collapsed block.
  const tint = style.stroke ?? style.fill;
  if (style.fill || tint) {
    s.background = `light-dark(color-mix(in srgb, ${String(style.fill ?? tint)} 45%, transparent), color-mix(in srgb, ${String(tint)} 9%, transparent))`;
  }
  if (style.stroke) s.borderColor = `color-mix(in srgb, ${String(style.stroke)} 55%, transparent)`;
  if (style['stroke-width']) s.borderWidth = Number(style['stroke-width']);
  if (style['stroke-dash']) s.borderStyle = 'dashed';
  return s;
}

function Ports({ node, outside = false }: { node: ViewNode; outside?: boolean }) {
  return (
    <>
      {node.ports.map((p) => {
        const x = p.x - node.x;
        const y = p.y - node.y;
        const side = outside ? flip(p.side) : p.side;
        return (
          <div key={p.id} className={`port ${p.explicit ? 'explicit' : 'inferred'}`} style={{ left: x, top: y, width: p.width, height: p.height }} title={p.label}>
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

function AbsEdge({ id, data, markerEnd, markerStart, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }: EdgeProps<Edge<EdgeData>>) {
  if (!data) return null;
  const { points, info, state, moving } = data;
  const label = moving ? undefined : data.label;
  const labelBox = data.labelBox;
  const path = moving ? getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 7 })[0] : roundedPath(points, 7);
  const style = info?.style ?? {};
  const stroke = state === 'lit' || state === 'selected' ? 'var(--accent)' : String(style.stroke ?? 'var(--edge)');
  const width = Number(style['stroke-width'] ?? 1.4) + (state === 'lit' ? 0.8 : state === 'selected' ? 1.6 : 0);
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={`abs-edge state-${state}`}
        {...(markerEnd ? { markerEnd } : {})}
        {...(markerStart ? { markerStart } : {})}
        style={{ stroke, strokeWidth: width, strokeDasharray: style['stroke-dash'] !== undefined ? String(style['stroke-dash']) : undefined }}
      />
      {label && labelBox && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label state-${state}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelBox.x + labelBox.width / 2}px, ${labelBox.y + labelBox.height / 2}px)` }}
            title={info?.type ? `${label} (${info.type})` : label}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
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

export function PeekIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="2" fill="currentColor" />
    </svg>
  );
}
