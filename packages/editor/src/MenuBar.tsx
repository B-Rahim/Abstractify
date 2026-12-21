import { useRef, useState } from 'react';
import { ContextMenu, type MenuItem } from './ContextMenu';

export interface Menu {
  name: string;
  /** Read when the menu opens, so what is greyed out or checked is what applies now. */
  items: () => MenuItem[];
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
