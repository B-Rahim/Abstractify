/** Light or dark in one click: a sun or moon, what a click gives. The editor and the exported viewer have the same one. */
export function ThemeButton({ dark, onDark }: { dark: boolean; onDark: () => void }) {
  const title = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
  return (
    <button type="button" className="icon-btn" title={title} aria-label={title} onClick={onDark}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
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
  );
}
