import { applyEdits, buildProject, copyElements, throughPorts, type Connection, type CopyResult, type Diagnostic, type Diagram, type EditOp, type EditResult, type Endpoint, type Project, type SourceFile, type ThroughPorts } from '@abstractify/core';
import { addArrow, applyIdDeltas, arrangeMoves, type Arrange, buildBundle, followText, mergeLayouts, nothingLost, drawingOf, pasteDrawing, type Drawing, lockEnds, relayoutView, setLines, type Lost, moveArrow, moveNodes, removeArrows, reorderNodes, resizeNode, setAnchor, setBends, type OrderChange, setArrowEnd, setArrowLook, upgradeSidecar, type Anchor, type ArrowEnd, type ArrowLook, type NodeMove, type ShowSetup, type Sidecar, type View, type ViewerBundle } from '@abstractify/layout';
import type { Change, LayoutFor, Snapshot, WriteResult } from './api';
import { mergeTexts } from './merge';
import { pageText } from './page-kinds';

/** Layout sidecar of a diagram file: `system.abs` → `system.layout.json` (as the CLI names it). */
export const sidecarFile = (file: string) => file.replace(/\.abs$/, '') + '.layout.json';
export const diagramOf = (sidecar: string) => sidecar.replace(/\.layout\.json$/, '.abs');

/** Deletes the connections one line stands for (ADR-0048), given in the order of the text. Last first: the others that go the same way (`a->b#2`) get a new number when one before them goes. */
export const deleteConnections = (ids: string[]): EditOp[] => [...ids].reverse().map((id) => ({ op: 'deleteConnection', id }));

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
  /** Whether everything is on disk; `failed` says why not, until a save works. */
  save: { state: 'saved' | 'saving' } | { state: 'failed'; error: string };
  /** What Undo and Redo would take back or do again, if anything. */
  history: { undo?: string; redo?: string };
}

/**
 * One step of the undo history: a diagram file's text and layout as they were
 * before (on the undo stack) or after (on the redo stack) a change. Undo puts
 * them back whole, so comments, ids and pins come back exactly as they were;
 * no edit has to know its own inverse.
 */
interface Step {
  file: string;
  text: string;
  layout: Sidecar | undefined;
  /** The other files the same change touched (a port added to a module elsewhere, ADR-0033). */
  also?: { file: string; text: string; layout: Sidecar | undefined }[];
  /** The other files' layouts: a change to a module also changes them where it is used. */
  around: Map<string, { layout: Sidecar | undefined; replaced: number }>;
  /** Carried over someone else's change: the layout may miss what they added. */
  carried?: boolean;
  /** What the change was, for the status line ("added Cache"). */
  label: string;
  /** Repeated changes of one kind (typing, arrow-key nudges): steps close together merge into one. */
  merge?: 'typing' | 'nudge';
  at: number;
}

type Part = NonNullable<Step['also']>[number];

export interface EditOptions {
  /** What the change was, for the status line and Undo. */
  status?: string;
  place?: (r: Extract<EditResult, { ok: true }>) => Placement | undefined;
  setup?: { file: string; ops: EditOp[] }[];
}

/** Undo steps kept; older ones are forgotten. */
export const HISTORY_LIMIT = 200;
/** Typing in the DSL panel (or nudging with the arrow keys) within this many ms of the last key is one undo step. */
export const TYPING_MERGE_MS = 1000;
/** Typing is built, laid out and saved once the keys have been still this long. */
export const TYPING_IDLE_MS = 300;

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
  /** `from`: its middle this far from the middle of these nodes instead, once its real size is known and its lane has made room. */
  moves?: (NodeMove & { from?: { id: string; dx?: number; dy?: number }[] })[];
  anchors?: AnchorSet[];
  /** Loose arrows the edit replaces (one that became a connection). */
  removeArrows?: string[];
  /** A pasted copy, drawn as it was: `to` gives each copied element's new path (ADR-0051). */
  paste?: { drawing: Drawing; to: Record<string, string>; by?: { dx: number; dy: number } };
}

/** A change to the loose arrows of a view (layout only). */
export type ArrowChange =
  | { op: 'add'; source: ArrowEnd; target: ArrowEnd; relation?: string | undefined }
  | { op: 'end'; id: string; end: 'source' | 'target'; to: ArrowEnd }
  | { op: 'move'; id: string; dx: number; dy: number }
  | { op: 'look'; id: string; look: ArrowLook; label: string }
  | { op: 'remove'; ids: string[] };

