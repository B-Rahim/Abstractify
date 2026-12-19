import '@xyflow/react/dist/base.css';
import '@abstractify/viewer/styles.css';
import './editor.css';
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

createRoot(document.getElementById('root')!).render(<Root />);
