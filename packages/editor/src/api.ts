import type { ProjectInput } from '@abstractify/core';
import type { ViewerBundle } from '@abstractify/layout';

/** What `abstractify serve` sends: see packages/cli/src/serve.ts. */
export interface Snapshot {
  project: ProjectInput;
  configError?: string;
  versions: Record<string, string>;
  sidecars: Record<string, unknown>;
  /** Where the project is on this computer. */
  folder?: string;
}

export interface Change {
  file: string;
  /** Set when another editor tab made the change. */
  by?: string;
  text: string | null;
  version: string | null;
}

export type WriteResult = { ok: true; version: string } | { ok: false; conflict: true; text: string | null; version: string | null; textVersion?: string | null } | { ok: false; error: string };

/** The diagram text a layout was laid out for (the server writes a layout only for the text on disk). */
export interface LayoutFor {
  file: string;
  version: string | null;
}

const SILENT = 'Abstractify does not answer. Start it again.';

/** This tab, so the server does not send it back its own writes. */
const client = Math.random().toString(36).slice(2);

const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="abstractify-${name}"]`)?.content;
const token = () => meta('token') ?? '';
/** Takes the token of a server started again since, from its page: this tab goes on, with what it has not saved yet. */
async function renewToken(): Promise<boolean> {
  try {
    const doc = new DOMParser().parseFromString(await (await fetch(location.pathname + location.search, { cache: 'no-store' })).text(), 'text/html');
    const [now, project] = ['token', 'project'].map((n) => doc.querySelector<HTMLMetaElement>(`meta[name="abstractify-${n}"]`)?.content);
    // Another project on this port now: nothing of this one may go there.
    if (!now || now === token() || project !== projectId()) return false;
    document.querySelector<HTMLMetaElement>('meta[name="abstractify-token"]')!.content = now;
    return true;
  } catch {
    return false;
  }
}
/** The project this tab shows: one server may have several open. */
export const projectId = () => meta('project') ?? '';
/** The server gave this page no project: it is the window that opens one. (Vite's page doesn't say: it shows the server's.) */
export const noProject = () => meta('project') === '';
const headers = (json = false) => ({ 'x-abstractify-token': token(), 'x-abstractify-project': projectId(), ...(json ? { 'content-type': 'application/json', 'x-abstractify-client': client } : {}) });

export async function loadSnapshot(): Promise<Snapshot> {
  const res = await fetch('/api/project', { headers: headers() });
  if (res.status === 403) throw new Error('The server was restarted: reload the page.');
  if (res.status === 404) throw new Error('This project is not there any more: its folder was moved, renamed or deleted.');
  if (!res.ok) throw new Error(`Could not load the project (${res.status}). Is \`abstract serve\` still running?`);
  return (await res.json()) as Snapshot;
}

/** Writes a file if it is still at `base`; a layout sidecar also only for the diagram text it names. */
export async function writeFile(file: string, text: string, base: string | null, layoutFor?: LayoutFor): Promise<WriteResult> {
  const body = JSON.stringify({ file, text, base, ...(layoutFor ? { for: layoutFor } : {}) });
  let res: Response;
  // A save made as the page closes (the last keys typed) still arrives; browsers allow it up to 64 KB.
  const put = () => fetch('/api/file', { method: 'PUT', headers: headers(true), body, keepalive: body.length < 60_000 });
  try {
    res = await put();
    if (res.status === 403 && (await renewToken())) res = await put();
  } catch {
    return { ok: false, error: SILENT };
  }
  try {
    return (await res.json()) as WriteResult;
  } catch {
    return { ok: false, error: `could not save ${file} (${res.status})` };
  }
}

/** Saves a picture in the project's `images/` folder; answers the path to name in `icon:`. */
export async function uploadImage(file: Blob & { name?: string }): Promise<{ ok: true; file: string } | { ok: false; error: string }> {
  if (file.size > 12 * 1024 * 1024) return { ok: false, error: 'pictures up to 12 MB' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const ext = file.type.split('/')[1]?.replace('svg+xml', 'svg').replace('jpeg', 'jpg') ?? 'png';
  const name = file.name && /\.[a-z0-9]+$/i.test(file.name) ? file.name : `pasted.${ext}`;
  const res = await fetch('/api/image', {
    method: 'PUT',
    headers: headers(true),
    body: JSON.stringify({ name, data: btoa(bin) }),
  });
  try {
    return (await res.json()) as { ok: true; file: string } | { ok: false; error: string };
  } catch {
    return { ok: false, error: `could not save the picture (${res.status})` };
  }
}

/** The project as one self-contained viewer page (File > Export as HTML); with `include` it can be opened as a project again. */
export async function exportHtml(include: boolean): Promise<{ ok: true; html: string } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetch(`/api/export${include ? '?include=project' : ''}`, { headers: headers() });
  } catch {
    return { ok: false, error: SILENT };
  }
  if (res.ok) return { ok: true, html: await res.text() };
  try {
    return { ok: false, error: ((await res.json()) as { error?: string }).error ?? `error ${res.status}` };
  } catch {
    return { ok: false, error: `error ${res.status}` };
  }
}

