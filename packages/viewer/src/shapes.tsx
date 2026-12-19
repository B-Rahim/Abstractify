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
    default:
      return <rect x={i} y={i} width={W} height={H} rx={radius ?? 5} {...common} />;
  }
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
    default:
      return { top: 4, bottom: 4, side: 10 };
  }
}
