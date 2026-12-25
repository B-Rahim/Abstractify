import type { Sheet } from '@abstractify/viewer/theme';
import { ThemeButton } from '@abstractify/viewer/theme-button';

/** The top bar's shortcuts to View's theme and Dark canvas: a sun or moon (what a click gives), and the canvas by name. */
export function LookButtons({ dark, onDark, sheet, onSheet }: { dark: boolean; onDark: () => void; sheet: Sheet; onSheet: () => void }) {
  const canvas = sheet === 'dark' ? 'Switch to a light canvas' : 'Switch to a dark canvas';
  return (
    <span className="look-btns">
      <ThemeButton dark={dark} onDark={onDark} />
      <button type="button" className="canvas-btn" title={canvas} aria-label={canvas} onClick={onSheet}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="2" y="3" width="12" height="10" rx="1.5" fill={sheet === 'dark' ? '#1e1e1e' : '#ffffff'} stroke="currentColor" strokeWidth="1.4" />
        </svg>
        Canvas
      </button>
    </span>
  );
}
