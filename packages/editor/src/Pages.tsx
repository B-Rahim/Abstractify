import { pageGroups, pageRows } from '@abstractify/viewer/pages';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { PAGE_KINDS, type PageKind } from './page-kinds';

export interface PageTab {
  file: string;
  title: string;
  kind: PageKind;
  main: boolean;
}

/** What can be done with a page: the same menu on its tab and in the Pages panel. */
export interface PageActions {
  onOpen: (file: string) => void;
  onRename: (file: string, title: string) => void;
  onDuplicate: (file: string) => void;
  onDelete: (file: string) => void;
  editable: boolean;
}

const changeItems = (p: PageTab, a: PageActions, rename: () => void): MenuItem[] => [
  { label: 'Rename…', disabled: !a.editable, run: rename },
  { label: 'Duplicate', disabled: !a.editable, run: () => a.onDuplicate(p.file) },
];
const deleteItem = (p: PageTab, a: PageActions): MenuItem => ({ label: 'Delete page…', disabled: !a.editable, run: () => a.onDelete(p.file) });

/**
 * The tabs under the canvas: the pages that are open (ADR-0045). Click to go to
 * one, double-click to rename it, right-click for more. The X, or a click with
 * the wheel, closes the tab; the page stays in the Pages panel.
 */
export function PagesBar({
  pages,
  current,
  onNew,
  onClose,
  renameRequest,
  ...actions
}: PageActions & {
  /** The open ones, in the order they were opened. */
  pages: PageTab[];
  current: string;
  onNew: () => void;
  onClose: (files: string[]) => void;
  /** File > Rename page: rename this page's tab in place (a new `n` each time). */
  renameRequest?: { file: string; n: number } | undefined;
}) {
  const { editable, onOpen, onRename } = actions;
  const [renaming, setRenaming] = useState<string>();
  useEffect(() => {
    if (renameRequest && editable) setRenaming(renameRequest.file);
  }, [renameRequest, editable]);
  const [menu, setMenu] = useState<{ file: string; screen: { x: number; y: number } }>();
  const page = menu && pages.find((p) => p.file === menu.file);
  const strip = useRef<HTMLDivElement>(null);
  // The open page's tab stays in sight when there are more tabs than room.
  // (In braces: newer browsers return a promise from scrollIntoView, and React would take it for a cleanup.)
  useEffect(() => {
    strip.current?.querySelector('.page-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current, pages.length]);
  // Something has to be on the canvas: the last tab stays.
  const closable = pages.length > 1;
  const items: MenuItem[] = page
    ? [
        { label: 'Close', disabled: !closable, run: () => onClose([page.file]) },
        { label: 'Close others', disabled: !closable, run: () => onClose(pages.map((p) => p.file).filter((f) => f !== page.file)) },
        'separator',
        ...changeItems(page, actions, () => setRenaming(page.file)),
        'separator',
        deleteItem(page, actions),
      ]
    : [];
  return (
    <nav className="pages-bar" aria-label="Open pages">
      <div
        ref={strip}
        className="page-tabs"
        role="tablist"
        // A mouse wheel scrolls the tabs sideways.
        onWheel={(e) => strip.current && Math.abs(e.deltaY) > Math.abs(e.deltaX) && (strip.current.scrollLeft += e.deltaY)}
      >
        {pages.map((p) => (
          <div
            key={p.file}
            role="tab"
            aria-selected={p.file === current}
            className={`page-tab${p.file === current ? ' on' : ''}${closable ? ' can-close' : ''}`}
            title={`${p.title} · ${p.file}${p.main ? ' · main page' : ''}\nDouble-click to rename, right-click for more`}
            onClick={() => p.file !== current && onOpen(p.file)}
            onDoubleClick={() => editable && setRenaming(p.file)}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && closable && onClose([p.file])}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ file: p.file, screen: { x: e.clientX, y: e.clientY } });
            }}
          >
            <PageIcon kind={p.kind} />
            {renaming === p.file ? (
              <RenameField value={p.title} onDone={(t) => (setRenaming(undefined), renamed(p, t, onRename))} />
            ) : (
              <span className="page-title">{p.title}</span>
            )}
            {closable && (
              <button className="page-x" title="Close this tab. The page stays in Pages" aria-label={`Close ${p.title}`} onClick={(e) => (e.stopPropagation(), onClose([p.file]))} onDoubleClick={(e) => e.stopPropagation()}>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="m2 2 6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>
        ))}
      </div>
      {editable && (
        <button className="page-add" title="New page" aria-label="New page" onClick={onNew}>
          +
        </button>
      )}
      {menu && <ContextMenu items={items} screen={menu.screen} onClose={() => setMenu(undefined)} />}
    </nav>
  );
}

const renamed = (p: PageTab, title: string | undefined, onRename: PageActions['onRename']) => {
  if (title !== undefined && title.trim() && title.trim() !== p.title) onRename(p.file, title.trim());
};

