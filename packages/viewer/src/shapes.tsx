/** SVG outlines for the neutral core shapes (ADR-0008), drawn to fill a w×h box. */
export function ShapeOutline({ shape, w, h, fill, stroke, strokeWidth, dash, radius, parts }: {
  shape: string;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash?: string | undefined;
  radius?: number | undefined;
  /** A class box: its name band, and whether a line divides fields from methods (ADR-0026, ADR-0040). */
  parts?: { head: number; divider: number; split: boolean; band?: string | undefined; line?: string | undefined } | undefined;
}) {
  const s = strokeWidth;
  const i = s / 2;
  const common = { fill, stroke, strokeWidth: s, strokeDasharray: dash, vectorEffect: 'non-scaling-stroke' as const };
  const W = w - s;
  const H = h - s;
  switch (shape) {
    case 'circle':
    case 'oval':
      return <ellipse cx={w / 2} cy={h / 2} rx={W / 2} ry={H / 2} {...common} />;
    case 'diamond':
      return <polygon points={`${w / 2},${i} ${w - i},${h / 2} ${w / 2},${h - i} ${i},${h / 2}`} {...common} />;
    case 'hexagon': {
      const k = Math.min(18, w / 5);
      return <polygon points={`${k},${i} ${w - k},${i} ${w - i},${h / 2} ${w - k},${h - i} ${k},${h - i} ${i},${h / 2}`} {...common} />;
    }
    case 'parallelogram': {
      const k = Math.min(16, w / 6);
      return <polygon points={`${k + i},${i} ${w - i},${i} ${w - k - i},${h - i} ${i},${h - i}`} {...common} />;
    }
    case 'cylinder': {
      const e = Math.min(9, h / 6);
      return (
        <g {...common}>
          <path d={`M${i},${e + i} V${h - e - i} A${W / 2},${e} 0 0 0 ${w - i},${h - e - i} V${e + i}`} />
          <ellipse cx={w / 2} cy={e + i} rx={W / 2} ry={e} />
        </g>
      );
    }
    case 'queue': {
      const e = Math.min(10, w / 8);
      return (
        <g {...common}>
          <path d={`M${e + i},${i} H${w - e - i} A${e},${H / 2} 0 0 1 ${w - e - i},${h - i} H${e + i} A${e},${H / 2} 0 0 1 ${e + i},${i}`} />
          <ellipse cx={w - e - i} cy={h / 2} rx={e} ry={H / 2} />
        </g>
      );
    }
    case 'document': {
      const wave = Math.min(8, h / 6);
      return <path d={`M${i},${i} H${w - i} V${h - wave} C${w * 0.75},${h - wave * 2.4} ${w * 0.25},${h + wave * 0.6} ${i},${h - wave} Z`} {...common} />;
    }
    case 'cloud':
      return (
        <path
          d={`M${w * 0.25},${h * 0.85} C${w * 0.06},${h * 0.85} ${w * 0.02},${h * 0.55} ${w * 0.18},${h * 0.47} C${w * 0.14},${h * 0.2} ${w * 0.42},${h * 0.08} ${w * 0.52},${h * 0.26} C${w * 0.62},${h * 0.06} ${w * 0.88},${h * 0.14} ${w * 0.84},${h * 0.4} C${w * 1.0},${h * 0.45} ${w * 0.98},${h * 0.85} ${w * 0.76},${h * 0.85} Z`}
          {...common}
        />
      );
    case 'person': {
      const r = Math.min(13, h / 6);
      return (
        <g {...common}>
          <circle cx={w / 2} cy={r + i + 1} r={r} />
          <rect x={i} y={r * 2 + 6} width={W} height={h - r * 2 - 6 - i} rx={14} />
        </g>
      );
    }
    case 'package':
      return (
        <g {...common}>
          <path d={`M${i},${12} V${h - i} H${w - i} V${12} Z`} />
          <path d={`M${i},${12} V${i} H${Math.min(w * 0.4, 70)} L${Math.min(w * 0.4, 70) + 8},${12}`} />
        </g>
      );
    case 'rectangle':
      return <rect x={i} y={i} width={W} height={H} rx={radius ?? 0} {...common} />;
    case 'rounded':
      return <rect x={i} y={i} width={W} height={H} rx={radius ?? Math.min(16, h / 3)} {...common} />;
    // ------------------------------------------------ draw.io's Advanced palette
    case 'manual-input':
      return <polygon points={`${i},${Math.min(h * 0.3, 18)} ${w - i},${i} ${w - i},${h - i} ${i},${h - i}`} {...common} />;
    case 'loop-limit': {
      const k = Math.min(14, w / 5, h / 3);
      return <polygon points={`${k},${i} ${w - k},${i} ${w - i},${k} ${w - i},${h - i} ${i},${h - i} ${i},${k}`} {...common} />;
    }
    case 'off-page':
      return <polygon points={`${i},${i} ${w - i},${i} ${w - i},${h * 0.62} ${w / 2},${h - i} ${i},${h * 0.62}`} {...common} />;
    case 'delay': {
      const rx = Math.min(W / 2, H / 2);
      return <path d={`M${i},${i} H${w - i - rx} A${rx},${H / 2} 0 0 1 ${w - i - rx},${h - i} H${i} Z`} {...common} />;
    }
    case 'display': {
      const k = Math.min(w / 5, 20);
      const e = Math.min(w / 6, 14);
      return <path d={`M${i},${h / 2} L${k},${i} H${w - i - e} A${e},${H / 2} 0 0 1 ${w - i - e},${h - i} H${k} Z`} {...common} />;
    }
    case 'tape': {
      const r = Math.min(W, H) / 2;
      return (
        <g {...common}>
          <circle cx={w / 2} cy={h / 2} r={r} />
          <path d={`M${w / 2},${h / 2 + r} H${Math.min(w - i, w / 2 + r * 1.3)}`} fill="none" />
        </g>
      );
    }
    case 'arrow-left':
    case 'arrow-right':
    case 'arrow-up':
    case 'arrow-down':
    case 'double-arrow':
    case 'double-arrow-v':
      return <polygon points={blockArrow(shape, w, h, i)} {...common} />;
    case 'cross': {
      const t = Math.min(W, H) * 0.34;
      const [x1, x2, y1, y2] = [(w - t) / 2, (w + t) / 2, (h - t) / 2, (h + t) / 2];
      return <polygon points={`${x1},${i} ${x2},${i} ${x2},${y1} ${w - i},${y1} ${w - i},${y2} ${x2},${y2} ${x2},${h - i} ${x1},${h - i} ${x1},${y2} ${i},${y2} ${i},${y1} ${x1},${y1}`} {...common} />;
    }
    case 'corner': {
      const t = Math.min(W, H) * 0.3;
      return <polygon points={`${i},${i} ${w - i},${i} ${w - i},${t} ${t},${t} ${t},${h - i} ${i},${h - i}`} {...common} />;
    }
    case 'tee': {
      const t = Math.min(W, H) * 0.3;
      return <polygon points={`${i},${i} ${w - i},${i} ${w - i},${t} ${(w + t) / 2},${t} ${(w + t) / 2},${h - i} ${(w - t) / 2},${h - i} ${(w - t) / 2},${t} ${i},${t}`} {...common} />;
    }
    case 'or':
    case 'sum': {
      const [rx, ry] = [W / 2, H / 2];
      const [dx, dy] = [rx * Math.SQRT1_2, ry * Math.SQRT1_2];
      const lines = shape === 'or' ? `M${w / 2},${i} V${h - i} M${i},${h / 2} H${w - i}` : `M${w / 2 - dx},${h / 2 - dy} L${w / 2 + dx},${h / 2 + dy} M${w / 2 + dx},${h / 2 - dy} L${w / 2 - dx},${h / 2 + dy}`;
      return (
        <g {...common}>
          <ellipse cx={w / 2} cy={h / 2} rx={rx} ry={ry} />
          <path d={lines} fill="none" />
        </g>
      );
    }
    case 'sort':
      return (
        <g {...common}>
          <polygon points={`${w / 2},${i} ${w - i},${h / 2} ${w / 2},${h - i} ${i},${h / 2}`} />
          <path d={`M${i},${h / 2} H${w - i}`} fill="none" />
        </g>
      );
    case 'collate':
      return <path d={`M${i},${i} H${w - i} L${i},${h - i} H${w - i} Z`} {...common} />;
    case 'switch':
      return <path d={`M${i},${i} Q${w / 2},${h * 0.28} ${w - i},${i} Q${w * 0.72},${h / 2} ${w - i},${h - i} Q${w / 2},${h * 0.72} ${i},${h - i} Q${w * 0.28},${h / 2} ${i},${i} Z`} {...common} />;
    // ------------------------------------------------ D2's extra shapes
    case 'note': {
      const k = Math.min(14, w / 4, h / 3);
      return (
        <g {...common}>
          <path d={`M${i},${i} H${w - k} L${w - i},${k} V${h - i} H${i} Z`} />
          <path d={`M${w - k},${i} V${k} H${w - i}`} fill="none" />
        </g>
      );
    }
    case 'text':
      // Only the words: an outline shows while it is selected or hovered (CSS), so it can be found.
      // A fill or a line of its own is drawn, as draw.io's text has.
      return <rect x={i} y={i} width={W} height={H} rx={radius ?? 3} {...common} className={stroke === 'transparent' ? 'text-box' : undefined} />;
    case 'step': {
      const k = Math.min(18, w / 5);
      return <polygon points={`${i},${i} ${w - k},${i} ${w - i},${h / 2} ${w - k},${h - i} ${i},${h - i} ${k},${h / 2}`} {...common} />;
    }
    case 'callout': {
      const t = Math.min(14, h / 4);
      const body = h - t;
      return <path d={`M${i},${i} H${w - i} V${body} H${w * 0.45} L${w * 0.3},${h - i} L${w * 0.32},${body} H${i} Z`} {...common} />;
    }
    case 'stored-data': {
      const k = Math.min(14, w / 6);
      return <path d={`M${k},${i} H${w - i} Q${w - k * 2},${h / 2} ${w - i},${h - i} H${k} Q${i - k * 0.6},${h / 2} ${k},${i} Z`} {...common} />;
    }
    // ------------------------------------------------ UML
    case 'class':
    case 'interface':
    case 'entity':
    case 'link-table': {
      if (parts) {
        const { head, divider, split, band, line = stroke } = parts;
        const full = head >= h;
        const r = Math.max(0, Math.min(radius ?? defaultRadius(shape, h), w / 2, h / 2) - i);
        // Inside the outline, with its corners.
        const y = full ? h - s : head;
        const end = full ? `V${y - r} a${r},${r} 0 0 1 ${-r},${r} H${s + r} a${r},${r} 0 0 1 ${-r},${-r}` : `V${y} H${s}`;
        return (
          <g {...common}>
            <rect x={i} y={i} width={W} height={H} rx={radius ?? defaultRadius(shape, h)} />
            {band && <path className="class-band" d={`M${s},${s + r} a${r},${r} 0 0 1 ${r},${-r} H${w - s - r} a${r},${r} 0 0 1 ${r},${r} ${end} Z`} fill={band} stroke="none" />}
            {!full && <path className="class-lines" d={`M${s},${head} H${w - s}${shape === 'link-table' ? ` M${s},${head - 3} H${w - s}` : ''}${split ? ` M${s},${divider} H${w - s}` : ''}`} fill="none" stroke={line} strokeWidth={Math.min(s, 1.3)} strokeDasharray="none" />}
          </g>
        );
      }
      const head = Math.min(36, h / 3);
      const mid = head + (h - head) / 2;
      return (
        <g {...common}>
          <rect x={i} y={i} width={W} height={H} rx={radius} />
          <path d={`M${i},${head} H${w - i} M${i},${mid} H${w - i}`} fill="none" />
          {/* An interface: the lollipop of a provided interface in its corner. */}
          {shape === 'interface' && <circle cx={w - 9} cy={Math.min(9, head / 2)} r={Math.min(4.5, head / 4)} fill="none" />}
        </g>
      );
    }
    case 'actor':
    case 'actor-lifeline': {
      // A stick figure over its name; a lifeline drops from it.
      const fig = shape === 'actor' ? h - 18 : Math.min(54, h * 0.6);
      const r = fig * 0.13;
      const cx = w / 2;
      const neck = r * 2 + i;
      const hip = fig * 0.62;
      const arm = Math.min(w / 2 - i, fig * 0.3);
      return (
        <g {...common} fill="none">
          <circle cx={cx} cy={r + i} r={r} fill={fill} />
          <path d={`M${cx},${neck} V${hip} M${cx - arm},${fig * 0.38} H${cx + arm} M${cx},${hip} L${cx - arm * 0.8},${fig} M${cx},${hip} L${cx + arm * 0.8},${fig}`} />
          {shape === 'actor-lifeline' && <path d={`M${cx},${fig + 20} V${h - i}`} strokeDasharray="6 4" />}
        </g>
      );
    }
    case 'component': {
      // UML's component icon in the top right corner.
      const x = w - 24;
      return (
        <g {...common}>
          <rect x={i} y={i} width={W} height={H} rx={radius} />
          <rect x={x} y={7} width={14} height={16} fill="none" />
          <rect x={x - 3} y={10} width={6} height={3} />
          <rect x={x - 3} y={17} width={6} height={3} />
        </g>
      );
    }
    case 'initial':
      return <ellipse cx={w / 2} cy={h / 2} rx={W / 2} ry={H / 2} {...common} fill={stroke} />;
    case 'final':
      return (
        <g {...common}>
          <ellipse cx={w / 2} cy={h / 2} rx={W / 2} ry={H / 2} />
          <ellipse cx={w / 2} cy={h / 2} rx={W / 2 - 5} ry={H / 2 - 5} fill={stroke} />
        </g>
      );
    case 'bar':
      return <rect x={i} y={i} width={W} height={H} rx={1.5} {...common} fill={stroke} />;
    case 'box3d': {
      const d = Math.min(12, w / 6, h / 4);
      return (
        <g {...common}>
          <path d={`M${i},${d} L${d},${i} H${w - i} V${h - d} L${w - d},${h - i} H${i} Z`} />
          <path d={`M${i},${d} H${w - d} L${w - i},${i} M${w - d},${d} V${h - i}`} fill="none" />
        </g>
      );
    }
    // ------------------------------------------------ sequence diagrams
    case 'lifeline': {
      const head = Math.min(40, h / 3);
      return (
        <g {...common}>
          <rect x={i} y={i} width={W} height={head - i} rx={radius ?? 3} />
          <path d={`M${w / 2},${head} V${h - i}`} fill="none" strokeDasharray="6 4" />
        </g>
      );
    }
    case 'activation':
      return <rect x={i} y={i} width={W} height={H} rx={radius} {...common} />;
    case 'fragment': {
      // A frame with its operator (loop, alt, opt) in a tab at the top left.
      const tw = Math.min(70, w * 0.4);
      const th = Math.min(22, h / 3);
      return (
        <g {...common}>
          <rect x={i} y={i} width={W} height={H} rx={radius} />
          <path d={`M${i},${th} H${tw - 8} L${tw},${th - 8} V${i}`} fill="none" />
        </g>
      );
    }
    case 'icon':
      // Only the picture and its name show (drawn by the canvas); this is where it is hit.
      return <rect x={0} y={0} width={w} height={h} fill="transparent" stroke="none" />;
    case 'destroy':
      return <path d={`M${i},${i} L${w - i},${h - i} M${w - i},${i} L${i},${h - i}`} {...common} fill="none" />;
    default:
      return <rect x={i} y={i} width={W} height={H} rx={radius ?? 5} {...common} />;
  }
}

