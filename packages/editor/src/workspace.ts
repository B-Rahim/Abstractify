import { buildProject, type Diagnostic, type Project, type SourceFile } from '@abstractify/core';
import { buildBundle, type Sidecar, type ViewerBundle } from '@abstractify/layout';
import { useEffect, useRef, useState } from 'react';
import { loadSnapshot, watchChanges, writeFile, type Snapshot } from './api';

/** Layout sidecar of a diagram file: `system.abs` → `system.layout.json` (as the CLI names it). */
export const sidecarFile = (file: string) => file.replace(/\.abs$/, '') + '.layout.json';

export interface Workspace {
  project: Project;
  bundle: ViewerBundle;
  /** Problems in the files as they are now (the bundle may be an older, valid state). */
  diagnostics: Diagnostic[];
  /** Files whose syntax is broken: the canvas shows their last valid state. */
  stale: string[];
  /** The server's event stream is connected. */
  live: boolean;
  /** Last thing that happened, for the status line. */
  status: string;
}

/**
 * Loads the project from `abstractify serve`, builds and lays it out in the
 * browser, saves layout changes, and follows changes made on disk by others.
 */
export function useWorkspace(): { ws?: Workspace; error?: string } {
  const [ws, setWs] = useState<Workspace>();
  const [error, setError] = useState<string>();
  const state = useRef<{ snap: Snapshot; files: Map<string, string>; sidecars: Record<string, unknown>; last?: { project: Project; bundle: ViewerBundle }; gen: number }>(undefined);
  const live = useRef(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;

    const rebuild = async (status: string) => {
      const s = state.current!;
      const gen = ++s.gen;
      const files: SourceFile[] = [...s.files].map(([file, text]) => ({ file, text }));
      const project = buildProject({ ...s.snap.project, files });
      const broken = [...new Set(project.diagnostics.filter((d) => d.code === 'syntax').map((d) => d.span.file))];
      if (broken.length && s.last) {
        // Keep showing the last valid state until the text parses again.
        setWs({ ...s.last, diagnostics: project.diagnostics, stale: broken, live: live.current, status: `${broken.join(', ')} has a syntax error` });
        return;
      }
      const { bundle, sidecars } = await buildBundle(project, s.sidecars as Record<string, Sidecar | undefined>);
      if (cancelled || gen !== s.gen) return; // a newer rebuild started
      for (const [file, sc] of Object.entries(sidecars)) {
        if (JSON.stringify(s.sidecars[file]) === JSON.stringify(sc)) continue;
        s.sidecars[file] = sc;
        void writeFile(sidecarFile(file), JSON.stringify(sc, null, 1) + '\n', null);
      }
      s.last = { project, bundle };
      setWs({ project, bundle, diagnostics: project.diagnostics, stale: broken, live: live.current, status });
    };

    void (async () => {
      try {
        const snap = await loadSnapshot();
        if (cancelled) return;
        state.current = { snap, files: new Map(snap.project.files.map((f) => [f.file, f.text])), sidecars: { ...snap.sidecars }, gen: 0 };
        await rebuild('loaded');
        stop = watchChanges(
          (c) => {
            const s = state.current!;
            if (c.file === 'abstractify.yml') {
              // Settings changed: start over from the server.
              location.reload();
              return;
            }
            if (c.text === null) s.files.delete(c.file);
            else s.files.set(c.file, c.text);
            if (c.version) s.snap.versions[c.file] = c.version;
            void rebuild(`${c.file} changed on disk`);
          },
          (ok) => {
            live.current = ok;
            setWs((w) => (w ? { ...w, live: ok } : w));
          },
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return ws ? { ws } : error ? { error } : {};
}
