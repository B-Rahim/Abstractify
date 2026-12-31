import type { Connection, CopyResult, EditOp, EditResult, Endpoint, ThroughPorts } from '@abstractify/core';
import type { Drawing, Anchor, Arrange, NodeMove, OrderChange, View, Sidecar, ShowSetup } from '@abstractify/layout';
import { useEffect, useRef, useState } from 'react';
import { loadSnapshot, removeFile, watchChanges, writeFile, type WriteResult } from './api';
import { EditorModel, type ArrowChange, type EditOptions, type ModelState } from './model';

export { sidecarFile, sidecarsToSave } from './model';

export interface Workspace extends ModelState {
  /** The server's event stream is connected. */
  live: boolean;
  /** Edits one diagram file (see EditorModel.edit). */
  edit(file: string, ops: EditOp[], opts?: EditOptions): EditResult;
  /** The ports a line to a part inside a module goes through (see EditorModel.throughPorts). */
  throughPorts(file: string, from: Endpoint, to: Endpoint, direction?: Connection['direction'], picked?: { from?: string; to?: string }): ThroughPorts;
  /** Copies elements of a diagram as DSL text (see EditorModel.copy). */
  copy(file: string, paths: string[]): CopyResult;
  /** How the elements at `paths` are drawn in `view`, for a later paste. */
  drawing(file: string, view: string, paths: string[]): Drawing | undefined;
  /** Moves dragged nodes of a view (layout only). */
  move(file: string, view: string, moves: NodeMove[]): void;
  /** The view as it would be with these moves, drawn while dragging (nothing is kept). */
  previewMove(file: string, view: string, moves: NodeMove[]): View | undefined;
  resize(file: string, view: string, id: string, rect: { x: number; y: number; width: number; height: number }): void;
  anchor(file: string, view: string, edgeId: string, end: 'source' | 'target', anchor: Anchor | undefined): void;
  lockEnds(file: string, view: string, edgeId: string, locked: boolean): void;
  bend(file: string, view: string, edgeId: string, points: { x: number; y: number }[] | undefined): void;
  /** Changes the loose arrows of a view (layout only); returns an added arrow's id. */
  arrows(file: string, view: string, change: ArrowChange): string | undefined;
  /** Moves nodes by a few pixels (arrow keys); a run of nudges is one undo step. */
  nudge(file: string, view: string, ids: string[], dx: number, dy: number): void;
  /** Changes the draw order of nodes among their siblings (layout only). */
  reorder(file: string, view: string, ids: string[], how: OrderChange): void;
  arrange(file: string, view: string, ids: string[], how: Arrange): void;
  arrangeAll(file: string, view: string): Promise<void>;
  setLines(file: string, view: string, lines: 'grouped' | 'all'): Promise<void>;
  setShow(file: string, setup: ShowSetup, label: string): void;
  /** A file's current text (what the DSL panel shows). */
  text(file: string): string | undefined;
  /** The project's DSL files. */
  fileNames(): string[];
  /** Text typed in the DSL panel (see EditorModel.type). */
  type(file: string, text: string): void;
  /** Adds a page (a new diagram file); a copy keeps `layoutOf`'s layout. False if the file exists. */
  addPage(file: string, text: string, from?: string | Sidecar): boolean;
  /** Deletes a page and its layout. */
  removePage(file: string): Promise<WriteResult>;
  /** Takes back the last change, canvas or text; returns what was undone. */
  undo(): { file: string; label: string } | undefined;
  redo(): { file: string; label: string } | undefined;
  /** Saves what is not saved yet, also what failed before; answers why something still isn't. */
  saveNow(): Promise<string | undefined>;
  /** Where the project is on this computer. */
  folder: string;
}

/**
 * Loads the project from `abstractify serve`, builds and lays it out in the
 * browser, saves edits and layout changes, and follows changes made by others.
 */
export function useWorkspace(): { ws?: Workspace; error?: string } {
  const [state, setState] = useState<ModelState>();
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string>();
  const model = useRef<EditorModel>(undefined);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    const emit = (s: ModelState) => !cancelled && setState(s);
    const fail = (e: unknown) => setState((w) => (w ? { ...w, status: e instanceof Error ? e.message : String(e) } : w));

    /** (Re)loads everything from the server: at start, after settings change or a lost connection. */
    const load = async (status: string) => {
      const snap = await loadSnapshot();
      if (cancelled) return;
      if (model.current) model.current.reset(snap);
      else model.current = new EditorModel(snap, { write: writeFile, remove: removeFile }, emit);
      await model.current.rebuild(status);
    };

    void (async () => {
      try {
        await load('loaded');
        stop = watchChanges(
          (c) => (c.file === 'abstractify.yml' ? void load('project settings changed').catch(fail) : model.current?.external(c)),
          (ok, reconnected) => {
            setLive(ok);
            // Changes made while the connection was down were not sent: load again.
            if (reconnected) void load('reconnected').then(() => model.current?.save()).catch(fail);
          },
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    // Text typed in the last moments before the page closes is saved, not dropped.
    const leave = () => model.current?.flushTyping();
    addEventListener('pagehide', leave);
    // The browser asks first when something could not be saved.
    const ask = (e: BeforeUnloadEvent) => model.current?.state?.save.state === 'failed' && e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => {
      cancelled = true;
      removeEventListener('pagehide', leave);
      removeEventListener('beforeunload', ask);
      stop?.();
    };
  }, []);

  if (!state || !model.current) return error ? { error } : {};
  const m = model.current;
  return {
    ws: {
      ...state,
      live,
      edit: (file, ops, opts) => m.edit(file, ops, opts),
      throughPorts: (file, from, to, direction, picked) => m.throughPorts(file, from, to, direction, picked),
      copy: (file, paths) => m.copy(file, paths),
      drawing: (file, view, paths) => m.drawing(file, view, paths),
      move: (file, view, moves) => m.move(file, view, moves),
      previewMove: (file, view, moves) => m.previewMove(file, view, moves),
      resize: (file, view, id, rect) => m.resize(file, view, id, rect),
      anchor: (file, view, edgeId, end, anchor) => m.anchor(file, view, edgeId, end, anchor),
      lockEnds: (file, view, edgeId, locked) => m.lockEnds(file, view, edgeId, locked),
      bend: (file, view, edgeId, points) => m.bend(file, view, edgeId, points),
      arrows: (file, view, change) => m.arrows(file, view, change),
      reorder: (file, view, ids, how) => m.reorder(file, view, ids, how),
      arrange: (file, view, ids, how) => m.arrange(file, view, ids, how),
      arrangeAll: (file, view) => m.arrangeAll(file, view),
      setLines: (file, view, lines) => m.setLines(file, view, lines),
      setShow: (file, setup, label) => m.setShow(file, setup, label),
      nudge: (file, view, ids, dx, dy) => m.nudge(file, view, ids, dx, dy),
      text: (file) => m.text(file),
      fileNames: () => m.fileNames(),
      type: (file, text) => m.type(file, text),
      addPage: (file, text, from) => m.addPage(file, text, from),
      removePage: (file) => m.removePage(file),
      undo: () => m.undo(),
      redo: () => m.redo(),
      saveNow: () => m.save(),
      folder: m.folder,
    },
  };
}
