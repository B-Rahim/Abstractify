import type { CanvasHandle, CanvasStatus } from '@abstractify/viewer/canvas';
import { useSyncExternalStore } from 'react';
import type { ModelState } from './model';
import { SaveState, type Note } from './saving';

/** Where the canvas puts its zoom, grid and pointer for the status bar to read: only the bar is redrawn as they change. */
export interface StatusStore {
  get(): CanvasStatus;
  set(change: Partial<CanvasStatus>): void;
  subscribe(fn: () => void): () => void;
}

export function statusStore(): StatusStore {
  let value: CanvasStatus = { zoom: 1, grid: undefined, at: undefined };
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(change) {
      value = { ...value, ...change };
      for (const fn of listeners) fn();
    },
    subscribe: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
  };
}

/** Errors as the status bar says them. */
export function ProblemsButton({ errors, onClick }: { errors: number; onClick?: () => void }) {
  return (
    <button className={`s-problems${errors ? ' bad' : ''}`} title="Show the problems" disabled={!onClick} onClick={onClick}>
      {!errors && (
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="m2 6.5 2.7 2.7L10 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {errors ? `${errors} problem${errors > 1 ? 's' : ''}` : 'No problems'}
    </button>
  );
}

/**
 * The row at the bottom (Altium, Office): saving, the pointer, the grid and the
 * selection on the left; the last action, problems, the DSL text and the zoom on the right.
 */
export function StatusBar({ store, canvas, selected, live, status, save, note, errors, dsl, onProblems, onDsl }: { store: StatusStore; canvas: { current: CanvasHandle | undefined }; selected: number; live: boolean; status: string; save: ModelState['save']; note: Note | undefined; errors: number; dsl: boolean; onProblems: () => void; onDsl: () => void }) {
  const { zoom, grid, at } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <footer className="statusbar" aria-label="Status">
      <SaveState save={save} note={note} />
      <span className="s-at">
        {at && (
          <>
            <span>X {Math.round(at.x)}</span>
            <span>Y {Math.round(at.y)}</span>
          </>
        )}
      </span>
      <span className="s-grid">{grid ? `Grid ${grid}` : 'Grid off'}</span>
      {selected > 0 && <span>{selected} selected</span>}
      <span className="s-gap" />
      <span className={`s-last${live ? '' : ' offline'}`} role="status" title={`${live ? 'Following changes on disk' : 'Not connected to `abstractify serve`'}: ${status}`}>
        <span className="status-text">{live || /reload/.test(status) ? (status === 'loaded' ? '' : status) : 'offline'}</span>
      </span>
      <ProblemsButton errors={errors} onClick={onProblems} />
      <button className={dsl ? 'on' : undefined} title="Show the DSL text (Ctrl+J)" aria-pressed={dsl} onClick={onDsl}>
        DSL
      </button>
      <span className="s-zoom" role="group" aria-label="Zoom">
        <button title="Zoom out" aria-label="Zoom out" onClick={() => canvas.current?.zoomOut()}>
          −
        </button>
        <button className="s-pct" title="Actual size (100 %)" onClick={() => canvas.current?.actualSize()}>
          {Math.round(zoom * 100)}%
        </button>
        <button title="Zoom in" aria-label="Zoom in" onClick={() => canvas.current?.zoomIn()}>
          +
        </button>
      </span>
    </footer>
  );
}
