import type { Diagnostic } from '@abstractify/core';
import { lazy, Suspense, useRef } from 'react';
import type { TextFocus } from './DslEditor';

// Monaco is large: loaded the first time the DSL tab is shown, so the canvas never waits for it.
const DslEditor = lazy(() => import('./DslEditor'));

export type PanelTab = 'dsl' | 'problems';

export interface BottomPanelProps {
  tab: PanelTab;
  onTab(tab: PanelTab): void;
  onClose(): void;
  height: number;
  onHeight(h: number): void;
  /** The file shown in the DSL tab, and the files that can be shown. */
  file: string;
  files: string[];
  onFile(file: string): void;
  text: string;
  diagnostics: readonly Diagnostic[];
  focus: TextFocus | undefined;
  onType(text: string): void;
  onUndo(): void;
  onRedo(): void;
  /** A problem was clicked: show it in the text and, when it belongs to one, the element on the canvas. */
  onPick(d: Diagnostic): void;
  /** Editing is paused (a file does not parse): said in the DSL tab, where it is fixed. */
  stale: string[];
}

/**
 * The bottom panel (VS Code): the DSL text of a file, synced both ways with the
 * canvas, and the project's problems. Closable, resizable by its top edge.
 */
export function BottomPanel(p: BottomPanelProps) {
  const errors = p.diagnostics.filter((d) => d.severity === 'error').length;
  const drag = useRef<{ y: number; h: number }>(undefined);
  return (
    <section className="bottom-panel" style={{ height: p.height }} aria-label="DSL and problems">
      <div
        className="panel-resize"
        role="separator"
        aria-orientation="horizontal"
        title="Drag to resize"
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, h: p.height };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          p.onHeight(Math.round(Math.min(Math.max(drag.current.h + drag.current.y - e.clientY, 120), innerHeight * 0.75)));
        }}
        onPointerUp={() => (drag.current = undefined)}
      />
      <div className="panel-head" role="tablist">
        <button role="tab" aria-selected={p.tab === 'dsl'} className={p.tab === 'dsl' ? 'on' : ''} onClick={() => p.onTab('dsl')}>
          DSL
        </button>
        <button role="tab" aria-selected={p.tab === 'problems'} className={p.tab === 'problems' ? 'on' : ''} onClick={() => p.onTab('problems')}>
          Problems
          {p.diagnostics.length > 0 && <span className={`count ${errors ? 'error' : ''}`}>{p.diagnostics.length}</span>}
        </button>
        {p.tab === 'dsl' && (
          <select className="panel-file" aria-label="File" value={p.file} onChange={(e) => p.onFile(e.target.value)}>
            {p.files.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        )}
        {p.tab === 'dsl' && p.stale.length > 0 && <span className="panel-note">Canvas editing is paused until {p.stale.join(', ')} parses again.</span>}
        <button className="panel-close" aria-label="Close panel" title="Close (Ctrl+J)" onClick={p.onClose}>
          ×
        </button>
      </div>
      <div className="panel-body">
        {/* Kept mounted while Problems is shown, so the caret and scroll survive switching tabs. */}
        <div className="panel-pane" hidden={p.tab !== 'dsl'}>
          <Suspense fallback={<p className="empty">Loading the text editor…</p>}>
            <DslEditor file={p.file} text={p.text} diagnostics={p.diagnostics} focus={p.focus} onType={p.onType} onUndo={p.onUndo} onRedo={p.onRedo} />
          </Suspense>
        </div>
        {p.tab === 'problems' && (
          <div className="panel-pane problems-list">
            {p.diagnostics.length === 0 ? (
              <p className="empty">No problems.</p>
            ) : (
              <ul>
                {p.diagnostics.map((d, i) => (
                  <li key={i}>
                    <button onClick={() => p.onPick(d)} title="Show in the text and on the canvas">
                      <span className={`sev ${d.severity}`} aria-label={d.severity}>
                        {d.severity === 'error' ? '●' : '▲'}
                      </span>
                      <span className="msg">
                        {d.message}
                        {d.help && <span className="help">{d.help}</span>}
                      </span>
                      <code className="where">
                        {d.span.file}:{d.span.line}:{d.span.column}
                      </code>
                      <code className="code">{d.code}</code>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
