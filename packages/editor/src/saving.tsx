import { useCallback, useEffect, useState } from 'react';
import { showFolder } from './api';
import type { ModelState } from './model';
import type { CurrentProject } from './projects';
import type { Workspace } from './workspace';

/** What just happened, for the status bar: shown for a moment in place of "All changes saved". */
export type Note = { text: string; bad?: boolean };

/** File > Save and Show in folder, and what they say in the status bar. */
export function useSaving(ws: Workspace): { current: CurrentProject; note: Note | undefined; say: (note: Note) => void } {
  const [note, setNote] = useState<Note>();
  const say = useCallback((n: Note) => setNote({ ...n }), []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(undefined), 5000);
    return () => clearTimeout(t);
  }, [note]);
  const current: CurrentProject = {
    save: ws.saveNow,
    onSave: () => void ws.saveNow().then((e) => say(e ? { text: `Not saved: ${e}`, bad: true } : { text: `Saved in ${ws.folder}` })),
    onShow: () => void showFolder().then((r) => !r.ok && say({ text: r.error, bad: true })),
  };
  return { current, note, say };
}

/** Whether the project is saved, always in sight: it saves itself, and nothing else would say so. */
export function SaveState({ save, note }: { save: ModelState['save']; note: Note | undefined }) {
  const failed = save.state === 'failed';
  const text = failed ? `Not saved: ${save.error}` : (note?.text ?? (save.state === 'saving' ? 'Saving…' : 'All changes saved'));
  return (
    <span className={`s-save${failed || note?.bad ? ' bad' : note ? ' note' : ''}`} role="status" title={text}>
      <span className="status-text">{text}</span>
    </span>
  );
}
