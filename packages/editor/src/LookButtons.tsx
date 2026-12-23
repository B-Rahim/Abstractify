import type { Sheet } from '@abstractify/viewer/theme';

/** The top bar's shortcuts to View's theme and Dark canvas: a sun or moon (what a click gives), and the canvas by name. */
export function LookButtons({ dark, onDark, sheet, onSheet }: { dark: boolean; onDark: () => void; sheet: Sheet; onSheet: () => void }) {
  const theme = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
  const canvas = sheet === 'dark' ? 'Switch to a light canvas' : 'Switch to a dark canvas';
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <span className="look-btns">
      <button type="button" className="icon-btn" title={theme} aria-label={theme} onClick={onDark}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" {...line}>
          {dark ? (
            <>
              <circle cx="8" cy="8" r="2.8" />
              <path d="M8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9" />
            </>
          ) : (
            <path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z" />
          )}
        </svg>
      </button>
      <button type="button" className="canvas-btn" title={canvas} aria-label={canvas} onClick={onSheet}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="2" y="3" width="12" height="10" rx="1.5" fill={sheet === 'dark' ? '#1e1e1e' : '#ffffff'} stroke="currentColor" strokeWidth="1.4" />
        </svg>
        Canvas
      </button>
    </span>
  );
}
