/** SVG outlines for the neutral core shapes (ADR-0008), drawn to fill a w×h box. */
export function ShapeOutline({ shape, w, h, fill, stroke, strokeWidth, dash, radius }: {
  shape: string;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash?: string | undefined;
  radius?: number | undefined;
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
    default:
      return <rect x={i} y={i} width={W} height={H} rx={radius ?? 5} {...common} />;
  }
}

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
export function labelInsets(shape: string): { top: number; bottom: number; side: number } {
  switch (shape) {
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
