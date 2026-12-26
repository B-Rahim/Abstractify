import { useCallback, useEffect, useState } from 'react';

export type PanelSide = 'left' | 'right';

const KEY = { left: 'abstractify.leftPanel', right: 'abstractify.rightPanel' } as const;
const SHORTCUT = { left: 'Ctrl+B', right: 'Ctrl+Alt+B' } as const;
/** Below this width the panels lie over the canvas and start closed (editor.css). */
const NARROW = '(max-width: 900px)';

export interface SidePanels {
  open: Record<PanelSide, boolean>;
  toggle: (side: PanelSide) => void;
  /** For the workbench: which panels take no room, and which lies over the canvas in a narrow window. */
  className: string;
}

/**
 * The panels beside the canvas, hidden and shown as in VS Code. The choice is
 * remembered. A narrow window has room for one at a time, over the canvas, and
 * leaves the choice for wide ones alone.
 */
export function useSidePanels(): SidePanels {
  const [wide, setWide] = useState(() => ({ left: localStorage.getItem(KEY.left) !== 'closed', right: localStorage.getItem(KEY.right) !== 'closed' }));
  const [over, setOver] = useState<PanelSide>();
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    for (const side of ['left', 'right'] as const) localStorage.setItem(KEY[side], wide[side] ? 'open' : 'closed');
  }, [wide]);
  const toggle = useCallback((side: PanelSide) => (narrow ? setOver((o) => (o === side ? undefined : side)) : setWide((w) => ({ ...w, [side]: !w[side] }))), [narrow]);
  const open = narrow ? { left: over === 'left', right: over === 'right' } : wide;
  return { open, toggle, className: `workbench${open.left ? '' : ' no-left'}${open.right ? '' : ' no-right'}` };
}

/** The panel a key press asks for (VS Code's keys), if any. AltGr+B types a character on some keyboards. */
export function panelKey(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'getModifierState'>): PanelSide | undefined {
  if (e.code !== 'KeyB' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.getModifierState('AltGraph')) return undefined;
  return e.altKey ? 'right' : 'left';
}

/** View's items for the panels. */
export const panelItems = ({ open, toggle }: SidePanels) => [
  { label: 'Left panel', shortcut: SHORTCUT.left, checked: open.left, run: () => toggle('left') },
  { label: 'Right panel', shortcut: SHORTCUT.right, checked: open.right, run: () => toggle('right') },
];

/** Always in the top bar's right corner: a window with its left or right side filled while that panel shows. */
export function PanelButtons({ open, toggle }: SidePanels) {
  return (
    <span className="panel-btns">
      {(['left', 'right'] as const).map((side) => {
        const title = `${open[side] ? 'Hide' : 'Show'} the ${side} panel (${SHORTCUT[side]})`;
        const x = side === 'left' ? 2 : 10;
        return (
          <button key={side} type="button" className="icon-btn" title={title} aria-label={title} aria-pressed={open[side]} onClick={() => toggle(side)}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              {open[side] && <rect x={x} y="3" width="4" height="10" fill="currentColor" />}
              <path d={`M${side === 'left' ? 6 : 10} 3v10`} stroke="currentColor" strokeWidth="1.2" />
              <rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
        );
      })}
    </span>
  );
}
