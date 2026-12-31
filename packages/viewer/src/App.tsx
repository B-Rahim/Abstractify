import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, OpenIcon } from './Canvas';
import { Present } from './Present';
import { Section } from './Section';
import { PageMenus } from './PageMenus';
import { ThemeButton } from './ThemeButton';
import { isDark, onThemeChange, switchTheme } from './theme';
import { levelsTo, pageGroups, pageHome, shownPlace, tabTitle } from './pages';
import { presentationSteps } from './steps';
import { expansionOf, toggleExpanded, type Expansion } from './expand';
import { key, readHash, writeHash, type ElementInfo, type Place, type ViewerBundle } from './data';

/** How long details wait for a second click, in ms. Nearly every double-click is faster; waiting longer feels slow. */
const DOUBLE_CLICK = 300;
/** As in `.details` (styles.css). */
const DETAILS_WIDTH = 340;

export function App({ bundle }: { bundle: ViewerBundle }) {
  const [asked, setPlace] = useState<Place>(() => readHash(bundle));
  const place = useMemo(() => shownPlace(bundle, asked), [bundle, asked]);
  const home = pageHome(bundle, place.file);
  /** Per view, what the reader expanded in place (ADR-0011): kept while the page is open, never saved. */
  const [expansions, setExpansions] = useState<Record<string, Expansion>>({});
  const [expanded, setExpanded] = useState<{ id: string }>();
  const [folding, setFolding] = useState(false);
  const [centerOn, setCenterOn] = useState<string>();
  /** A shape that a double-click enters was just clicked: its details wait, or they would lie under the second click. */
  const [waiting, setWaiting] = useState<{ id: string }>();
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setWaiting(undefined), DOUBLE_CLICK);
    return () => clearTimeout(t);
  }, [waiting]);
  const [showProblems, setShowProblems] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const canPresent = useMemo(() => presentationSteps(bundle, place.file).length > 0, [bundle, place.file]);
  const searchRef = useRef<HTMLInputElement>(null);

  /** Whether the page is dark now; until the reader chooses, it follows the computer. */
  const [dark, setDark] = useState(isDark);
  useEffect(() => onThemeChange(() => setDark(isDark())), []);

  // A file of modules only has a blank page (ADR-0025): the menu leaves it out.
  const pages = useMemo(() => bundle.diagrams.filter((d) => !d.modulesOnly), [bundle]);
  const groups = useMemo(() => pageGroups(pages), [pages]);

  const viewKey = key(place.file, place.view);
  const expansion = useMemo(() => expansions[viewKey] ?? expansionOf(bundle, place.file, place.view), [expansions, viewKey, bundle, place.file, place.view]);
  const view = expansions[viewKey]?.entry.view ?? bundle.views[viewKey]!;
  const elementOf = useCallback((path: string | undefined) => (path ? bundle.elements[key(place.file, path)] : undefined), [bundle, place.file]);
  const nodeOf = useCallback((id: string | undefined) => view.nodes.find((n) => n.id === id), [view]);

  useEffect(() => writeHash(bundle, place), [bundle, place]);
  useEffect(() => {
    const onHash = () => setPlace(readHash(bundle));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [bundle]);

  const go = useCallback((p: Place, center?: string) => {
    setExpanded(undefined);
    setWaiting(undefined);
    setCenterOn(center);
    setPlace(p);
  }, []);

  const open = useCallback(
    (id: string) => {
      if (bundle.views[key(place.file, id)]) go({ file: place.file, view: id });
    },
    [bundle, place.file, go],
  );

  /** Shows an element in the view it lives in, selected and centered. */
  const reveal = useCallback(
    (path: string, file = place.file) => {
      const info = bundle.elements[key(file, path)];
      if (!info) return;
      // Inside something expanded here: it is on screen already.
      if (file === place.file && nodeOf(path)) return go({ ...place, selected: path }, path);
      go({ file, view: info.home, selected: path }, path);
    },
    [bundle, place, go, nodeOf],
  );

  const select = useCallback(
    (id: string | undefined) => {
      const n = nodeOf(id);
      // A stub stands for an element elsewhere: jump to it.
      if (n?.role === 'stub' && n.element) return reveal(n.element);
      setPlace((p) => (id ? { ...p, selected: id } : { file: p.file, view: p.view }));
    },
    [nodeOf, reveal],
  );

  /** A click on the canvas. Details that are open already only change. */
  const detailsOpen = !!place.selected && !waiting;
  const click = useCallback(
    (id: string | undefined) => {
      setWaiting(id && !detailsOpen && id !== place.view && nodeOf(id)?.drillable ? { id } : undefined);
      select(id);
    },
    [detailsOpen, place.view, nodeOf, select],
  );

  const busy = useRef(false);
  const toggle = useCallback(
    async (id: string) => {
      if (!expansion || busy.current) return;
      busy.current = true;
      try {
        const next = await toggleExpanded(bundle, place.file, expansion, id);
        setFolding(true);
        setExpansions((all) => ({ ...all, [viewKey]: next }));
        setExpanded(next.open.has(id) ? { id } : undefined);
        // What was selected inside is gone from sight: its container stands for it.
        setPlace((p) => (p.selected?.startsWith(`${id}.`) && !next.open.has(id) ? { ...p, selected: id } : p));
      } catch (e) {
        console.error(e);
        open(id);
      } finally {
        busy.current = false;
      }
    },
    [expansion, bundle, place.file, viewKey, open],
  );
  useEffect(() => {
    if (!folding) return;
    const t = setTimeout(() => setFolding(false), 420);
    return () => clearTimeout(t);
  }, [folding, expansions]);

  const actions = useMemo(() => {
    const can = (id: string) => !!expansion && (expansion.open.has(id) || (!!expansion.entry.folds?.[id]?.open && nodeOf(id)?.role === 'block'));
    return { open, expand: { can, toggle: (id: string) => void toggle(id) }, select: click };
  }, [open, click, toggle, expansion, nodeOf]);

  const up = useCallback(() => {
    if (place.view === home) return;
    const parentView = place.view.includes('.') ? place.view.slice(0, place.view.lastIndexOf('.')) : '';
    // Land on the nearest ancestor that has its own view, and keep the container we came from selected.
    let target = parentView;
    while (target && !bundle.views[key(place.file, target)]) target = target.includes('.') ? target.slice(0, target.lastIndexOf('.')) : '';
    const from = place.view;
    go({ file: place.file, view: elementOf(from)?.home ?? target, selected: from }, from);
  }, [place, home, bundle, elementOf, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      const find = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyF' || e.key === 'k');
      if (find || (e.key === '/' && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (typing) (e.target as HTMLInputElement).blur();
        else if (place.selected) select(undefined);
        else up();
      } else if (e.key === 'Enter' && !typing && place.selected && nodeOf(place.selected)?.drillable) {
        open(place.selected);
      } else if (e.key === 'Backspace' && !typing) {
        up();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [place, select, up, open, nodeOf]);

  const crumbs = useMemo(() => levelsTo(bundle, place), [bundle, place]);
  // The export names the page after its first one; from here on the tab says what is shown.
  useEffect(() => {
    document.title = tabTitle(crumbs);
  }, [crumbs]);

  const selectedInfo = elementOf(nodeOf(place.selected)?.element ?? place.selected);
  const details = waiting ? undefined : selectedInfo;
  const errors = bundle.diagnostics.filter((d) => d.severity === 'error');

  return (
    <>
    <div className="app" inert={presenting}>
      <header className="bar">
        <h1 className="project" title={bundle.project}>{bundle.project}</h1>
        {pages.length > 1 && <PageMenus groups={groups} file={place.file} onPick={(file) => go({ file, view: '' })} />}
        <span className="bar-gap" />
        <ThemeButton dark={dark} onDark={switchTheme} />
        <Search bundle={bundle} file={place.file} inputRef={searchRef} onPick={(path) => reveal(path)} />
        <button className="present-btn" title="Walk through the diagram step by step, full screen" disabled={!canPresent} onClick={() => setPresenting(true)}>
          Present
        </button>
        {errors.length > 0 && (
          <button className="problems-btn" onClick={() => setShowProblems((v) => !v)}>
            {errors.length} problem{errors.length > 1 ? 's' : ''}
          </button>
        )}
      </header>

      <LevelRow names={crumbs.map((c) => c.label)} onOpen={(i) => go({ file: place.file, view: crumbs[i]!.view })} onUp={up} />

      <main className="stage">
        <div className={`canvas-wrap ${folding ? 'folding' : ''}`}>
          <Canvas key={key(place.file, place.view)} bundle={bundle} view={view} selected={place.selected} actions={actions} centerOn={centerOn} covered={details ? DETAILS_WIDTH : 0} expanded={expanded} />
        </div>

        {details && (
          <Details
            info={details}
            bundle={bundle}
            file={place.file}
            canOpen={!!bundle.views[key(place.file, details.path)] && details.path !== place.view}
            onOpen={() => open(details.path)}
            onReveal={reveal}
            onClose={() => select(undefined)}
          />
        )}

        {showProblems && (
          <div className="problems" role="dialog" aria-label="Problems">
            <div className="problems-head">
              <strong>Problems</strong>
              <button className="text-btn" onClick={() => setShowProblems(false)}>
                Close
              </button>
            </div>
            <ul>
              {bundle.diagnostics.map((d, i) => (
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

        <div className="hint">
          {view.nodes.some((n) => n.drillable && n.role !== 'frame') ? 'Double-click a stacked block to enter it, corner button to expand it · ' : ''}Click to trace connections · <kbd>/</kbd> to search
        </div>
      </main>
    </div>
    {presenting && (
      <Present
        bundle={bundle}
        file={place.file}
        onExit={(last) => {
          setPresenting(false);
          if (last && last.view !== place.view) go({ file: place.file, view: last.view });
        }}
      />
    )}
    </>
  );
}

export function Search({ bundle, file, inputRef, onPick }: { bundle: ViewerBundle; file: string; inputRef: React.RefObject<HTMLInputElement | null>; onPick: (path: string) => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const all = useMemo(() => Object.entries(bundle.elements).filter(([k]) => k.startsWith(file + '#')).map(([, v]) => v), [bundle, file]);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const score = (e: ElementInfo) => {
      const hay = [e.label, e.path, e.kindLabel, e.tech ?? '', ...e.tags].join(' ').toLowerCase();
      if (e.label.toLowerCase().startsWith(s)) return 0;
      if (e.label.toLowerCase().includes(s)) return 1;
      if (hay.includes(s)) return 2;
      return 9;
    };
    return all
      .map((e) => [score(e), e] as const)
      .filter(([sc]) => sc < 9)
      .sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label))
      .slice(0, 8)
      .map(([, e]) => e);
  }, [q, all]);

  const pick = (e: ElementInfo | undefined) => {
    if (!e) return;
    onPick(e.path);
    setQ('');
    inputRef.current?.blur();
  };

  return (
    <div className="search">
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3.5 3.5" />
      </svg>
      <input
        id="search"
        ref={inputRef}
        type="search"
        placeholder="Search parts…"
        value={q}
        autoComplete="off"
        onChange={(e) => (setQ(e.target.value), setActive(0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, results.length - 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
          else if (e.key === 'Enter') pick(results[active]);
        }}
        aria-label="Search parts"
      />
      {!q && <kbd aria-hidden="true">Ctrl+F</kbd>}
      {results.length > 0 && (
        <ul className="results" role="listbox">
          {results.map((r, i) => (
            <li key={r.path} role="option" aria-selected={i === active} className={i === active ? 'active' : ''} onMouseDown={(e) => (e.preventDefault(), pick(r))} onMouseEnter={() => setActive(i)}>
              <span className="r-label">{r.label}</span>
              <span className="r-meta">{pathContext(bundle, file, r.path)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function pathContext(bundle: ViewerBundle, file: string, path: string): string {
  const parts: string[] = [];
  const segs = path.split('.');
  for (let i = 1; i < segs.length; i++) {
    const el = bundle.elements[key(file, segs.slice(0, i).join('.'))];
    if (el) parts.push(el.label);
  }
  return parts.length ? `in ${parts.join(' › ')}` : '';
}

export function Details({ info, bundle, file, canOpen, onOpen, onReveal, onClose, editor }: {
  info: ElementInfo;
  bundle: ViewerBundle;
  file: string;
  canOpen: boolean;
  onOpen: () => void;
  onReveal: (path: string) => void;
  onClose: () => void;
  /** The editor's fields: they take the place of technology, description, tags, metadata and link. */
  editor?: ReactNode;
}) {
  const conns = Object.values(bundle.connections).filter((c) => bundle.connections[key(file, c.id)] === c);
  const inside = (p: string) => p === info.path || p.startsWith(info.path + '.');
  const outgoing = conns.filter((c) => inside(c.from) && !inside(c.to));
  const incoming = conns.filter((c) => inside(c.to) && !inside(c.from));
  const label = (p: string) => bundle.elements[key(file, p)]?.label ?? p;
  const meta = Object.entries(info.metadata);

  return (
    <aside className="details" aria-label="Details">
      <div className="d-head">
        <div>
          <h2 className="d-title">{info.label}</h2>
        </div>
        <button className="text-btn" onClick={onClose} aria-label="Close details">
          ✕
        </button>
      </div>
      {canOpen && (
        <button className="primary-btn" onClick={onOpen}>
          Open {info.label} <OpenIcon />
        </button>
      )}
      {editor}
      {!editor && info.tech && (
        <Section title="Technology">
          <p>{info.tech}</p>
        </Section>
      )}
      {!editor && info.description && (
        <Section title="Description">
          <p className="d-desc">{info.description}</p>
        </Section>
      )}
      {!editor && info.tags.length > 0 && (
        <Section title="Tags">
          <p>{info.tags.map((t) => <span key={t} className="tag">{t}</span>)}</p>
        </Section>
      )}
      {info.ports.length > 0 && (
        <Section title="Ports">
          <ul className="d-list">
            {info.ports.map((p) => (
              <li key={p.id}>
                {p.label}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {(incoming.length > 0 || outgoing.length > 0) && (
        <Section title="Connections">
          <ul className="d-list conns">
            {incoming.map((c) => (
              <li key={c.id}>
                <span className="dir">{c.direction === 'forward' ? '←' : c.direction === 'both' ? '↔' : '—'}</span>
                <button className="link-btn" onClick={() => onReveal(c.from)}>{label(c.from)}</button>
                {c.label && <span className="c-label">{c.label}</span>}
                {c.type && <span className="c-type">{c.type}</span>}
              </li>
            ))}
            {outgoing.map((c) => (
              <li key={c.id}>
                <span className="dir">{c.direction === 'forward' ? '→' : c.direction === 'both' ? '↔' : '—'}</span>
                <button className="link-btn" onClick={() => onReveal(c.to)}>{label(c.to)}</button>
                {c.label && <span className="c-label">{c.label}</span>}
                {c.type && <span className="c-type">{c.type}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!editor && meta.length > 0 && (
        <Section title="Metadata">
          <dl className="meta">
            {meta.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {!editor && info.link && (
        <Section title="Link">
          <p>
            <a href={info.link} target="_blank" rel="noreferrer">
              {info.link}
            </a>
          </p>
        </Section>
      )}
    </aside>
  );
}

/** Where you are: the levels of the open page, in a row of their own above the diagram, as in the editor. */
function LevelRow({ names, onOpen, onUp }: { names: string[]; onOpen: (level: number) => void; onUp: () => void }) {
  const last = names.length - 1;
  return (
    <nav className="level-row" aria-label="Levels">
      <button className="level-up" title={last > 0 ? 'Up one level (Backspace)' : 'You are at the top level'} aria-label="Up one level" disabled={last < 1} onClick={onUp}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M6 10.5V2M2.5 5.5 6 2l3.5 3.5" />
        </svg>
      </button>
      {names.map((name, i) => (
        <Fragment key={i}>
          {i === last ? (
            <span className="level on" aria-current="page" title={name}>{name}</span>
          ) : (
            <button className="level" title={`Go to ${name}`} onClick={() => onOpen(i)}>{name}</button>
          )}
          <svg className="level-edge" width="9" height="27" viewBox="0 0 9 27" aria-hidden="true">
            <path d="M0 0 8.5 13.5 0 27" fill="none" stroke="currentColor" />
          </svg>
        </Fragment>
      ))}
    </nav>
  );
}