/** Shapes too small to hold their name: it shows as a tooltip instead. */
export const SILENT_SHAPES: ReadonlySet<string> = new Set(['initial', 'final', 'bar', 'activation', 'destroy'])

/**
 * A block arrow (draw.io's single and double arrows) filling a w×h box: a shaft
 * half the box thick, heads as long as the box is thick (at most 40% of its length).
 */
function blockArrow(shape: string, w: number, h: number, i: number): string {
  const vertical = shape === 'arrow-up' || shape === 'arrow-down' || shape === 'double-arrow-v';
  // Drawn pointing right (or both ways) along x in a len×thick box, then turned.
  const [len, thick] = vertical ? [h, w] : [w, h];
  const head = Math.min(len * 0.4, thick * 0.9);
  const [a, b] = [thick * 0.25, thick * 0.75];
  const double = shape.startsWith('double');
  const right: [number, number][] = [
    ...(double ? [[i, thick / 2], [head, i], [head, a]] as [number, number][] : [[i, a]] as [number, number][]),
    [len - head, a], [len - head, i], [len - i, thick / 2], [len - head, thick - i], [len - head, b],
    ...(double ? [[head, b], [head, thick - i]] as [number, number][] : [[i, b]] as [number, number][]),
  ];
  const turned = right.map(([x, y]) => {
    if (shape === 'arrow-left') return [len - x, y];
    if (shape === 'arrow-down') return [y, x];
    if (shape === 'arrow-up') return [y, len - x];
    if (shape === 'double-arrow-v') return [y, x];
    return [x, y];
  });
  return turned.map(([x, y]) => `${x},${y}`).join(' ');
}

