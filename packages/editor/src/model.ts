import { applyEdits, buildProject, type Diagnostic, type EditOp, type EditResult, type Project, type SourceFile } from '@abstractify/core';
import { addArrow, applyIdDeltas, buildBundle, moveArrow, moveNodes, removeArrows, resizeNode, setAnchor, setArrowEnd, upgradeSidecar, type Anchor, type ArrowEnd, type NodeMove, type Sidecar, type View, type ViewerBundle } from '@abstractify/layout';
import type { Change, LayoutFor, Snapshot, WriteResult } from './api';

/** Layout sidecar of a diagram file: `system.abs` → `system.layout.json` (as the CLI names it). */
export const sidecarFile = (file: string) => file.replace(/\.abs$/, '') + '.layout.json';
export const diagramOf = (sidecar: string) => sidecar.replace(/\.layout\.json$/, '.abs');

export interface ModelState {
  project: Project;
  bundle: ViewerBundle;
  /** Problems in the files as they are now (the bundle may be an older, valid state). */
  diagnostics: Diagnostic[];
  /** Files whose syntax is broken: the canvas may show an older state of them, and editing pauses. */
  stale: string[];
  /** Why the project settings could not be read, if they could not. */
  configError?: string;
  /** Last thing that happened, for the status line. */
  status: string;
}

/** A fixed attachment point for an end of a connection (by its model id). */
export interface AnchorSet {
  connection: string;
  end: 'source' | 'target';
  anchor: Anchor | undefined;
}

/**
 * What the user decided on the canvas that only exists once the edit is laid
 * out: where dropped nodes go, and where a drawn connection attaches (ids as
 * they are after the edit).
 */
export interface Placement {
  view: string;
  moves?: NodeMove[];
  anchors?: AnchorSet[];
  /** Loose arrows the edit replaces (one that became a connection). */
  removeArrows?: string[];
}

/** A change to the loose arrows of a view (layout only). */
export type ArrowChange =
  | { op: 'add'; source: ArrowEnd; target: ArrowEnd }
  | { op: 'end'; id: string; end: 'source' | 'target'; to: ArrowEnd }
  | { op: 'move'; id: string; dx: number; dy: number }
  | { op: 'remove'; ids: string[] };

/** Applies a placement to a laid-out sidecar; what is not in the view is skipped. */
function applyPlacement(sc: Sidecar, p: Placement): Sidecar | undefined {
  const v = sc.views[p.view]?.view;
  if (!v) return undefined;
  const ids = new Set(v.nodes.map((n) => n.id));
  const moves = (p.moves ?? []).filter((m) => ids.has(m.id));
  let out = moves.length ? moveNodes(sc, p.view, moves) : sc;
  let changed = moves.length > 0;
  const gone = (p.removeArrows ?? []).filter((id) => v.arrows?.some((a) => a.id === id));
  if (gone.length) {
    out = removeArrows(out, p.view, gone);
    changed = true;
  }
  for (const a of p.anchors ?? []) {
    const e = out.views[p.view]!.view.edges.find((x) => x.connection === a.connection);
    if (!e) continue;
    out = setAnchor(out, p.view, e.id, a.end, a.anchor);
    changed = true;
  }
  return changed ? out : undefined;
}

export interface Io {
  write(file: string, text: string, base: string | null, layoutFor?: LayoutFor): Promise<WriteResult>;
}

/**
 * Layouts worth saving after a rebuild: changed ones, of files that parse. A
 * file with a syntax error is laid out from a partial parse; saving that would
 * drop the views (and pins) of everything the parser missed.
 */
export function sidecarsToSave(saved: Record<string, string | undefined>, laidOut: Record<string, Sidecar>, broken: readonly string[]): [string, Sidecar][] {
  return Object.entries(laidOut).filter(([file, sc]) => !broken.includes(file) && saved[file] !== JSON.stringify(sc));
}

/**
 * The editor's working copy of the project (ADR-0022): file texts and
 * layouts, built and laid out here, saved through `io`. Canvas edits change
 * the text (ADR-0020) and the layout (ADR-0021) together.
 */
