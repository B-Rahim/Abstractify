import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pageRows, type PageGroup } from './pages';

/** From this many pages on, a menu has a box to find one. */
const FIND_FROM = 11;

/**
 * The pages of an exported project as menus in the top bar, one per kind of
 * page (ADR-0028). They work as the editor's File, View and Arrange do: with
 * one open, the pointer or the arrow keys go on to the next.
 */
export function PageMenus({ groups, file, onPick }: { groups: PageGroup[]; file: string; onPick: (file: string) => void }) {
  const [open, setOpen] = useState<{ at: number; keys: boolean }>();
  const [find, setFind] = useState('');
  const bar = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const show = (at: number, keys = false) => (setFind(''), setOpen({ at, keys }));
  const button = (at: number) => bar.current?.querySelectorAll<HTMLButtonElement>('.kind')[at];
  const group = open && groups[open.at];
  const rows = group ? pageRows(group, find) : [];

  // Joined to its button, inside the window; the box to find a page, or for the keyboard the first page, takes the typing.
  useLayoutEffect(() => {
    if (!open) return;
    const b = button(open.at)!.getBoundingClientRect();
    setPlace({ left: Math.max(4, Math.min(b.left - 1, innerWidth - menu.current!.offsetWidth - 4)), top: b.bottom });
    const first = menu.current!.querySelector<HTMLElement>('input') ?? (open.keys ? menu.current!.querySelector<HTMLElement>('button') : null);
    first?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !bar.current?.contains(e.target as Node) && setOpen(undefined);
    const close = () => setOpen(undefined);
    addEventListener('pointerdown', away, true);
    addEventListener('resize', close);
    return () => (removeEventListener('pointerdown', away, true), removeEventListener('resize', close));
  }, [open]);

  const pick = (f: string) => (setOpen(undefined), onPick(f));
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    const items = [...menu.current!.querySelectorAll<HTMLButtonElement>('button')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const typing = document.activeElement?.tagName === 'INPUT';
    if (e.key === 'Escape') (setOpen(undefined), button(open.at)?.focus());
    else if (e.key === 'ArrowDown') items[(at + 1) % items.length]?.focus();
    else if (e.key === 'ArrowUp') items[at <= 0 ? items.length - 1 : at - 1]?.focus();
    // In a word being typed, the arrows move in the word.
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(typing && find)) show((open.at + (e.key === 'ArrowRight' ? 1 : groups.length - 1)) % groups.length, true);
    else if (e.key === 'Enter' && typing) rows[0] && pick(rows[0].file);
    else {
      if (e.key === 'Tab') setOpen(undefined);
      else e.stopPropagation(); // the viewer's own keys: / and Backspace
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <nav className="kinds" aria-label="Pages" ref={bar} onKeyDown={onKeyDown}>
      {groups.map((g, i) => {
        const here = g.pages.some((d) => d.file === file);
        return (
          <button
            key={g.label}
            className={`kind${here ? ' current' : ''}${open?.at === i ? ' on' : ''}`}
            aria-haspopup="menu"
            aria-expanded={open?.at === i}
            // A click the keyboard made has no count.
            onClick={(e) => (open?.at === i ? setOpen(undefined) : show(i, e.detail === 0))}
            onMouseEnter={() => open && open.at !== i && show(i)}
          >
            {groups.length > 1 ? g.label : 'Pages'}
            <span className="kind-arrow" aria-hidden="true" />
          </button>
        );
      })}
      {group && (
        <div className="page-menu" ref={menu} role="menu" aria-label={group.label} style={place}>
          {group.pages.length >= FIND_FROM && <input type="text" value={find} placeholder="Find a page…" aria-label="Find a page" onChange={(e) => setFind(e.target.value)} />}
          {rows.map((r) => (
            <button key={r.file} role="menuitemradio" aria-checked={r.file === file} className={r.detail ? 'detail' : r.overview ? 'overview' : undefined} title={r.title} onClick={() => pick(r.file)}>
              <span className="page-check" aria-hidden="true">{r.file === file ? '✓' : ''}</span>
              <span className="page-name">{r.label}</span>
            </button>
          ))}
          {!rows.length && <p>No page with that name</p>}
        </div>
      )}
    </nav>
  );
}
