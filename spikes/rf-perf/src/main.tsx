// Throwaway prototype (M2 risk 3): is React Flow fast enough for an editor that
// shows deeply nested frames as real sub-flows (parentId), so dragging a frame
// moves its children? Query params pick the graph size and the tricks to test:
//   ?depth=4&branch=4&edges=1&visible=0&memo=1
// Results land on window.__perf; run __perf.pan() / __perf.drag() from the console
// or the buttons.
import {
  Background,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  NodeChangeset,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css'; // eslint-disable-line
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

const q = new URLSearchParams(location.search);
const DEPTH = Number(q.get('depth') ?? 4);
const BRANCH = Number(q.get('branch') ?? 4);
const EDGES = q.get('edges') !== '0';
const VISIBLE_ONLY = q.get('visible') === '1';
const MEMO = q.get('memo') !== '0';
/** Node to drag: a top-level frame by default; `?drag=r.0.0.0.0` drags a leaf. */
const DRAG = q.get('drag') ?? 'r.0';
// For larger graphs, drag the root's first child too; `?drag=r` drags everything.

const LEAF = { w: 120, h: 54 };
const PAD = { top: 40, side: 20, gap: 24 };

type Data = { label: string; frame: boolean };

/** Builds a tree of frames DEPTH levels deep with BRANCH children each, laid out in grids. */
function buildGraph() {
  const nodes: Node<Data>[] = [];
  const edges: Edge[] = [];
  const leaves: string[] = [];
  const build = (id: string, level: number, parent?: string): { w: number; h: number; node: Node<Data> } => {
    const node: Node<Data> = { id, type: 'box', position: { x: 0, y: 0 }, data: { label: id, frame: level < DEPTH } };
    if (parent) node.parentId = parent;
    nodes.push(node);
    if (level === DEPTH) {
      leaves.push(id);
      node.style = { width: LEAF.w, height: LEAF.h };
      return { ...LEAF, node };
    }
    const cols = Math.ceil(Math.sqrt(BRANCH));
    const kids = Array.from({ length: BRANCH }, (_, i) => build(`${id}.${i}`, level + 1, id));
    const colW = Math.max(...kids.map((k) => k.w));
    const rowH = Math.max(...kids.map((k) => k.h));
    kids.forEach((k, i) => {
      k.node.position = { x: PAD.side + (i % cols) * (colW + PAD.gap), y: PAD.top + Math.floor(i / cols) * (rowH + PAD.gap) };
      if (EDGES && i > 0) edges.push({ id: `${id}:${i}`, source: `${id}.${i - 1}`, target: `${id}.${i}` });
    });
    const rows = Math.ceil(BRANCH / cols);
    const w = PAD.side * 2 + cols * colW + (cols - 1) * PAD.gap;
    const h = PAD.top + PAD.side + rows * rowH + (rows - 1) * PAD.gap;
    node.style = { width: w, height: h };
    return { w, h, node };
  };
  build('r', 0);
  // Cross-level edges between distant leaves, like connections that cross frames.
  if (EDGES) for (let i = 0; i + 7 < leaves.length; i += 7) edges.push({ id: `x${i}`, source: leaves[i]!, target: leaves[i + 7]! });
  return { nodes, edges };
}

function Box({ data }: NodeProps<Node<Data>>) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        border: '1px solid #8a8f98',
        borderRadius: 6,
        background: data.frame ? 'rgba(90,110,140,0.06)' : '#fff',
        font: '12px system-ui',
        padding: 6,
      }}
    >
      {data.label}
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </div>
  );
}
const nodeTypes = { box: MEMO ? memo(Box) : Box };

interface Stats {
  frames: number;
  p50: number;
  p95: number;
  max: number;
}

function frameStats(deltas: number[]): Stats {
  const s = [...deltas].sort((a, b) => a - b);
  const at = (p: number) => Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]! * 10) / 10;
  return { frames: s.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

/** Calls step(t) every animation frame for ms, and reports frame-to-frame times. */
function animate(ms: number, step: (t: number) => void): Promise<Stats> {
  return new Promise((done) => {
    const deltas: number[] = [];
    const start = performance.now();
    let last = start;
    const tick = (now: number) => {
      deltas.push(now - last);
      last = now;
      const t = (now - start) / ms;
      if (t >= 1) return done(frameStats(deltas.slice(1)));
      step(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

declare global {
  interface Window {
    __perf: Record<string, unknown>;
  }
}

function Flow() {
  const [graph] = useState(buildGraph);
  const [nodes, setNodes] = useState(graph.nodes);
  const rf = useReactFlow();
  const t0 = useRef(performance.now());
  const onNodesChange = useCallback((c: NodeChangeset<Node<Data>>) => setNodes((ns) => c.applyTo(ns)), []);

  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.__perf.mountMs = Math.round(performance.now() - t0.current);
    }));
    window.__perf = {
      config: { depth: DEPTH, branch: BRANCH, nodes: graph.nodes.length, edges: graph.edges.length, visibleOnly: VISIBLE_ONLY, memo: MEMO },
      /** Pans and zooms around for 2 s. */
      pan: async () => {
        const v = rf.getViewport();
        const r = await animate(2000, (t) => rf.setViewport({ x: v.x - 600 * Math.sin(t * Math.PI), y: v.y, zoom: v.zoom * (1 + 0.3 * Math.sin(t * Math.PI)) }));
        rf.setViewport(v);
        return (window.__perf.pan_result = r);
      },
      /** Drags the first top-level frame for 2 s, the way onNodesChange does during a real drag. */
      drag: async () => {
        const id = DRAG;
        const start = graph.nodes.find((n) => n.id === id)!.position;
        const r = await animate(2000, (t) =>
          onNodesChange(new NodeChangeset([{ type: 'position', id, dragging: true, position: { x: start.x + 300 * Math.sin(t * Math.PI), y: start.y + 80 * Math.sin(t * 2 * Math.PI) } }])),
        );
        onNodesChange(new NodeChangeset([{ type: 'position', id, dragging: false, position: start }]));
        return (window.__perf.drag_result = r);
      },
    };
  }, []);

  return (
    <ReactFlow
      nodes={nodes}
      edges={graph.edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onlyRenderVisibleElements={VISIBLE_ONLY}
      minZoom={0.02}
      fitView
    >
      <Background />
      <div style={{ position: 'absolute', zIndex: 5, top: 8, left: 8, display: 'flex', gap: 6 }}>
        <button onClick={() => (window.__perf.pan as () => void)()}>pan</button>
        <button onClick={() => (window.__perf.drag as () => void)()}>drag</button>
      </div>
    </ReactFlow>
  );
}

createRoot(document.getElementById('root')!).render(
  <ReactFlowProvider>
    <Flow />
  </ReactFlowProvider>,
);