/** Where the label sits inside a shape, as padding of the text box. */
export function labelInsets(shape: string, h = 60): { top: number; bottom: number; side: number; start?: boolean } {
  switch (shape) {
    // The name sits in the top compartment, the head, or under the figure.
    case 'class':
    case 'interface':
    case 'entity':
    case 'link-table':
      return { top: 3, bottom: Math.max(3, h - Math.min(36, h / 3)), side: 18 };
    case 'lifeline':
      return { top: 2, bottom: Math.max(4, h - Math.min(40, h / 3)), side: 8 };
    case 'actor':
      return { top: Math.max(4, h - 18), bottom: 0, side: 2 };
    case 'icon':
      return { top: Math.max(4, h - 20), bottom: 0, side: 2 };
    case 'actor-lifeline': {
      const fig = Math.min(54, h * 0.6);
      return { top: fig + 2, bottom: Math.max(0, h - fig - 20), side: 2 };
    }
    case 'fragment':
      return { top: 3, bottom: Math.max(4, h - Math.min(22, h / 3)), side: 8, start: true };
    case 'note':
      return { top: 4, bottom: 4, side: 12 };
    case 'step':
      return { top: 4, bottom: 4, side: 22 };
    case 'callout':
      return { top: 4, bottom: 16, side: 10 };
    case 'component':
      return { top: 4, bottom: 4, side: 30 };
    case 'person':
      return { top: 34, bottom: 4, side: 8 };
    case 'cylinder':
      return { top: 14, bottom: 4, side: 10 };
    case 'cloud':
      return { top: 12, bottom: 10, side: 22 };
    case 'diamond':
      return { top: 6, bottom: 6, side: 28 };
    case 'hexagon':
    case 'parallelogram':
      return { top: 4, bottom: 4, side: 22 };
    case 'queue':
      return { top: 4, bottom: 4, side: 18 };
    case 'document':
      return { top: 4, bottom: 12, side: 10 };
    case 'manual-input':
      return { top: 14, bottom: 4, side: 10 };
    case 'off-page':
      return { top: 4, bottom: 16, side: 10 };
    case 'display':
      return { top: 4, bottom: 4, side: 20 };
    case 'arrow-left':
    case 'arrow-right':
    case 'double-arrow':
      return { top: 4, bottom: 4, side: 24 };
    default:
      return { top: 4, bottom: 4, side: 10 };
  }
}

