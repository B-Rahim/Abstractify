import { createRef } from 'react';
import { flushSync } from 'react-dom';
import type { Root } from 'react-dom/client';
import { Canvas, type CanvasHandle } from './Canvas';
import { key, type ViewerBundle } from './data';
import { shownPlace } from './pages';

/** A level that can be drawn, as `abstract export` names its file. */
export interface PictureLevel {
  file: string;
  view: string;
}

/** What `abstract export` asks of the page, opened with `?pictures` in a browser nobody sees (ADR-0052). */
export interface Pictures {
  /** Every level with something on it; a sequence page's top level is its sequence. */
  levels: PictureLevel[];
  /** The level as the editor's own export draws it: a data URL. */
  draw(level: PictureLevel, format: 'svg' | 'png'): Promise<string>;
}

declare global {
  interface Window {
    abstractifyPictures?: Pictures;
  }
}

/** Every level of the project that has something to draw, each once. */
export function pictureLevels(bundle: ViewerBundle): PictureLevel[] {
  return Object.entries(bundle.views)
    .filter(([, v]) => v.nodes.length)
    // A view's key is its page's file, `#` and its own id.
    .map(([k, v]) => ({ file: k.slice(0, -v.id.length - 1), view: v.id }))
    .filter((l) => shownPlace(bundle, l).view === l.view);
}

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** Waits until every shape has been measured and shown and the lines between them no longer change. */
async function drawn(host: HTMLElement, shapes: number): Promise<void> {
  let before: string | undefined;
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    await frame();
    const nodes = [...host.querySelectorAll<HTMLElement>('.react-flow__node')];
    const ready = nodes.length >= shapes && nodes.every((n) => n.style.visibility !== 'hidden');
    // A level without lines is finished too, so nothing drawn yet is not the same as no lines.
    const now = ready ? (host.querySelector('.react-flow__edges')?.innerHTML ?? '') : undefined;
    if (now !== undefined && now === before) return;
    before = now;
  }
  throw new Error('the drawing did not finish');
}

export function servePictures(root: Root, host: HTMLElement, bundle: ViewerBundle): void {
  window.abstractifyPictures = {
    levels: pictureLevels(bundle),
    async draw({ file, view }, format) {
      const shown = bundle.views[key(file, view)]!;
      const handle = createRef<CanvasHandle>() as { current: CanvasHandle | undefined };
      flushSync(() => root.render(<Canvas key={key(file, view)} bundle={bundle} view={shown} interactive={false} handle={handle} />));
      await document.fonts.ready;
      await drawn(host, shown.nodes.length);
      const url = await handle.current?.image(format);
      if (!url) throw new Error('nothing was drawn');
      return url;
    },
  };
}
