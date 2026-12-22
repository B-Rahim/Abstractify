import { useState, type ReactNode } from 'react';

const keyOf = (title: string) => `abstractify.section.${title}`;

/** A part of the details panel that folds (Figma, Altium); folded or not is remembered by its title. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  // A sandboxed page (an embedded export) has no storage: open then.
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(keyOf(title)) !== 'closed';
    } catch {
      return true;
    }
  });
  const toggled = (now: boolean) => {
    if (now === open) return;
    setOpen(now);
    try {
      localStorage.setItem(keyOf(title), now ? 'open' : 'closed');
    } catch {
      /* not kept */
    }
  };
  return (
    <details className="fold" open={open} onToggle={(e) => toggled(e.currentTarget.open)}>
      <summary>{title}</summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