/** Where the editor shows a picture of the project from: this server. */
export const imageUrl = (path: string) => `/api/image?file=${encodeURIComponent(path)}&project=${projectId()}&token=${encodeURIComponent(token())}`;

/** Deletes a page (and its layout) if it is still at `base`; `next` takes its place as the main page. */
export async function removeFile(file: string, base: string, next?: string): Promise<WriteResult> {
  const res = await fetch('/api/file', {
    method: 'DELETE',
    headers: headers(true),
    body: JSON.stringify({ file, base, ...(next === undefined ? {} : { next }) }),
  });
  try {
    return (await res.json()) as WriteResult;
  } catch {
    return { ok: false, error: `could not delete ${file} (${res.status})` };
  }
}

/**
 * Changes made by someone else (on disk, or by another tab). `onStatus` gets
 * `reconnected` after a lost connection: changes in between were missed.
 * Returns a function that stops listening.
 */
export function watchChanges(onChange: (c: Change) => void, onStatus: (connected: boolean, reconnected: boolean) => void): () => void {
  let es: EventSource;
  let lost = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const connect = () => {
    es = new EventSource(`/api/events?token=${encodeURIComponent(token())}&project=${projectId()}&client=${client}`);
    es.onopen = () => {
      onStatus(true, lost);
      lost = false;
    };
    es.onerror = () => {
      lost = true;
      onStatus(false, false);
      // Refused, not only lost: a server started again has a new token.
      if (es.readyState === EventSource.CLOSED) timer = setTimeout(() => void renewToken().then(connect), 2000);
    };
    es.onmessage = (e) => onChange(JSON.parse(e.data as string) as Change);
  };
  connect();
  return () => (clearTimeout(timer), es.close());
}

/** Tells the server this tab is there while it shows no project, so the program does not stop under it. */
export function stayOpen(): () => void {
  const es = new EventSource(`/api/events?token=${encodeURIComponent(token())}&client=${client}`);
  return () => es.close();
}

/** A project the user opened before. */
export interface RecentProject {
  id: string;
  name: string;
  folder: string;
}

/** The recent projects, last one first, and the folder a new one goes in by default. */
export async function loadRecent(): Promise<{ recent: RecentProject[]; parent: string }> {
  const res = await fetch('/api/projects', { headers: headers() });
  if (!res.ok) throw new Error(`Could not load the recent projects (${res.status}).`);
  return (await res.json()) as { recent: RecentProject[]; parent: string };
}

/** A project laid out for a picture of it, and when it was last changed. */
export async function loadPreview(id: string): Promise<{ bundle: ViewerBundle; changed: number }> {
  const res = await fetch('/api/preview', { headers: { ...headers(), 'x-abstractify-project': id } });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `error ${res.status}`);
  return (await res.json()) as { bundle: ViewerBundle; changed: number };
}

async function post<T>(path: string, body: unknown): Promise<T | { ok: false; error: string; exists?: boolean }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: headers(true), body: JSON.stringify(body) });
    return (await res.json()) as T;
  } catch {
    return { ok: false, error: SILENT };
  }
}
/** Checks the folder and gives the id of its project. */
export const openProject = (folder: string) => post<{ ok: true; id: string }>('/api/open', { folder });
/** Creates a project whose first page is `text`; `exists` when the folder already holds one. */
export const createProject = (name: string, folder: string, text: string, layout?: object) => post<{ ok: true; id: string }>('/api/create', { name, folder, text, layout });
/** Creates a project from what an HTML export holds (see shared.ts). */
export const unpackProject = (folder: string, from: { name: string; root: string; files: Record<string, string>; images: Record<string, string> }) => post<{ ok: true; id: string }>('/api/unpack', { ...from, folder });
/** Opens this project's folder in the system's file manager. */
export const showFolder = () => post<{ ok: true }>('/api/show', {});
/** The system's own folder window; `folder: null` when it was cancelled. */
export const browseFolder = (start: string) => post<{ ok: true; folder: string | null }>('/api/browse', { start });

/** Shows a project in this tab. */
/** Whether this page has a window of its own, without the browser's tabs and address bar. */
export const inOwnWindow = () => matchMedia('(display-mode: standalone)').matches;
/** This page once more, in a normal tab: from a window of its own, the browser puts a new page there. */
export const showInBrowser = () => void window.open(location.href, '_blank', 'noopener');
export const showProject = (id: string) => location.assign(`/?p=${id}`);
