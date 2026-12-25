import '@xyflow/react/dist/base.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadBundle } from './data';
import { applyTheme } from './theme';

// The chosen theme, before the first paint.
applyTheme();

const root = createRoot(document.getElementById('root')!);
loadBundle()
  .then((bundle) => {
    if (!bundle.diagrams.length) throw new Error('This project has no diagrams. Run `abstract check` to see why.');
    root.render(<App bundle={bundle} />);
  })
  .catch((e: unknown) => root.render(<p className="fatal">{e instanceof Error ? e.message : String(e)}</p>));
