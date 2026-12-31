import type { View, ViewerBundle } from '@abstractify/layout';
import { Canvas } from '@abstractify/viewer/canvas';
import { key } from '@abstractify/viewer/data';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { browseFolder, createProject, inOwnWindow, loadPreview, loadRecent, openProject, projectId, showInBrowser, showProject, unpackProject, type RecentProject } from './api';
import type { MenuItem } from './ContextMenu';
import { slug } from './edits';
import { PageChoice, PageIcon } from './Pages';
import { pageText, templateLayout, type PageKind } from './page-kinds';
import { drawShared, readShared, type SharedProject } from './shared';

type Recents = { recent: RecentProject[]; parent: string };

/** The folder a new project called `name` gets in `parent`, written the way that path is. */
export function projectFolder(parent: string, name: string): string {
  const sep = parent.includes('\\') ? '\\' : '/';
  const s = slug(name);
  // An id can't start with a digit or be empty; a folder's name has its own fallback.
  const dir = s === 'item' ? 'project' : s.replace(/^n_(?=\d)/, '').replace(/_/g, '-');
  return `${parent.replace(/[\\/]+$/, '')}${sep}${dir}`;
}

/** Like `projectFolder`, but not one of `taken`: `pump`, `pump-2`, `pump-3`… */
export function freeFolder(parent: string, name: string, taken: string[]): string {
  const base = projectFolder(parent, name);
  const used = new Set(taken.map((f) => f.toLowerCase()));
  let folder = base;
  for (let n = 2; used.has(folder.toLowerCase()); n++) folder = `${base}-${n}`;
  return folder;
}

/** The project in this tab, for the File menu. */
export interface CurrentProject {
  /** Saves what is not saved yet: also before another project takes this tab. */
  save: () => Promise<unknown>;
  /** File > Save. */
  onSave: () => void;
  onShow: () => void;
}

/**
 * New project, Open project, Recent projects, Save, Show in folder and Open in browser
 * for the File menu, and the window that is open.
 */