export class EditorModel {
  private files: Map<string, string>;
  private versions: Record<string, string>;
  /** Working layouts, per diagram file. */
  private sidecars: Record<string, Sidecar | undefined> = {};
  /** What the server has, per diagram file, as JSON. */
  private saved: Record<string, string | undefined> = {};
  /**
   * Per diagram file: a newer version of its text that the server has and this
   * editor has not heard of yet. No layout is saved for it until then: it would
   * be laid out for the old text.
   */
  private textAhead: Record<string, string | null> = {};
  /**
   * Per diagram file: how many times its layout was replaced by someone else's
   * (another tab, git, a refused save). A layout built before that is not saved:
   * it would put back what they replaced.
   */
  private replaced: Record<string, number> = {};
  /** Files with text changes not yet confirmed by the server. */
  private dirty = new Set<string>();
  /** Per dirty file: the layout matching each text sent or to be sent, to know the confirmed one. */
  private layoutOf = new Map<string, Map<string, Sidecar | undefined>>();
  /** Per dirty file: the layout matching the text the server last confirmed (restored on a conflict). */
  private confirmed = new Map<string, Sidecar | undefined>();
  /** Drops to place once their edit is laid out, whichever rebuild gets there first. */
  private pending: ({ file: string } & Placement)[] = [];
  private queue: Promise<void> = Promise.resolve();
  private gen = 0;
  private last: { project: Project; bundle: ViewerBundle } | undefined;
  private snap!: Snapshot;
  state: ModelState | undefined;

  constructor(
    snap: Snapshot,
    private io: Io,
    private emit: (s: ModelState) => void,
  ) {
    this.files = new Map();
    this.versions = {};
    this.reset(snap);
  }

  /** Takes a fresh snapshot from the server (first load, settings changed, reconnected). */
  reset(snap: Snapshot): void {
    // Edits not yet confirmed stay: their saves are queued or on their way, and
    // will meet any newer text on the server as a conflict.
    const keep = new Map([...this.dirty].map((f) => [f, { text: this.files.get(f), version: this.versions[f], layout: this.sidecars[f] }]));
    this.snap = snap;
    this.files = new Map(snap.project.files.map((f) => [f.file, f.text]));
    this.versions = { ...snap.versions };
    this.sidecars = {};
    this.saved = {};
    for (const f of new Set([...Object.keys(this.replaced), ...Object.keys(snap.sidecars)])) this.replaced[f] = (this.replaced[f] ?? 0) + 1;
    for (const [file, sc] of Object.entries(snap.sidecars)) {
      this.sidecars[file] = upgradeSidecar(sc as Sidecar);
      this.saved[file] = JSON.stringify(sc);
    }
    for (const [file, k] of keep) {
      if (k.text !== undefined) this.files.set(file, k.text);
      if (k.version !== undefined) this.versions[file] = k.version;
      else delete this.versions[file];
      this.sidecars[file] = k.layout;
    }
  }

  text(file: string): string | undefined {
    return this.files.get(file);
  }

