import { useEffect, useRef, useState } from 'react';
import { Dialog } from './projects';

/** File > Export as HTML: the file's name, and whether the project goes with it. `onExport` answers why it did not work, if it didn't. */
export function ExportHtmlDialog({ name: first, onExport, onClose }: { name: string; onExport: (name: string, include: boolean) => Promise<string | undefined>; onClose: () => void }) {
  const [name, setName] = useState(first);
  const [include, setInclude] = useState(true);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    // The name without its ending, as Windows selects it.
    input.current?.setSelectionRange(0, first.replace(/\.html$/, '').length);
  }, [first]);
  const ready = !!name.trim() && !busy;
  const run = async () => {
    if (!ready) return;
    setBusy(true);
    const e = await onExport(/\.html?$/i.test(name.trim()) ? name.trim() : `${name.trim()}.html`, include);
    setBusy(false);
    if (e) setError(e);
    else onClose();
  };
  return (
    <Dialog title="Export as HTML" className="export-html" onEnter={() => void run()} onClose={onClose}>
      <p className="dialog-note">One file with every page. It opens in any browser, also without Abstractify or internet.</p>
      <label className="dialog-tick">
        <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
        <span>
          <b>Include the project</b>
          <small>{include ? 'Anyone can view it. Someone with Abstractify can also open it and edit their own copy.' : 'For viewing only. It can’t be opened as a project again.'}</small>
        </span>
      </label>
      <label className="dialog-q">
        File name
        <input ref={input} value={name} spellCheck={false} onChange={(e) => (setName(e.target.value), setError(undefined))} />
      </label>
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={!ready} onClick={() => void run()}>
          Export
        </button>
      </div>
    </Dialog>
  );
}
