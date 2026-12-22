import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type Spotlight } from './Canvas';
import { key, type ViewerBundle } from './data';
import { presentationSteps, stepKey, type Step } from './steps';

const FORWARD = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
const BACK = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);

/**
 * Presentation mode (ADR-0031), as PowerPoint's slide show: a page full screen,
 * one step at a time. The app behind it must be `inert` while it is shown; its
 * keys and clipboard are kept from it here.
 */
export function Present({ bundle, file, onExit }: { bundle: ViewerBundle; file: string; onExit: (last: Step | undefined) => void }) {
  const steps = useMemo(() => presentationSteps(bundle, file), [bundle, file]);
  const [at, setAt] = useState<{ index: number; key?: string }>({ index: 0 });
  // The diagram may change while it is shown (an agent's edit): stay on the same step if it is still there.
  const found = at.key === undefined ? at.index : steps.findIndex((s) => stepKey(s) === at.key);
  const index = Math.max(0, Math.min(found >= 0 ? found : at.index, steps.length - 1));
  const step = steps[index];
  const view = step && bundle.views[key(file, step.view)];
  const goTo = (i: number) => {
    const s = steps[Math.max(0, Math.min(i, steps.length - 1))];
    if (s) setAt({ index: steps.indexOf(s), key: stepKey(s) });
  };

  const exit = () => onExit(step);
  const now = useRef({ index, count: steps.length, goTo, exit });
  now.current = { index, count: steps.length, goTo, exit };
  useEffect(() => {
    if (!steps.length) now.current.exit();
  }, [steps]);

  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    root.current?.focus();
    return () => {
      // Once the app behind is no longer inert.
      setTimeout(() => before instanceof HTMLElement && before.isConnected && before.focus({ preventScroll: true }));
    };
  }, []);

  useEffect(() => {
    // Before anything of the app behind sees it: its shortcuts would edit the diagram.
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.ctrlKey || e.metaKey || e.altKey) {
        // Select all would mark the text of the app behind.
        if (e.code === 'KeyA') e.preventDefault();
        return;
      }
      const { index: i, count, goTo: to, exit: leave } = now.current;
      // Enter and Space press a button reached with Tab.
      const onButton = e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ');
      if (onButton || e.key === 'Tab') return;
      if (e.key === 'Escape') leave();
      else if (FORWARD.has(e.key)) to(i + 1);
      else if (BACK.has(e.key)) to(i - 1);
      else if (e.key === 'Home') to(0);
      else if (e.key === 'End') to(count - 1);
      else if (e.key !== 'F5') return; // F5 starts the show in the editor: a second press must not reload the page.
      e.preventDefault();
    };
    const swallow = (e: Event) => e.stopImmediatePropagation();
    addEventListener('keydown', onKey, true);
    for (const t of ['copy', 'cut', 'paste']) addEventListener(t, swallow, true);
    return () => {
      removeEventListener('keydown', onKey, true);
      for (const t of ['copy', 'cut', 'paste']) removeEventListener(t, swallow, true);
    };
  }, []);

  useEffect(() => {
    // Full screen where the browser allows it; otherwise the show fills the window.
    let entered = false;
    let over = false;
    const leaveFull = () => void (document.fullscreenElement && document.exitFullscreen().catch(() => undefined));
    // Escape leaves full screen without the page seeing the key.
    const onChange = () => entered && !document.fullscreenElement && now.current.exit();
    document.addEventListener('fullscreenchange', onChange);
    void document.documentElement.requestFullscreen?.().then(
      () => (over ? leaveFull() : void (entered = true)),
      () => undefined,
    );
    return () => {
      over = true;
      document.removeEventListener('fullscreenchange', onChange);
      if (entered) leaveFull();
    };
  }, []);

  const spotlight = useMemo((): Spotlight => (step?.node ? { node: step.node } : step?.edge ? { edge: step.edge } : 'all'), [step?.node, step?.edge]);
  if (!step || !view) return null;
  const name = step.node ? view.nodes.find((n) => n.id === step.node)?.label : step.edge ? view.edges.find((e) => e.id === step.edge)?.label : view.title;
  // A click must not leave the focus on a button: Space would press it again.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div ref={root} className="present" role="dialog" aria-modal="true" aria-label="Presentation" tabIndex={-1}>
      <div className="present-stage">
        <Canvas key={key(file, step.view)} bundle={bundle} view={view} interactive={false} spotlight={spotlight} />
      </div>
      <div className="present-bar" onMouseDown={keepFocus}>
        <button className="text-btn" aria-label="Previous step" title="Previous (left arrow)" disabled={index === 0} onClick={() => goTo(index - 1)}>
          <Chevron d="M10 3 5 8l5 5" />
        </button>
        <span className="present-count" aria-live="polite">
          {index + 1} / {steps.length}
          <span className="sr-only"> {name}</span>
        </span>
        <button className="text-btn" aria-label="Next step" title="Next (right arrow or Space)" disabled={index === steps.length - 1} onClick={() => goTo(index + 1)}>
          <Chevron d="m6 3 5 5-5 5" />
        </button>
        <button className="text-btn" title="End the presentation (Esc)" onClick={exit}>
          Exit
        </button>
      </div>
    </div>
  );
}

const Chevron = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