  /** Builds and lays out the project, then places what was dropped and saves changed layouts. */
  async rebuild(status: string, place?: { file: string } & Placement): Promise<void> {
    const gen = ++this.gen;
    const from = { ...this.replaced };
    const files: SourceFile[] = [...this.files].map(([file, text]) => ({ file, text }));
    const project = buildProject({ ...this.snap.project, files });
    const broken = [...new Set(project.diagnostics.filter((d) => d.code === 'syntax').map((d) => d.span.file))];
    const configError = this.snap.configError;
    const common = { diagnostics: project.diagnostics, stale: broken, ...(configError ? { configError } : {}) };
    if (broken.length && this.last) {
      // Keep showing the last valid state until the text parses again.
      this.publish({ ...this.last, ...common, status: `${broken.join(', ')} has a syntax error` });
      return;
    }
    if (place) this.pending.push(place);
    let { bundle, sidecars } = await buildBundle(project, this.sidecars);
    if (gen !== this.gen) return; // a newer rebuild started: it places what was dropped
    const places = this.pending;
    let placed = false;
    for (const p of places) {
      const sc = sidecars[p.file];
      const next = sc && applyPlacement(sc, p);
      if (!next) continue;
      sidecars = { ...sidecars, [p.file]: next };
      placed = true;
    }
    if (placed) {
      ({ bundle, sidecars } = await buildBundle(project, sidecars)); // only reuses: nothing to lay out
      if (gen !== this.gen) return;
    }
    this.pending = this.pending.filter((p) => !places.includes(p));
    // While newer text is on its way, the layout stays as the server has it: fitted
    // to the old text here, it would lose what only the new text has.
    const waiting = [...broken, ...Object.keys(this.textAhead)];
    for (const [file, layout] of Object.entries(sidecars)) if (!waiting.includes(file)) this.sidecars[file] = layout;
    for (const [file, layout] of sidecarsToSave(this.saved, sidecars, waiting)) this.saveLayout(file, layout, this.files.get(file), from[file] ?? 0);
    this.last = { project, bundle };
    this.publish({ project, bundle, ...common, status });
  }

  /**
   * Applies canvas edits to one diagram file: the text changes at once (and is
   * saved), the layout follows renamed and moved elements, and `place` puts
   * new or re-parented nodes where they were dropped.
   */
  edit(file: string, ops: EditOp[], opts: { status?: string; place?: (r: Extract<EditResult, { ok: true }>) => Placement | undefined } = {}): EditResult {
    if (this.state?.stale.length) return { ok: false, error: 'Fix the syntax error first: editing is paused while a file does not parse.' };
    const text = this.files.get(file);
    if (text === undefined) return { ok: false, error: `no file ${file}` };
    const files = [...this.files].map(([f, t]) => ({ file: f, text: t }));
    const r = applyEdits({ ...this.snap.project, files }, file, ops);
    if (!r.ok) {
      if (this.state) this.publish({ ...this.state, status: r.error });
      return r;
    }
    if (!r.changed && r.text === text) return r;
    if (!this.dirty.has(file)) {
      this.confirmed.set(file, this.sidecars[file]);
      this.layoutOf.set(file, new Map());
    }
    this.files.set(file, r.text);
    const sc = this.sidecars[file];
    if (sc) this.sidecars[file] = applyIdDeltas(sc, r.idDeltas, r.connectionDeltas);
    this.layoutOf.get(file)!.set(r.text, this.sidecars[file]);
    // Drops still waiting to be placed follow renames and moves.
    const follow = (id: string) => (id in r.idDeltas ? r.idDeltas[id] : id);
    const followConn = (id: string) => (id in r.connectionDeltas ? r.connectionDeltas[id] : id);
    this.pending = this.pending.map((p) =>
      p.file !== file
        ? p
        : {
            ...p,
            view: follow(p.view) ?? p.view,
            moves: (p.moves ?? []).flatMap((m) => (follow(m.id) ? [{ ...m, id: follow(m.id)! }] : [])),
            anchors: (p.anchors ?? []).flatMap((a) => (followConn(a.connection) ? [{ ...a, connection: followConn(a.connection)! }] : [])),
          },
    );
    this.saveText(file);
    const place = opts.place?.(r);
    void this.rebuild(opts.status ?? 'edited', place ? { file, ...place } : undefined);
    return r;
  }

  /** Moves nodes the user dragged (layout only; the text does not change). */
  move(file: string, view: string, moves: NodeMove[]): void {
    const sc = this.sidecars[file];
    // The canvas may still show the view from before an edit: drop moves of nodes it renamed or removed.
    const ids = new Set(sc?.views[view]?.view.nodes.map((n) => n.id) ?? []);
    const known = moves.filter((m) => ids.has(m.id));
    if (!sc || !known.length) return;
    this.sidecars[file] = moveNodes(sc, view, known);
    void this.rebuild('moved');
  }

