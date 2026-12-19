import { buildProject, type Diagnostic, type Project, type SourceFile } from '@abstractify/core';
import { buildBundle, type Sidecar, type ViewerBundle } from '@abstractify/layout';
import { useEffect, useRef, useState } from 'react';
import { loadSnapshot, watchChanges, writeFile, type Change, type Snapshot } from './api';

/** Layout sidecar of a diagram file: `system.abs` → `system.layout.json` (as the CLI names it). */
export const sidecarFile = (file: string) => file.replace(/\.abs$/, '') + '.layout.json';
const diagramOf = (sidecar: string) => sidecar.replace(/\.layout\.json$/, '.abs');

export interface Workspace {
  project: Project;
  bundle: ViewerBundle;
  /** Problems in the files as they are now (the bundle may be an older, valid state). */
  diagnostics: Diagnostic[];
  /** Files whose syntax is broken: the canvas may show an older state of them. */
  stale: string[];
  /** Why the project settings could not be read, if they could not. */
  configError?: string;
  /** The server's event stream is connected. */
  live: boolean;
  /** Last thing that happened, for the status line. */
  status: string;
}

/**
 * Layouts worth saving after a rebuild: changed ones, of files that parse. A
 * file with a syntax error is laid out from a partial parse; saving that would
 * drop the views (and pins) of everything the parser missed.
 */
export function sidecarsToSave(stored: Record<string, unknown>, laidOut: Record<string, Sidecar>, broken: readonly string[]): [string, Sidecar][] {
  return Object.entries(laidOut).filter(([file, sc]) => !broken.includes(file) && JSON.stringify(stored[file]) !== JSON.stringify(sc));
}

interface State {
  snap: Snapshot;
  files: Map<string, string>;
  sidecars: Record<string, unknown>;
  last?: { project: Project; bundle: ViewerBundle };
  gen: number;
}

/**
 * Loads the project from `abstractify serve`, builds and lays it out in the
 * browser, saves layout changes, and follows changes made by others.
 */
export function useWorkspace(): { ws?: Workspace; error?: string } {
  const [ws, setWs] = useState<Workspace>();
  const [error, setError] = useState<string>();
  const state = useRef<State>(undefined);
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
      const configError = s.snap.configError;
      if (broken.length && s.last) {
        // Keep showing the last valid state until the text parses again.
        setWs({ ...s.last, diagnostics: project.diagnostics, stale: broken, ...(configError ? { configError } : {}), live: live.current, status: `${broken.join(', ')} has a syntax error` });
        return;
      }
      const { bundle, sidecars } = await buildBundle(project, s.sidecars as Record<string, Sidecar | undefined>);
      if (cancelled || gen !== s.gen) return; // a newer rebuild started
      for (const [file, sc] of sidecarsToSave(s.sidecars, sidecars, broken)) {
        void writeFile(sidecarFile(file), JSON.stringify(sc, null, 1) + '\n', null).then((r) => {
          if (r.ok) s.sidecars[file] = sc;
          else setWs((w) => (w ? { ...w, status: `could not save the layout of ${file}` } : w));
        });
      }
      s.last = { project, bundle };
      setWs({ project, bundle, diagnostics: project.diagnostics, stale: broken, ...(configError ? { configError } : {}), live: live.current, status });
    };

    /** (Re)loads everything from the server: at start, after settings change or a lost connection. */
    const load = async (status: string) => {
      const snap = await loadSnapshot();
      if (cancelled) return;
      const last = state.current?.last;
      state.current = { snap, files: new Map(snap.project.files.map((f) => [f.file, f.text])), sidecars: { ...snap.sidecars }, gen: state.current?.gen ?? 0, ...(last ? { last } : {}) };
      await rebuild(status);
    };

    const onChange = (c: Change) => {
      const s = state.current!;
      if (c.file === 'abstractify.yml') {
        void load('project settings changed').catch((e: unknown) => setWs((w) => (w ? { ...w, status: e instanceof Error ? e.message : String(e) } : w)));
        return;
      }
      if (c.file.endsWith('.layout.json')) {
        // Another tab saved a layout (e.g. moved something): use it.
        if (c.text === null) return;
        try {
          s.sidecars[diagramOf(c.file)] = JSON.parse(c.text);
        } catch {
          return;
        }
        void rebuild('layout changed in another tab');
        return;
      }
      if (c.text === null) {
        s.files.delete(c.file);
        delete s.snap.versions[c.file];
      } else s.files.set(c.file, c.text);
      if (c.version) s.snap.versions[c.file] = c.version;
      void rebuild(c.by ? `${c.file} changed in another tab` : `${c.file} changed on disk`);
    };

    void (async () => {
      try {
        await load('loaded');
        stop = watchChanges(onChange, (ok, reconnected) => {
          live.current = ok;
          setWs((w) => (w ? { ...w, live: ok } : w));
          // Changes made while the connection was down were not sent: load again.
          if (reconnected) void load('reconnected').catch((e: unknown) => setWs((w) => (w ? { ...w, live: false, status: e instanceof Error ? e.message : String(e) } : w)));
        });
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
