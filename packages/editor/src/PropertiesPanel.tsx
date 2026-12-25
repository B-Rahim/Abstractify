import { CLASS_RELATIONS, CLASS_SHAPES, ENTITY_SHAPES, lineLook, MESSAGE_KINDS, type Connection, type EditOp, type EditResult, type Element, type Scalar, type StyleMap } from '@abstractify/core';
import { RelationGlyph, relationLabel, TABLE_CHOICES } from './relations';
import { defaultRadius, FRAME_RADIUS, styleApplies } from '@abstractify/viewer/shapes';
import { ICONS } from '@abstractify/viewer/icons';
import type { ElementInfo } from '@abstractify/viewer/data';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CLASS_ICONS, classType } from '@abstractify/viewer/class-look';
import { ContextMenu } from './ContextMenu';
import { type KindChoice } from './edits';
import { DASHES, FONTS, STYLE_PRESETS, connectionStyleOps, effectiveChange, elementStyleOps, hexOf, inheritedStyle, numberOf, presetChange, shownDash, solidValue, sourceOf, toggleValue, TOGGLE_DEFAULTS, LINE_TOGGLE_DEFAULTS, type StyleChange, type StyleSource } from './properties';

/**
 * The editable part of the properties panel (docs/design.md "Editor", draw.io's
 * Format panel): an element's or a connection's fields, and a Style section
 * that writes inline `style { }`. Every change is one DSL edit through
 * `EditorModel.edit`, so it is one undo step (ADR-0023). Text fields change the
 * file when they are left or Enter is pressed, not on every key.
 */

type Edit = (ops: EditOp[], status: string) => EditResult;

// ---------------------------------------------------------------- fields

/** A text field that commits when left or on Enter; Escape puts the value back. */
function Field({ value, onCommit, multiline, lines, placeholder, mono, label, title, valid, list }: { value: string; onCommit: (text: string) => void; multiline?: boolean; /** Of more lines too: Shift+Enter starts one, Enter saves, as on the canvas. */ lines?: boolean; placeholder?: string; mono?: boolean; label: string; title?: string; valid?: (text: string) => boolean; list?: string }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const cancel = useRef(false);
  // A change from elsewhere (undo, the DSL panel) shows unless the user is typing here.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  const commit = () => {
    focused.current = false;
    // Escape, or a value the field refuses (not a colour, not a number): the old value comes back.
    if (cancel.current || (valid && !valid(draft))) {
      cancel.current = false;
      setDraft(value);
      return;
    }
    if (draft !== value) onCommit(draft);
  };
  const common = {
    'aria-label': label,
    title,
    value: draft,
    placeholder,
    className: `p-input${mono ? ' mono' : ''}`,
    onFocus: () => (focused.current = true),
    onBlur: commit,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Escape') {
        cancel.current = true;
        e.currentTarget.blur();
        e.stopPropagation();
      } else if (e.key === 'Enter' && (lines ? !e.shiftKey : !multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
  };
  return multiline || lines ? <textarea rows={lines ? draft.split('\n').length : 3} {...common} /> : <input {...common} {...(list ? { list } : {})} />;
}

/** The words offered for a class's stereotype. Only suggestions: any other word can be typed. */
const STEREOTYPES = ['abstract', 'interface', 'data', 'model', 'entity', 'enumeration', 'exception'] as const;