/** Shapes with no box corners to round: `border-radius` does not change them. */
const NO_CORNERS: ReadonlySet<string> = new Set([
  'icon', 'actor', 'actor-lifeline', 'arrow-down', 'arrow-left', 'arrow-right', 'arrow-up', 'bar', 'box3d', 'callout', 'circle', 'cloud', 'collate', 'corner', 'cross', 'cylinder', 'delay', 'destroy',
  'diamond', 'display', 'document', 'double-arrow', 'double-arrow-v', 'final', 'hexagon', 'initial', 'loop-limit', 'manual-input', 'note', 'off-page', 'or', 'oval', 'package', 'parallelogram', 'person',
  'queue', 'sort', 'step', 'stored-data', 'sum', 'switch', 'tape', 'tee',
]);
const SQUARE_CORNERS: ReadonlySet<string> = new Set(['rectangle', 'component', 'activation', 'fragment']);

/** The corners of an open container. */
export const FRAME_RADIUS = 10;

/** The corner radius ShapeOutline draws when `border-radius` is not set. */
export function defaultRadius(shape: string, h: number): number {
  if (shape === 'rounded') return Math.round(Math.min(16, h / 3));
  if (shape === 'text' || shape === 'lifeline') return 3;
  if (shape === 'class' || shape === 'interface' || shape === 'entity' || shape === 'link-table') return 4;
  return SQUARE_CORNERS.has(shape) || NO_CORNERS.has(shape) ? 0 : 5;
}

/** Style keys that mean nothing on a shape: a dot and a bar are all line colour, an icon has only its picture's colour. */
const NOT_APPLIED: Record<string, readonly string[]> = {
  initial: ['fill'],
  bar: ['fill'],
  destroy: ['fill'],
  icon: ['fill', 'stroke-width', 'stroke-dash'],
};
const TEXT_KEYS: ReadonlySet<string> = new Set(['font', 'font-size', 'font-color', 'bold', 'italic', 'underline']);

/**
 * Whether a style key changes how a shape is drawn. The properties panel offers
 * only these, and `style-applies.test.ts` checks each of them on every shape:
 * a new shape that ignores one of its settings fails there.
 */
export function styleApplies(shape: string, key: string): boolean {
  if (key === 'border-radius') return !NO_CORNERS.has(shape);
  if (TEXT_KEYS.has(key)) return !SILENT_SHAPES.has(shape);
  return !NOT_APPLIED[shape]?.includes(key);
}