export function useProjectMenu(current?: CurrentProject, first?: 'open' | 'new'): { items: MenuItem[]; dialog: ReactNode; ask: (which: 'open' | 'new') => void } {
  const [asking, ask] = useState<'open' | 'new' | { file: string; project: SharedProject } | undefined>(first);
  const [list, setList] = useState<Recents>();
  const [error, setError] = useState<string>();
  const load = useCallback(() => {
    loadRecent().then(
      (r) => (setList(r), setError(undefined)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, []);
  // Again when the user comes back: another tab may have opened or created one.
  useEffect(() => {
    load();
    addEventListener('focus', load);
    return () => removeEventListener('focus', load);
  }, [load]);

  const save = useRef(current?.onSave);
  save.current = current?.onSave;
  useEffect(() => {
    // Before the page's own keys, wherever the focus is; the browser's Save page never helps here.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      e.stopPropagation();
      // A field takes what was typed when it is left.
      const at = document.activeElement;
      if ((at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && !at.closest('.dialog, .dsl-editor')) at.blur();
      save.current?.();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, []);

  const show = (id: string) => void Promise.resolve(current?.save()).then(() => showProject(id));
  const open = async (folder: string): Promise<string | undefined> => {
    const r = await openProject(folder);
    if (!r.ok) return r.error;
    show(r.id);
    return undefined;
  };
  const others = (list?.recent ?? []).filter((p) => p.id !== projectId());
  const items: MenuItem[] = [
    { label: 'New project…', run: () => ask('new') },
    { label: 'Open project…', run: () => ask('open') },
    {
      label: 'Recent projects',
      disabled: !others.length,
      // One that is gone by now: the Open window says so.
      items: others.map((p) => ({ label: p.name, run: () => void open(p.folder).then((e) => e && (setError(e), ask('open'))) })),
    },
    { label: 'Save', shortcut: 'Ctrl+S', disabled: !current, run: () => current?.onSave() },
    { label: 'Show in folder', disabled: !current, run: () => current?.onShow() },
    // Only where there is no browser around the page already.
    ...(inOwnWindow() ? [{ label: 'Open in browser', run: () => void Promise.resolve(current?.save()).then(showInBrowser) }] : []),
  ];
  const close = () => (ask(undefined), setError(undefined));
  const dialog =
    asking === 'open' ? (
      <OpenProjectDialog projects={list?.recent} problem={error} onOpen={open} onNew={() => (setError(undefined), ask('new'))} onShared={(file, project) => (setError(undefined), ask({ file, project }))} onClose={close} />
    ) : typeof asking === 'object' && list ? (
      <SharedProjectDialog file={asking.file} project={asking.project} folder={freeFolder(list.parent, asking.project.name, list.recent.map((p) => p.folder))} onCreated={show} onOpen={open} onClose={() => ask('open')} />
    ) : asking === 'new' && list ? (
      <NewProjectDialog parent={list.parent} onCreated={show} onOpen={open} onClose={close} />
    ) : null;
  return { items, dialog, ask };
}

/** The frame of both windows: a click beside it or Escape closes it, Enter does what its main button does. */
export function Dialog({ title, className, onEnter, onClose, children }: { title: string; className: string; onEnter: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className={`dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && (!(e.target instanceof HTMLButtonElement) || e.target.role === 'option')) (e.preventDefault(), onEnter());
        }}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Asks for a folder with the system's window; the button waits while that is open. */
function BrowseButton({ start, onFolder, onError }: { start: string; onFolder: (folder: string) => void; onError: (e: string) => void }) {
  const [waiting, setWaiting] = useState(false);
  return (
    <button
      type="button"
      disabled={waiting}
      onClick={async () => {
        setWaiting(true);
        const r = await browseFolder(start);
        setWaiting(false);
        if (!r.ok) onError(r.error);
        else if (r.folder) onFolder(r.folder);
      }}
    >
      Browse…
    </button>
  );
}

/** The recent projects, with a picture and details of the chosen one (Altium's Open Project). */
function OpenProjectDialog({ projects, problem, onOpen, onNew, onShared, onClose }: { projects?: RecentProject[] | undefined; problem?: string | undefined; onOpen: (folder: string) => Promise<string | undefined>; onNew: () => void; onShared: (file: string, project: SharedProject) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<string>();
  const [error, setError] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const htmlInput = useRef<HTMLInputElement>(null);
  const chosen = projects?.find((p) => p.id === picked) ?? projects?.[0];
  const ready = !!projects;
  useEffect(() => {
    if (ready) (list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list.current)?.focus();
  }, [ready]);
  const open = async (folder: string | undefined) => folder && setError(await onOpen(folder));
  const step = (by: number) => {
    if (!projects || !chosen) return;
    const i = Math.min(projects.length - 1, Math.max(0, projects.indexOf(chosen) + by));
    setPicked(projects[i]!.id);
    (list.current?.children[i] as HTMLElement | undefined)?.focus();
  };
  return (
    <Dialog title="Open project" className="open-project" onEnter={() => void open(chosen?.folder)} onClose={onClose}>
      <div className="project-cols">
        <div className="project-list">
          <div className="panel-title">Recent projects</div>
          <div
            ref={list}
            role="listbox"
            aria-label="Recent projects"
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), step(1));
              if (e.key === 'ArrowUp') (e.preventDefault(), step(-1));
            }}
          >
            {projects?.map((p) => (
              <button key={p.id} role="option" aria-selected={p === chosen} tabIndex={p === chosen ? 0 : -1} className={`project-row${p === chosen ? ' on' : ''}`} title={p.folder} onClick={() => setPicked(p.id)} onDoubleClick={() => void open(p.folder)}>
                <PageIcon kind="general" />
                <span>
                  <span>{p.name}</span>
                  <small>{p.folder}</small>
                </span>
              </button>
            ))}
            {projects && !projects.length && <p className="project-none">None yet. Start with New project, or Browse to the folder of one you have.</p>}
          </div>
        </div>
        {chosen ? <ProjectPreview key={chosen.id} project={chosen} /> : <div className="project-preview" />}
      </div>
      {(error ?? problem) && (
        <p className="dialog-error" role="alert">
          {error ?? problem}
        </p>
      )}
      <div className="dialog-buttons">
        <BrowseButton start={chosen?.folder ?? ''} onFolder={(f) => void open(f)} onError={setError} />
        <button type="button" onClick={() => htmlInput.current?.click()}>
          From HTML file…
        </button>
        <input
          ref={htmlInput}
          type="file"
          accept=".html,.htm,text/html"
          aria-label="HTML file"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const r = readShared(file.name, await file.text());
            if (r.ok) onShared(file.name, r.project);
            else setError(r.error);
          }}
        />
        <button type="button" className="apart" onClick={onNew}>
          New project…
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={!chosen} onClick={() => void open(chosen?.folder)}>
          Open project
        </button>
      </div>
    </Dialog>
  );
}

/** What a page's picture shows: its top level, or the sequence when that is all there is (the level above it only has its frame). */
function pictured(bundle: ViewerBundle, file: string): View | undefined {
  const top = bundle.views[key(file, '')];
  const only = top?.nodes.length === 1 ? top.nodes[0]!.id : undefined;
  const inner = only === undefined ? undefined : bundle.views[key(file, only)];
  return inner?.sequence ? inner : top;
}

/** The project's main page as it is drawn on the canvas, small. */
function Picture({ bundle, error }: { bundle?: ViewerBundle | undefined; error?: string | undefined }) {
  const page = bundle?.diagrams[0];
  const view = bundle && page && pictured(bundle, page.file);
  return (
    <div className="project-picture" inert>
      {view?.nodes.length || view?.sequence ? (
        <div className="canvas-wrap">
          <Canvas bundle={bundle!} view={view} interactive={false} />
        </div>
      ) : (
        <span>{error ?? (bundle ? 'Nothing drawn yet' : '')}</span>
      )}
    </div>
  );
}

/** The picture of a recent project, with its details. */
function ProjectPreview({ project }: { project: RecentProject }) {
  const [shown, setShown] = useState<{ bundle: ViewerBundle; changed: number }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let stale = false;
    loadPreview(project.id).then(
      (r) => !stale && setShown(r),
      (e: unknown) => !stale && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      stale = true;
    };
  }, [project.id]);
  return (
    <div className="project-preview">
      <Picture bundle={shown?.bundle} error={error} />
      <p className="project-name">{project.name}</p>
      <dl>
        <dt>Last changed</dt>
        <dd>{shown?.changed ? new Date(shown.changed).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '–'}</dd>
        <dt>Pages</dt>
        <dd>{shown?.bundle.diagrams.length ?? '–'}</dd>
        <dt>Folder</dt>
        <dd>{project.folder}</dd>
      </dl>
    </div>
  );
}

/** A project someone sent as an HTML file: what it is, and where this computer's copy goes. */
function SharedProjectDialog({ file, project, folder: free, onCreated, onOpen, onClose }: { file: string; project: SharedProject; folder: string; onCreated: (id: string) => void; onOpen: (folder: string) => Promise<string | undefined>; onClose: () => void }) {
  const [bundle, setBundle] = useState<ViewerBundle>();
  const [undrawn, setUndrawn] = useState<string>();
  // Once: the list of projects may load again while this is open.
  const [folder, setFolder] = useState(free);
  const [error, setError] = useState<{ text: string; exists?: boolean }>();
  const [busy, setBusy] = useState(false);
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => main.current?.focus(), []);
  useEffect(() => {
    drawShared(project).then(setBundle, () => setUndrawn('No picture'));
  }, [project]);
  const ready = !!folder.trim() && !busy;
  const create = async () => {
    if (!ready) return;
    setBusy(true);
    const r = await unpackProject(folder.trim(), project);
    setBusy(false);
    if (r.ok) onCreated(r.id);
    else setError({ text: r.error, ...(r.exists ? { exists: true } : {}) });
  };
  return (
    <Dialog title="Open project from HTML file" className="shared-project" onEnter={() => void create()} onClose={onClose}>
      <div className="project-preview">
        <Picture bundle={bundle} error={undrawn} />
        <p className="project-name">{project.name}</p>
        <dl>
          <dt>File</dt>
          <dd>{file}</dd>
          <dt>Pages</dt>
          <dd>{bundle?.diagrams.length ?? '–'}</dd>
        </dl>
      </div>
      <FolderField folder={folder} onType={setFolder} start={folder} onFolder={(f) => setFolder(projectFolder(f, project.name))} onChange={() => setError(undefined)} onError={(text) => setError({ text })} />
      <p className="dialog-note">You get your own copy in this folder. The HTML file is not changed.</p>
      <CreateError error={error} onOpen={async () => { const e = await onOpen(folder.trim()); if (e) setError({ text: e }); }} />
      <div className="dialog-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button ref={main} type="button" className="primary" disabled={!ready} onClick={() => void create()}>
          Create project
        </button>
      </div>
    </Dialog>
  );
}

/** Where a new project goes, with the system's folder window beside it. */
function FolderField({ folder, start, onType, onFolder, onChange, onError }: { folder: string; start: string; onType: (folder: string) => void; onFolder: (parent: string) => void; onChange: () => void; onError: (e: string) => void }) {
  return (
    <div className="folder-field">
      <label className="dialog-q">
        Project folder
        <input value={folder} spellCheck={false} onChange={(e) => (onType(e.target.value), onChange())} />
      </label>
      <BrowseButton start={start} onFolder={(f) => (onFolder(f), onChange())} onError={onError} />
    </div>
  );
}

/** Why a project was not created; one that is there already can be opened. */
function CreateError({ error, onOpen }: { error: { text: string; exists?: boolean } | undefined; onOpen: () => void }) {
  if (!error) return null;
  return (
    <p className="dialog-error" role="alert">
      {error.text}{' '}
      {error.exists && (
        <button type="button" onClick={onOpen}>
          Open it
        </button>
      )}
    </p>
  );
}

/** New page's window, for a project: also asks where it goes. */
function NewProjectDialog({ parent, onCreated, onOpen, onClose }: { parent: string; onCreated: (id: string) => void; onOpen: (folder: string) => Promise<string | undefined>; onClose: () => void }) {
  const [kind, setKind] = useState<PageKind>('general');
  const [template, setTemplate] = useState(false);
  const [name, setName] = useState('My system');
  const [where, setWhere] = useState(parent);
  /** The folder once typed by hand; until then it follows the name. */
  const [typed, setTyped] = useState<string>();
  const [error, setError] = useState<{ text: string; exists?: boolean }>();
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.select(), []);
  const folder = typed ?? projectFolder(where, name);
  const ready = !!name.trim() && !!folder.trim() && !busy;
  const create = async () => {
    if (!ready) return;
    setBusy(true);
    const text = pageText(kind, name.trim(), template);
    const r = await createProject(name.trim(), folder.trim(), text, template ? await templateLayout(text) : undefined);
    setBusy(false);
    if (r.ok) onCreated(r.id);
    else setError({ text: r.error, ...(r.exists ? { exists: true } : {}) });
  };
  return (
    <Dialog title="New project" className="new-page" onEnter={() => void create()} onClose={onClose}>
      <PageChoice what="project" kind={kind} onKind={setKind} template={template} onTemplate={setTemplate} />
      <label className="dialog-q">
        Project name
        <input ref={nameRef} value={name} onChange={(e) => (setName(e.target.value), setError(undefined))} />
      </label>
      <FolderField folder={folder} onType={setTyped} start={where} onFolder={(f) => (setWhere(f), setTyped(undefined))} onChange={() => setError(undefined)} onError={(text) => setError({ text })} />
      <CreateError error={error} onOpen={async () => { const e = await onOpen(folder.trim()); if (e) setError({ text: e }); }} />
      <div className="dialog-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={!ready} onClick={() => void create()}>
          Create project
        </button>
      </div>
    </Dialog>
  );
}
