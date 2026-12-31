import '@xyflow/react/dist/base.css';
import '@abstractify/viewer/styles.css';
import './editor.css';
import { applySheet, applyTheme, getSheet, isDark, onThemeChange, setLook, setSheet } from '@abstractify/viewer/theme';
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { noProject, stayOpen } from './api';
import { LookButtons } from './LookButtons';
import { Logo, MenuBar, type Menu } from './MenuBar';
import { ProblemsButton } from './StatusBar';
import { PAGE_NAMES, pageText, templateLayout } from './page-kinds';
import { NewPageDialog } from './Pages';
import { useProjectMenu } from './projects';
import { SaveState, useSaving } from './saving';
import { PanelButtons, useSidePanels } from './SidePanels';
import { useWorkspace, type Workspace } from './workspace';

/** The editor's frame, greyed out: what is there once a page is. Its File menu opens and creates projects. */
function Shell({ file, note, errors, status }: { file: Menu['items']; note: ReactNode; errors?: number; status?: ReactNode }) {
  const sidePanels = useSidePanels();
  const [dark, setDark] = useState(isDark);
  const [sheet, setSheetState] = useState(getSheet);
  useEffect(() => onThemeChange(() => setDark(isDark())), []);
  const toggleSheet = () => {
    const next = sheet === 'dark' ? 'light' : 'dark';
    setSheet(next);
    setSheetState(next);
  };
  return (
    <div className="app editor empty-shell">
      <header className="bar">
        <div className="bar-left">
          <Logo />
          <MenuBar menus={[{ name: 'File', items: file }]} />
          {['Edit', 'View', 'Arrange'].map((m) => (
            <button key={m} className="menu-btn" disabled>
              {m}
            </button>
          ))}
        </div>
        <div className="bar-right">
          <LookButtons dark={dark} onDark={() => setSheetState(setLook(dark ? 'light' : 'dark'))} sheet={sheet} onSheet={toggleSheet} />
          <PanelButtons {...sidePanels} />
        </div>
      </header>
      <div className={sidePanels.className}>
        <aside className="explorer" aria-label="Explorer">
          <h3 className="panel-title">Shapes</h3>
        </aside>
        <div className="center">
          <main className="stage">
            <div className="canvas-empty shell-note" role="status">
              {note}
            </div>
          </main>
        </div>
        <aside className="properties" aria-label="Properties">
          <h3 className="panel-title">Properties</h3>
        </aside>
      </div>
      <footer className="statusbar">
        {status}
        <span className="s-gap" />
        {errors !== undefined && <ProblemsButton errors={errors} />}
      </footer>
    </div>
  );
}

/** What the program's icon opens: no project yet, and the window to choose or create one. */
function StartWindow() {
  const projects = useProjectMenu(undefined, 'open');
  useEffect(stayOpen, []);
  return (
    <>
      <Shell
        file={() => projects.items}
        status={<span>No project open</span>}
        note={
          <>
            <b>No project is open.</b> <button onClick={() => projects.ask('open')}>Open project…</button> <button onClick={() => projects.ask('new')}>New project…</button>
          </>
        }
      />
      {projects.dialog}
    </>
  );
}

/**
 * A project with no diagram yet (an empty folder): opens the New page window
 * straight away, as if the first page were being added; its file is the
 * project's main page.
 */
function EmptyProject({ ws }: { ws: Workspace }) {
  const root = ws.project.root;
  const problems = ws.diagnostics.filter((d) => d.severity === 'error' && d.code !== 'missing-root');
  const canCreate = !ws.fileNames().includes(root);
  const [asking, setAsking] = useState(canCreate);
  const saving = useSaving(ws);
  const projects = useProjectMenu(saving.current);
  return (
    <>
      <Shell
        file={() => [...projects.items, 'separator', { label: 'New page…', disabled: !canCreate, run: () => setAsking(true) }]}
        errors={problems.length}
        status={<SaveState save={ws.save} note={saving.note} />}
        note={
          <>
            <b>This project has no diagrams yet.</b>
            {canCreate && (
              <>
                {' '}
                <button onClick={() => setAsking(true)}>New diagram…</button>
              </>
            )}
            {problems.length > 0 && (
              <ul>
                {problems.map((d, i) => (
                  <li key={i}>{d.message}</li>
                ))}
              </ul>
            )}
          </>
        }
      />
      {projects.dialog}
      {asking && (
        <NewPageDialog
          suggest={(k) => (k === 'general' ? 'Main' : PAGE_NAMES[k])}
          onClose={() => setAsking(false)}
          onCreate={({ title, kind, template }) => {
            setAsking(false);
            const text = pageText(kind, title, template);
            if (template) void templateLayout(text).then((layout) => ws.addPage(root, text, layout));
            else ws.addPage(root, text);
          }}
        />
      )}
    </>
  );
}

function Project() {
  const { ws, error } = useWorkspace();
  const name = ws?.project.name;
  // Several projects can be open, each in its own tab.
  useEffect(() => {
    if (name) document.title = `${name} - Abstractify`;
  }, [name]);
  if (error) return <p className="fatal">{error}</p>;
  if (!ws) return <p className="fatal">Loading project…</p>;
  if (!ws.bundle.diagrams.length) return <EmptyProject ws={ws} />;
  return <App ws={ws} />;
}

// The chosen theme and sheet, before the first paint.
applyTheme();
applySheet();
createRoot(document.getElementById('root')!).render(noProject() ? <StartWindow /> : <Project />);
