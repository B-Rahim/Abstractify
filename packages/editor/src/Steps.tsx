import { useState } from 'react';
import { dropPlace, type StepRow } from '@abstractify/viewer/steps';
import { ContextMenu, type MenuItem } from './ContextMenu';

/**
 * View > Presentation steps (ADR-0053), in place of the properties: every step
 * of the page's show. Rows are dragged into another order, unticked to be left
 * out, and joined to the one before (PowerPoint's "With Previous").
 */
export function StepList({ rows, name, selected, ordered, onPick, onSkip, onJoin, onMove, onReset, onPresent, onClose }: {
  rows: StepRow[];
  name: (row: StepRow) => string;
  /** The row whose shape or line is selected on the canvas. */
  selected: string | undefined;
  /** An order was chosen: there is something to reset. */
  ordered: boolean;
  onPick: (row: StepRow) => void;
  onSkip: (row: StepRow, on: boolean) => void;
  onJoin: (row: StepRow, on: boolean) => void;
  onMove: (from: string, to: string, after: boolean) => void;
  onReset: () => void;
  onPresent: () => void;
  onClose: () => void;
}) {
  const [drag, setDrag] = useState<string>();
  const [drop, setDrop] = useState<ReturnType<typeof dropPlace>>();
  const [menu, setMenu] = useState<{ key: string; screen: { x: number; y: number } }>();
  /** The steps a row moves among: those of its group, but the whole level. */
  const siblings = (row: StepRow) => rows.filter((r) => r.parent === row.parent && !r.whole);
  const dragged = rows.find((r) => r.key === drag);
  const done = () => (setDrag(undefined), setDrop(undefined));
  /**
   * Anywhere in the panel takes the drop: the line shows where the step would go.
   * Said on entering each element too, or the pointer shows "not allowed" there.
   */
  const over = (e: React.DragEvent<HTMLDivElement>) => {
    if (!drag) return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll('li.step-row')].map((li) => li.getBoundingClientRect());
    if (!items.length) return;
    const found = items.findIndex((box) => e.clientY < box.bottom);
    const i = found < 0 ? items.length - 1 : found;
    const next = dropPlace(rows, drag, i, e.clientY > items[i]!.top + items[i]!.height / 2);
    if (next?.line.key !== drop?.line.key || next?.line.after !== drop?.line.after) setDrop(next);
  };
  const stops = rows.reduce((n, r) => Math.max(n, r.stop ?? 0), 0);

  const items = (row: StepRow): MenuItem[] => {
    const group = siblings(row);
    const i = group.findIndex((r) => r.key === row.key);
    return [
      { label: 'With previous', checked: row.joined, disabled: !row.canJoin, run: () => onJoin(row, !row.joined) },
      { label: 'Skip', checked: row.skipped, run: () => onSkip(row, !row.skipped) },
      'separator',
      { label: 'Move up', disabled: i < 1, run: () => onMove(row.key, group[i - 1]!.key, false) },
      { label: 'Move down', disabled: i < 0 || i >= group.length - 1, run: () => onMove(row.key, group[i + 1]!.key, true) },
    ];
  };
  const open = menu && rows.find((r) => r.key === menu.key);

  return (
    <>
      <div className="panel-title steps-title">
        <h3>Presentation steps</h3>
        <button type="button" className="icon-btn" aria-label="Close the presentation steps" title="Close" onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div
        className="properties-body"
        onDragEnter={over}
        onDragOver={over}
        onDrop={(e) => {
          e.preventDefault();
          if (drag && drop) onMove(drag, drop.to, drop.after);
          done();
        }}
      >
        <div className="steps-actions">
          <button type="button" className="primary" disabled={!stops} onClick={onPresent}>
            Present
          </button>
          <button type="button" disabled={!ordered} onClick={onReset}>
            Reset order
          </button>
        </div>
        {!rows.length && <p className="steps-empty">Nothing on this page to present yet.</p>}
        <ul className="steps" aria-label={`Presentation steps: ${stops} in the show`}>
          {rows.map((row) => {
            const text = name(row);
            return (
              <li
                key={row.key}
                className={`step-row${row.hidden ? ' off' : ''}${row.key === selected ? ' on' : ''}${drop?.line.key === row.key ? (drop.line.after ? ' drop-after' : ' drop-before') : ''}${!dragged ? '' : row.key === drag ? ' dragged' : row.parent !== dragged.parent || row.whole ? ' far' : ''}`}
                draggable={!row.whole}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', text);
                  e.dataTransfer.effectAllowed = 'move';
                  setDrag(row.key);
                }}
                onDragEnd={done}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ key: row.key, screen: { x: e.clientX, y: e.clientY } });
                }}
              >
                <span className="step-grip" aria-hidden="true">{row.whole ? '' : '⠿'}</span>
                <input
                  type="checkbox"
                  aria-label={`Show ${text}`}
                  checked={!row.hidden}
                  disabled={row.hidden && !row.skipped}
                  onChange={(e) => onSkip(row, !e.target.checked)}
                />
                <span className="step-number">{row.joined ? '' : (row.stop ?? '–')}</span>
                {/* A line for each block the step is inside, as in a file tree. */}
                {Array.from({ length: row.depth }, (_, level) => (
                  <span key={level} className="step-guide" aria-hidden="true" />
                ))}
                <button type="button" className={`step-name${row.whole && row.depth ? ' inside' : ''}`} title={text} onClick={() => onPick(row)}>
                  {text}
                  {row.joined && <small> · with previous</small>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {menu && open && <ContextMenu label={name(open)} items={items(open)} screen={menu.screen} onClose={() => setMenu(undefined)} />}
    </>
  );
}
