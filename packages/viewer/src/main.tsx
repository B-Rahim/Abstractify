import '@xyflow/react/dist/base.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadBundle } from './data';

const root = createRoot(document.getElementById('root')!);
loadBundle()
  .then((bundle) => root.render(<App bundle={bundle} />))
  .catch((e: unknown) => root.render(<p className="fatal">{e instanceof Error ? e.message : String(e)}</p>));