/** The kinds of page each folder holds, for its "New …" commands. */
const FOLDER_KINDS: Record<string, PageKind[]> = { Architecture: ['general'], Flows: ['flowchart', 'sequence'], Classes: ['class'], Entities: ['entity'] };

/**
 * Every page of the project, in folders by kind, as in an exported project
 * (ADR-0045): click to open one, double-click to rename it, right-click for
 * more; right-click a folder for a new page of its kind.
 */
export function PageTree({ diagrams, pages, current, onNew, ...actions }: PageActions & { diagrams: Parameters<typeof pageGroups>[0]; pages: PageTab[]; current: string; onNew: (kind: PageKind) => void }) {
  const { editable, onOpen, onRename } = actions;
  const [find, setFind] = useState('');
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string>();
  const [menu, setMenu] = useState<{ items: MenuItem[]; screen: { x: number; y: number } }>();
  const body = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => pageGroups(diagrams), [diagrams]);
  const home = groups.find((g) => g.pages.some((d) => d.file === current))?.label;
  // The page on the canvas is in sight here: its folder opens, and its row scrolls in.
  useEffect(() => {
    if (home) setShut((s) => (s[home] ? { ...s, [home]: false } : s));
  }, [current, home]);
  useEffect(() => {
    body.current?.querySelector('.page-row.selected')?.scrollIntoView({ block: 'nearest' });
  }, [current, home]);
  const shown = groups.map((g) => ({ label: g.label, rows: pageRows(g, find) })).filter((g) => g.rows.length);
  const open = (file: string) => (setFind(''), file !== current && onOpen(file));
  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => (e.preventDefault(), setMenu({ items, screen: { x: e.clientX, y: e.clientY } }));
  return (
    <div className="section-body page-tree" ref={body}>
      <input
        className="icon-search"
        type="search"
        placeholder="Find a page…"
        aria-label="Find a page"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          const first = shown[0]?.rows[0];
          if (e.key === 'Enter' && find.trim() && first) open(first.file);
          else if (e.key === 'Escape') setFind('');
        }}
      />
      {shown.map((g) => {
        const isOpen = !!find.trim() || !shut[g.label];
        return (
          <section key={g.label} className={isOpen ? 'open' : ''}>
            <h4>
              <button
                className="section-toggle"
                aria-expanded={isOpen}
                onClick={() => setShut((s) => ({ ...s, [g.label]: isOpen }))}
                onContextMenu={(e) => openMenu(e, FOLDER_KINDS[g.label]!.map((k) => ({ label: `New ${KIND_WORDS[k]}…`, disabled: !editable, run: () => onNew(k) })))}
              >
                <span className="chevron" aria-hidden="true" />
                {g.label}
                <span className="page-count">{g.rows.length}</span>
              </button>
            </h4>
            {isOpen && (
              <ul aria-label={g.label}>
                {g.rows.map((r) => {
                  const p = pages.find((x) => x.file === r.file);
                  if (!p) return null;
                  return (
                    <li key={r.file} className={`t-row page-row${r.detail ? ' detail' : ''}${r.file === current ? ' selected' : ''}`}>
                      {renaming === r.file ? (
                        <RenameField value={p.title} onDone={(t) => (setRenaming(undefined), renamed(p, t, onRename))} />
                      ) : (
                        <button
                          className="t-label"
                          title={`${p.title} · ${p.file}${p.main ? ' · main page' : ''}`}
                          aria-current={r.file === current ? 'page' : undefined}
                          onClick={() => open(r.file)}
                          onDoubleClick={() => editable && setRenaming(r.file)}
                          onContextMenu={(e) => openMenu(e, [{ label: 'Open', run: () => open(r.file) }, 'separator', ...changeItems(p, actions, () => setRenaming(r.file)), 'separator', deleteItem(p, actions)])}
                        >
                          <PageIcon kind={p.kind} />
                          <span className="t-name">{r.label}</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {!shown.length && <p className="library-hint">No page matches “{find.trim()}”</p>}
      {menu && <ContextMenu items={menu.items} screen={menu.screen} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

const KIND_WORDS: Record<PageKind, string> = { general: 'general page', flowchart: 'flowchart', class: 'class diagram', entity: 'entity page', sequence: 'sequence diagram' };

function RenameField({ value, onDone }: { value: string; onDone: (v: string | undefined) => void }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (v: string | undefined) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  useEffect(() => {
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="page-rename"
      aria-label="Page name"
      value={text}
      size={Math.max(6, text.length)}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(text);
        if (e.key === 'Escape') finish(undefined);
      }}
      onBlur={() => finish(text)}
    />
  );
}

/** A small picture of each page type. */
export function PageIcon({ kind, big }: { kind: PageKind; big?: boolean }) {
  const s = big ? 64 : 15;
  return (
    <svg className="page-icon" width={s} height={s} viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={big ? 1.3 : 2.2} strokeLinejoin="round" strokeLinecap="round">
      {kind === 'general' && (
        <>
          <rect x="2" y="5" width="11" height="8" rx="1.5" />
          <rect x="19" y="19" width="11" height="8" rx="1.5" />
          <path d="M13 9h5v10" />
          <path d="M15.5 16.5 18 19l2.5-2.5" />
        </>
      )}
      {kind === 'flowchart' && (
        <>
          <rect x="9" y="2" width="14" height="7" rx="3.5" />
          <path d="M16 9v4M16 13l7 5-7 5-7-5z" />
          <path d="M9 18H4v5M23 18h5v5" />
          <rect x="1" y="23" width="8" height="6" rx="1" />
          <rect x="23" y="23" width="8" height="6" rx="1" />
        </>
      )}
      {kind === 'class' && (
        <>
          <rect x="6" y="3" width="20" height="26" rx="1" />
          <path d="M6 10h20M6 19h20" />
          <path d="M9 13.5h10M9 22.5h12M9 25.5h8" strokeWidth="1" />
        </>
      )}
      {kind === 'entity' && (
        <>
          <rect x="1" y="3" width="12" height="13" rx="1" />
          <rect x="19" y="16" width="12" height="13" rx="1" />
          <path d="M1 7.5h12M19 20.5h12" />
          <path d="M7 16v8h12M15 24l4-3M15 24l4 3M4.5 19h5" strokeWidth={big ? 1.3 : 1.8} />
        </>
      )}
      {kind === 'sequence' && (
        <>
          <rect x="2" y="2" width="10" height="6" rx="1" />
          <rect x="20" y="2" width="10" height="6" rx="1" />
          <path d="M7 8v22M25 8v22" strokeDasharray="2 2" />
          <path d="M7 15h17M21.5 12.5 24 15l-2.5 2.5" />
          <path d="M25 23H8" strokeDasharray="2 1.6" />
          <path d="M10.5 20.5 8 23l2.5 2.5" />
        </>
      )}
    </svg>
  );
}

/** What New page and New project both ask: the kind, with pictures, and blank or a small example. */
export function PageChoice({ what, kind, onKind, template, onTemplate }: { what: 'page' | 'project'; kind: PageKind; onKind: (k: PageKind) => void; template: boolean; onTemplate: (t: boolean) => void }) {
  return (
    <>
      <p className="dialog-q">What kind of {what}?</p>
      <div className="page-kinds" role="radiogroup" aria-label={`Kind of ${what}`}>
        {PAGE_KINDS.map((k) => (
          <button key={k.kind} role="radio" aria-checked={kind === k.kind} className={`page-kind${kind === k.kind ? ' on' : ''}`} onClick={() => onKind(k.kind)}>
            <PageIcon kind={k.kind} big />
            <b>{k.label}</b>
            <span>{k.hint}</span>
          </button>
        ))}
      </div>
      <p className="dialog-q">Start from</p>
      <div className="page-start" role="radiogroup" aria-label="Start from">
        <button role="radio" aria-checked={!template} className={!template ? 'on' : ''} onClick={() => onTemplate(false)}>
          <b>Blank {what}</b>
          <span>An empty canvas</span>
        </button>
        <button role="radio" aria-checked={template} className={template ? 'on' : ''} onClick={() => onTemplate(true)}>
          <b>Example</b>
          <span>A small ready-made {kind === 'general' || kind === 'entity' ? 'diagram' : PAGE_KINDS.find((k) => k.kind === kind)!.label.toLowerCase()} to change</span>
        </button>
      </div>
    </>
  );
}

/**
 * The window a new page starts from: its name, what kind of page it is (with
 * pictures), and whether to start blank or from a small example.
 */
export function NewPageDialog({ suggest, first = 'general', onCreate, onClose }: { /** The kind chosen when it opens. */ first?: PageKind; suggest: (kind: PageKind) => string; onCreate: (p: { title: string; kind: PageKind; template: boolean }) => void; onClose: () => void }) {
  const [kind, setKind] = useState<PageKind>(first);
  const [template, setTemplate] = useState(false);
  const [title, setTitle] = useState(() => suggest(first));
  const [touched, setTouched] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameRef.current?.select();
  }, []);
  const pick = (k: PageKind) => {
    setKind(k);
    if (!touched) setTitle(suggest(k));
  };
  const create = () => title.trim() && onCreate({ title: title.trim(), kind, template });
  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog new-page"
        role="dialog"
        aria-modal="true"
        aria-label="New page"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) create();
        }}
      >
        <h2>New page</h2>
        <PageChoice what="page" kind={kind} onKind={pick} template={template} onTemplate={setTemplate} />
        <label className="dialog-q">
          Name
          <input
            ref={nameRef}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTouched(true);
            }}
          />
        </label>
        <div className="dialog-buttons">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!title.trim()} onClick={create}>
            Create page
          </button>
        </div>
      </div>
    </div>
  );
}

/** Asks before a page is deleted: it cannot be undone. */
export function ConfirmDialog({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => void; onClose: () => void }) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yes.current?.focus();
  }, []);
  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={title} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && onClose())}>
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="dialog-buttons">
          <button onClick={onClose}>Cancel</button>
          <button ref={yes} className="danger" onClick={onYes}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}
