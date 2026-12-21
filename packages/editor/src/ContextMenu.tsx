import { useEffect, useRef, useState } from 'react';

/** `checked` (true or false) draws a check column: a setting that is on or off (View > Grid). */
export type MenuItem = { label: string; shortcut?: string; disabled?: boolean; checked?: boolean; run: () => void } | 'separator';

/**
 * The canvas's right-click menu (draw.io): commands for what was clicked, with
 * their shortcuts. Arrow keys and Enter work; Escape, a click elsewhere, a
 * scroll or leaving the window closes it.
 */
export function ContextMenu({ items, screen, onClose, keepOpenIn, label }: { items: MenuItem[]; screen: { x: number; y: number }; onClose: () => void; /** A click in here (the menu bar) does not close it. */ keepOpenIn?: { current: HTMLElement | null }; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(screen);
  const [active, setActive] = useState(-1);
  const checks = items.some((it) => it !== 'separator' && it.checked !== undefined);
  const actionable = items.flatMap((it, i) => (it !== 'separator' && !it.disabled ? [i] : []));

  // Kept inside the window: opened near an edge, it opens the other way.
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: screen.x + r.width > innerWidth ? Math.max(4, screen.x - r.width) : screen.x, y: screen.y + r.height > innerHeight ? Math.max(4, screen.y - r.height) : screen.y });
    ref.current?.focus();
  }, [screen]);

  useEffect(() => {
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && !keepOpenIn?.current?.contains(e.target as Node) && onClose();
    addEventListener('pointerdown', away, true);
    addEventListener('wheel', away, true);
    addEventListener('blur', onClose);
    return () => {
      removeEventListener('pointerdown', away, true);
      removeEventListener('wheel', away, true);
      removeEventListener('blur', onClose);
    };
  }, [onClose, keepOpenIn]);

  const run = (i: number) => {
    const it = items[i];
    if (!it || it === 'separator' || it.disabled) return;
    onClose();
    it.run();
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        const at = actionable.indexOf(active);
        if (e.key === 'ArrowDown') (e.preventDefault(), setActive(actionable[(at + 1) % actionable.length] ?? -1));
        else if (e.key === 'ArrowUp') (e.preventDefault(), setActive(actionable[(at - 1 + actionable.length) % actionable.length] ?? -1));
        else if (e.key === 'Enter') (e.preventDefault(), run(active));
        else if (e.key === 'Escape') onClose();
      }}
    >
      {items.map((it, i) =>
        it === 'separator' ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : (
          <button key={i} role="menuitem" className={i === active ? 'active' : ''} disabled={it.disabled} onMouseEnter={() => setActive(i)} onClick={() => run(i)}>
            {checks && <span className="menu-check" aria-hidden="true">{it.checked ? '✓' : ''}</span>}
            <span className="menu-label">{it.label}</span>
            {it.shortcut && <kbd>{it.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
