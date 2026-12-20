import { ICON_GROUPS, ICONS, type IconDef } from './icons.data';

export { ICON_GROUPS, ICONS, type IconDef };

const uris = new Map<string, string>();
/** A logo as an image source: drawn apart from the page, so its own ids and colours stay its own. */
function uriOf(name: string, svg: string): string {
  let u = uris.get(name);
  if (!u) uris.set(name, (u = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`));
  return u;
}

/**
 * A built-in icon inside an SVG, in an x/y/size box: a generic icon is drawn
 * in `color` (the element's line colour), a technology logo in its own colours.
 * An unknown name draws a dashed box with a question mark, so it is seen and fixed.
 */
export function IconGlyph({ name, x = 0, y = 0, size, color = 'currentColor', strokeWidth = 1.75 }: { name: string; x?: number; y?: number; size: number; color?: string; strokeWidth?: number }) {
  const def = ICONS[name];
  if (!def) {
    return (
      <g className="icon-unknown">
        <rect x={x + 1} y={y + 1} width={size - 2} height={size - 2} rx={4} fill="none" stroke={color} strokeDasharray="3 2" />
        <text x={x + size / 2} y={y + size / 2} textAnchor="middle" dominantBaseline="central" fontSize={size * 0.5} fill={color}>
          ?
        </text>
      </g>
    );
  }
  if (def.svg) return <image href={uriOf(name, def.svg)} x={x} y={y} width={size} height={size} preserveAspectRatio="xMidYMid meet" />;
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={def.filled ? color : 'none'}
      stroke={def.filled ? 'none' : color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      overflow="visible"
      dangerouslySetInnerHTML={{ __html: def.body ?? '' }}
    />
  );
}

/** Whether a name is one of the built-in icons. */
export const isIcon = (name: string | undefined): name is string => !!name && name in ICONS;
