import { KIND_MIME } from '@abstractify/viewer/canvas';
import { ICON_GROUPS, ICONS, IconGlyph } from '@abstractify/viewer/icons';
import { useState } from 'react';

/** What a dragged icon tile carries: an Icon element, named after the picture, with `icon:` set. */
export const iconDrag = (name: string) => `icon::${ICONS[name]?.label ?? name}::${name}`;

/**
 * An icon palette (draw.io's Clipart and Signs, D2's Essentials): its groups,
 * each with a small heading, and a search across all of them by name.
 */
export function IconPalette({ palette }: { palette: 'Icons' | 'Technologies' }) {
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (name: string) => {
    const hay = `${name} ${ICONS[name]!.label}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const groups = ICON_GROUPS[palette].map((g) => ({ ...g, icons: g.icons.filter(match) })).filter((g) => g.icons.length);
  return (
    <div className="icon-palette">
      <input className="icon-search" type="search" placeholder={`Search ${palette.toLowerCase()}…`} aria-label={`Search ${palette.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} />
      {groups.map((g) => (
        <div key={g.name}>
          <h4 className="icon-group">{g.name}</h4>
          <ul className="shape-grid" aria-label={`${g.name} ${palette.toLowerCase()}`}>
            {g.icons.map((name) => (
              <li key={name} draggable title={ICONS[name]!.label} aria-label={ICONS[name]!.label} onDragStart={(e) => (e.dataTransfer.setData(KIND_MIME, iconDrag(name)), (e.dataTransfer.effectAllowed = 'copy'))}>
                <svg width={28} height={28} viewBox="0 0 28 28" aria-hidden="true">
                  <IconGlyph name={name} x={2} y={2} size={24} />
                </svg>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!groups.length && <p className="library-hint">No {palette.toLowerCase()} match “{q}”.</p>}
    </div>
  );
}
