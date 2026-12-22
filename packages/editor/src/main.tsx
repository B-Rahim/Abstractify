import '@xyflow/react/dist/base.css';
import '@abstractify/viewer/styles.css';
import './editor.css';
import { applySheet, applyTheme } from '@abstractify/viewer/theme';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Logo } from './MenuBar';
import { ProblemsButton } from './StatusBar';
import { pageText } from './page-kinds';
import { NewPageDialog } from './Pages';
import { useWorkspace, type Workspace } from './workspace';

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
  return (
    <>
      {/* The editor's frame, greyed out: what is there once the first page exists. */}
      <div className="app editor empty-shell">
        <header className="bar">
          <div className="bar-left">
            <Logo />
            <div className="menu-bar" role="menubar" aria-label="Menu">
              {['File', 'Edit', 'View', 'Arrange'].map((m) => (
                <button key={m} className="menu-btn" disabled>
                  {m}
                </button>
              ))}
            </div>
          </div>
          <span className="project">{ws.project.name}</span>
        </header>
        <div className="workbench">
          <aside className="explorer" aria-label="Explorer">
            <h3 className="panel-title">Shapes</h3>
          </aside>
          <div className="center">
            <main className="stage">
              <div className="canvas-empty shell-note" role="status">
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
              </div>
            </main>
          </div>
          <aside className="properties" aria-label="Properties">
            <h3 className="panel-title">Properties</h3>
          </aside>
        </div>
        <footer className="statusbar">
          <span className="s-gap" />
          <ProblemsButton errors={problems.length} />
        </footer>
      </div>
      {asking && (
        <NewPageDialog
          suggest={(k) => (k === 'general' ? 'Main' : k === 'class' ? 'Classes' : 'Sequence')}
          onClose={() => setAsking(false)}
          onCreate={({ title, kind, template }) => {
            setAsking(false);
            ws.addPage(root, pageText(kind, title, template));
          }}
        />
      )}
    </>
  );
}

function Root() {
  const { ws, error } = useWorkspace();
  if (error) return <p className="fatal">{error}</p>;
  if (!ws) return <p className="fatal">Loading project…</p>;
  if (!ws.bundle.diagrams.length) return <EmptyProject ws={ws} />;
  return <App ws={ws} />;
}

// The chosen theme and sheet, before the first paint.
applyTheme();
applySheet();
createRoot(document.getElementById('root')!).render(<Root />);
