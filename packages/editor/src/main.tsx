import '@xyflow/react/dist/base.css';
import '@abstractify/viewer/styles.css';
import './editor.css';
import { applyTheme } from '@abstractify/viewer/theme';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useWorkspace } from './workspace';

function Root() {
  const { ws, error } = useWorkspace();
  if (error) return <p className="fatal">{error}</p>;
  if (!ws) return <p className="fatal">Loading project…</p>;
  if (!ws.bundle.diagrams.length) return <p className="fatal">This project has no diagrams. Run `abstractify check` to see why.</p>;
  return <App ws={ws} />;
}

// The chosen theme, before the first paint.
applyTheme();
createRoot(document.getElementById('root')!).render(<Root />);
