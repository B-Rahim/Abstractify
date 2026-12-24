import { useEffect, useRef, useState, type ReactNode } from 'react';

/** `checked` (true or false) draws a check column: a setting that is on or off (View > Grid). `note` is a quiet remark at the right. */
export type MenuItem = { label: string; shortcut?: string; icon?: ReactNode; note?: string; disabled?: boolean; checked?: boolean; run: () => void } | { label: string; disabled?: boolean; /** Opens beside the item. */ items: MenuItem[] } | 'separator';

/**
 * The canvas's right-click menu (draw.io): commands for what was clicked, with
 * their shortcuts. Arrow keys and Enter work; Escape, a click elsewhere, a
 * scroll or leaving the window closes it.
 */
export function ContextMenu({ items, screen, onClose, keepOpenIn, label, beside, onBack }: { items: MenuItem[]; screen: { x: number; y: number }; /** For a submenu: the left edge of its item, to open there when there is no room on the right. */ beside?: number; /** For a submenu: Left arrow or Escape goes back. */ onBack?: () => void; onClose: () => void; /** A click in here (the menu bar) does not close it. */ keepOpenIn?: { current: HTMLElement | null }; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(screen);
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ index: number; screen: { x: number; y: number }; left: number }>();
  const checks = items.some((it) => it !== 'separator' && 'checked' in it && it.checked !== undefined);
  const actionable = items.flatMap((it, i) => (it !== 'separator' && !it.disabled ? [i] : []));

  // Kept inside the window: opened near an edge, it opens the other way.
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: screen.x + r.width > innerWidth ? Math.max(4, (beside ?? screen.x) - r.width) : screen.x, y: screen.y + r.height > innerHeight ? Math.max(4, screen.y - r.height) : screen.y });
    ref.current?.focus();
  }, [screen, beside]);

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

  // A long menu scrolls: the item reached with the arrow keys stays in sight.
  useEffect(() => void ref.current?.children[active]?.scrollIntoView({ block: 'nearest' }), [active]);

  /** Opens the submenu of an item, or closes the one open. */
  const openSub = (i: number) => {
    const it = items[i];
    const r = ref.current?.children[i]?.getBoundingClientRect();
    if (it && it !== 'separator' && 'items' in it && !it.disabled && r) setSub((s) => (s?.index === i ? s : { index: i, screen: { x: r.right + 2, y: r.top - 5 }, left: r.left - 2 }));
    else setSub(undefined);
  };
  const closeSub = () => (setSub(undefined), ref.current?.focus());

  const run = (i: number) => {
    const it = items[i];
    if (!it || it === 'separator' || it.disabled) return;
    if ('items' in it) return openSub(i);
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
        else if (e.key === 'ArrowRight') openSub(active);
        else if (e.key === 'ArrowLeft' && onBack) onBack();
        else if (e.key === 'Escape') (onBack ?? onClose)();
      }}
    >
      {items.map((it, i) =>
        it === 'separator' ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : (
          <button key={i} role="menuitem" className={i === active ? 'active' : ''} disabled={it.disabled} aria-haspopup={'items' in it ? 'menu' : undefined} aria-expanded={'items' in it ? sub?.index === i : undefined} onMouseEnter={() => (setActive(i), openSub(i))} onClick={() => run(i)}>
            {checks && <span className="menu-check" aria-hidden="true">{'checked' in it && it.checked ? '✓' : ''}</span>}
            {'icon' in it && it.icon}
            <span className="menu-label">{it.label}</span>
            {'items' in it ? <span className="chevron" aria-hidden="true" /> : (it.shortcut || it.note) && <kbd>{it.shortcut ?? it.note}</kbd>}
          </button>
        ),
      )}
      {sub && <ContextMenu key={sub.index} items={(items[sub.index] as { items: MenuItem[] }).items} screen={sub.screen} beside={sub.left} onClose={onClose} onBack={closeSub} />}
    </div>
  );
}