/** Applies a placement to a laid-out sidecar; what is not in the view is skipped. */
function applyPlacement(sc: Sidecar, p: Placement): Sidecar | undefined {
  const v = sc.views[p.view]?.view;
  if (!v) return undefined;
  const byId = new Map(v.nodes.map((n) => [n.id, n]));
  const moves = (p.moves ?? []).flatMap(({ from, ...m }) => {
    const n = byId.get(m.id);
    if (!n) return [];
    const to = { ...m };
    for (const f of from ?? []) {
      const o = byId.get(f.id);
      if (o && f.dx !== undefined) to.x = Math.round(o.x + (o.width - n.width) / 2 + f.dx);
      if (o && f.dy !== undefined) to.y = Math.round(o.y + (o.height - n.height) / 2 + f.dy);
    }
    return [to];
  });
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
  /** Deletes a page and its layout (pages bar); `next` takes its place as the main page. */
  remove?(file: string, base: string, next?: string): Promise<WriteResult>;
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
  /**
   * Per diagram file: the version of its text that another editor tab wrote.
   * That tab saves the layout for it (with what was dropped where); this one
   * must not save one first, or the server would keep this tab's layout, laid
   * out afresh, and the other tab's drop would land elsewhere.
   */
  private layoutByOther: Record<string, string> = {};
  /** Files with text changes not yet confirmed by the server. */
  private dirty = new Set<string>();
  /** Per dirty file: the layout matching each text sent or to be sent, to know the confirmed one. */
  private layoutOf = new Map<string, Map<string, Sidecar | undefined>>();
  /** Per dirty file: the layout matching the text the server last confirmed (restored on a conflict). */
  private confirmed = new Map<string, Sidecar | undefined>();
  /** Drops to place once their edit is laid out, whichever rebuild gets there first. */
  private pending: ({ file: string } & Placement)[] = [];
  private queue: Promise<void> = Promise.resolve();
  /** Saves queued or on their way, and builds that may queue more. */
  private busy = 0;
  private built: Promise<unknown> = Promise.resolve();
  /** Files whose last save did not work, and why; they stay to be saved. */
  private failed = new Map<string, string>();
  private gen = 0;
  private last: { project: Project; bundle: ViewerBundle } | undefined;
  private snap!: Snapshot;
  /** Diagram files changed outside the editor since they were last laid out: a page nobody arranged is drawn afresh (ADR-0049). */
  private outside = new Set<string>();
  /** One history for the whole project, canvas and text alike (newest last). */
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  /** Per diagram file: the diagram its working layout was last made for, to follow ids changed in the text. */
  private shown = new Map<string, Diagram>();
  /** Per diagram file: the places of what the text no longer has, until the next canvas edit. */
  private lost = new Map<string, Lost>();
  /** Per diagram file: the text the server last confirmed, while newer text is on its way. */
  private confirmedText = new Map<string, string>();
  /** Files typed into since they were last built and saved. */
  private typed = new Set<string>();
  private typingTimer: ReturnType<typeof setTimeout> | undefined;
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
    // Undo takes back our own changes, not what someone else changed while we were away.
    for (const f of snap.project.files) if (!this.dirty.has(f.file) && this.files.has(f.file) && this.files.get(f.file) !== f.text) this.carryText(f.file, this.files.get(f.file)!, f.text);
    this.lost.clear();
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
    this.changedOutside();
  }

  /** Something changed outside: any file may look different (a module is used on other pages), but not what is being edited here. */
  private changedOutside(): void {
    for (const f of this.files.keys()) if (!this.dirty.has(f)) this.outside.add(f);
  }

  text(file: string): string | undefined {
    return this.files.get(file);
  }

  /** The project's DSL files (diagrams and modules), sorted. */
  fileNames(): string[] {
    return [...this.files.keys()].sort();
  }

  /** Builds and lays out the project, then places what was dropped and saves changed layouts. */
  rebuild(status: string, place?: { file: string } & Placement): Promise<void> {
    this.busy++;
    const p = this.build(status, place).finally(() => this.done());
    this.built = p.catch(() => undefined);
    return p;
  }

  private async build(status: string, place?: { file: string } & Placement): Promise<void> {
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
    this.follow(project);
    if (place?.paste) {
      const { drawing, to, by } = place.paste;
      const d = project.diagrams.find((x) => x.file === place.file);
      const sc = this.sidecars[place.file];
      if (d && sc) this.sidecars[place.file] = pasteDrawing(sc, d, place.view, drawing, to, by);
    }
    const redraw = new Set([...this.outside].filter((f) => !broken.includes(f)));
    let { bundle, sidecars } = await buildBundle(project, this.sidecars, { redraw });
    if (gen !== this.gen) return; // a newer rebuild started: it places what was dropped
    for (const f of redraw) this.outside.delete(f);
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
    for (const [file, layout] of sidecarsToSave(this.saved, sidecars, waiting)) {
      if (this.layoutByOther[file] !== undefined && this.layoutByOther[file] === this.versions[file]) continue;
      this.saveLayout(file, layout, this.files.get(file), from[file] ?? 0);
    }
    this.last = { project, bundle };
    this.publish({ project, bundle, ...common, status });
  }

  // ------------------------------------------------------------ undo history

  /**
   * Takes back the last change, canvas, layout or text, whichever file it was
   * in: the file's text and layout go back to what they were (and are saved).
   * Returns what was undone, or undefined when there is nothing to undo.
   */
  undo(): { file: string; label: string } | undefined {
    return this.travel(this.undoSteps, this.redoSteps, 'undid');
  }

  /** Does again the last change undone. */
  redo(): { file: string; label: string } | undefined {
    return this.travel(this.redoSteps, this.undoSteps, 'redid');
  }

  private travel(from: Step[], to: Step[], verb: string): { file: string; label: string } | undefined {
    this.flushTyping();
    const step = from.pop();
    if (!step) {
      if (this.state) this.publish({ ...this.state, status: verb === 'undid' ? 'nothing to undo' : 'nothing to redo' });
      return undefined;
    }
    const also = step.also ?? [];
    to.push(this.stepOf(step.file, step.label, undefined, also.map((a) => a.file)));
    // What the file uses from the others is there before it, and goes after it.
    const files = verb === 'undid' ? [step, ...also] : [...also, step];
    for (const f of files) {
      const now = this.sidecars[f.file];
      this.putText(f.file, f.text, step.carried && now && f.layout ? mergeLayouts(f.layout, f.layout, now, true) : f.layout);
      this.settled(f.file);
    }
    for (const [file, a] of step.around) {
      if (a.replaced !== (this.replaced[file] ?? 0) || !this.files.has(file)) continue;
      this.sidecars[file] = a.layout;
      this.settled(file);
    }
    // Drops still waiting to be placed belong to the change being taken back or redone.
    this.pending = this.pending.filter((p) => !files.some((f) => f.file === p.file));
    void this.rebuild(`${verb} ${step.label}`);
    return { file: step.file, label: step.label };
  }

  private stepOf(file: string, label: string, merge?: Step['merge'], also: string[] = []): Step {
    const was = (f: string) => ({ file: f, text: this.files.get(f) ?? '', layout: this.sidecars[f] });
    return { ...was(file), ...(also.length ? { also: also.map(was) } : {}), label, ...(merge ? { merge } : {}), around: this.around([file, ...also]), at: Date.now() };
  }

  /** Remembers a file as it is now, before a change: Undo comes back here. A new change clears Redo. */
  private record(file: string, label: string, merge?: Step['merge'], also: string[] = []): void {
    const top = this.undoSteps[this.undoSteps.length - 1];
    const now = Date.now();
    this.redoSteps = [];
    if (merge && top?.merge === merge && top.file === file && now - top.at < TYPING_MERGE_MS) {
      top.at = now; // one step for a run of keys: its start is what Undo comes back to
      return;
    }
    this.undoSteps.push(this.stepOf(file, label, merge, also));
    if (this.undoSteps.length > HISTORY_LIMIT) this.undoSteps.shift();
  }

  private around(but: string[]): Step['around'] {
    return new Map(Object.keys(this.sidecars).filter((f) => !but.includes(f)).map((f) => [f, { layout: this.sidecars[f], replaced: this.replaced[f] ?? 0 }]));
  }

  /** The working layout of `file` is exact: nothing in it has to follow the text. */
  private settled(file: string): void {
    this.shown.delete(file);
    this.lost.delete(file);
  }

  /**
   * Layouts follow ids that changed otherwise than by a canvas edit of the
   * file itself: typed, changed on disk, or in a module it uses.
   */
  private follow(project: Project): void {
    for (const d of project.diagrams) {
      const was = this.shown.get(d.file);
      const sc = this.sidecars[d.file];
      this.shown.set(d.file, d);
      if (!was || !sc || was === d) continue;
      const next = followText(sc, this.lost.get(d.file) ?? nothingLost(), was, d);
      this.sidecars[d.file] = next.sidecar;
      this.lost.set(d.file, next.lost);
    }
  }

  /**
   * Someone else changed this file's text from `was` to `now`: each step is
   * carried over, so undoing it takes back that step and leaves theirs. Where
   * both touch the same lines it can't be; that step and older ones go.
   */
  private carryText(file: string, was: string, now: string): void {
    this.carry(file, (part, last) => {
      const text = mergeTexts(file, last?.was.text ?? was, part.text, last?.now.text ?? now);
      return text === undefined ? undefined : { ...part, text };
    });
  }

  /** The same for its layout. */
  private carryLayout(file: string, was: Sidecar | undefined, now: Sidecar): void {
    this.carry(file, (part, last) => ({ ...part, layout: part.layout && mergeLayouts(last ? last.was.layout : was, part.layout, last?.now.layout ?? now) }));
  }

  private carry(file: string, over: (part: Part, last: { was: Part; now: Part } | undefined) => Part | undefined): void {
    const through = (steps: Step[]): Step[] => {
      const out: Step[] = [];
      let last: { was: Part; now: Part } | undefined;
      // Files whose older steps can't be taken back any more, those a dropped step touched too.
      const ended = new Set<string>();
      for (const s of [...steps].reverse()) {
        const files = [s.file, ...(s.also ?? []).map((a) => a.file)];
        const mine = s.file === file ? s : s.also?.find((a) => a.file === file);
        const dropped = files.some((f) => ended.has(f));
        if (!mine && !dropped) {
          out.push(s);
          continue;
        }
        const next = dropped || !mine ? undefined : over(mine, last);
        if (!next || !mine) {
          files.forEach((f) => ended.add(f));
          continue;
        }
        last = { was: { file, text: mine.text, layout: mine.layout }, now: next };
        const { text, layout } = next;
        out.push({ ...s, ...(s.file === file ? { text, layout } : { also: s.also!.map((a) => (a.file === file ? { file, text, layout } : a)) }), carried: true });
      }
      return out.reverse();
    };
    this.undoSteps = through(this.undoSteps);
    this.redoSteps = through(this.redoSteps);
  }

  /** The file is gone: there is nothing left to take back in it. */
  private forget(file: string): void {
    const other = (s: Step) => s.file !== file && !s.also?.some((a) => a.file === file);
    this.undoSteps = this.undoSteps.filter(other);
    this.redoSteps = this.redoSteps.filter(other);
  }

  /**
   * Sets a file's text and its layout, and queues the text's save. Every change
   * to the text goes through here, so a refused save knows which layout to restore.
   */
  private putText(file: string, text: string, layout: Sidecar | undefined): void {
    if (this.files.get(file) === text) {
      this.sidecars[file] = layout;
      return;
    }
    if (!this.dirty.has(file)) {
      this.confirmedText.set(file, this.files.get(file) ?? '');
      this.confirmed.set(file, this.sidecars[file]);
      this.layoutOf.set(file, new Map());
    }
    this.files.set(file, text);
    this.sidecars[file] = layout;
    this.layoutOf.get(file)!.set(text, layout);
    this.saveText(file);
  }

  /**
   * A layout-only change (move, resize, attachment point, loose arrow): one undo
   * step, then laid out and saved. Every layout edit goes through here, so it
   * can be undone; later ones (draw order, route bends) must too.
   */
  private changeLayout(file: string, label: string, next: Sidecar, merge?: Step['merge']): void {
    if (next === this.sidecars[file]) return;
    this.record(file, label, merge);
    this.sidecars[file] = next;
    void this.rebuild(label);
  }

  // ------------------------------------------------------------ the DSL panel

  /**
   * Text typed in the DSL panel. It is the file's text at once, so a canvas
   * edit made meanwhile starts from it; it is built, laid out and saved when
   * the keys are still. A run of typing is one undo step.
   */
  type(file: string, text: string): void {
    if (!this.files.has(file) || this.files.get(file) === text) return;
    this.record(file, `typing in ${file}`, 'typing');
    // Saved with the build below, not on every key.
    if (!this.dirty.has(file)) {
      this.confirmedText.set(file, this.files.get(file) ?? '');
      this.confirmed.set(file, this.sidecars[file]);
      this.layoutOf.set(file, new Map());
    }
    this.files.set(file, text);
    this.layoutOf.get(file)!.set(text, this.sidecars[file]);
    this.dirty.add(file);
    this.typed.add(file);
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.flushTyping(), TYPING_IDLE_MS);
  }

  /** Builds and saves what was typed, now. */
  flushTyping(): void {
    if (!this.typed.size) return;
    clearTimeout(this.typingTimer);
    this.typingTimer = undefined;
    const files = [...this.typed];
    this.typed.clear();
    for (const f of files) this.saveText(f);
    void this.rebuild('edited the text');
  }

  /**
   * Applies canvas edits to one diagram file: the text changes at once (and is
   * saved), the layout follows renamed and moved elements, and `place` puts
   * new or re-parented nodes where they were dropped. `setup` holds edits it
   * needs first, possibly in other files: all or nothing, and one undo step.
   */
  edit(file: string, ops: EditOp[], opts: EditOptions = {}): EditResult {
    this.flushTyping(); // the panel's last keys decide whether the text parses
    if (this.state?.stale.length) return { ok: false, error: 'Fix the syntax error first: editing is paused while a file does not parse.' };
    const text = this.files.get(file);
    if (text === undefined) return { ok: false, error: `no file ${file}` };
    const files = new Map(this.files);
    const layouts = new Map<string, Sidecar | undefined>();
    const apply = (f: string, o: EditOp[]): EditResult => {
      const done = applyEdits({ ...this.snap.project, files: [...files].map(([name, t]) => ({ file: name, text: t })) }, f, o);
      if (done.ok) {
        const sc = layouts.has(f) ? layouts.get(f) : this.sidecars[f];
        files.set(f, done.text);
        layouts.set(f, sc && applyIdDeltas(sc, done.idDeltas, done.connectionDeltas));
      } else if (this.state) this.publish({ ...this.state, status: done.error });
      return done;
    };
    for (const s of opts.setup ?? []) {
      const done = apply(s.file, s.ops);
      if (!done.ok) return done;
    }
    const r = apply(file, ops);
    if (!r.ok) return r;
    if (!r.changed && files.get(file) === text && layouts.size === 1) return r;
    // The others first: this file may use what they gained.
    const others = [...layouts.keys()].filter((f) => f !== file);
    this.record(file, opts.status ?? 'an edit', undefined, others);
    for (const f of [...others, file]) {
      this.putText(f, files.get(f)!, layouts.get(f));
      this.lost.delete(f);
    }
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
    const place = opts.place?.(r);
    void this.rebuild(opts.status ?? 'edited', place ? { file, ...place } : undefined);
    return r;
  }

  /** How a line between two parts is written when one is inside a module: through its ports (nothing changes). */
  throughPorts(file: string, from: Endpoint, to: Endpoint, direction?: Connection['direction'], picked?: { from?: string; to?: string }): ThroughPorts {
    this.flushTyping();
    return throughPorts({ ...this.snap.project, files: [...this.files].map(([f, t]) => ({ file: f, text: t })) }, file, from, to, direction, picked);
  }

  /** The elements at `paths` of `file` as DSL text, for a later `paste` edit (nothing changes). */
  copy(file: string, paths: string[]): CopyResult {
    this.flushTyping();
    const files = [...this.files].map(([f, t]) => ({ file: f, text: t }));
    const r = copyElements({ ...this.snap.project, files }, file, paths);
    if (this.state) this.publish({ ...this.state, status: r.ok ? `copied ${plural(Object.keys(r.roots).length, 'element')}` : r.error });
    return r;
  }

  /** How the elements at `paths` are drawn in `view`, for a later paste (ADR-0051). */
  drawing(file: string, view: string, paths: string[]): Drawing | undefined {
    const d = this.last?.project.diagrams.find((x) => x.file === file);
    const sc = this.sidecars[file];
    return d && sc && drawingOf(sc, d, view, paths);
  }

  /** Moves nodes the user dragged (layout only; the text does not change). */
  move(file: string, view: string, moves: NodeMove[]): void {
    const sc = this.sidecars[file];
    // The canvas may still show the view from before an edit: drop moves of nodes it renamed or removed.
    const ids = new Set(sc?.views[view]?.view.nodes.map((n) => n.id) ?? []);
    const known = moves.filter((m) => ids.has(m.id));
    if (!sc || !known.length) return;
    this.changeLayout(file, known.length > 1 ? `moved ${known.length} elements` : 'moved an element', moveNodes(sc, view, known));
  }

  /**
   * The view as it would be with these moves, without keeping or saving them:
   * drawn while the nodes are being dragged, so connections and arrows keep
   * their points and follow. Frames and lanes make room on release, not while dragging.
   */
  previewMove(file: string, view: string, moves: NodeMove[]): View | undefined {
    const sc = this.sidecars[file];
    const ids = new Set(sc?.views[view]?.view.nodes.map((n) => n.id) ?? []);
    const known = moves.filter((m) => ids.has(m.id));
    if (!sc || !known.length) return undefined;
    return moveNodes(sc, view, known, true).views[view]?.view;
  }

  /** Resizes a node to the rectangle the user dragged (layout only). */
  resize(file: string, view: string, id: string, rect: { x: number; y: number; width: number; height: number }): void {
    const sc = this.sidecars[file];
    if (!sc?.views[view]?.view.nodes.some((n) => n.id === id)) return;
    this.changeLayout(file, 'resized an element', resizeNode(sc, view, id, rect));
  }

  /** Shapes an edge's route by hand (`points`: the whole route as drawn), or lets the router draw it again (`undefined`). Layout only. */
  bend(file: string, view: string, edgeId: string, points: { x: number; y: number }[] | undefined): void {
    const sc = this.sidecars[file];
    if (!sc?.views[view]?.view.edges.some((e) => e.id === edgeId)) return;
    const next = setBends(sc, view, edgeId, points);
    if (next === sc) return;
    this.changeLayout(file, points ? 'reshaped a connection' : 'reset a route', next);
  }

  /** Fixes an end of an edge to a point on its node's border, or lets it float (layout only). */
  anchor(file: string, view: string, edgeId: string, end: 'source' | 'target', anchor: Anchor | undefined): void {
    const sc = this.sidecars[file];
    if (!sc?.views[view]?.view.edges.some((e) => e.id === edgeId)) return;
    const next = setAnchor(sc, view, edgeId, end, anchor);
    // Refused: a port (or the frame it leaves inwards) decides where this end attaches.
    if (next === sc) return void this.rebuild('this end attaches through its port, not a point');
    this.changeLayout(file, anchor ? 'attached a connection end' : 'let a connection end float', next);
  }

  /** Locks a connection's ends where they are, or frees them to pick their sides again (layout only). */
  lockEnds(file: string, view: string, edgeId: string, locked: boolean): void {
    const sc = this.sidecars[file];
    if (!sc?.views[view]?.view.edges.some((e) => e.id === edgeId)) return;
    const next = lockEnds(sc, view, edgeId, locked);
    // Refused: ports decide where both ends attach.
    if (next === sc) return void this.rebuild('these ends attach through ports, not points');
    this.changeLayout(file, locked ? 'locked the ends of a connection' : 'freed the ends of a connection', next);
  }

  /**
   * Moves nodes by a few pixels (arrow keys), from where they are in the layout
   * now, so quick repeats add up. A run of nudges is one undo step.
   */
  nudge(file: string, view: string, ids: string[], dx: number, dy: number): void {
    const sc = this.sidecars[file];
    const nodes = new Map(sc?.views[view]?.view.nodes.map((n) => [n.id, n]) ?? []);
    const inside = (id: string): boolean => {
      for (let p = nodes.get(id)?.parent; p; p = nodes.get(p)?.parent) if (ids.includes(p)) return true;
      return false;
    };
    // A part inside a nudged container goes with it.
    const moves = ids.flatMap((id) => {
      const n = nodes.get(id);
      return n && !inside(id) ? [{ id, x: n.x + dx, y: n.y + dy }] : [];
    });
    if (!sc || !moves.length) return;
    this.changeLayout(file, moves.length > 1 ? `nudged ${moves.length} elements` : 'nudged an element', moveNodes(sc, view, moves), 'nudge');
  }

  /** Align, distribute or Tidy up the selected nodes (layout only): one undo step. */
  arrange(file: string, view: string, ids: string[], how: Arrange): void {
    const sc = this.sidecars[file];
    const nodes = sc?.views[view]?.view.nodes;
    if (!sc || !nodes) return;
    const moves = arrangeMoves(nodes, ids, how, sc.views[view]!.view.edges);
    if (!moves.length) return;
    const label = { left: 'aligned left', center: 'aligned centres', right: 'aligned right', top: 'aligned tops', middle: 'aligned middles', bottom: 'aligned bottoms', 'distribute-h': 'distributed horizontally', 'distribute-v': 'distributed vertically', tidy: 'tidied up' }[how];
    this.changeLayout(file, label, moveNodes(sc, view, moves));
  }

  /**
   * Arranges a whole view again, as if it came from the text alone: every box
   * and line drawn anew, a flowchart's steps in rows inside their lanes.
   * Layout only, and one undo step.
   */
  async arrangeAll(file: string, view: string): Promise<void> {
    this.flushTyping();
    for (let i = 0; i < 5; i++) {
      await this.built;
      const sc = this.sidecars[file];
      const text = this.files.get(file);
      const diagram = this.last?.project.diagrams.find((d) => d.file === file);
      if (!sc?.views[view] || !diagram || this.state?.stale.length) return;
      const next = await relayoutView(diagram, sc, view);
      // Something changed meanwhile: arrange that instead.
      if (this.sidecars[file] !== sc || this.files.get(file) !== text) continue;
      return this.changeLayout(file, 'arranged the page', next);
    }
  }

  /** Draws a page with one line between two boxes, or with every line (ADR-0048). Layout only, and one undo step. */
  async setLines(file: string, view: string, lines: 'grouped' | 'all'): Promise<void> {
    this.flushTyping();
    for (let i = 0; i < 5; i++) {
      await this.built;
      const sc = this.sidecars[file];
      const text = this.files.get(file);
      const diagram = this.last?.project.diagrams.find((d) => d.file === file);
      if (!sc?.views[view] || !diagram || this.state?.stale.length) return;
      const next = await setLines(diagram, sc, view, lines);
      if (this.sidecars[file] !== sc || this.files.get(file) !== text) continue;
      return this.changeLayout(file, lines === 'grouped' ? 'drew one line between boxes' : 'drew every line', next);
    }
  }

  /** What the author changed about a page's presentation (layout only, ADR-0053). */
  setShow(file: string, setup: ShowSetup, label: string): void {
    const sc = this.sidecars[file];
    if (!sc) return;
    const kept = Object.fromEntries(Object.entries(setup).filter(([, list]) => (list as string[]).length));
    const { present: _, ...rest } = sc;
    this.changeLayout(file, label, Object.keys(kept).length ? { ...rest, present: kept } : rest);
  }

  /** Changes the draw order of nodes among their siblings (layout only). */
  reorder(file: string, view: string, ids: string[], how: OrderChange): void {
    const sc = this.sidecars[file];
    const known = new Set(sc?.views[view]?.view.nodes.map((n) => n.id) ?? []);
    const nodes = ids.filter((id) => known.has(id));
    if (!sc || !nodes.length) return;
    const label = { front: 'brought to front', back: 'sent to back', forward: 'brought forward', backward: 'sent backward' }[how];
    this.changeLayout(file, nodes.length > 1 ? `${label} ${nodes.length} elements` : label, reorderNodes(sc, view, nodes, how));
  }

  /** Adds, moves or removes loose arrows (layout only). Returns the id of an added arrow. */
  arrows(file: string, view: string, c: ArrowChange): string | undefined {
    const sc = this.sidecars[file];
    const v = sc?.views[view]?.view;
    if (!sc || !v) return undefined;
    if (c.op !== 'add' && !(c.op === 'remove' ? c.ids : [c.id]).some((id) => v.arrows?.some((a) => a.id === id))) return undefined;
    let id: string | undefined;
    let next: Sidecar;
    if (c.op === 'add') ({ sidecar: next, id } = addArrow(sc, view, c.source, c.target, c.relation));
    else if (c.op === 'end') next = setArrowEnd(sc, view, c.id, c.end, c.to);
    else if (c.op === 'move') next = moveArrow(sc, view, c.id, c.dx, c.dy);
    else if (c.op === 'look') next = setArrowLook(sc, view, c.id, c.look);
    else next = removeArrows(sc, view, c.ids);
    this.changeLayout(file, c.op === 'add' ? 'added an arrow' : c.op === 'remove' ? 'deleted an arrow' : c.op === 'look' ? c.label : 'moved an arrow', next);
    return id;
  }

  /** A change made by someone else: on disk, or in another tab. */
  external(c: Change): void {
    if (c.file.endsWith('.layout.json')) {
      if (c.text === null) return;
      const file = diagramOf(c.file);
      try {
        const parsed = JSON.parse(c.text) as Sidecar;
        const theirs = upgradeSidecar(parsed);
        this.carryLayout(file, this.sidecars[file], theirs);
        this.sidecars[file] = theirs;
        this.settled(file);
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
      this.forget(c.file);
      this.files.delete(c.file);
      delete this.versions[c.file];
    } else {
      const was = this.files.get(c.file);
      if (was !== undefined) this.carryText(c.file, was, c.text);
      this.files.set(c.file, c.text);
      if (c.version) this.versions[c.file] = c.version;
    }
    // Another tab's edit: that tab saves its layout; a change on disk (an agent, git) is laid out here.
    if (!c.by) this.changedOutside();
    if (c.by && c.version) this.layoutByOther[c.file] = c.version;
    else delete this.layoutByOther[c.file];
    if (this.textAhead[c.file] === (c.version ?? null)) delete this.textAhead[c.file];
    void this.rebuild(c.by ? `${c.file} changed in another tab` : `${c.file} changed on disk`);
  }

  // ------------------------------------------------------------ pages

  /**
   * Adds a page: a new diagram file with `text`, laid out from `from`: the
   * file it is a copy of (Duplicate keeps the hand-made positions), or a layout.
   * Returns false when the file already exists.
   */
  addPage(file: string, text: string, from?: string | Sidecar): boolean {
    this.flushTyping();
    if (this.files.has(file)) return false;
    const layout = typeof from === 'string' ? this.sidecars[from] : from;
    this.putText(file, text, layout && (JSON.parse(JSON.stringify(layout)) as Sidecar));
    void this.rebuild(`added the page ${file}`);
    return true;
  }

  /**
   * Deletes a page and its layout on the server; the editor follows once it is
   * gone. When it is the main page, the next one takes its place. The only page
   * is emptied instead (draw.io puts a blank one in its place), which Undo takes back.
   */
  async removePage(file: string): Promise<WriteResult> {
    this.flushTyping();
    await this.flush(); // the saves first: deleting against an old version would be refused
    const project = this.last?.project;
    const next = project?.diagrams.map((d) => d.file).filter((f) => f !== file).sort()[0];
    if (project && next === undefined) {
      const text = pageText('general', 'Page', false);
      if (this.files.get(file) !== text) {
        this.record(file, 'deleting the page');
        this.settled(file);
        this.putText(file, text, undefined);
        await this.rebuild('deleted the page: a blank one takes its place');
      }
      return { ok: true, version: this.versions[file] ?? '' };
    }
    const main = project?.root === file;
    const base = this.versions[file];
    if (!this.io.remove || base === undefined) return { ok: false, error: `${file} is not saved yet` };
    const r = await this.io.remove(file, base, main ? next : undefined);
    if (r.ok) {
      if (main) this.snap = { ...this.snap, project: { ...this.snap.project, root: next! } };
      this.forget(file);
      this.files.delete(file);
      delete this.versions[file];
      delete this.versions[sidecarFile(file)];
      delete this.sidecars[file];
      delete this.saved[file];
      this.failed.delete(file);
      this.failed.delete(sidecarFile(file));
      await this.rebuild(`deleted the page ${file}`);
    } else if (this.state) this.publish({ ...this.state, status: 'error' in r ? r.error : `${file} was changed elsewhere: not deleted` });
    return r;
  }

  /** Resolves once everything queued is saved (for tests and for leaving the page), layouts still being made included. */
  async flush(): Promise<void> {
    this.flushTyping();
    for (let q; q !== this.queue; ) {
      q = this.queue;
      await this.built;
      await this.queue;
    }
  }

  /** File > Save: tries again what could not be saved. Answers why something still isn't, or nothing. */
  async save(): Promise<string | undefined> {
    this.flushTyping();
    if (this.failed.size) {
      for (const f of this.dirty) this.saveText(f);
      void this.rebuild(''); // queues the layouts that differ from the server's
    }
    await this.flush();
    return [...this.failed.values()][0];
  }

  /** Where the project is on this computer. */
  get folder(): string {
    return this.snap.folder ?? '';
  }

  private saveState(): ModelState['save'] {
    const error = [...this.failed.values()][0];
    return error !== undefined ? { state: 'failed', error } : { state: this.busy || this.typed.size ? 'saving' : 'saved' };
  }

  /** A save or a build ended: says so when that changes what the status line shows. */
  private done(): void {
    this.busy--;
    if (this.state && JSON.stringify(this.saveState()) !== JSON.stringify(this.state.save)) this.publish(this.state);
  }

  private publish(s: Omit<ModelState, 'history' | 'save'>): void {
    const u = this.undoSteps[this.undoSteps.length - 1];
    const r = this.redoSteps[this.redoSteps.length - 1];
    this.state = { ...s, save: this.saveState(), history: { ...(u ? { undo: u.label } : {}), ...(r ? { redo: r.label } : {}) } };
    this.emit(this.state);
  }

  /** Queues a save of `path`. */
  private enqueue(path: string, job: () => Promise<void>): void {
    this.busy++;
    this.queue = this.queue
      .then(job)
      .catch((e: unknown) => this.fail(path, `could not save: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => this.done());
  }

  private fail(path: string, error: string): void {
    this.failed.set(path, error);
    this.publish({ ...this.state!, status: error });
  }

  /** Saves a file's latest text against the version it was edited from. */
  private saveText(file: string): void {
    this.dirty.add(file);
    this.enqueue(file, async () => {
      if (!this.dirty.has(file)) return; // an earlier queued save already sent the latest text
      const text = this.files.get(file)!;
      const r = await this.io.write(file, text, this.versions[file] ?? null);
      if (r.ok || 'conflict' in r) this.failed.delete(file);
      if (r.ok) {
        this.versions[file] = r.version;
        const layouts = this.layoutOf.get(file);
        this.confirmedText.set(file, text);
        if (layouts?.has(text)) this.confirmed.set(file, layouts.get(text));
        if (this.files.get(file) === text) this.settle(file);
        return;
      }
      // Not written (a full disk, no server): it stays to be saved.
      if (!('conflict' in r)) return this.fail(file, r.error);
      const before = this.confirmed.get(file);
      const base = this.confirmedText.get(file);
      this.settle(file);
      // Someone else changed the file since: theirs wins, ours is dropped, and so is
      // what the layout learned from our edits (renamed ids, drops to place).
      this.sidecars[file] = before;
      this.pending = this.pending.filter((p) => p.file !== file);
      this.settled(file);
      // The steps of the dropped edits go with them; earlier ones carry over theirs.
      const from = this.undoSteps.findLastIndex((s) => s.file === file && s.text === base);
      if (r.text === null || base === undefined || from < 0) this.forget(file);
      else {
        this.undoSteps = this.undoSteps.filter((s, i) => i < from || !(s.file === file || s.also?.some((a) => a.file === file)));
        this.redoSteps = [];
        this.carryText(file, base, r.text);
      }
      if (r.text === null) this.files.delete(file);
      else this.files.set(file, r.text);
      if (r.version) this.versions[file] = r.version;
      else delete this.versions[file];
      await this.rebuild(`${file} was changed elsewhere: your last edit was not saved`);
    });
  }

  private settle(file: string): void {
    this.dirty.delete(file);
    this.layoutOf.delete(file);
    this.confirmedText.delete(file);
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
    this.enqueue(path, async () => {
      if (this.saved[file] === json) return void this.failed.delete(path);
      // Laid out for text that has changed since (a newer rebuild saves its own),
      // that isn't saved yet (the rebuild after its save saves the layout), or that the server has replaced.
      if (this.files.get(file) !== text || this.dirty.has(file) || file in this.textAhead) return;
      // Built from a layout someone else has replaced since (the rebuild their layout started saves its own).
      if ((this.replaced[file] ?? 0) !== from) return;
      const r = await this.io.write(path, JSON.stringify(layout, null, 1) + '\n', this.versions[path] ?? null, { file, version: this.versions[file] ?? null });
      if (r.ok || 'conflict' in r) this.failed.delete(path);
      if (r.ok) {
        this.saved[file] = json;
        this.versions[path] = r.version;
        return;
      }
      if (!('conflict' in r)) return this.fail(path, `could not save the layout of ${file}: ${r.error}`);
      // Changed elsewhere: take their layout.
      this.replaced[file] = (this.replaced[file] ?? 0) + 1;
      this.settled(file);
      if (r.version) this.versions[path] = r.version;
      else delete this.versions[path];
      try {
        const theirs = r.text === null ? undefined : (JSON.parse(r.text) as Sidecar);
        const mine = this.sidecars[file];
        this.sidecars[file] = theirs && upgradeSidecar(theirs);
        if (this.sidecars[file]) this.carryLayout(file, mine, this.sidecars[file]!);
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

function plural(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? '' : 's'}`;
}