  /**
   * The view as it would be with these moves, without keeping or saving them:
   * drawn while the nodes are being dragged, so connections and arrows keep
   * their points and follow, routed as they will be on release.
   */
  previewMove(file: string, view: string, moves: NodeMove[]): View | undefined {
    const sc = this.sidecars[file];
    const ids = new Set(sc?.views[view]?.view.nodes.map((n) => n.id) ?? []);
    const known = moves.filter((m) => ids.has(m.id));
    if (!sc || !known.length) return undefined;
    return moveNodes(sc, view, known).views[view]?.view;
  }

  /** Resizes a node to the rectangle the user dragged (layout only). */
  resize(file: string, view: string, id: string, rect: { x: number; y: number; width: number; height: number }): void {
    const sc = this.sidecars[file];
    if (!sc?.views[view]?.view.nodes.some((n) => n.id === id)) return;
    this.sidecars[file] = resizeNode(sc, view, id, rect);
    void this.rebuild('resized');
  }

  /** Fixes an end of an edge to a point on its node's border, or lets it float (layout only). */
  anchor(file: string, view: string, edgeId: string, end: 'source' | 'target', anchor: Anchor | undefined): void {
    const sc = this.sidecars[file];
    if (!sc?.views[view]?.view.edges.some((e) => e.id === edgeId)) return;
    const next = setAnchor(sc, view, edgeId, end, anchor);
    // Refused: a port (or the frame it leaves inwards) decides where this end attaches.
    if (next === sc) return void this.rebuild('this end attaches through its port, not a point');
    this.sidecars[file] = next;
    void this.rebuild(anchor ? 'attached' : 'detached');
  }

  /** Adds, moves or removes loose arrows (layout only). Returns the id of an added arrow. */
  arrows(file: string, view: string, c: ArrowChange): string | undefined {
    const sc = this.sidecars[file];
    const v = sc?.views[view]?.view;
    if (!sc || !v) return undefined;
    if (c.op !== 'add' && !(c.op === 'remove' ? c.ids : [c.id]).some((id) => v.arrows?.some((a) => a.id === id))) return undefined;
    let id: string | undefined;
    if (c.op === 'add') ({ sidecar: this.sidecars[file], id } = addArrow(sc, view, c.source, c.target));
    else if (c.op === 'end') this.sidecars[file] = setArrowEnd(sc, view, c.id, c.end, c.to);
    else if (c.op === 'move') this.sidecars[file] = moveArrow(sc, view, c.id, c.dx, c.dy);
    else this.sidecars[file] = removeArrows(sc, view, c.ids);
    void this.rebuild(c.op === 'add' ? 'added an arrow' : c.op === 'remove' ? 'deleted an arrow' : 'moved an arrow');
    return id;
  }

  /** A change made by someone else: on disk, or in another tab. */
  external(c: Change): void {
    if (c.file.endsWith('.layout.json')) {
      if (c.text === null) return;
      const file = diagramOf(c.file);
      try {
        const parsed = JSON.parse(c.text) as Sidecar;
        this.sidecars[file] = upgradeSidecar(parsed);
        this.saved[file] = JSON.stringify(parsed);
        this.replaced[file] = (this.replaced[file] ?? 0) + 1;
        if (c.version) this.versions[c.file] = c.version;
      } catch {
        return;
      }
      void this.rebuild('layout changed in another tab');
      return;
    }
    // Our own unsaved edit of this file will meet the change as a conflict, and take it then.
    if (this.dirty.has(c.file)) return;
    if (c.text === null) {
      this.files.delete(c.file);
      delete this.versions[c.file];
    } else {
      this.files.set(c.file, c.text);
      if (c.version) this.versions[c.file] = c.version;
    }
    if (this.textAhead[c.file] === (c.version ?? null)) delete this.textAhead[c.file];
    void this.rebuild(c.by ? `${c.file} changed in another tab` : `${c.file} changed on disk`);
  }