/** The icon and colour a class gets from this word (ADR-0040). */
function ClassGlyph({ shape, word }: { shape: string; word: string | undefined }) {
  const type = classType(shape, word);
  return (
    <svg className="class-glyph" width={14} height={14} viewBox="0 0 24 24" aria-hidden="true">
      <path d={CLASS_ICONS[type]} fill="none" stroke={`var(--class-${type})`} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** What a class says it is: a text field, with a list of the usual words, each with the icon and colour it gives. */
function StereotypeField({ shape, value, onCommit }: { shape: string; value: string; onCommit: (text: string) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const right = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setMenu(undefined), []);
  const open = () => {
    const r = box.current!.getBoundingClientRect();
    right.current = r.right; // no room on the right of the panel: it ends where the field ends
    setMenu({ x: r.left, y: r.bottom + 2 });
  };
  const pick = (word: string) => () => word !== value && onCommit(word);
  const option = (label: string, word: string) => ({ label, icon: <ClassGlyph shape={shape} word={word} />, checked: word === value.trim().toLowerCase(), run: pick(word) });
  return (
    <div className="p-suggest" ref={box}>
      <ClassGlyph shape={shape} word={value} />
      <Field label="Stereotype" value={value} placeholder="none" title="Shown as «…» over the name, and gives the class its colour. Pick a word or type your own" onCommit={onCommit} />
      <button type="button" className="p-suggest-open" aria-label="Suggestions for the stereotype" title="Suggestions" aria-haspopup="menu" aria-expanded={!!menu} onClick={() => (menu ? close() : open())}>
        <span className="chevron" aria-hidden="true" />
      </button>
      {menu && <ContextMenu label="Stereotype" screen={menu} beside={right.current} keepOpenIn={box} onClose={close} items={[option('none', ''), 'separator', ...STEREOTYPES.map((w) => option(w, w))]} />}
    </div>
  );
}

function Row({ label, children, source, onReset }: { label: string; children: ReactNode; source?: StyleSource | undefined; onReset?: () => void }) {
  return (
    <div className={`p-row${source?.from === 'inline' ? ' set' : ''}`}>
      <span className="p-label">{label}</span>
      <div className="p-control">{children}</div>
      <SourceMark source={source} onReset={onReset} />
    </div>
  );
}

/** Where a style value comes from: set here (with a reset), a tag, the kind, or nothing (Figma's override marks). */
function SourceMark({ source, onReset }: { source?: StyleSource | undefined; onReset?: (() => void) | undefined }) {
  if (!source) return <span className="p-source" />;
  if (source.from === 'inline')
    return (
      <button className="p-source p-reset" title="Set here: reset to the tag or kind style" aria-label="Reset" onClick={onReset}>
        ↺
      </button>
    );
  if (source.from === 'tag') return <span className="p-source" title={`From tag ${source.tag}`}>#</span>;
  if (source.from === 'kind') return <span className="p-source" title="From the kind">k</span>;
  return <span className="p-source" />;
}

/** A CSS colour as `#rrggbb` for the colour input, if the browser can read it. */
function toHex(v: Scalar | undefined): string | undefined {
  const hex = hexOf(v);
  if (hex || typeof v !== 'string') return hex;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = '#000001';
  ctx.fillStyle = v;
  return ctx.fillStyle === '#000001' ? undefined : hexOf(ctx.fillStyle);
}

/** Empty (no colour) or anything CSS reads as a colour: `#d79b00`, `teal`, `rgb(…)`. */
const isColor = (t: string) => !t.trim() || CSS.supports('color', t.trim());

/** A colour swatch (the browser's picker) and its value as text. The picker commits when it closes. */
function ColorControl({ value, onSet, label }: { value: Scalar | undefined; onSet: (v: string | undefined) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const hex = toHex(value);
  // The colour while the picker is open: a controlled input is put back to its old value after every move otherwise.
  const [live, setLive] = useState<string>();
  useEffect(() => setLive(undefined), [hex]);
  const set = useRef(onSet);
  set.current = onSet;
  // React's onChange fires on every move in the picker: only the native `change` (picker closed) is an edit.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onChange = () => set.current(el.value);
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
  return (
    <span className="p-color">
      <input ref={ref} type="color" aria-label={`${label} colour`} value={live ?? hex ?? '#ffffff'} className={live || hex ? '' : 'unset'} onChange={(e) => setLive(e.target.value)} />
      <Field label={label} value={value === undefined ? '' : String(value)} placeholder="none" mono valid={isColor} onCommit={(t) => onSet(t.trim() || undefined)} />
    </span>
  );
}

/**
 * A number with its unit. Unset, it shows what the canvas draws (`fallback`),
 * not an empty "auto", so the user sees the value they would be changing.
 */
function NumberControl({ value, onSet, label, min, max, unit, scale = 1, fallback }: { value: Scalar | undefined; onSet: (v: number | undefined) => void; label: string; min?: number; max?: number; unit?: string; scale?: number; fallback?: number }) {
  const fmt = (n: number) => String(Math.round(n * scale * 100) / 100);
  const shown = typeof value === 'number' ? fmt(value) : value === undefined ? (fallback === undefined ? '' : fmt(fallback)) : String(value);
  return (
    <span className="p-number">
      <Field
        label={label}
        value={shown}
        valid={(t) => numberOf(t) !== null}
        onCommit={(t) => {
          const n = numberOf(t, min, max);
          if (n !== null) onSet(n === undefined ? undefined : n / scale);
        }}
      />
      {unit && <span className="p-unit">{unit}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- style

/**
 * What the canvas draws when a style is not set (packages/viewer: Canvas.tsx,
 * styles.css; corner radius from shapes.tsx), shown in the number fields in place of "auto".
 */
const TEXT_STYLE = ['font', 'font-size', 'font-color', 'bold', 'italic', 'underline'];
const DRAWN_DEFAULTS = {
  elementLine: (role: string | undefined) => (role === 'block' ? 1.6 : role === 'frame' ? 1.2 : 1.3),
  opacity: 1,
  fontSize: 13,
  connectionLine: 1.4,
  arrowLine: 1.6,
  connectionText: 11,
  arrowText: 12,
};

interface StyleProps {
  /** The style the canvas draws (kind < tags < inline, plus automatic group colours). */
  effective: StyleMap;
  inline: StyleMap;
  inherited: ReturnType<typeof inheritedStyle>;
  onChange: (change: StyleChange, what: string) => void;
  /** How many things the change applies to (shown when more than one). */
  count: number;
  /** What the canvas draws for the line width and corner radius when they are not set. */
  drawn: { line: number; radius: number };
  /** Whether a key changes how what is selected is drawn: only those are offered. */
  applies: (key: string) => boolean;
}

export type FormatTab = 'style' | 'text' | 'details';
const TAB_KEY = 'abstractify.propertiesTab';
const TAB_LABELS: Record<FormatTab, string> = { style: 'Style', text: 'Text', details: 'Details' };

/**
 * draw.io's Format panel: one panel, its parts on tabs (Style, Text, Details),
 * one shown at a time. The tab picked last is kept, for the next selection and
 * after a reload; a selection without that tab shows its first one.
 */
function FormatTabs({ tabs }: { tabs: { id: FormatTab; content: ReactNode }[] }) {
  const [picked, setPicked] = useState<FormatTab>(() => {
    try {
      const kept = localStorage.getItem(TAB_KEY);
      if (kept === 'style' || kept === 'text' || kept === 'details') return kept;
    } catch {
      /* not kept */
    }
    return 'style';
  });
  const shown = tabs.find((t) => t.id === picked) ?? tabs[0]!;
  const pick = (id: FormatTab) => {
    setPicked(id);
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      /* not kept */
    }
  };
  return (
    <>
      <div className="p-tabs" role="tablist" aria-label="Format">
        {tabs.map((t) => (
          <button key={t.id} role="tab" id={`p-tab-${t.id}`} aria-selected={t.id === shown.id} aria-controls="p-tabpanel" className={t.id === shown.id ? 'on' : ''} onClick={() => pick(t.id)}>
            {TAB_LABELS[t.id]}
          </button>
        ))}
      </div>
      <div className="p-tabpanel" role="tabpanel" id="p-tabpanel" aria-labelledby={`p-tab-${shown.id}`}>
        {shown.content}
      </div>
    </>
  );
}

/** draw.io's Style tab (swatches, fill and line) or its Text tab (`part`). */
function ElementStyle({ effective, inline, inherited, onChange, count, part, drawn, applies }: StyleProps & { part: 'style' | 'text' }) {
  const src = (k: string) => sourceOf(k, inline, inherited);
  const reset = (k: string) => () => onChange({ [k]: undefined }, `reset ${k}`);
  const set = (k: string, what = k) => (v: Scalar | undefined) => onChange({ [k]: v }, v === undefined ? `cleared ${what}` : `set ${what}`);
  const toggle = (k: string) => () => onChange({ [k]: toggleValue(k, effective[k], inherited.style[k]) }, `toggled ${k}`);
  const on = (k: string) => (typeof effective[k] === 'boolean' ? effective[k] : TOGGLE_DEFAULTS[k]);
  const dash = DASHES.find((d) => d.value === shownDash(effective['stroke-dash']));
  const many = count > 1 && <p className="p-count-note">Applies to all {count} selected elements.</p>;
  if (part === 'text')
    return (
      <section className="p-style" aria-label="Text">
        {many}
        <TextRows effective={effective} src={src} reset={reset} set={set} toggle={toggle} on={on} onChange={onChange} />
      </section>
    );
  return (
    <section className="p-style" aria-label="Style">
      {many}
      <div className="p-presets" role="group" aria-label="Colour presets">
        <button className="p-swatch none" title="No colour: the kind's and tags' colours" aria-label="No colour" onClick={() => onChange(presetChange('none'), 'cleared the colours')} />
        {STYLE_PRESETS.map((p) => (
          <button
            key={p.name}
            className={`p-swatch${inline.fill === p.fill && inline.stroke === p.stroke ? ' on' : ''}`}
            style={{ background: p.fill, borderColor: p.stroke }}
            title={`${p.name}: fill ${p.fill}, line ${p.stroke}`}
            aria-label={`${p.name} preset`}
            onClick={() => onChange(presetChange(p), `made it ${p.name}`)}
          />
        ))}
      </div>
      {applies('fill') && (
        <Row label="Fill" source={src('fill')} onReset={reset('fill')}>
          <ColorControl label="Fill" value={effective.fill} onSet={set('fill')} />
        </Row>
      )}
      <Row label="Line" source={src('stroke')} onReset={reset('stroke')}>
        <ColorControl label="Line" value={effective.stroke} onSet={set('stroke', 'line colour')} />
      </Row>
      {applies('stroke-width') && (
        <Row label="Line width" source={src('stroke-width')} onReset={reset('stroke-width')}>
          <NumberControl label="Line width" value={effective['stroke-width']} fallback={drawn.line} min={0} max={20} unit="px" onSet={set('stroke-width', 'line width')} />
        </Row>
      )}
      {applies('stroke-dash') && <Row label="Pattern" source={src('stroke-dash')} onReset={reset('stroke-dash')}>
        <select className="p-input" aria-label="Line pattern" value={dash ? String(dash.value ?? '') : 'custom'} onChange={(e) => set('stroke-dash', 'line pattern')(e.target.value ? Number(e.target.value) : solidValue(inherited.style['stroke-dash']))}>
          {DASHES.map((d) => (
            <option key={d.label} value={d.value ?? ''}>
              {d.label}
            </option>
          ))}
          {!dash && <option value="custom">Dash {String(effective['stroke-dash'])}</option>}
        </select>
      </Row>}
      {applies('border-radius') && (
        <Row label="Rounded" source={src('border-radius')} onReset={reset('border-radius')}>
          <NumberControl label="Corner radius" value={effective['border-radius']} fallback={drawn.radius} min={0} max={100} unit="px" onSet={set('border-radius', 'corner radius')} />
        </Row>
      )}
      <Row label="Opacity" source={src('opacity')} onReset={reset('opacity')}>
        <NumberControl label="Opacity" value={effective.opacity} fallback={DRAWN_DEFAULTS.opacity} min={0} max={100} unit="%" scale={100} onSet={set('opacity')} />
      </Row>
      <Row label="Shadow" source={src('shadow')} onReset={reset('shadow')}>
        <label className="p-check">
          <input type="checkbox" checked={on('shadow')} onChange={toggle('shadow')} /> Drop shadow
        </label>
      </Row>

    </section>
  );
}

/** The Text tab's rows: font, size, colour and emphasis. */
function TextRows({ effective, size = DRAWN_DEFAULTS.fontSize, src, reset, set, toggle, on, onChange }: { effective: StyleMap; /** The font size drawn when none is set. */ size?: number; src: (k: string) => StyleSource; reset: (k: string) => () => void; set: (k: string, what?: string) => (v: Scalar | undefined) => void; toggle: (k: string) => () => void; on: (k: string) => boolean | undefined; onChange: StyleProps['onChange'] }) {
  return (
    <>
      <Row label="Font" source={src('font')} onReset={reset('font')}>
        <select className="p-input" aria-label="Font" value={String(effective.font ?? '')} onChange={(e) => set('font')(e.target.value || undefined)}>
          {FONTS.map((f) => (
            <option key={f.label} value={f.value ?? ''}>
              {f.label}
            </option>
          ))}
          {effective.font !== undefined && !FONTS.some((f) => f.value === effective.font) && <option value={String(effective.font)}>{String(effective.font)}</option>}
        </select>
      </Row>
      <Row label="Size" source={src('font-size')} onReset={reset('font-size')}>
        <NumberControl label="Font size" value={effective['font-size']} fallback={size} min={6} max={96} unit="px" onSet={set('font-size', 'font size')} />
      </Row>
      <Row label="Colour" source={src('font-color')} onReset={reset('font-color')}>
        <ColorControl label="Text" value={effective['font-color']} onSet={set('font-color', 'text colour')} />
      </Row>
      <Row label="Emphasis" source={['bold', 'italic', 'underline'].map(src).find((s) => s.from === 'inline')} onReset={() => onChange({ bold: undefined, italic: undefined, underline: undefined }, 'reset the text style')}>
        <span className="p-toggles" role="group" aria-label="Text style">
          <button className={`p-toggle${on('bold') ? ' on' : ''}`} aria-pressed={on('bold')} title="Bold" onClick={toggle('bold')}>
            <b>B</b>
          </button>
          <button className={`p-toggle${on('italic') ? ' on' : ''}`} aria-pressed={on('italic')} title="Italic" onClick={toggle('italic')}>
            <i>I</i>
          </button>
          <button className={`p-toggle${on('underline') ? ' on' : ''}`} aria-pressed={on('underline')} title="Underline" onClick={toggle('underline')}>
            <u>U</u>
          </button>
        </span>
      </Row>
    </>
  );
}

/** The Text tab of a line (a connection, a message, a loose arrow): how its label looks. */
function LineText({ effective, inline, inherited, size, onChange }: Pick<StyleProps, 'effective' | 'inline' | 'inherited' | 'onChange'> & { size: number }) {
  return (
    <section className="p-style" aria-label="Text">
      <TextRows
        effective={effective}
        size={size}
        src={(k) => sourceOf(k, inline, inherited)}
        reset={(k) => () => onChange({ [k]: undefined }, `reset ${k}`)}
        set={(k, what = k) => (v) => onChange({ [k]: v }, v === undefined ? `cleared ${what}` : `set ${what}`)}
        toggle={(k) => () => onChange({ [k]: toggleValue(k, effective[k], inherited.style[k], LINE_TOGGLE_DEFAULTS) }, `toggled ${k}`)}
        on={(k) => (typeof effective[k] === 'boolean' ? effective[k] : LINE_TOGGLE_DEFAULTS[k])}
        onChange={onChange}
      />
    </section>
  );
}

// ---------------------------------------------------------------- element

export function ElementProperties({
  info,
  el,
  kindStyle,
  tagStyles,
  choices,
  stylePaths,
  shapes,
  node,
  edit,
  onRenamed,
  onShowText,
}: {
  info: ElementInfo;
  /** The element as written (its inline style), from the project model. */
  el: Element;
  kindStyle: StyleMap | undefined;
  tagStyles: Record<string, StyleMap>;
  choices: KindChoice[];
  /** Elements a style change applies to: the selection (this element first). */
  stylePaths: string[];
  /** How each of them is drawn: a setting shows when it changes any of them. */
  shapes: { shape: string; role?: string | undefined; named?: boolean }[];
  /** The element as drawn in this view, for the line width and corner radius drawn when unset. */
  node?: { role: string; height: number; lane?: true } | undefined;
  /** One DSL edit of this diagram: one undo step. */
  edit: Edit;
  /** The element's path changed (its id was edited). */
  onRenamed: (path: string) => void;
  onShowText: () => void;
}) {
  const path = info.path;
  const id = path.split('.').pop()!;
  const inherited = inheritedStyle(kindStyle, el.tags, tagStyles);
  const attr = (key: string, what: string) => (t: string) => {
    const v = t.trim();
    edit([{ op: 'setAttribute', path, key, ...(v ? { value: key === 'description' ? t : v } : {}) }], `${v ? 'set' : 'cleared'} the ${what} of ${info.label}`);
  };
  const rows = (key: 'fields' | 'methods', what: string) => (t: string) => {
    const list = t.split('\n').map((r) => r.trim()).filter(Boolean);
    edit([{ op: 'setAttribute', path, key, ...(list.length ? { value: list } : {}) }], `${list.length ? 'set' : 'cleared'} the ${what} of ${info.label}`);
  };

  // A container, open or closed, is drawn as a box whatever its shape; a sequence's participant always shows its name.
  const applies = (key: string) => shapes.some((s) => (s.named && TEXT_STYLE.includes(key)) || styleApplies(s.role === 'frame' || s.role === 'block' ? 'rectangle' : s.shape, key));
  const styleChange = (part: 'style' | 'text') => (
    <ElementStyle
      part={part}
      effective={info.style}
      inline={el.style}
      inherited={inherited}
      count={stylePaths.length}
      drawn={{
        line: info.shape === 'fragment' && !node ? DRAWN_DEFAULTS.elementLine('frame') : DRAWN_DEFAULTS.elementLine(node?.role),
        radius: node?.role === 'frame' && info.shape !== 'fragment' && !node.lane ? FRAME_RADIUS : node?.role === 'block' ? 0 : defaultRadius(info.shape, node?.height ?? 60),
      }}
      applies={applies}
      onChange={(change, what) => {
        const ops = stylePaths.flatMap((p) => elementStyleOps([p], p === path ? effectiveChange(change, el.style) : change));
        if (ops.length) edit(ops, stylePaths.length > 1 ? `${what} of ${stylePaths.length} elements` : `${what} of ${info.label}`);
      }}
    />
  );
  const details = (
    <>
      <section aria-label="Properties">
        <Row label="Label">
          <Field label="Label" lines value={info.label} placeholder={id} onCommit={(t) => edit([{ op: 'setLabel', path, label: t.trim() }], t.trim() ? `renamed to ${t.trim()}` : 'cleared the text')} />
        </Row>
        {CLASS_SHAPES.has(el.shape) && (
          <>
            {!ENTITY_SHAPES.has(el.shape) && (
              <Row label="Stereotype">
                <StereotypeField shape={el.shape} value={el.stereotype ?? ''} onCommit={attr('stereotype', 'stereotype')} />
              </Row>
            )}
            {/* A class box's rows, one per line, typed as UML writes them (StarUML's Quick Edit; ADR-0026). */}
            <div className="p-row p-wide">
              <span className="p-label">Fields</span>
              <Field label="Fields" multiline mono value={(el.fields ?? []).join('\n')} placeholder={ENTITY_SHAPES.has(el.shape) ? 'customer_id: int FK (one per line, Ctrl+Enter to save)' : '-id: int (one per line, Ctrl+Enter to save)'} onCommit={rows('fields', 'fields')} />
            </div>
            {!ENTITY_SHAPES.has(el.shape) && (
              <div className="p-row p-wide">
                <span className="p-label">Methods</span>
                <Field label="Methods" multiline mono value={(el.methods ?? []).join('\n')} placeholder="+total(): Money (one per line)" onCommit={rows('methods', 'methods')} />
              </div>
            )}
          </>
        )}
        <Row label="Icon">
          <Field label="Icon" mono value={el.icon ?? ''} placeholder="none" title="A built-in icon's name (database, aws…) or a picture of the project (images/plan.png), drawn on the shape" list="abs-icons" valid={(t) => !t.trim() || t.trim() in ICONS || /\.(png|jpe?g|gif|webp|svg)$/i.test(t.trim())} onCommit={attr('icon', 'icon')} />
          <datalist id="abs-icons">
            {Object.entries(ICONS).map(([name, d]) => (
              <option key={name} value={name}>
                {d.label}
              </option>
            ))}
          </datalist>
        </Row>
        <div className="p-row p-wide">
          <span className="p-label">Description</span>
          <Field label="Description" multiline value={el.description ?? ''} placeholder="none (Ctrl+Enter to save)" onCommit={attr('description', 'description')} />
        </div>
        <Row label="Link">
          <Field label="Link" value={el.link ?? ''} placeholder="none" onCommit={attr('link', 'link')} />
        </Row>
      </section>


      <button className="p-text-link" onClick={onShowText}>
        Edit in the DSL text
      </button>
    </>
  );

  return (
    <div className="p-fields">
      <FormatTabs
        tabs={[
          { id: 'style', content: styleChange('style') },
          ...(applies('font') ? [{ id: 'text' as const, content: styleChange('text') }] : []),
          { id: 'details', content: details },
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------- connection

/** Each kind of message, as a picture and in words (ADR-0027). */
const MESSAGE_LOOK: Record<(typeof MESSAGE_KINDS)[number], { glyph: string; label: string }> = {
  call: { glyph: 'plain', label: 'Call (solid line)' },
  return: { glyph: 'dependency', label: 'Return (dashed)' },
  async: { glyph: 'association', label: 'Async (open head)' },
  create: { glyph: 'create', label: 'Creates the participant' },
  destroy: { glyph: 'destroy', label: 'Ends the participant' },
};

export function ConnectionProperties({ conn, style, tagStyles, fromLabel, toLabel, edit, tables, onRelate, onClose, inSequence }: { conn: Connection; style: StyleMap; tagStyles: Record<string, StyleMap>; fromLabel: string; toLabel: string; edit: Edit; /** Between two tables: how many on each side, instead of what it means between classes. */ tables: boolean; onRelate: (relation: string | undefined) => void; onClose: () => void; inSequence?: boolean }) {
  const id = conn.id;
  const inherited = inheritedStyle(undefined, conn.tags, tagStyles);
  const src = (k: string) => sourceOf(k, conn.style, inherited);
  const change = (c: StyleChange, what: string) => {
    const real = effectiveChange(c, conn.style);
    const ops = connectionStyleOps([id], real);
    if (ops.length) edit(ops, `${what} of the connection`);
  };
  const attr = (key: string, what: string) => (t: string) => edit([{ op: 'setConnectionAttribute', id, key, ...(t.trim() ? { value: key === 'description' ? t : t.trim() } : {}) }], `${t.trim() ? 'set' : 'cleared'} the ${what} of the connection`);
  const dashedByKind = lineLook(conn.direction, conn.relation, style, conn.message).dashed;
  const dash = DASHES.find((d) => d.value === shownDash(style['stroke-dash'], dashedByKind));
  const arrow = conn.direction === 'both' ? '↔' : conn.direction === 'none' ? '—' : '→';
  const connDetails = (
        <section aria-label="Properties">
          <Row label="Label">
            <Field label="Label" lines value={conn.label ?? ''} placeholder="none" onCommit={(t) => edit([{ op: 'setConnectionLabel', id, ...(t.trim() ? { label: t.trim() } : {}) }], t.trim() ? `labelled the connection ${t.trim()}` : 'cleared the label of the connection')} />
          </Row>
          {inSequence ? (
            <>
          {/* A sequence's message (ADR-0027): what kind it is, as pictures. */}
          <div className="p-row p-wide">
            <span className="p-label">Message</span>
            <div className="p-relations" role="radiogroup" aria-label="Message kind">
              {MESSAGE_KINDS.map((k) => {
                const on = (conn.message ?? 'call') === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={on ? 'on' : ''}
                    onClick={() => !on && edit([{ op: 'setConnectionAttribute', id, key: 'message', ...(k === 'call' ? {} : { value: k }) }], `made the message a ${k}`)}
                  >
                    <RelationGlyph relation={MESSAGE_LOOK[k].glyph} />
                    <span>{MESSAGE_LOOK[k].label}</span>
                  </button>
                );
              })}
            </div>
          </div>
            </>
          ) : (
            <>
          {/* What the line means, as pictures (ADR-0026): the line and its head, with the name beside. */}
          <div className="p-row p-wide">
            <span className="p-label">Relation</span>
            <div className="p-relations" role="radiogroup" aria-label="Relation">
              {[undefined, ...(tables ? TABLE_CHOICES : CLASS_RELATIONS)].map((r) => (
                <button
                  key={r ?? 'none'}
                  type="button"
                  role="radio"
                  aria-checked={(conn.relation ?? undefined) === r}
                  className={(conn.relation ?? undefined) === r ? 'on' : ''}
                  title={r ? relationLabel(r) : 'A plain line'}
                  onClick={() => (conn.relation ?? undefined) !== r && onRelate(r)}
                >
                  <RelationGlyph relation={r ?? 'plain'} />
                  <span>{r ? relationLabel(r) : 'Plain line'}</span>
                </button>
              ))}
            </div>
          </div>
          <Row label="From end">
            <Field label="From end" value={conn.fromLabel ?? ''} placeholder="none" title={`Text by the ${fromLabel} end, such as 1 or 0..*`} list="abs-multiplicities" onCommit={attr('from-label', 'start label')} />
          </Row>
          <Row label="To end">
            <Field label="To end" value={conn.toLabel ?? ''} placeholder="none" title={`Text by the ${toLabel} end, such as 1 or 0..*`} list="abs-multiplicities" onCommit={attr('to-label', 'end label')} />
          </Row>
          <datalist id="abs-multiplicities">
            {['1', '0..1', '0..*', '1..*', '*'].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
            </>
          )}
          <div className="p-row p-wide">
            <span className="p-label">Description</span>
            <Field label="Description" multiline value={conn.description ?? ''} placeholder="none (Ctrl+Enter to save)" onCommit={attr('description', 'description')} />
          </div>
        </section>
  );
  const connStyle = (
        <section className="p-style" aria-label="Style">
          <Row label="Line" source={src('stroke')} onReset={() => change({ stroke: undefined }, 'reset the line colour')}>
            <ColorControl label="Line" value={style.stroke} onSet={(v) => change({ stroke: v }, v ? 'set the line colour' : 'cleared the line colour')} />
          </Row>
          <Row label="Width" source={src('stroke-width')} onReset={() => change({ 'stroke-width': undefined }, 'reset the line width')}>
            <NumberControl label="Line width" value={style['stroke-width']} fallback={DRAWN_DEFAULTS.connectionLine} min={0} max={20} unit="px" onSet={(v) => change({ 'stroke-width': v }, 'set the line width')} />
          </Row>
          <Row label="Pattern" source={src('stroke-dash')} onReset={() => change({ 'stroke-dash': undefined }, 'reset the line pattern')}>
            <select className="p-input" aria-label="Line pattern" value={dash ? String(dash.value ?? '') : 'custom'} onChange={(e) => change({ 'stroke-dash': e.target.value ? Number(e.target.value) : solidValue(inherited.style['stroke-dash'], dashedByKind) }, 'set the line pattern')}>
              {DASHES.map((d) => (
                <option key={d.label} value={d.value ?? ''}>
                  {d.label}
                </option>
              ))}
              {!dash && <option value="custom">Dash {String(style['stroke-dash'])}</option>}
            </select>
          </Row>
        </section>
  );
  return (
    <aside className="details" aria-label="Connection">
      <div className="d-head">
        <div>
          <div className="d-kind">Connection</div>
          <h2 className="d-title p-conn-title">
            {fromLabel} {arrow} {toLabel}
          </h2>
        </div>
        <button className="text-btn" onClick={onClose} aria-label="Close details">
          ✕
        </button>
      </div>
      <div className="p-fields">
        <FormatTabs
          tabs={[
            { id: 'style', content: connStyle },
            { id: 'text', content: <LineText effective={style} inline={conn.style} inherited={inherited} size={DRAWN_DEFAULTS.connectionText} onChange={change} /> },
            { id: 'details', content: connDetails },
          ]}
        />
      </div>
    </aside>
  );
}


// ---------------------------------------------------------------- loose arrow

type ArrowLookChange = { label?: string | undefined; direction?: 'forward' | 'both' | 'none' | undefined; style?: Record<string, Scalar | undefined> };

/**
 * A loose arrow (a drawing, not yet a connection): its label, arrowheads and
 * line style, as draw.io's edge style. Kept in the layout; carried into the
 * connection it becomes once both ends are on shapes.
 */
export function ArrowProperties({ arrow, onLook, onDelete, onClose }: { arrow: { id: string; label?: string; direction?: 'forward' | 'both' | 'none'; relation?: string; style?: Record<string, Scalar> }; onLook: (look: ArrowLookChange, what: string) => void; onDelete: () => void; onClose: () => void }) {
  const style = arrow.style ?? {};
  const set = (k: string, v: Scalar | undefined, what: string) => style[k] !== v && onLook({ style: { [k]: v } }, what);
  const dash = DASHES.find((d) => d.value === style['stroke-dash']);
  const dir = arrow.relation ?? arrow.direction ?? 'forward';
  return (
    <aside className="details" aria-label="Arrow">
      <div className="d-head">
        <div>
          <h2 className="d-title">{arrow.label || 'Arrow'}</h2>
        </div>
        <button className="text-btn" onClick={onClose} aria-label="Close details">
          ✕
        </button>
      </div>
      <p className="p-note">A drawing: attach both ends to shapes to make it a connection. What is set here goes with it.</p>
      <div className="p-fields">
        <FormatTabs
          tabs={[
            {
              id: 'style',
              content: (
        <section className="p-style" aria-label="Style">
          <Row label="Line">
            <ColorControl label="Line" value={style.stroke} onSet={(v) => set('stroke', v, v ? 'set the arrow colour' : 'cleared the arrow colour')} />
          </Row>
          <Row label="Width">
            <NumberControl label="Line width" value={style['stroke-width']} fallback={DRAWN_DEFAULTS.arrowLine} min={0} max={20} unit="px" onSet={(v) => set('stroke-width', v, 'set the arrow width')} />
          </Row>
          <Row label="Pattern">
            <select className="p-input" aria-label="Line pattern" value={dash ? String(dash.value ?? '') : 'custom'} onChange={(e) => set('stroke-dash', e.target.value ? Number(e.target.value) : undefined, 'set the arrow pattern')}>
              {DASHES.map((d) => (
                <option key={d.label} value={d.value ?? ''}>
                  {d.label}
                </option>
              ))}
              {!dash && <option value="custom">Dash {String(style['stroke-dash'])}</option>}
            </select>
          </Row>
          <Row label="Arrows">
            <select className="p-input" aria-label="Arrowheads" value={dir} onChange={(e) => e.target.value !== arrow.relation && onLook({ direction: e.target.value as 'forward' | 'both' | 'none' }, 'set the arrowheads')}>
              {arrow.relation && <option value={arrow.relation}>{relationLabel(arrow.relation)}</option>}
              <option value="forward">At the end →</option>
              <option value="both">Both ends ↔</option>
              <option value="none">None —</option>
            </select>
          </Row>
          <Row label="Opacity">
            <NumberControl label="Opacity" value={style.opacity} fallback={DRAWN_DEFAULTS.opacity} min={0} max={100} unit="%" scale={100} onSet={(v) => set('opacity', v, 'set the arrow opacity')} />
          </Row>
        </section>
              ),
            },
            {
              id: 'text',
              content: <LineText effective={style} inline={style} inherited={inheritedStyle(undefined, [], {})} size={DRAWN_DEFAULTS.arrowText} onChange={(c, what) => onLook({ style: c }, `${what} of the arrow`)} />,
            },
            {
              id: 'details',
              content: (
        <section aria-label="Properties">
          <Row label="Label">
            <Field label="Label" lines value={arrow.label ?? ''} placeholder="none" onCommit={(t) => (t.trim() || '') !== (arrow.label ?? '') && onLook({ label: t.trim() || undefined }, t.trim() ? `labelled the arrow ${t.trim()}` : 'cleared the label of the arrow')} />
          </Row>
        </section>
              ),
            },
          ]}
        />
        <button className="text-btn p-delete" onClick={onDelete}>
          Delete arrow
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- diagram

export function DiagramProperties({ title, file, edit, numbered, setNumbered }: { title: string; file: string; edit: Edit; numbered?: boolean; /** Given for a sequence. */ setNumbered?: (on: boolean) => void }) {
  return (
    <div className="details empty-props">
      <div className="d-kind">Diagram</div>
      <h2 className="d-title">{title || file}</h2>
      <code className="d-path">{file}</code>
      <div className="p-fields">
        <section aria-label="Properties">
          <Row label="Title">
            <Field label="Title" value={title} placeholder={file} onCommit={(t) => edit([{ op: 'setAttribute', path: '', key: 'title', ...(t.trim() ? { value: t.trim() } : {}) }], t.trim() ? `titled the diagram ${t.trim()}` : 'cleared the title')} />
          </Row>
          {setNumbered && (
            <Row label="Messages">
              <label className="p-check">
                <input type="checkbox" checked={!!numbered} onChange={(e) => setNumbered(e.target.checked)} /> Numbered
              </label>
            </Row>
          )}
        </section>
      </div>
      <p className="muted">Select an element or a connection to see its properties and style.</p>
    </div>
  );
}
