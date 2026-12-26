import '@xyflow/react/dist/base.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadBundle } from './data';
import { servePictures } from './PicturePage';
import { applyTheme } from './theme';

// The chosen theme, before the first paint.
applyTheme();

const host = document.getElementById('root')!;
const root = createRoot(host);
const pictures = location.search === '?pictures';
// Pictures are for paper and other documents: always light, whatever this computer has.
if (pictures) applyTheme('light');
loadBundle()
  .then((bundle) => {
    if (!bundle.diagrams.length) throw new Error('This project has no diagrams. Run `abstract check` to see why.');
    if (pictures) servePictures(root, host, bundle);
    else root.render(<App bundle={bundle} />);
  })
  .catch((e: unknown) => root.render(<p className="fatal">{e instanceof Error ? e.message : String(e)}</p>));
