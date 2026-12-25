import type { ConnectionInfo } from './data';

/** The connections one line stands for (ADR-0048), each with its ends. In the editor a click picks one. */
export function LineList({ lines, nameOf, onPick }: { lines: ConnectionInfo[]; nameOf: (path: string) => string; onPick?: ((id: string) => void) | undefined }) {
  return (
    <ul className="line-list">
      {lines.map((c) => {
        const what = c.label ?? 'no label';
        return (
          <li key={c.id}>
            {onPick ? (
              <button className="link-btn" onClick={() => onPick(c.id)}>{what}</button>
            ) : (
              <span className={c.label ? 'line-name' : 'muted'}>{what}</span>
            )}
            {c.type && <span className="c-type">{c.type}</span>}
            <span className="line-ends">
              {nameOf(c.from)} {c.direction === 'both' ? '↔' : c.direction === 'none' ? '—' : '→'} {nameOf(c.to)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
