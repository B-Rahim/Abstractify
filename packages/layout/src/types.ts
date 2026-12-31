/** A laid-out view, ready to render. Coordinates are absolute within the view. */
export interface View {
  /** Path of the container this view shows ('' for the diagram's top level). */
  id: string;
  /** File of the diagram the view belongs to. */
  diagram: string;
  title: string;
  /**
   * Where the view's content starts, when a part was dragged left of or above
   * 0 (draw.io's endless canvas); absent means 0. `width` and `height` run from here.
   */
  x?: number;
  y?: number;
  width: number;
  height: number;
  /** Parents before children, so renderers can draw frames first. */
  nodes: ViewNode[];
  edges: ViewEdge[];
  /** Drawn with one line between two boxes (ADR-0048). Only in what the viewer gets; the sidecar has `lines`. */
  grouped?: true;
  /** Loose arrows drawn on the canvas (layout only, not in the DSL). */
  arrows?: Arrow[];
  /** Draw order, once the user changed it: every node id back to front, a container right before its contents (order.ts). */
  order?: string[];
  /** Set on a sequence's view (ADR-0027): its activation bars and fragment frames. */
  sequence?: SequenceDecor;
}

/** What a sequence view draws besides its participants, messages and notes (ADR-0027). */
export interface SequenceDecor {
  /**
   * The places in time a new or moved message can go, top to bottom: in the
   * body `owner`, before the statement `before` (or at the body's end), at height `y`.
   */
  slots: { y: number; owner: string; before?: string }[];
  activations: { participant: string; x: number; y: number; width: number; height: number }[];
  fragments: {
    /** The fragment's element path. */
    element: string;
    /** `alt`, `loop`... shown in the tab. */
    kind: string;
    x: number;
    y: number;
    width: number;
    height: number;
    tab: { width: number; height: number };
    /** Its parts, top to bottom: the first starts at the top, the others under a dashed line at `y`. */
    parts: { y: number; guard?: string; element?: string }[];
  }[];
  /** Boxes around participants that belong together, outer ones first: a `container` of the sequence. */
  groups: { element: string; label: string; x: number; y: number; width: number; height: number }[];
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
  /** Its shape, when its connection points are not a rectangle's. */
  shape?: string;
  /** A lane of a flowchart: a frame in a row of lanes (ADR-0041). */
  lane?: true;
  /** A sequence's participant (ADR-0027): its shape is the head, `head` high, with a lifeline under it. */
  /** `crosses`: where a message ends it, down from its top; it stops at the last one, unless a later message still reaches it. */
  lifeline?: { head: number; crosses?: number[] };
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
  /** Several connections drawn as this one line (ADR-0048), `connection` first. */
  connections?: string[];
  source: string;
  sourcePort?: string;
  target: string;
  targetPort?: string;
  direction: 'forward' | 'both' | 'none';
  label?: string;
  /** What is drawn, when that is more than the label: a numbered message's `3. sign in` (ADR-0027). */
  text?: string;
  points: { x: number; y: number }[];
  /** Fixed attachment points set by a human; kept by reconcile, dropped by Re-layout. */
  sourceAnchor?: Anchor;
  targetAnchor?: Anchor;
  /**
   * A route shaped by hand: its inner corner points, in view coordinates
   * (ADR-0024). Kept while the ends stay; only the stretch from a moved end to
   * the nearest bend is routed again. Dropped by Reset route and Re-layout.
   */
  bends?: { x: number; y: number }[];
  labelBox?: { x: number; y: number; width: number; height: number };
  /** From a node to itself, on a shape whose outline only meets its box mid-side (loop.ts). */
  round?: boolean;
}

/**
 * An end of a loose arrow: a point in the view, or attached to a node (at a
 * connection point, or floating on its border). An attached end's `x`/`y` is
 * where it is drawn now, kept so it stays there if the node goes away.
 */
export interface ArrowEnd {
  x: number;
  y: number;
  node?: string;
  anchor?: Anchor;
  /** On a module instance: the declared port it is on (instead of an anchor). */
  port?: string;
}

/**
 * A loose arrow (draw.io's free arrow): drawn on the canvas, kept only in the
 * layout sidecar. It is a drawing note, not part of the model: once both ends
 * are attached to parts, the editor makes it a connection in the DSL.
 */
export interface Arrow {
  id: string;
  source: ArrowEnd;
  target: ArrowEnd;
  /** How it looks (draw.io's edge style): kept with the drawing, and carried into the connection it becomes. */
  label?: string;
  /** Arrowheads: at the target (default), at both ends, or none. */
  direction?: 'forward' | 'both' | 'none';
  /** What it will mean once it connects two tables, and so its heads (ADR-0044). */
  relation?: string;
  /** Line style, with the DSL's keys: `stroke`, `stroke-width`, `stroke-dash`, `opacity`. */
  style?: Record<string, string | number | boolean>;
}

/** A change to how a loose arrow looks; `undefined` clears a value. */
export interface ArrowLook {
  label?: string | undefined;
  direction?: 'forward' | 'both' | 'none' | undefined;
  style?: Record<string, string | number | boolean | undefined>;
}

/**
 * What the author changed about a page's presentation (ADR-0053), as step keys
 * (`view|node|edge`). Kept in the layout sidecar: it names what is drawn, and
 * the DSL says nothing about a show.
 */
export interface ShowSetup {
  /** The order chosen, among the steps of one group. A step not listed keeps its automatic place. */
  order?: string[];
  /** Left out of the show, with what is inside them. */
  skip?: string[];
  /** Shown together with the step before them. */
  with?: string[];
}