  /** Resolves once everything queued is saved (for tests and for leaving the page). */
  flush(): Promise<void> {
    return this.queue;
  }

  private publish(s: ModelState): void {
    this.state = s;
    this.emit(s);
  }

  private enqueue(job: () => Promise<void>): void {
    this.queue = this.queue.then(job).catch((e: unknown) => this.publish({ ...this.state!, status: `could not save: ${e instanceof Error ? e.message : String(e)}` }));
  }

  /** Saves a file's latest text against the version it was edited from. */
  private saveText(file: string): void {
    this.dirty.add(file);
    this.enqueue(async () => {
      if (!this.dirty.has(file)) return; // an earlier queued save already sent the latest text
      const text = this.files.get(file)!;
      const r = await this.io.write(file, text, this.versions[file] ?? null);
      if (r.ok) {
        this.versions[file] = r.version;
        const layouts = this.layoutOf.get(file);
        if (layouts?.has(text)) this.confirmed.set(file, layouts.get(text));
        if (this.files.get(file) === text) this.settle(file);
        return;
      }
      const before = this.confirmed.get(file);
      this.settle(file);
      if ('conflict' in r) {
        // Someone else changed the file since: theirs wins, ours is dropped, and so is
        // what the layout learned from our edits (renamed ids, drops to place).
        this.sidecars[file] = before;
        this.pending = this.pending.filter((p) => p.file !== file);
        if (r.text === null) this.files.delete(file);
        else this.files.set(file, r.text);
        if (r.version) this.versions[file] = r.version;
        else delete this.versions[file];
        await this.rebuild(`${file} was changed elsewhere: your last edit was not saved`);
      } else {
        this.publish({ ...this.state!, status: r.error });
      }
    });
  }

  private settle(file: string): void {
    this.dirty.delete(file);
    this.layoutOf.delete(file);
    this.confirmed.delete(file);
  }

  /**
   * Saves a layout, laid out for `text`, on top of the layout it was made from
   * and for that text as the server has it. If either changed elsewhere (git,
   * an agent, another tab), theirs is kept and this one dropped.
   */
  private saveLayout(file: string, layout: Sidecar, text: string | undefined, from: number): void {
    const json = JSON.stringify(layout);
    const path = sidecarFile(file);
    this.enqueue(async () => {
      if (this.saved[file] === json) return;
      // Laid out for text that has changed since (a newer rebuild saves its own),
      // that isn't saved yet (the rebuild after its save saves the layout), or that the server has replaced.
      if (this.files.get(file) !== text || this.dirty.has(file) || file in this.textAhead) return;
      // Built from a layout someone else has replaced since (the rebuild their layout started saves its own).
      if ((this.replaced[file] ?? 0) !== from) return;
      const r = await this.io.write(path, JSON.stringify(layout, null, 1) + '\n', this.versions[path] ?? null, { file, version: this.versions[file] ?? null });
      if (r.ok) {
        this.saved[file] = json;
        this.versions[path] = r.version;
        return;
      }
      if (!('conflict' in r)) return this.publish({ ...this.state!, status: `could not save the layout of ${file}: ${r.error}` });
      // Changed elsewhere: take their layout.
      this.replaced[file] = (this.replaced[file] ?? 0) + 1;
      if (r.version) this.versions[path] = r.version;
      else delete this.versions[path];
      try {
        const theirs = r.text === null ? undefined : (JSON.parse(r.text) as Sidecar);
        this.sidecars[file] = theirs && upgradeSidecar(theirs);
        this.saved[file] = theirs && JSON.stringify(theirs);
      } catch {
        this.sidecars[file] = undefined; // unreadable: laid out again
        this.saved[file] = undefined;
      }
      // Their text too, when it is newer than ours: it arrives as a change; wait for it.
      if (r.textVersion !== undefined && r.textVersion !== (this.versions[file] ?? null)) this.textAhead[file] = r.textVersion;
      await this.rebuild(`the layout of ${file} was changed elsewhere`);
    });
  }
}
