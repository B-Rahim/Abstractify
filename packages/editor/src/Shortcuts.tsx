import { useEffect, useRef } from 'react';
import { Dialog } from './projects';

/** Every key and mouse gesture of the editor. Change it with the handlers (App.tsx, Canvas.tsx). */
const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Draw',
    keys: [
      ['Double-click canvas', 'Add a shape'],
      ['Ctrl+Arrow', 'Add a connected shape'],
      ['Type', 'Name the selected shape or line'],
      ['F2', 'Edit label'],
      ['Ctrl+Enter', 'Add a field to a class'],
      ['Ctrl+Shift+Enter', 'Add a method to a class'],
      ['Ctrl+Shift+↑ / ↓', 'Move a sequence message'],
    ],
  },
  {
    title: 'Select and edit',
    keys: [
      ['Ctrl+click, Shift+click', 'Add to the selection'],
      ['Ctrl+A', 'Select all'],
      ['Alt+Arrow', 'Select the next shape that way'],
      ['Arrows', 'Nudge (with Shift: 10 px)'],
      ['Ctrl+C / X / V', 'Copy, cut, paste'],
      ['Ctrl+D', 'Duplicate'],
      ['Del', 'Delete'],
      ['Ctrl+Z / Ctrl+Y', 'Undo, redo'],
    ],
  },
  {
    title: 'Move around',
    keys: [
      ['Enter', 'Open the selected block'],
      ['Backspace', 'Up one level'],
      ['Esc', 'Deselect, then up one level'],
      ['Ctrl+F, Ctrl+K, /', 'Find'],
      ['Wheel', 'Zoom'],
      ['Space+drag', 'Move the view'],
      ['V / H', 'Select tool, hand tool'],
      ['Ctrl+Shift+H', 'Fit'],
    ],
  },
  {
    title: 'Arrange',
    keys: [
      ['Ctrl+] / Ctrl+[', 'Bring forward, send backward'],
      ['Ctrl+Shift+F / B', 'To front, to back'],
      ['Alt+Shift+L / C / R', 'Align left, centre, right'],
      ['Alt+Shift+T / M / B', 'Align top, middle, bottom'],
      ['Alt+Shift+H / V', 'Distribute'],
      ['Ctrl+Alt+T', 'Tidy up'],
    ],
  },
  {
    title: 'Window',
    keys: [
      ['Ctrl+B / Ctrl+Alt+B', 'Left panel, right panel'],
      ['Ctrl+J', 'DSL text'],
      ['Ctrl+Shift+G', 'Grid'],
      ['F5', 'Present'],
      ['Ctrl+S', 'Save'],
      ['Ctrl+P', 'Print'],
      ['F1, ?', 'This list'],
    ],
  },
];

/** Help > Keyboard shortcuts (draw.io). */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <Dialog title="Keyboard shortcuts" className="shortcuts" onEnter={onClose} onClose={onClose}>
      <div className="shortcut-groups">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            <dl>
              {g.keys.map(([key, does]) => (
                <div key={key}>
                  <dt>
                    <kbd>{key}</kbd>
                  </dt>
                  <dd>{does}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="dialog-buttons">
        <button ref={close} type="button" className="primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
