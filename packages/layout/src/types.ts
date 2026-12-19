/** A laid-out view, ready to render. Coordinates are absolute within the view. */
export interface View {
  /** Path of the container this view shows ('' for the diagram's top level). */
  id: string;
  /** File of the diagram the view belongs to. */
  diagram: string;
  title: string;
  width: number;
  height: number;
  /** Parents before children, so renderers can draw frames first. */
  nodes: ViewNode[];
  edges: ViewEdge[];
}

export type NodeRole =
  /** A leaf element. */
  | 'element'
  /** An expanded container: a frame around its children. */
  | 'frame'
  /** A collapsed container or module instance: one block, drill in to see inside. */
  | 'block'
  /** A connection end outside the drilled-in container, shown as a labeled stub. */
  | 'stub';

export interface ViewNode {
  id: string;
  role: NodeRole;
  /** The model element this node shows (absent for stubs). */
  element?: string;
  label: string;
  /** For stubs: where the outside element lives, e.g. "Cloud backend". */
  context?: string;
  /** Id of the frame node this node sits in. */
  parent?: string;
  /** Whether a view exists for this node (it has children). */
  drillable: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  ports: ViewPort[];
}

export interface ViewPort {
  id: string;
  label: string;
  /** Explicit module port, or inferred where a connection crosses a collapsed border. */
  explicit: boolean;
  /** The inner element this inferred port leads to. */
  inner?: string;
  side: 'left' | 'right' | 'top' | 'bottom';
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a connection end is fixed on its node's border (draw.io's fixed
 * connection point): a side, and how far along it (0 = left/top, 1 = right/bottom).
 * Without one, the end floats: the router picks the side.
 */
export interface Anchor {
  side: 'left' | 'right' | 'top' | 'bottom';
  at: number;
}

export interface ViewEdge {
  id: string;
  /** Model connection this edge draws. */
  connection: string;
  source: string;
  sourcePort?: string;
  target: string;
  targetPort?: string;
  direction: 'forward' | 'both' | 'none';
  label?: string;
  points: { x: number; y: number }[];
  /** Fixed attachment points set by a human; kept by reconcile, dropped by Re-layout. */
  sourceAnchor?: Anchor;
  targetAnchor?: Anchor;
  labelBox?: { x: number; y: number; width: number; height: number };
}
