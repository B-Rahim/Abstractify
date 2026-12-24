/**
 * The canvas as a plain SVG: shapes, lines and real text, that drawing
 * programs, office programs and browsers open alike (draw.io's and D2's
 * exports). What is on screen is read as it is drawn, so the picture needs no
 * second renderer; HTML is written as rectangles and lines of text, never as
 * a `foreignObject`, which most programs leave blank.
 */
const NS = 'http://www.w3.org/2000/svg';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What an SVG element looks like without being told; anything else is written down. */
const PLAIN: Record<string, string> = {
  fill: 'rgb(0, 0, 0)', 'fill-opacity': '1', stroke: 'none', 'stroke-width': '1px', 'stroke-opacity': '1', 'stroke-dasharray': 'none', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter',
  opacity: '1', 'paint-order': 'normal', 'marker-start': 'none', 'marker-end': 'none', 'fill-rule': 'nonzero',
};
const INHERITED = new Set(['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'paint-order', 'fill-rule', 'marker-start', 'marker-end']);
const TEXT = ['font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline'];
/** Drawn here with attributes; the rest of an element's own are kept as they are. */
const DROPPED = new Set(['vector-effect', 'class', 'style', 'id', 'aria-hidden', 'aria-label', 'role', 'tabindex', 'focusable']);

const n = (v: number) => String(Math.round(v * 100) / 100);
const seen = (color: string) => color !== 'transparent' && !/^rgba\(.*, 0\)$/.test(color);
/** A computed colour as every program reads it: `rgb()`, and how much of it separately. */
export function plainColor(color: string): { color: string; opacity: number } {
  const srgb = /^color\(srgb ([^)]*)\)$/.exec(color)?.[1];
  const [rgb, alpha] = srgb ? srgb.split('/') : [];
  if (rgb) return { color: `rgb(${rgb.trim().split(/\s+/).map((v) => Math.round((v === 'none' ? 0 : Number(v)) * 255)).join(', ')})`, opacity: alpha === undefined ? 1 : Number(alpha) };
  const rgba = /^rgba\((.*), ([\d.]+)\)$/.exec(color);
  return rgba ? { color: `rgb(${rgba[1]})`, opacity: Number(rgba[2]) } : { color, opacity: 1 };
}
const coloured = (key: 'fill' | 'stroke', value: string): Record<string, string> => {
  const c = plainColor(value);
  return { [key]: c.color, ...(c.opacity < 1 ? { [`${key}-opacity`]: n(c.opacity) } : {}) };
};

/** The elements of `viewport` (React Flow's, at any zoom) inside `area` (its own coordinates), on `background`. */
export async function pictureSvg(viewport: HTMLElement, area: Rect, background: string, leaveOut: (el: Element) => boolean): Promise<string> {
  const m = new DOMMatrix(getComputedStyle(viewport).transform);
  const zoom = m.a || 1;
  const origin = viewport.getBoundingClientRect();
  const box = (r: DOMRect): Rect => ({ x: (r.left - origin.left) / zoom, y: (r.top - origin.top) / zoom, width: r.width / zoom, height: r.height / zoom });
  const make = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const root = make('svg', { xmlns: NS, width: n(area.width), height: n(area.height), viewBox: `${n(area.x)} ${n(area.y)} ${n(area.width)} ${n(area.height)}` });
  const defs = make('defs', {});
  root.append(defs, make('rect', { x: n(area.x), y: n(area.y), width: n(area.width), height: n(area.height), ...coloured('fill', background) }));
  const pictures: SVGElement[] = [];
  const named = new Map<string, string>();

  /**
   * Copies what a `url(#id)` points at into this picture (arrowheads), and
   * points there. One per line colour: few programs know `context-stroke`.
   */
  const linked = (value: string, stroke: string): string => {
    // React Flow's own ids hold the colour, `var(--edge)`: brackets too.
    const raw = /^url\(["']?[^#]*#(.+?)["']?\)$/.exec(value)?.[1];
    const id = raw && decodeURIComponent(raw.replace(/\\(.)/g, '$1'));
    if (!id) return value;
    const key = `${id} ${stroke}`;
    let as = named.get(key);
    if (!as) {
      const target = document.getElementById(id);
      if (!target) return 'none';
      as = `d${named.size + 1}`;
      named.set(key, as);
      const copy = copySvg(target as unknown as SVGElement, undefined, stroke);
      if (copy) (copy.setAttribute('id', as), defs.append(copy));
    }
    return `url(#${as})`;
  };

  function copySvg(el: SVGElement, parent: CSSStyleDeclaration | undefined, line = 'none'): SVGElement | undefined {
    if (el.localName === 'title' || el.localName === 'foreignObject' || leaveOut(el)) return undefined;
    const s = getComputedStyle(el);
    // Not on screen; what a definition holds never is.
    if (parent && (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0')) return undefined;
    const out = document.createElementNS(NS, el.localName);
    for (const a of el.attributes) if (!DROPPED.has(a.name) && !(a.name in PLAIN) && !a.name.startsWith('data-') && !TEXT.includes(a.name)) out.setAttribute(a.name, a.value);
    for (const [k, plain] of Object.entries(PLAIN)) {
      const v = s.getPropertyValue(k);
      if (v === (parent && INHERITED.has(k) ? parent.getPropertyValue(k) : plain)) continue;
      if (k.startsWith('marker') && !v.startsWith('url')) continue;
      const value = v.startsWith('url') ? linked(v, s.stroke) : v === 'context-stroke' ? line : v.replace(/px/g, '');
      if (k === 'fill' || k === 'stroke') {
        const c = plainColor(value);
        out.setAttribute(k, c.color);
        if (c.opacity < 1) out.setAttribute(`${k}-opacity`, n(c.opacity * Number(s.getPropertyValue(`${k}-opacity`) || 1)));
      } else if (!out.hasAttribute(k)) out.setAttribute(k, value);
    }
    if (el.localName === 'text' || el.localName === 'tspan') for (const k of TEXT) if (el.localName === 'text' || s.getPropertyValue(k) !== parent?.getPropertyValue(k)) out.setAttribute(k, s.getPropertyValue(k));
    // A part's own shadow (a sequence's block or frame); a whole svg's is set where it is placed.
    if (parent && s.filter !== 'none') out.setAttribute('style', `filter:${s.filter}`);
    if (el.localName === 'image') pictures.push(out);
    for (const c of el.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out.append(c.textContent ?? '');
      else if (c instanceof SVGElement) {
        const k = copySvg(c, s, line);
        if (k) out.append(k);
      }
    }
    // An empty group or an invisible path (a wider one that takes the pointer) says nothing.
    if (el.localName === 'g' && !out.childNodes.length) return undefined;
    if (parent && ['path', 'line', 'rect', 'circle', 'ellipse', 'polygon', 'polyline'].includes(el.localName) && !shown(s)) return undefined;
    return out;
  }
  const shown = (s: CSSStyleDeclaration) => (s.fill !== 'none' && seen(s.fill) && s.fillOpacity !== '0') || (s.stroke !== 'none' && seen(s.stroke) && s.strokeOpacity !== '0') || s.markerEnd !== 'none' || s.markerStart !== 'none';

  const ruler = document.createElement('canvas').getContext('2d')!;
  const range = document.createRange();
  /** A text as the browser broke it into lines, each at its baseline. */
  const lines = (node: Text, into: Element) => {
    const holder = node.parentElement!;
    const s = getComputedStyle(holder);
    const text = node.data;
    if (!text.trim() || !seen(s.color)) return;
    const clip = s.overflow === 'hidden' ? holder.getBoundingClientRect() : undefined;
    const rows: { text: string; left: number; right: number; top: number; height: number; cut?: boolean }[] = [];
    let i = 0;
    for (const ch of text) {
      range.setStart(node, i);
      range.setEnd(node, (i += ch.length));
      const r = range.getClientRects()[0];
      if (!r || (!r.width && !ch.trim())) continue;
      let row = rows.at(-1);
      if (!row || Math.abs(row.top - r.top) > r.height / 2) rows.push((row = { text: '', left: r.left, right: r.left, top: r.top, height: r.height }));
      if (clip && r.right > clip.right + 1) row.cut = true;
      if (row.cut) continue;
      row.text += ch;
      if (ch.trim()) row.right = r.right;
    }
    ruler.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const f = ruler.measureText('x');
    const ascent = f.fontBoundingBoxAscent / (f.fontBoundingBoxAscent + f.fontBoundingBoxDescent);
    const middle = s.textAlign === 'center';
    for (const row of rows) {
      if (clip && row.top + row.height / 2 > clip.bottom) continue;
      const words = s.textTransform === 'uppercase' ? row.text.toUpperCase() : row.text;
      const t = make('text', {
        x: n(((middle ? (row.left + row.right) / 2 : row.left) - origin.left) / zoom),
        y: n((row.top + row.height * ascent - origin.top) / zoom),
        ...coloured('fill', s.color), 'font-family': s.fontFamily, 'font-size': s.fontSize.replace('px', ''), 'font-weight': s.fontWeight,
        ...(middle ? { 'text-anchor': 'middle' } : {}),
        ...(s.fontStyle !== 'normal' ? { 'font-style': s.fontStyle } : {}),
        ...(s.textDecorationLine !== 'none' ? { 'text-decoration': s.textDecorationLine } : {}),
      });
      t.textContent = row.cut ? `${words.trimEnd().slice(0, -1)}…` : words.trim();
      into.append(t);
    }
  };

  /** An HTML element's own background and border. */
  const own = (el: Element, s: CSSStyleDeclaration, into: Element) => {
    const w = parseFloat(s.borderTopWidth) || 0;
    const border = w > 0 && s.borderTopStyle !== 'none' && seen(s.borderTopColor);
    const fill = seen(s.backgroundColor);
    if (!fill && !border) return;
    const b = box(el.getBoundingClientRect());
    if (!b.width || !b.height) return;
    const r = Math.min(parseFloat(s.borderTopLeftRadius) || 0, b.width / 2, b.height / 2);
    const inset = border ? w / 2 : 0;
    into.append(
      make('rect', {
        x: n(b.x + inset), y: n(b.y + inset), width: n(b.width - 2 * inset), height: n(b.height - 2 * inset),
        ...(fill ? coloured('fill', s.backgroundColor) : { fill: 'none' }),
        ...(r ? { rx: n(Math.max(0, r - inset)) } : {}),
        ...(border ? { ...coloured('stroke', s.borderTopColor), 'stroke-width': n(w) } : {}),
        ...(border && s.borderTopStyle === 'dashed' ? { 'stroke-dasharray': `${n(w * 3)} ${n(w * 2)}` } : {}),
      }),
    );
  };

  /** Draws what is in `el`, in the order the browser stacks it. */
  const paint = (el: Element, into: Element) => {
    const items: { z: number; draw: () => void }[] = [];
    const gather = (parent: Element) => {
      for (const c of parent.childNodes) {
        if (c instanceof Text) items.push({ z: 0, draw: () => lines(c, into) });
        if (!(c instanceof Element) || leaveOut(c)) continue;
        const s = getComputedStyle(c);
        if (s.display === 'none' || s.opacity === '0') continue;
        const placed = s.zIndex !== 'auto';
        const z = placed ? Number(s.zIndex) : 0;
        if (c instanceof SVGSVGElement) {
          items.push({
            z,
            draw: () => {
              const at = c.getScreenCTM();
              if (!at) return;
              const g = make('g', { transform: `matrix(${n(at.a / zoom)} 0 0 ${n(at.d / zoom)} ${n((at.e - origin.left) / zoom)} ${n((at.f - origin.top) / zoom)})`, ...(s.opacity !== '1' ? { opacity: s.opacity } : {}), ...(s.filter !== 'none' ? { style: `filter:${s.filter}` } : {}) });
              for (const k of c.children) {
                const copy = copySvg(k as SVGElement, k.localName === 'defs' ? undefined : defaults);
                if (copy && k.localName !== 'defs') g.append(copy);
              }
              if (g.childNodes.length) into.append(g);
            },
          });
        } else if (placed || s.opacity !== '1' || s.transform !== 'none') {
          items.push({
            z,
            draw: () => {
              const g = make('g', s.opacity !== '1' ? { opacity: s.opacity } : {});
              if (s.visibility !== 'hidden') own(c, s, g);
              paint(c, g);
              if (g.childNodes.length) into.append(g);
            },
          });
        } else {
          if (s.visibility !== 'hidden') items.push({ z: 0, draw: () => own(c, s, into) });
          gather(c);
        }
      }
    };
    gather(el);
    items.sort((a, b) => a.z - b.z);
    for (const i of items) i.draw();
  };
  // The outermost element of an svg inherits nothing written down: what it has is compared with SVG's own defaults.
  const defaults = { getPropertyValue: (k: string) => PLAIN[k] ?? '' } as unknown as CSSStyleDeclaration;

  paint(viewport, root);
  await Promise.all(pictures.map(embed));
  return new XMLSerializer().serializeToString(root);
}

/** A picture's bytes go into the file: it is looked at elsewhere. */
async function embed(el: SVGElement): Promise<void> {
  const href = el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
  if (!href || href.startsWith('data:')) return;
  try {
    const blob = await (await fetch(href)).blob();
    const data = await new Promise<string>((ok, bad) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => bad(r.error ?? new Error('unreadable'));
      r.readAsDataURL(blob);
    });
    el.setAttribute('href', data);
  } catch {
    el.remove();
  }
}
