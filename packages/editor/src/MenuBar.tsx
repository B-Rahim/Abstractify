import { useRef, useState } from 'react';
import { ContextMenu, type MenuItem } from './ContextMenu';

export interface Menu {
  name: string;
  /** Read when the menu opens, so what is greyed out or checked is what applies now. */
  items: () => MenuItem[];
}

/** The logo at the top left: an A of two folded strips around a block (docs/logo/abstractify.svg). */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 300 186" aria-hidden="true" fill="currentColor">
      <path d="M1.5 185A0.8 0.8 0 0 1 0.8 183.7L106.5 18.5A40.2 40.2 0 0 1 140.4 0L159.6 0A40.2 40.2 0 0 1 193.5 18.5L212.8 48.7A0.8 0.8 0 0 1 212.1 50L177.4 50A43.9 43.9 0 0 0 140.5 70.2L78.9 166.5A40.2 40.2 0 0 1 45 185Z" />
      <path d="M161.1 72.6A4.9 4.9 0 0 1 165.2 65L221.7 65A2.7 2.7 0 0 1 224 66.3L299.2 183.7A0.8 0.8 0 0 1 298.5 185L255 185A40.2 40.2 0 0 1 221.1 166.5Z" />
      <path d="M148 106.2A2.7 2.7 0 0 1 152 106.2L185 142.8A3.3 3.3 0 0 1 185 147.2L152 183.8A2.7 2.7 0 0 1 148 183.8L115 147.2A3.3 3.3 0 0 1 115 142.8Z" />
    </svg>
  );
}

/**
 * The menu bar in the top bar (draw.io, Office): File, Edit, View, Arrange.
 * A click opens a menu; while one is open, moving over another title opens that one.
 */
export function MenuBar({ menus }: { menus: Menu[] }) {
  const bar = useRef<HTMLDivElement>(null);
  // The point is kept in state: a new one on each render would move the menu and take the focus again.
  const [open, setOpen] = useState<{ name: string; screen: { x: number; y: number } }>();
  const show = (name: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setOpen({ name, screen: { x: r.left, y: r.bottom + 4 } });
  };
  const menu = open && menus.find((m) => m.name === open.name);
  return (
    <div ref={bar} className="menu-bar" role="menubar" aria-label="Menu">
      {menus.map((m) => (
        <button
          key={m.name}
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open?.name === m.name}
          className={`menu-btn${open?.name === m.name ? ' on' : ''}`}
          onClick={(e) => (open?.name === m.name ? setOpen(undefined) : show(m.name, e.currentTarget))}
          onMouseEnter={(e) => open && open.name !== m.name && show(m.name, e.currentTarget)}
        >
          {m.name}
        </button>
      ))}
      {open && menu && <ContextMenu key={open.name} label={open.name} items={menu.items()} screen={open.screen} onClose={() => setOpen(undefined)} keepOpenIn={bar} />}
    </div>
  );
}
