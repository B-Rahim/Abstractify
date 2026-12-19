import type { Element } from '@abstractify/core';
import { Details, Search } from '@abstractify/viewer/app';
import { Canvas } from '@abstractify/viewer/canvas';
import { key, readHash, writeHash, type Place } from '@abstractify/viewer/data';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Workspace } from './workspace';

/**
 * The editor shell (docs/design.md "Editor"): top bar with breadcrumbs and
 * status, explorer on the left, the shared canvas in the middle, properties on
 * the right. Editing on the canvas comes in M2 slice 4; this shell navigates,
 * selects and follows changes made on disk.
 */
export function App({ ws }: { ws: Workspace }) {
  const { bundle, project } = ws;
  const [place, setPlace] = useState<Place>(() => readHash(bundle));
  const [hovered, setHovered] = useState<string>();
  const [centerOn, setCenterOn] = useState<string>();
  const [showProblems, setShowProblems] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // After a change on disk the current view or selection may be gone: fall back, and remember the fallback.
  const fallback: Place = bundle.views[key(place.file, place.view)] ? place : { file: bundle.diagrams.some((d) => d.file === place.file) ? place.file : (bundle.diagrams[0]?.file ?? ''), view: '' };
  const view = bundle.views[key(fallback.file, fallback.view)];
  const gone = !!fallback.selected && !view?.nodes.some((n) => n.id === fallback.selected) && !bundle.elements[key(fallback.file, fallback.selected)];
  const current: Place = gone ? { file: fallback.file, view: fallback.view } : fallback;
  useEffect(() => {
    if (current.file !== place.file || current.view !== place.view || current.selected !== place.selected) setPlace(current);
  }, [current, place]);
  const elementOf = useCallback((path: string | undefined) => (path ? bundle.elements[key(current.file, path)] : undefined), [bundle, current.file]);
  const nodeOf = useCallback((id: string | undefined) => view?.nodes.find((n) => n.id === id), [view]);

  useEffect(() => writeHash(bundle, current), [bundle, current]);
  useEffect(() => {
    const onHash = () => setPlace(readHash(bundle));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [bundle]);

  const go = useCallback((p: Place, center?: string) => {
    setHovered(undefined);
    setCenterOn(center);
    setPlace(p);
  }, []);

  const open = useCallback((id: string) => bundle.views[key(current.file, id)] && go({ file: current.file, view: id }), [bundle, current.file, go]);

  /** Shows an element in the view it lives in, selected and centered. */
  const reveal = useCallback(
    (path: string, file = current.file) => {
      const info = bundle.elements[key(file, path)];
      if (info) go({ file, view: info.home, selected: path }, path);
    },
    [bundle, current.file, go],
  );

  const select = useCallback(
    (id: string | undefined) => {
      const n = nodeOf(id);
      if (n?.role === 'stub' && n.element) return reveal(n.element);
      setPlace((p) => (id ? { ...p, selected: id } : { file: p.file, view: p.view }));
    },
    [nodeOf, reveal],
  );

  const actions = useMemo(() => ({ open, peek: open, select, hover: setHovered }), [open, select]);

  const up = useCallback(() => {
    if (!current.view) return;
    const home = elementOf(current.view)?.home ?? '';
    go({ file: current.file, view: home, selected: current.view }, current.view);
  }, [current, elementOf, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (typing) (e.target as HTMLInputElement).blur();
        else if (current.selected) select(undefined);
        else up();
      } else if (e.key === 'Enter' && !typing && current.selected && nodeOf(current.selected)?.drillable) open(current.selected);
      else if (e.key === 'Backspace' && !typing) up();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [current, select, up, open, nodeOf]);

  const crumbs = useMemo(() => {
    const out = [{ label: bundle.diagrams.find((d) => d.file === current.file)?.title || current.file, view: '' }];
    if (current.view) {
      const segs = current.view.split('.');
      for (let i = 1; i <= segs.length; i++) {
        const path = segs.slice(0, i).join('.');
        const el = elementOf(path);
        if (el && bundle.views[key(current.file, path)]) out.push({ label: el.label, view: path });
      }
    }
    return out;
  }, [bundle, current, elementOf]);

  const diagram = project.diagrams.find((d) => d.file === current.file);
  const selectedInfo = elementOf(nodeOf(current.selected)?.element ?? current.selected);
  const errors = ws.diagnostics.filter((d) => d.severity === 'error');

  return (
    <div className="app editor">
      <header className="bar">
        <div className="brand">
          <span className="project">{bundle.project}</span>
        </div>
        <nav className="crumbs" aria-label="Breadcrumbs">
          {crumbs.map((c, i) => (
            <span key={c.view} className="crumb-wrap">
              {i > 0 && <span className="crumb-sep">›</span>}
              <button className={`crumb ${i === crumbs.length - 1 ? 'current' : ''}`} onClick={() => go({ file: current.file, view: c.view })} disabled={i === crumbs.length - 1}>
                {c.label}
              </button>
            </span>
          ))}
        </nav>
        <Search bundle={bundle} file={current.file} inputRef={searchRef} onPick={(path) => reveal(path)} />
        <span className={`status ${ws.live ? 'live' : 'offline'}`} title={ws.live ? 'Following changes on disk' : 'Not connected to `abstractify serve`'}>
          <span className="dot" />
          {ws.live || /reload/.test(ws.status) ? ws.status : 'offline'}
        </span>
        <button className={`problems-btn ${errors.length ? '' : 'ok'}`} onClick={() => setShowProblems((v) => !v)}>
          {errors.length ? `${errors.length} problem${errors.length > 1 ? 's' : ''}` : 'No problems'}
        </button>
      </header>

      <div className="workbench">
        <aside className="explorer" aria-label="Explorer">
          <section>
            <h3>Diagrams</h3>
            <ul className="files">
              {bundle.diagrams.map((d) => (
                <li key={d.file}>
                  <button className={d.file === current.file ? 'active' : ''} onClick={() => go({ file: d.file, view: '' })}>
                    <span className="f-title">{d.title || d.file}</span>
                    <code className="f-name">{d.file}</code>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="tree-section">
            <h3>Hierarchy</h3>
            {diagram && <Tree elements={diagram.elements} view={current.view} selected={current.selected} onPick={(p) => reveal(p)} onOpen={open} hasView={(p) => !!bundle.views[key(current.file, p)]} />}
          </section>
        </aside>

        <main className="stage">
          {ws.configError && (
            <div className="banner" role="status">
              {ws.configError}. Using the last good project settings.
            </div>
          )}
          {ws.stale.length > 0 && (
            <div className="banner" role="status">
              {ws.stale.join(', ')} has a syntax error: the canvas may be out of date until it is fixed.
            </div>
          )}
          <div className="canvas-wrap">{view && <Canvas key={key(current.file, current.view)} bundle={bundle} view={view} selected={current.selected} hovered={hovered} actions={actions} centerOn={centerOn} />}</div>
          {showProblems && (
            <div className="problems" role="dialog" aria-label="Problems">
              <div className="problems-head">
                <strong>Problems</strong>
                <button className="text-btn" onClick={() => setShowProblems(false)}>
                  Close
                </button>
              </div>
              {ws.diagnostics.length === 0 && <p className="empty">No problems.</p>}
              <ul>
                {ws.diagnostics.map((d, i) => (
                  <li key={i}>
                    <code>
                      {d.span.file}:{d.span.line}:{d.span.column}
                    </code>{' '}
                    {d.message}
                    {d.help && <div className="help">{d.help}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </main>

        <aside className="properties" aria-label="Properties">
          {selectedInfo ? (
            <Details
              info={selectedInfo}
              bundle={bundle}
              file={current.file}
              canOpen={!!bundle.views[key(current.file, selectedInfo.path)] && selectedInfo.path !== current.view}
              onOpen={() => open(selectedInfo.path)}
              onReveal={reveal}
              onClose={() => select(undefined)}
            />
          ) : (
            <div className="details empty-props">
              <div className="d-kind">Diagram</div>
              <h2 className="d-title">{diagram?.title || current.file}</h2>
              <code className="d-path">{current.file}</code>
              <p className="muted">Select an element to see its properties.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** The element hierarchy (Vivado's hierarchy pane): click to show, double-click to open. */
function Tree({ elements, view, selected, onPick, onOpen, hasView }: { elements: Element[]; view: string; selected?: string | undefined; onPick: (path: string) => void; onOpen: (path: string) => void; hasView: (path: string) => boolean }) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const row = (el: Element, depth: number): React.ReactNode => {
    const kids = el.instanceOf ? [] : el.children;
    const isClosed = closed.has(el.path);
    return (
      <li key={el.path}>
        <div className={`t-row ${el.path === selected ? 'selected' : ''} ${el.path === view ? 'in-view' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
          {kids.length ? (
            <button
              className="t-twist"
              aria-label={isClosed ? 'Expand' : 'Collapse'}
              onClick={() =>
                setClosed((s) => {
                  const n = new Set(s);
                  if (n.has(el.path)) n.delete(el.path);
                  else n.add(el.path);
                  return n;
                })
              }
            >
              {isClosed ? '▸' : '▾'}
            </button>
          ) : (
            <span className="t-twist" />
          )}
          <button className="t-label" onClick={() => onPick(el.path)} onDoubleClick={() => hasView(el.path) && onOpen(el.path)} title={el.path} aria-label={el.label}>
            {el.label}
            <span className="t-kind">{el.instanceOf ? el.instanceOf : el.kindLabel}</span>
          </button>
        </div>
        {kids.length > 0 && !isClosed && <ul>{kids.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  return <ul className="tree">{elements.map((e) => row(e, 0))}</ul>;
}
