import '@xyflow/react/dist/base.css';
import '@abstractify/viewer/styles.css';
import './editor.css';
import { applyTheme } from '@abstractify/viewer/theme';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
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
          <div className="brand">
            <span className="project">{ws.project.name}</span>
          </div>
          <div className="menu-bar" role="menubar" aria-label="Menu">
            {['File', 'Edit', 'View', 'Arrange'].map((m) => (
              <button key={m} className="menu-btn" disabled>
                {m}
              </button>
            ))}
          </div>
          <span className="spacer" style={{ flex: 1 }} />
          <button className={`problems-btn ${problems.length ? '' : 'ok'}`} disabled>
            {problems.length ? `${problems.length} problem${problems.length > 1 ? 's' : ''}` : 'No problems'}
          </button>
        </header>
        <div className="workbench">
          <aside className="explorer" aria-label="Explorer" />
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
          <aside className="properties" aria-label="Properties" />
        </div>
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

// The chosen theme, before the first paint.
applyTheme();
createRoot(document.getElementById('root')!).render(<Root />);
