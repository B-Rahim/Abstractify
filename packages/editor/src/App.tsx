import type { Connection, Diagnostic, EditOp, Element, Endpoint, Project, ThroughPorts } from '@abstractify/core';
import { CLASS_RELATIONS, CLASS_SHAPES, ENTITY_SHAPES, findElement, NEW_PORT, withDefinitions } from '@abstractify/core';
import { RelationGlyph, relationLabel, TABLE_CHOICES } from './relations';
import type { ElementInfo } from '@abstractify/viewer/data';
import type { Arrange, OrderChange } from '@abstractify/layout';
import { Details, Search } from '@abstractify/viewer/app';
import { LineList } from '@abstractify/viewer/line-list';
import { ARROW_MIME, Canvas, KIND_MIME, quickAddable, type CanvasEditing, type CanvasHandle, type ContextTarget } from '@abstractify/viewer/canvas';
import { key, readHash, writeHash, type ArrowEnd, type Place } from '@abstractify/viewer/data';
import { Present } from '@abstractify/viewer/present';
import { moveStep, presentationSteps, setStep, stepRows, type StepRow } from '@abstractify/viewer/steps';
import { StepList } from './Steps';
import { CLASS_ICONS, classType } from '@abstractify/viewer/class-look';
import { ShapeOutline } from '@abstractify/viewer/shapes';
import { getSheet, getTheme, isDark, onThemeChange, setLook, setSheet, type Sheet, type Theme } from '@abstractify/viewer/theme';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomPanel, type PanelTab } from './BottomPanel';
import { definitionOf as moduleView, insideOf, levelsTo, openedFrom, type Level } from './levels';
import { ConfirmDialog, NewPageDialog, PagesBar, PageTree, type PageTab } from './Pages';
import { afterClosing, copyTitle, openTabs, PAGE_NAMES, pageFile, pageText, retitle, templateLayout, type PageKind } from './page-kinds';
import type { TextFocus } from './DslEditor';
import { clipOf, pastePlacement, type Clip } from './clipboard';
import { ShortcutsDialog } from './Shortcuts';
import { childIds, dragOf, dropParent, firstRows, kindChoices, matchKinds, moduleName, flowSpot, laneSpot, nextAnswer, ownPalette, pagePalettes, parentOf, pickerStep, quickSpot, readDrag, shapeChoices, slug, uniqueId, type KindChoice } from './edits';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { IconPalette } from './IconPalette';
import { exportHtml, imageUrl, uploadImage } from './api';
import { ExportHtmlDialog } from './ExportHtml';
import { useSaving } from './saving';
import { PanelButtons, panelItems, panelKey, useSidePanels, type SidePanels } from './SidePanels';
import { LookButtons } from './LookButtons';
import { Logo, MenuBar, type Menu } from './MenuBar';
import { useProjectMenu } from './projects';
import { StatusBar, statusStore } from './StatusBar';
import { IconGlyph, ICONS, setImageResolver } from '@abstractify/viewer/icons';

// Pictures of the project (`icon: "images/plan.png"`) come from the server.
setImageResolver(imageUrl);
import { ArrowProperties, ConnectionProperties, DiagramProperties, ElementProperties } from './PropertiesPanel';
import { columnAt, groupOps, groupParent, moveColumn, noteLinks, ungroupOps } from './sequence';
import { deleteConnections, type AnchorSet } from './model';
import type { Workspace } from './workspace';

/** What a sequence's frame can be made, on its right-click menu (ADR-0028). */
const FRAMES = [
  { kind: 'loop', label: 'a loop (repeat)' },
  { kind: 'alt', label: 'alt (if / else)' },
  { kind: 'opt', label: 'opt (optional)' },
  { kind: 'par', label: 'par (at the same time)' },
  { kind: 'break', label: 'break (stop here)' },
  { kind: 'critical', label: 'critical (all at once)' },
] as const;

/**
 * The editor shell (docs/design.md "Editor"): top bar with menus and
 * status, explorer on the left, the shared canvas in the middle, properties on
 * the right. Canvas edits are written into the diagram's text (ADR-0020) and
 * its layout sidecar (ADR-0021); editing pauses while a file does not parse.
 */
export function App({ ws }: { ws: Workspace }) {
  const { bundle, project } = ws;
  const [place, setPlace] = useState<Place>(() => readHash(bundle));
  const [centerOn, setCenterOn] = useState<string>();
  // The bottom panel (DSL text, problems): open or closed, its tab and height are remembered.
  const [panel, setPanel] = useState<PanelTab | undefined>(() => {
    const v = localStorage.getItem('abstractify.panel');
    return v === 'dsl' || v === 'problems' ? v : undefined;
  });
  useEffect(() => localStorage.setItem('abstractify.panel', panel ?? 'closed'), [panel]);
  const [panelHeight, setPanelHeight] = useState(() => Number(localStorage.getItem('abstractify.panelHeight')) || 260);
  useEffect(() => localStorage.setItem('abstractify.panelHeight', String(panelHeight)), [panelHeight]);
  /** The file in the DSL tab when it is not the diagram on the canvas (a module file, a problem elsewhere). */
  const [textFile, setTextFile] = useState<string>();
  const [textFocus, setTextFocus] = useState<TextFocus>();
  const focusSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const [selectedEdge, setSelectedEdge] = useState<string>();
  /** On a line for several connections (ADR-0048): the one picked from its list. */
  const [pickedConn, setPickedConn] = useState<string>();
  useEffect(() => setPickedConn(undefined), [selectedEdge]);
  const [selectedArrow, setSelectedArrow] = useState<string>();
  // The Pages and Hierarchy sections under the shapes: each open unless the user closed it (remembered).
  const [pagesOpen, setPagesOpen] = useState(() => localStorage.getItem('abstractify.pages') !== 'closed');
  useEffect(() => localStorage.setItem('abstractify.pages', pagesOpen ? 'open' : 'closed'), [pagesOpen]);
  const [treeOpen, setTreeOpen] = useState(() => localStorage.getItem('abstractify.tree') !== 'closed');
  useEffect(() => localStorage.setItem('abstractify.tree', treeOpen ? 'open' : 'closed'), [treeOpen]);
  /** Nodes selected along with the main selection (box select, Ctrl+click, Shift+click), in the view they were picked in. */
  const [also, setAlso] = useState<{ view: string; ids: string[] }>();
  const [renaming, setRenaming] = useState<string>();
  /** What was typed on a selected shape to start renaming it (draw.io), if it started that way. */
  const [renameText, setRenameText] = useState<string>();
  const [menu, setMenu] = useState<{ target: ContextTarget; screen: { x: number; y: number } }>();
  /** The line whose label is being typed (a new message at once, ADR-0027), and the text that started with. */
  const [labeling, setLabeling] = useState<{ id: string; text?: string }>();
  const sidePanels = useSidePanels();
  /** A request to open a new row in a class box (menu, Ctrl+Enter, the bar under a selected class). */
  const [addRow, setAddRow] = useState<{ node: string; part: 'fields' | 'methods'; seq: number }>();
  const requestRow = useCallback((node: string, part: 'fields' | 'methods') => setAddRow((r) => ({ node, part, seq: (r?.seq ?? 0) + 1 })), []);
  /** The relation picker (ADR-0026): after a line is drawn between two classes, or from a line's menu. */
  /** A question about a line just drawn to a part inside a module (ADR-0033). */
  const [ask, setAsk] = useState<Ask>();
  /** Said on the canvas for a few seconds: a change that reaches further than what was drawn. */
  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), 7000);
    return () => clearTimeout(t);
  }, [notice]);
  const [relPick, setRelPick] = useState<{ connection: string; screen: { x: number; y: number } }>();
  // Where the pointer last let go: the picker opens there after a line is drawn.
  const lastUp = useRef({ x: innerWidth / 2, y: innerHeight / 2 });
  useEffect(() => {
    const up = (e: PointerEvent | DragEvent) => (lastUp.current = { x: e.clientX, y: e.clientY });
    addEventListener('pointerup', up, true);
    addEventListener('drop', up, true);
    return () => (removeEventListener('pointerup', up, true), removeEventListener('drop', up, true));
  }, []);
  const [picker, setPicker] = useState<{ screen: { x: number; y: number }; at: { x: number; y: number }; parent: string }>();
  /** The last copy made here, with where its elements sat (the clipboard itself holds only the text). */
  const clip = useRef<Clip & { parent: string }>(undefined);
  /** Where the pointer is on the canvas, if it is: Paste puts things there. */
  const pointerAt = useRef<{ x: number; y: number }>(undefined);
  /** The middle of the canvas as shown (view coordinates) and the frame there: File > Import image puts pictures there. */
  const canvas = useRef<CanvasHandle | undefined>(undefined);
  /** The page being presented (View > Present, F5), if one is (ADR-0031). */
  const [presenting, setPresenting] = useState<string>();
  /** View > Presentation steps: the list takes the properties' place. */
  const [listing, setListing] = useState(false);
  /** A line to select once its level is open (a step of the list). */
  const pickedEdge = useRef<string>(undefined);
  /** File > Print, for Ctrl+P (it is defined with the menus, after the keys). */
  const printRef = useRef<() => void>(() => undefined);
  /** Help > Keyboard shortcuts is open. */
  const [helping, setHelping] = useState(false);
  /** File > Import image's file picker. */
  const importInput = useRef<HTMLInputElement>(null);
  /** The zoom, grid and pointer, from the canvas to the status bar. */
  const [status] = useState(statusStore);
  /** The theme (System, Light, Dark) of the frame, and the canvas's own light or dark: View's items. */
  const [theme, setThemeState] = useState<Theme>(getTheme);
    /** Whether the frame is dark now; with the system's theme it follows the computer. */
  const [dark, setDark] = useState(isDark);
  useEffect(() => onThemeChange(() => setDark(isDark())), []);
  const [sheet, setSheetState] = useState<Sheet>(getSheet);
  const chooseTheme = useCallback((t: Theme) => (setSheetState(setLook(t)), setThemeState(t)), []);
  const toggleSheet = () => {
    const next = sheet === 'dark' ? 'light' : 'dark';
    setSheet(next);
    setSheetState(next);
  };
  /** File > Rename page asks the page tabs to rename the page in place. */
  const [renamePage, setRenamePage] = useState<{ file: string; n: number }>();
  /** How far the next Paste or Duplicate beside the originals goes (draw.io steps each one further). */
  const pasteStep = useRef(0);
  /** Elements created here and not named yet: naming them also sets their id. */
  const fresh = useRef(new Set<string>());
  /** Ids handed out since the bundle was built (two quick drops must not get the same one). */
  const handedOut = useRef<{ bundle: unknown; paths: Set<string> }>({ bundle: undefined, paths: new Set() });

  // After a change on disk the current view or selection may be gone: fall back, and remember the fallback.
  // A view an edit is about to create (a new module) arrives with the next bundle: wait for it.
  const viewWith = useRef<{ key: string; bundle: typeof bundle }>(undefined);
  const awaitedView = viewWith.current?.key === key(place.file, place.view) && viewWith.current.bundle === bundle;
  // A sequence page opens on its sequence: its top level holds nothing else to show.
  const want: Place = place.view === '' ? { ...place, view: pageHome(project, place.file) } : place;
  const fallback: Place = bundle.views[key(want.file, want.view)] || awaitedView ? want : { file: bundle.diagrams.some((d) => d.file === place.file) ? place.file : (bundle.diagrams[0]?.file ?? ''), view: '' };
  const view = bundle.views[key(fallback.file, fallback.view)];
  // An element selected by an edit appears with the next bundle: don't drop it before then.
  const selectedWith = useRef<{ path: string; bundle: typeof bundle }>(undefined);
  const awaited = selectedWith.current?.path === fallback.selected && selectedWith.current?.bundle === bundle;
  const gone = !!fallback.selected && !awaited && !view?.nodes.some((n) => n.id === fallback.selected) && !bundle.elements[key(fallback.file, fallback.selected)];
  const current: Place = gone ? { file: fallback.file, view: fallback.view } : fallback;
  useEffect(() => {
    if (current.file !== place.file || current.view !== place.view || current.selected !== place.selected) setPlace(current);
  }, [current, place]);
  const elementOf = useCallback((path: string | undefined) => (path ? bundle.elements[key(current.file, path)] : undefined), [bundle, current.file]);
  const nodeOf = useCallback((id: string | undefined) => view?.nodes.find((n) => n.id === id), [view]);
  // The main selection (properties, address) first, then the others that still exist here.
  const selection = useMemo(() => {
    if (!current.selected) return [];
    const extra = also?.view === current.view ? also.ids.filter((id) => id !== current.selected && view?.nodes.some((n) => n.id === id)) : [];
    return [current.selected, ...extra];
  }, [current.selected, current.view, also, view]);

  useEffect(() => writeHash(bundle, current), [bundle, current]);
  useEffect(() => {
    const onHash = () => setPlace(readHash(bundle));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [bundle]);

  /** The levels gone through to get here (levels.ts): a module's own path does not say which block led to it. */
  const [route, setRoute] = useState<Level[]>();
  const levels = useMemo(() => levelsTo(bundle, (f) => pageHome(project, f), { file: current.file, view: current.view }, route), [bundle, project, current.file, current.view, route]);

  const go = useCallback((p: Place, center?: string, via?: Level[]) => {
    setCenterOn(center);
    setPlace(p);
    // Without a route: the one taken still counts while it leads there (`levelsTo` checks).
    if (via) setRoute(via);
  }, []);

  /** Where a module is edited: the view of its definition, in the file that defines it. */
  const definitionOf = useCallback((module: string): Place | undefined => moduleView(bundle, module), [bundle]);

  /** Opens a container's level; an instance opens its module, where its parts are edited. */
  const open = useCallback(
    (id: string) => {
      const path = nodeOf(id)?.element ?? id;
      const module = elementOf(path)?.instanceOf;
      const def = module ? definitionOf(module) : undefined;
      const via = openedFrom(bundle, levels, path);
      if (def && bundle.views[key(def.file, def.view)]) return go(def, undefined, via);
      if (bundle.views[key(current.file, id)]) go({ file: current.file, view: id }, undefined, via);
    },
    [bundle, current.file, go, elementOf, nodeOf, definitionOf, levels],
  );

  /** Shows an element in the view it lives in, selected and centered. */
  const reveal = useCallback(
    (path: string, file = current.file) => {
      const info = bundle.elements[key(file, path)];
      if (info) go({ file, view: info.home, selected: path }, path);
    },
    [bundle, current.file, go],
  );

  const select = useCallback(
    (id: string | undefined) => {
      const n = nodeOf(id);
      if (n?.role === 'stub' && n.element) return reveal(n.element);
      setAlso(undefined);
      setPlace((p) => (id ? { ...p, selected: id } : { file: p.file, view: p.view }));
    },
    [nodeOf, reveal],
  );

  const actions = useMemo(
    () => ({
      open,
      select: (id: string | undefined) => {
        setSelectedEdge(undefined);
        setSelectedArrow(undefined);
        select(id);
      },
    }),
    [open, select],
  );

  // ------------------------------------------------------------ editing
  const file = current.file;
  // With the modules the file defines: they are edited in their own views.
  const diagramModel = useMemo(() => {
    const d = project.diagrams.find((x) => x.file === file);
    return d && withDefinitions(d);
  }, [project, file]);
  const choices = useMemo(() => kindChoices(project), [project]);
  // Half-typed text is broken most of the time: said, and the canvas closed to edits, once typing has paused.
  const stale = useSettled(ws.stale, ws.text(ws.stale[0] ?? ''), 1500);
  const editable = stale.length === 0 && !!diagramModel;
  /** Selects an element after an edit, under its new path. */
  const follow = useCallback(
    (path: string | undefined) => {
      selectedWith.current = path ? { path, bundle } : undefined;
      setPlace((p) => (path ? { ...p, selected: path } : { file: p.file, view: p.view }));
    },
    [bundle],
  );

  /** A free id for a new part named `label` in `parent` (two quick drops must not get the same one). */
  const freshPath = useCallback(
    (parent: string, label: string) => {
      if (handedOut.current.bundle !== bundle) handedOut.current = { bundle, paths: new Set() };
      const taken = diagramModel ? childIds(diagramModel, parent) : new Set<string>();
      for (const p of handedOut.current.paths) if (parentOf(p) === parent) taken.add(p.split('.').pop()!);
      const id = uniqueId(taken, slug(label));
      const path = parent ? `${parent}.${id}` : id;
      handedOut.current.paths.add(path);
      return { id, path };
    },
    [bundle, diagramModel],
  );

  const create = useCallback(
    (dragged: string, parent: string, at: { x: number; y: number } | undefined, named?: string) => {
      if (!diagramModel) return;
      const { kind, name: paletteName, attributes } = readDrag(dragged);
      const icon = attributes.find((a) => a.key === 'icon')?.value;
      const choice = choices.find((c) => c.name === kind);
      const label = named ?? paletteName ?? choice?.label ?? kind;
      // Lanes stand beside each other: one dropped on another goes next to it (ADR-0041).
      if (kind === 'lane' && !current.view) parent = '';
      const { id, path } = freshPath(parent, label);
      const r = ws.edit(file, [{ op: 'addElement', parent, id, kind, label }, ...[...attributes, ...firstRows(kind)].map((a) => ({ op: 'setAttribute' as const, path, ...a }))], {
        status: `added ${label}`,
        // Centred on the drop point; the layout keeps it there (pinned). An icon is about 80 x 80, a picture 160 x 142, an empty container 200 x 140.
        // Without a point (a picture picked from a file), the layout finds it a place.
        place: () => {
          if (!at) return undefined;
          const [hw, hh] = kind === 'container' ? [100, 70] : kind === 'lane' ? [100, 160] : !icon ? [70, 25] : /\.(png|jpe?g|gif|webp|svg)$/i.test(icon) ? [80, 71] : [40, 40];
          return { view: current.view, moves: [{ id: path, x: Math.round(at.x - hw), y: Math.round(at.y - hh) }] };
        },
      });
      if (r.ok) {
        fresh.current.add(path);
        follow(path);
        setRenaming(path);
      }
    },
    [diagramModel, choices, ws, file, current.view, follow, freshPath],
  );

  /**
   * Pictures from the computer (dropped, pasted or picked): each is saved in
   * the project's `images/` folder and shown by a new Icon named after the file,
   * side by side from `at` (or placed by the layout without a point).
   */
  const addImages = useCallback(
    async (files: File[], at: { x: number; y: number } | undefined, parent = '') => {
      for (const [i, f] of files.entries()) {
        const r = await uploadImage(f);
        if (!r.ok) {
          alert(`Could not add the picture ${f.name || ''}: ${r.error}`);
          continue;
        }
        // A pasted screenshot is called image.png by the browser: it is named Picture instead.
        const named = f.name && !/^image\.[a-z]+$/i.test(f.name) ? f.name : '';
        const label = named.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').trim() || 'Picture';
        create(`icon::${label}::${r.file}`, parent, at ? { x: at.x + i * 180, y: at.y } : undefined);
      }
    },
    [create],
  );

  /** A box around participants of the open sequence, named at once (ADR-0027). */
  const putInGroup = useCallback(
    (parent: string, paths: string[]) => {
      if (!view) return;
      const { id, path } = freshPath(parent, 'Group');
      const r = ws.edit(file, groupOps(view, parent, id, 'Group', paths), { status: 'put them in a group' });
      if (r.ok) (fresh.current.add(path), follow(path), setRenameText(undefined), setRenaming(path));
    },
    [view, freshPath, ws, file, follow],
  );

  /**
   * A shape dropped on a sequence goes where a sequence has room for it, not
   * where it was let go: any shape is a participant and takes the column under
   * the pointer, a note the nearest place in time, and the palette's Arrow is a
   * message from the nearest dashed line to the next one (ADR-0028).
   */
  const dropInSequence = useCallback(
    (dragged: string, at: { x: number; y: number }) => {
      const { kind, name: paletteName, attributes } = readDrag(dragged);
      const seqView = view?.sequence;
      if (!view || !seqView) return;
      const seqPath = current.view;
      const lanes = view.nodes.filter((n) => n.lifeline).sort((a, b) => a.x - b.x);
      const center = (n: { x: number; width: number }) => n.x + n.width / 2;
      const nearestLane = () => lanes.reduce<(typeof lanes)[number] | undefined>((best, n) => (!best || Math.abs(center(n) - at.x) < Math.abs(center(best) - at.x) ? n : best), undefined);
      const slot = seqView.slots.reduce<(typeof seqView.slots)[number] | undefined>((best, s) => (!best || Math.abs(s.y - at.y) < Math.abs(best.y - at.y) ? s : best), undefined);
      const spot = slot ? { owner: slot.owner, ...(slot.before ? { before: slot.before } : {}) } : { owner: seqPath };
      if (kind === 'note') {
        const lane = nearestLane();
        if (!lane) return;
        const { id, path } = freshPath(spot.owner, 'note');
        const r = ws.edit(file, [{ op: 'addNote', id, label: 'Note', on: lane.id, at: spot }], { status: 'added a note' });
        if (r.ok) (follow(path), setRenaming(path));
        return;
      }
      if (kind === 'message') {
        const from = nearestLane() ?? lanes[0];
        if (!from) return;
        const to = lanes[lanes.indexOf(from) + 1] ?? lanes[lanes.indexOf(from) - 1] ?? from;
        const r = ws.edit(file, [{ op: 'insertMessage', from: { path: from.id }, to: { path: to.id }, at: spot }], { status: `added a message from ${from.label}` });
        if (r.ok && r.created.connections[0]) setLabeling({ id: r.created.connections[0] });
        return;
      }
      // A container goes around the participant under it: more are dragged into it.
      if (kind === 'container' && lanes.length) {
        const lane = nearestLane()!;
        const parent = groupParent(seqPath, [lane.id]);
        if (parent) return putInGroup(parent, [lane.id]);
      }
      // A participant: in the column where it was dropped, written among the other participants (of the group there).
      const label = paletteName ?? choices.find((c) => c.name === kind)?.label ?? kind;
      const name = kind === 'rectangle' ? 'Participant' : kind === 'cylinder' ? 'Database' : label;
      const column = columnAt(view, seqPath, at.x);
      const { id, path } = freshPath(column.parent, name);
      const r = ws.edit(file, [{ op: 'addElement', parent: column.parent, id, kind, label: name }, ...attributes.map((a) => ({ op: 'setAttribute' as const, path, ...a })), ...(lanes.length ? [{ op: 'moveParticipant' as const, path, ...(column.before ? { before: column.before } : {}) }] : [])], { status: `added ${name}` });
      if (r.ok) {
        fresh.current.add(path);
        follow(path);
        setRenaming(path);
      }
    },
    [view, current.view, freshPath, ws, file, follow, choices, putInGroup],
  );

  /** The shape picker of a quick-add arrow, from a click on the arrow, or its drop on empty canvas, until something is picked or it is closed. */
  const [quick, setQuick] = useState<{ node: string; side: 'top' | 'right' | 'bottom' | 'left'; screen: { x: number; y: number }; at?: { x: number; y: number } }>();
  const closeQuick = useCallback(() => setQuick(undefined), []);

  /**
   * draw.io's quick add: a new part beside a shape, of its kind or the one
   * picked, connected from it. One edit, so one undo step. On that side, lined
   * up, and connected straight between the facing sides; dropped on the canvas,
   * where it was dropped.
   */
  const flowchart = bundle.diagrams.find((d) => d.file === file)?.page === 'flowchart';
  /** On a flowchart, what a new line out of this part says when it is a decision: "yes", then "no". */
  const answerFrom = useCallback(
    (path: string) => (flowchart && elementOf(path)?.shape === 'diamond' ? nextAnswer((diagramModel?.connections ?? []).filter((c) => c.from.path === path).map((c) => c.label)) : undefined),
    [flowchart, elementOf, diagramModel],
  );
  /** Both are tables of an entity diagram (ADR-0044): a line between them says how many. */
  const betweenTables = useCallback((a: string, b: string) => [a, b].every((p) => ENTITY_SHAPES.has(elementOf(p)?.shape ?? '')), [elementOf]);
  const isBetweenTables = useCallback(
    (connection: string) => {
      const c = bundle.connections[key(current.file, connection)];
      return !!c && betweenTables(c.from, c.to);
    },
    [bundle, current.file, betweenTables],
  );
  /** Says what a line means. "Many to one" turns it around: the text has the one first. */
  const relate = useCallback(
    (id: string, relation: string | undefined) => {
      const turn = relation === 'many-to-one';
      const c = bundle.connections[key(current.file, id)];
      const edge = view?.edges.find((e) => e.connection === id);
      const end = (path: string, port: string | undefined) => (port ? { path, port } : { path });
      const ops: EditOp[] = [{ op: 'setConnectionAttribute', id, key: 'relation', ...(relation ? { value: turn ? 'one-to-many' : relation } : {}) }];
      if (turn && c) ops.push({ op: 'reconnect', id, from: end(c.to, c.toPort), to: end(c.from, c.fromPort) });
      ws.edit(file, ops, {
        status: relation ? `made the line ${relationLabel(relation).toLowerCase()}` : 'made it a plain line',
        place: (r) => {
          const connection = r.connectionDeltas[id] ?? id;
          const anchors: AnchorSet[] = turn ? [...(edge?.targetAnchor ? [{ connection, end: 'source' as const, anchor: edge.targetAnchor }] : []), ...(edge?.sourceAnchor ? [{ connection, end: 'target' as const, anchor: edge.sourceAnchor }] : [])] : [];
          return anchors.length ? { view: current.view, anchors } : undefined;
        },
      });
    },
    [bundle, current.file, current.view, view, ws, file],
  );
  const quickAdd = useCallback(
    (nodeId: string, side: 'top' | 'right' | 'bottom' | 'left', opts: { kind?: string; at?: { x: number; y: number }; relation?: string; reverse?: boolean; label?: string } = {}) => {
      setQuick(undefined);
      const n = nodeOf(nodeId);
      const from = n?.element;
      const info = elementOf(from);
      if (!n || !from || !info || !view) return;
      const kind = opts.kind ?? info.kind;
      const label = opts.label ?? (flowchart ? shapeChoices(choices, 'Flowchart', true).find((c) => c.name === kind)?.label : undefined) ?? choices.find((c) => c.name === kind)?.label ?? (kind === info.kind ? info.kindLabel : kind);
      // Let go in another lane, the new step is that lane's.
      const lane = opts.at && view.nodes.find((l) => l.lane && opts.at!.x >= l.x && opts.at!.x < l.x + l.width && opts.at!.y >= l.y && opts.at!.y < l.y + l.height);
      const parent = lane?.element || parentOf(from);
      const other = lane && lane.id !== n.parent && !from.startsWith(`${lane.id}.`) ? lane : undefined;
      const { id, path } = freshPath(parent, label);
      // Two tables are related as one to many until said otherwise.
      const relation = opts.relation ?? (ENTITY_SHAPES.has(info.shape) && ENTITY_SHAPES.has(kind) ? 'one-to-many' : undefined);
      // Dropped: centred there, by its own size if it is of the same kind, or by a new shape's usual one.
      const [w, h] = kind === info.kind ? [n.width, n.height] : kind === 'container' ? [200, 140] : [140, 50];
      const answer = flowchart && !opts.reverse ? answerFrom(from) : undefined;
      const flowMove = (at: { x: number; y: number }) => {
        // Its real size is known once it is laid out: centred on the step it follows, or in its lane.
        const dx = at.x + w / 2 - (n.x + n.width / 2);
        const dy = at.y + h / 2 - (n.y + n.height / 2);
        return { ...at, from: other ? [{ id: other.id, dx: 0 }, { id: n.id, dy }] : [side === 'left' || side === 'right' ? { id: n.id, dy } : { id: n.id, dx }] };
      };
      const spot = other
        ? flowMove(laneSpot(view.nodes, other, n, opts.at!.y, { width: w, height: h }))
        : opts.at
          ? { x: Math.round(opts.at.x - w / 2), y: Math.round(opts.at.y - h / 2) }
          : flowchart
            ? flowMove(flowSpot(view.nodes, n, side, { width: w, height: h }, info.shape === 'diamond'))
            : quickSpot(view.nodes, n, side);
      const facing = ({ left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const)[side];
      // A subclass points up to its parent: the line runs from the new class (ADR-0026).
      const [a, b] = opts.reverse ? [path, from] : [from, path];
      const [mine, theirs] = opts.reverse ? (['target', 'source'] as const) : (['source', 'target'] as const);
      const r = ws.edit(file, [{ op: 'addElement', parent, id, kind, label }, ...firstRows(kind).map((r) => ({ op: 'setAttribute' as const, path, ...r })), { op: 'connect', from: { path: a }, to: { path: b }, ...(answer ? { label: answer } : {}), ...(relation ? { relation } : {}) }], {
        status: `added ${label}, connected ${opts.reverse ? 'to' : 'from'} ${info.label}`,
        place: (res) => {
          const connection = res.created.connections[0];
          const anchors: AnchorSet[] = connection ? [{ connection, end: mine, anchor: { side, at: 0.5 } }, ...(opts.at ? [] : [{ connection, end: theirs, anchor: { side: facing, at: 0.5 } }])] : [];
          return { view: current.view, moves: [{ id: path, ...spot }], anchors };
        },
      });
      if (r.ok) {
        fresh.current.add(path);
        setAlso(undefined);
        follow(path);
      }
    },
    [nodeOf, elementOf, view, choices, flowchart, answerFrom, freshPath, ws, file, current.view, follow],
  );

  // The DSL tab follows the diagram on the canvas.
  useEffect(() => setTextFile(undefined), [current.file]);
  const shownFile = textFile ?? current.file;
  // The element selected on the canvas is marked in the text.
  const selectedPath = nodeOf(current.selected)?.element ?? current.selected;
  useEffect(() => {
    const el = selectedPath && diagramModel && shownFile === current.file ? findIn(diagramModel.elements, selectedPath) : undefined;
    setTextFocus((f) => (el ? { span: el.span, select: false, seq: ++focusSeq.current } : f?.select ? f : undefined));
  }, [selectedPath, diagramModel, shownFile, current.file]);

  /** A problem: shown selected in the text, and its element on the canvas when it has one. */
  const pickProblem = useCallback(
    (d: Diagnostic) => {
      setPanel('dsl');
      setTextFile(d.span.file === current.file ? undefined : d.span.file);
      setTextFocus({ span: d.span, select: true, seq: ++focusSeq.current });
      const diagramOf = project.diagrams.find((x) => x.file === d.span.file);
      const el = diagramOf && innermostAt(diagramOf.elements, d.span.offset);
      if (el && bundle.elements[key(d.span.file, el.path)]) reveal(el.path, d.span.file);
      else if (diagramOf && d.span.file !== current.file) go({ file: d.span.file, view: '' });
    },
    [current.file, project, bundle, reveal, go],
  );

  /** Undo and Redo: one history for canvas, layout and text (EditorModel). */
  const travel = useCallback(
    (back: boolean) => {
      const r = back ? ws.undo() : ws.redo();
      if (!r) return;
      setNotice(undefined);
      setSelectedEdge(undefined);
      setSelectedArrow(undefined);
      setRenaming(undefined);
      // Show where it happened: the change may be in another diagram.
      if (r.file !== current.file && bundle.diagrams.some((d) => d.file === r.file)) go({ file: r.file, view: '' });
    },
    [ws, current.file, bundle, go],
  );

  // A selected connection or a label being edited belongs to the view it was in.
  useEffect(() => {
    setSelectedEdge(pickedEdge.current);
    pickedEdge.current = undefined;
    setSelectedArrow(undefined);
    setRenaming(undefined);
    setMenu(undefined);
  }, [current.file, current.view]);

  const editing: CanvasEditing | undefined = useMemo(() => {
    if (!editable) return undefined;
    const elementAt = (id: string) => view?.nodes.find((n) => n.id === id)?.element;
    // A connection end: an element, or one of a module instance's declared ports (`radio.uart`).
    const endpoint = (path: string, port: string | undefined) => (port ? { path, port } : { path });
    const endLabel = (path: string, port: string | undefined) => {
      const el = elementOf(path);
      const name = el?.label ?? path;
      return port ? `${name} (${el?.ports?.find((p) => p.id === port)?.label ?? port})` : name;
    };
    /**
     * A line to a part inside a module goes through the module's ports: `draw` gets the
     * ends to write and the ports to add first. Several ports: asked first. Both ends in
     * one module: its page is offered instead.
     */
    const through = (from: Endpoint, to: Endpoint, direction: Connection['direction'], draw: (p: ThroughLine) => void, picked: { from?: string; to?: string } = {}): void => {
      const plain = { from, to, setup: [], via: [] };
      if (ws.stale.length) return draw(plain); // refused there, with the reason
      const p = ws.throughPorts(file, from, to, direction, picked);
      if (p.ok) {
        draw(p);
        const added = p.via.filter((v) => v.added);
        if (added.length) setNotice(added.map((v) => `Added the port “${v.port.label}” to the module ${v.moduleLabel}${copiesText(v.copies)}.`).join(' '));
        return;
      }
      if (p.why === 'refused') return draw(plain);
      const screen = lastUp.current;
      if (p.why === 'same-module') {
        const def = definitionOf(p.module);
        return setAsk({
          screen,
          title: `Both are parts of the module ${p.moduleLabel}. Connect them in the module: every copy gets the line.`,
          options: def ? [{ label: `Open ${p.moduleLabel}`, run: () => go(def) }] : [],
        });
      }
      const again = (port: string) => through(from, to, direction, draw, { ...picked, [p.end]: port });
      setAsk({
        screen,
        title: `Connect through which port of ${elementOf(p.instance)?.label ?? p.instance}?`,
        options: [...p.ports.map((x) => ({ label: x.label === x.id ? x.id : `${x.label} (${x.id})`, run: () => again(x.id) })), { label: 'A new port', run: () => again(NEW_PORT) }],
      });
    };
    return {
      previewMove: (moves) => (view?.sequence ? undefined : ws.previewMove(file, current.view, moves)),
      move(moves, into) {
        if (view?.sequence) {
          // A participant dragged sideways takes the column where it was dropped (ADR-0027).
          const m = moves[0];
          const n = m && view.nodes.find((x) => x.id === m.id && x.lifeline);
          if (!m || !n || !diagramModel) return;
          // Over a group's box it goes into the group, and out of it beside the box.
          const to = moveColumn(diagramModel, view, current.view, n.id, m.x + n.width / 2);
          const r = ws.edit(file, to.ops, { status: `moved ${n.label}` });
          if (r.ok && to.path !== n.id && current.selected === n.id) follow(to.path);
          return;
        }
        const path = into && elementAt(into.node);
        if (!into || !path) return ws.move(file, current.view, moves);
        const r = ws.edit(file, [{ op: 'move', path, parent: into.parent }], {
          status: `moved ${elementOf(path)?.label ?? path} into ${elementOf(into.parent)?.label ?? 'the top level'}`,
          place: (res) => ({ view: current.view, moves: moves.map((m) => ({ ...m, id: res.idDeltas[m.id] ?? m.id })) }),
        });
        if (r.ok && current.selected === path) follow(r.idDeltas[path] ?? path);
      },
      connect(source, target, anchors, ports) {
        const from = elementAt(source);
        const to = elementAt(target);
        // From a part to itself: a loop, between two of its points or ports.
        if (!from || !to || (from === to && !anchors.target && !ports?.target)) return;
        const classy = (p: string) => CLASS_SHAPES.has(elementOf(p)?.shape ?? '');
        const relation = betweenTables(from, to) ? 'one-to-many' : undefined;
        through(endpoint(from, ports?.source), endpoint(to, ports?.target), 'forward', (p) => {
          const answer = answerFrom(from);
          const shared = view?.grouped && view.edges.some((e) => [e.source, e.target].sort().join() === [from, to].sort().join());
          const drawn = ws.edit(file, [{ op: 'connect', from: p.from, to: p.to, ...(answer ? { label: answer } : {}), ...(relation ? { relation } : {}) }], {
            status: `connected ${endLabel(from, ports?.source)} → ${endLabel(to, ports?.target)}${viaText(p)}${shared ? ', on the line already there' : ''}`,
            setup: p.setup,
            // Where the line was drawn from and to, once the new connection is laid out.
            place: (r) => {
              const connection = r.created.connections[0];
              if (!connection) return undefined;
              const set = (['source', 'target'] as const).flatMap((end) => (anchors[end] && !p.via.some((v) => v.end === (end === 'source' ? 'from' : 'to')) ? [{ connection, end, anchor: anchors[end] }] : []));
              return set.length ? { view: current.view, anchors: set } : undefined;
            },
          });
          // Between two classes, ask what the line means (StarUML's relationship tools, in one step).
          const made = drawn.ok ? drawn.created.connections[0] : undefined;
          if (made && classy(from) && classy(to)) setRelPick({ connection: made, screen: lastUp.current });
        });
      },
      addRow,
      requestRow,
      sequence: view?.sequence
        ? {
            addMessage(from, to, at) {
              const seqPath = current.view;
              const spot = { owner: at.owner, ...(at.before ? { before: at.before } : {}) };
              const ops: EditOp[] = [];
              let target: string;
              if (typeof to === 'string') target = to;
              else {
                // Dropped on empty space: a new participant, at the end of the row (Visual Paradigm's Message -> Lifeline).
                const { id, path } = freshPath(seqPath, 'Participant');
                ops.push({ op: 'addElement', parent: seqPath, id, kind: 'rectangle', label: 'Participant' });
                target = path;
              }
              ops.push({ op: 'insertMessage', from: { path: from }, to: { path: target }, at: spot });
              const r = ws.edit(file, ops, { status: `added a message from ${elementOf(from)?.label ?? from}` });
              if (r.ok && r.created.connections[0]) setLabeling({ id: r.created.connections[0] });
            },
            moveMessage(id, at) {
              ws.edit(file, [{ op: 'moveMessage', id, at: { owner: at.owner, ...(at.before ? { before: at.before } : {}) } }], { status: 'moved the message' });
            },
          }
        : undefined,
      labeling: labeling?.id,
      labelText: labeling?.text,
      startLabel(id) {
        // A line for several connections has no label of its own: each is named in its list.
        if (view?.edges.find((e) => e.id === id)?.connections) return;
        setLabeling({ id });
      },
      setLineLabel(id, label) {
        setLabeling(undefined);
        if (label === undefined) return;
        const arrow = view?.arrows?.find((a) => a.id === id);
        const conn = view?.edges.find((e) => e.id === id)?.connection;
        if (label === ((arrow ?? view?.edges.find((e) => e.id === id))?.label ?? '')) return;
        const status = label ? `labelled the ${arrow ? 'arrow' : view?.sequence ? 'message' : 'connection'} ${label}` : 'removed the label';
        if (arrow) ws.arrows(file, current.view, { op: 'look', id, look: { label: label || undefined }, label: status });
        else if (conn) ws.edit(file, [{ op: 'setConnectionLabel', id: conn, ...(label ? { label } : {}) }], { status });
      },
      editRows(nodeId, part, rows) {
        const path = elementAt(nodeId);
        if (!path) return;
        const name = elementOf(path)?.label ?? path;
        ws.edit(file, [{ op: 'setAttribute', path, key: part, ...(rows.length ? { value: rows } : {}) }], { status: `changed the ${part} of ${name}` });
      },
      resize: (id, rect) => ws.resize(file, current.view, id, rect),
      bend(edgeId, points) {
        ws.bend(file, current.view, edgeId, points);
      },
      rewire(edgeId, end, nodeId, anchor, port) {
        const edge = view?.edges.find((e) => e.id === edgeId);
        if (!edge) return;
        const current_ = end === 'source' ? edge.source : edge.target;
        // A module's declared port is named by the module; inferred ports carry a prefix (`in:…`).
        const onPort = end === 'source' ? edge.sourcePort : edge.targetPort;
        const declared = onPort && !onPort.includes(':') ? onPort : undefined;
        if (nodeId === current_ && port === declared) {
          // Same node, same port (or none): only where it attaches changes (layout).
          if (!port) ws.anchor(file, current.view, edgeId, end, anchor);
          return;
        }
        const to = elementAt(nodeId);
        if (!to) return;
        // Which of its connections would go there? Every line is drawn on its own to choose (View menu).
        if (edge.connections) return saving.say({ text: 'Several connections share this line. View > One line between two boxes shows each, to move one' });
        // Another node: the connection itself changes (text), and its ends keep their points.
        const other: 'source' | 'target' = end === 'source' ? 'target' : 'source';
        const otherAnchor = end === 'source' ? edge.targetAnchor : edge.sourceAnchor;
        const side = end === 'source' ? 'from' : 'to';
        const now = bundle.connections[key(file, edge.connection)];
        if (!now) return;
        const stays = side === 'from' ? endpoint(now.to, now.toPort) : endpoint(now.from, now.fromPort);
        const moved = endpoint(to, port);
        through(side === 'from' ? moved : stays, side === 'from' ? stays : moved, edge.direction, (p) => {
          ws.edit(file, [{ op: 'reconnect', id: edge.connection, [side]: p[side] }], {
            status: `reconnected to ${endLabel(to, port)}${viaText(p)}`,
            setup: p.setup,
            place: (r) => {
              const connection = r.connectionDeltas[edge.connection] ?? edge.connection;
              const set: AnchorSet[] = [
                ...(anchor && !p.via.some((v) => v.end === side) ? [{ connection, end, anchor }] : []),
                ...(otherAnchor ? [{ connection, end: other, anchor: otherAnchor }] : []),
              ];
              return set.length ? { view: current.view, anchors: set } : undefined;
            },
          });
        });
      },
      dropKind(kind, at, parent) {
        if (view?.sequence) return dropInSequence(kind, at);
        create(kind, parent, at);
      },
      dropFiles(files, at, parent) {
        if (!view?.sequence) void addImages(files, at, parent);
      },
      dropArrow(at, relation) {
        if (view?.sequence) return dropInSequence('message', at);
        // draw.io's palette arrow: a short horizontal one, centred where it was dropped.
        const id = ws.arrows(file, current.view, { op: 'add', source: { x: at.x - 60, y: at.y }, target: { x: at.x + 60, y: at.y }, relation });
        if (id) (select(undefined), setSelectedEdge(undefined), setSelectedArrow(id));
      },
      moveArrowEnd(id, end, to) {
        const a = view?.arrows?.find((x) => x.id === id);
        if (!a) return;
        const next: ArrowEnd = 'node' in to ? { x: a[end].x, y: a[end].y, node: to.node, ...(to.port ? { port: to.port } : to.anchor ? { anchor: to.anchor } : {}) } : to;
        const [s, t] = end === 'source' ? [next, a.target] : [a.source, next];
        // Both ends on parts: the drawing becomes a connection in the DSL, its ends where they were attached.
        const from = s.node !== undefined ? elementAt(s.node) : undefined;
        const toEl = t.node !== undefined ? elementAt(t.node) : undefined;
        if (from && toEl && from !== toEl) {
          // Its label, arrowheads and line style go with it into the connection.
          return through(endpoint(from, s.port), endpoint(toEl, t.port), a.direction ?? 'forward', (p) => {
            const label = a.label || (a.direction && a.direction !== 'forward' ? undefined : answerFrom(from));
            const connect: Extract<EditOp, { op: 'connect' }> = { op: 'connect', from: p.from, to: p.to, ...(label ? { label } : {}), ...(a.direction ? { direction: a.direction } : {}) };
            const relation = a.relation ?? (betweenTables(from, toEl) && !a.direction ? 'one-to-many' : undefined);
            if (relation) connect.relation = relation;
            const look = Object.entries(a.style ?? {});
            const at = (p: string, port: string | undefined) => (port ? `${p}.${port}` : p);
            const id = `${at(p.from.path, p.from.port)}${a.direction === 'both' ? '<->' : a.direction === 'none' ? '--' : '->'}${at(p.to.path, p.to.port)}`;
            const styled: EditOp[] = look.map(([k, v]) => ({ op: 'setConnectionAttribute', id, key: `style.${k}`, value: v }));
            const tryEdit = (ops: EditOp[]) => ws.edit(file, ops, {
              status: `the arrow is now a connection: ${endLabel(from, s.port)} → ${endLabel(toEl, t.port)}${viaText(p)}`,
              setup: p.setup,
              place: (res) => {
                const connection = res.created.connections[0];
                const anchors: AnchorSet[] = connection ? [...(s.anchor && !p.via.some((v) => v.end === 'from') ? [{ connection, end: 'source' as const, anchor: s.anchor }] : []), ...(t.anchor && !p.via.some((v) => v.end === 'to') ? [{ connection, end: 'target' as const, anchor: t.anchor }] : [])] : [];
                return { view: current.view, anchors, removeArrows: [a.id] };
              },
            });
            // The style needs the new connection's id: if it is not the expected one, the connection is made plain.
            const r = (look.length && tryEdit([connect, ...styled]).ok ? { ok: true } : undefined) ?? tryEdit([connect]);
            if (r.ok) return setSelectedArrow(undefined);
            ws.arrows(file, current.view, { op: 'end', id: a.id, end, to: next });
          });
        }
        ws.arrows(file, current.view, { op: 'end', id, end, to: next });
      },
      moveArrow: (id, dx, dy) => void ws.arrows(file, current.view, { op: 'move', id, dx, dy }),
      selectedArrow,
      selectArrow(id) {
        setSelectedArrow(id);
        if (id) (select(undefined), setSelectedEdge(undefined));
      },
      paneDoubleClick: (at, parent, screen) => setPicker({ at, parent, screen }),
      renaming,
      renameText,
      startRename: (id) => {
        const n = view?.nodes.find((x) => x.id === id);
        if ((n?.element && n.role !== 'stub') || view?.sequence?.groups.some((g) => g.element === id)) (setRenameText(undefined), setRenaming(id));
      },
      rename(id, label) {
        setRenaming(undefined);
        setRenameText(undefined);
        // A sequence's group is a box, not a node of the view.
        const path = elementAt(id) ?? view?.sequence?.groups.find((g) => g.element === id)?.element;
        if (!path || label === undefined) return;
        const name = label.trim();
        const ops: EditOp[] = [];
        if (name !== elementOf(path)?.label) ops.push({ op: 'setLabel', path, label: name });
        if (name && fresh.current.has(path)) {
          // A new element takes its id from the name it is first given.
          const siblings = diagramModel ? childIds(diagramModel, parentOf(path)) : new Set<string>();
          siblings.delete(path.split('.').pop()!);
          const id = uniqueId(siblings, slug(name));
          if (id !== path.split('.').pop()) ops.push({ op: 'rename', path, id });
        }
        fresh.current.delete(path);
        if (!ops.length) return;
        const r = ws.edit(file, ops, { status: name ? `renamed to ${name}` : 'cleared the text' });
        if (r.ok && current.selected === path) follow(r.idDeltas[path] ?? path);
      },
      selectedEdge,
      selectEdge(id) {
        setSelectedEdge(id);
        if (id) (select(undefined), setSelectedArrow(undefined));
      },
      selection,
      setSelection(ids) {
        // A part inside a selected container moves and goes with it: the container stands for it.
        const parentOf = (id: string) => view?.nodes.find((n) => n.id === id)?.parent;
        const covered = (id: string): boolean => {
          for (let p = parentOf(id); p; p = parentOf(p)) if (ids.includes(p)) return true;
          return false;
        };
        const top = ids.filter((id) => !covered(id));
        if (!top.length) return select(undefined);
        setSelectedEdge(undefined);
        setSelectedArrow(undefined);
        const main = current.selected && top.includes(current.selected) ? current.selected : top[0]!;
        select(main);
        setAlso({ view: current.view, ids: top.filter((id) => id !== main) });
      },
      quickAdd,
      quickMenu: setQuick,
      pointer(at) {
        pointerAt.current = at;
      },
      contextMenu(target, screen) {
        // Right-click acts on what is under the pointer: it becomes the selection unless it already is part of it (draw.io).
        if (target.kind === 'node' && !selection.includes(target.id)) {
          const n = view?.nodes.find((x) => x.id === target.id);
          if (!n?.element || n.role === 'stub') return;
          setSelectedEdge(undefined);
          setSelectedArrow(undefined);
          select(target.id);
        } else if (target.kind === 'frame') {
          setSelectedEdge(undefined);
          setSelectedArrow(undefined);
          select(target.element);
        } else if (target.kind === 'edge') {
          select(undefined);
          setSelectedArrow(undefined);
          setSelectedEdge(target.id);
        } else if (target.kind === 'arrow') {
          select(undefined);
          setSelectedEdge(undefined);
          setSelectedArrow(target.id);
        }
        setMenu({ target, screen });
      },
      toggleCollapse(id) {
        const path = elementAt(id);
        const info = elementOf(path);
        if (!path || !info) return;
        const node = view?.nodes.find((n) => n.id === id);
        const collapse = node?.role === 'frame';
        // `collapsed` defaults to on for instances, off for plain containers: write it only when it differs.
        const value = collapse ? (info.instanceOf ? undefined : true) : info.instanceOf ? false : undefined;
        ws.edit(file, [{ op: 'setAttribute', path, key: 'collapsed', ...(value !== undefined ? { value } : {}) }], { status: `${collapse ? 'collapsed' : 'expanded'} ${info.label}` });
      },
    };
  }, [editable, view, ws, file, current.view, current.selected, elementOf, follow, create, dropInSequence, renaming, renameText, selectedEdge, selectedArrow, select, diagramModel, selection, quickAdd, addRow, requestRow, labeling, bundle, definitionOf, go]);

  /** Parts of the selection that can be ordered, nudged or renamed: not stubs, not the frame of the open level. */
  const editableSelection = useMemo(() => selection.filter((id) => {
    const n = nodeOf(id);
    return !!n?.element && n.role !== 'stub' && n.element !== current.view;
  }), [selection, nodeOf, current.view]);
  /** What the left panel offers shapes for: a sequence wherever one is open, also inside a general page. */
  const shapesFor: PageKind = view?.sequence ? 'sequence' : (bundle.diagrams.find((d) => d.file === current.file)?.page ?? 'general');

  /** The frame (loop, alt…) or group of a sequence with this id: drawn around messages or columns, it is not a node (ADR-0027). */
  const frameOf = useCallback((id: string) => [...(view?.sequence?.fragments ?? []), ...(view?.sequence?.groups ?? [])].find((f) => f.element === id)?.element, [view]);
  /** Whether the open sequence numbers its messages. */
  const numbered = !!(view?.sequence && diagramModel && findElement(diagramModel.elements, current.view)?.numbered);
  const setNumbered = useCallback((on: boolean) => ws.edit(file, [{ op: 'setAttribute', path: current.view, key: 'numbered', ...(on ? { value: true } : {}) }], { status: on ? 'numbered the messages' : 'removed the numbers' }), [ws, file, current.view]);
  const arrange = useCallback((how: Arrange) => editing && editableSelection.length > 1 && ws.arrange(file, current.view, editableSelection, how), [editing, editableSelection, ws, file, current.view]);
  /** Draws the whole page (or level) again, as its text alone would give it (issue 53, ADR-0049). A sequence always is. */
  const canArrangePage = !!editing && !view?.sequence && !!view?.nodes.length;
  const arrangePage = useCallback(() => void ws.arrangeAll(file, current.view), [ws, file, current.view]);
  const reorder = useCallback((how: OrderChange) => editing && editableSelection.length > 0 && ws.reorder(file, current.view, editableSelection, how), [editing, editableSelection, ws, file, current.view]);
  const selectAll = useCallback(() => editing?.setSelection((view?.nodes ?? []).filter((n) => n.element && n.role !== 'stub' && n.element !== current.view).map((n) => n.id)), [editing, view, current.view]);

  /** The selected elements' paths, a part inside another selected one left out (it goes with it). */
  const selectedPaths = useCallback(() => {
    const paths = selection.map((id) => (editableSelection.includes(id) ? nodeOf(id)?.element : frameOf(id))).filter((p): p is string => !!p);
    return paths.filter((p, _, all) => !all.some((q) => q !== p && p.startsWith(`${q}.`)));
  }, [selection, editableSelection, nodeOf, frameOf]);

  const remove = useCallback(() => {
    if (!editing) return;
    if (selectedArrow) {
      setSelectedArrow(undefined);
      ws.arrows(file, current.view, { op: 'remove', ids: [selectedArrow] });
      return;
    }
    if (selectedEdge) {
      const edge = view?.edges.find((e) => e.id === selectedEdge);
      const one = edge?.connections?.find((c) => c === pickedConn);
      if (edge?.connections && !one && !confirm(`Delete all ${edge.connections.length} connections on this line?`)) return;
      setSelectedEdge(undefined);
      if (edge?.connections) ws.edit(file, deleteConnections(one ? [one] : edge.connections), { status: one ? 'deleted a connection' : `deleted ${edge.connections.length} connections` });
      else if (edge) ws.edit(file, [{ op: 'deleteConnection', id: edge.connection }], { status: 'deleted a connection' });
      return;
    }
    // Every selected part (one edit, so one undo later); a part inside another selected one goes with it.
    const paths = selectedPaths();
    if (!paths.length) return;
    const inside = paths.reduce((sum, p) => {
      const el = diagramModel && findIn(diagramModel.elements, p);
      return sum + (el ? countInside(el) : 0);
    }, 0);
    const what = paths.length === 1 ? (frameOf(paths[0]!) ? `the ${elementOf(paths[0])?.kind ?? 'frame'}` : (elementOf(paths[0])?.label ?? paths[0])) : `${paths.length} elements`;
    // A module still placed somewhere is refused by the edit, which says where: no question first.
    const refused = paths.some((p) => elementOf(p)?.definition && Object.values(bundle.elements).some((e) => e.instanceOf === p));
    if (inside > 0 && !refused && !confirm(`Delete ${what} and the ${inside} element${inside > 1 ? 's' : ''} inside ${paths.length === 1 ? 'it' : 'them'}?`)) return;
    const r = ws.edit(file, paths.map((path) => ({ op: 'deleteElement' as const, path })), { status: `deleted ${what}` });
    if (r.ok) follow(undefined);
  }, [editing, selectedEdge, pickedConn, selectedArrow, view, ws, file, selectedPaths, frameOf, elementOf, bundle, current.view, diagramModel, follow]);

  /** Copy: the selection as DSL text (for the clipboard); where its elements sit is kept here for Paste. */
  const copySelection = useCallback((): string | undefined => {
    if (!editing || !view) return undefined;
    const paths = selectedPaths();
    if (!paths.length) return undefined;
    const r = ws.copy(file, paths);
    if (!r.ok) return undefined;
    const parents = new Set(paths.map(parentOf));
    clip.current = { ...clipOf(r.text, file, view, r.roots, ws.drawing(file, current.view, Object.keys(r.roots))), parent: parents.size === 1 ? [...parents][0]! : current.view };
    pasteStep.current = 0;
    return r.text;
  }, [editing, view, selectedPaths, ws, file, current.view]);

  /**
   * Paste DSL text (a copy, or any elements and connections) into the open
   * level: at `at` (the pointer) inside the frame there, else beside the
   * copied elements, a step further each time. One edit, so one undo step.
   */
  const pasteText = useCallback(
    (text: string, at?: { x: number; y: number }) => {
      if (!editing || !view || !text.trim()) return;
      const accepts = (element: string) => {
        const segs = element.split('.');
        for (let i = 1; i <= segs.length; i++) if (elementOf(segs.slice(0, i).join('.'))?.instanceOf) return false;
        return true;
      };
      const mine = clip.current && clip.current.text === text && clip.current.file === file && clip.current.view === current.view ? clip.current : undefined;
      const parent = at ? dropParent(view, at, undefined, accepts) : (mine?.parent ?? current.view);
      const offset = at ? 0 : (pasteStep.current += 20);
      const r = ws.edit(file, [{ op: 'paste', parent, text }], {
        status: 'pasted',
        place: (res) => pastePlacement(clip.current, text, file, current.view, res.pasted ?? {}, at ? { at } : { offset }),
      });
      if (r.ok && r.pasted) {
        const paths = Object.values(r.pasted);
        follow(paths[0]);
        setAlso({ view: current.view, ids: paths.slice(1) });
      }
    },
    [editing, view, elementOf, file, current.view, ws, follow],
  );

  /** Duplicate (draw.io's Ctrl+D): a copy beside the selection, without touching the clipboard. */
  const duplicate = useCallback(() => {
    const kept = clip.current;
    const text = copySelection();
    if (text !== undefined) pasteText(text);
    if (kept) clip.current = kept;
  }, [copySelection, pasteText]);

  /** Cut: copy, then delete (one undo step). Pasting it back without a pointer puts it where it was. */
  const cutSelection = useCallback((): string | undefined => {
    const text = copySelection();
    if (text === undefined) return undefined;
    const paths = selectedPaths();
    const r = ws.edit(file, paths.map((path) => ({ op: 'deleteElement' as const, path })), { status: `cut ${paths.length === 1 ? (elementOf(paths[0])?.label ?? paths[0]) : `${paths.length} elements`}` });
    if (r.ok) follow(undefined);
    pasteStep.current = -20;
    return text;
  }, [copySelection, selectedPaths, ws, file, elementOf, follow]);

  /** Paste from the menu: the system clipboard when the browser lets us read it, else the last copy made here. */
  const pasteFromMenu = useCallback(
    (at: { x: number; y: number }) => {
      const fallback = clip.current?.text;
      void (navigator.clipboard?.readText?.() ?? Promise.reject(new Error('no clipboard')))
        .then((t) => t || fallback, () => fallback)
        .then((t) => t && pasteText(t, at));
    },
    [pasteText],
  );

  // The clipboard events give the system clipboard without asking for permission.
  useEffect(() => {
    const skip = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!editing || t?.closest?.('.dsl-editor')) return true;
      if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT' || t?.isContentEditable) return true;
      return !!document.getSelection()?.toString(); // text selected on the page copies as text
    };
    const onCopy = (e: ClipboardEvent, cut: boolean) => {
      if (skip(e)) return;
      const text = cut ? cutSelection() : copySelection();
      if (text === undefined || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', text);
      e.preventDefault();
    };
    const copy = (e: ClipboardEvent) => onCopy(e, false);
    const cut = (e: ClipboardEvent) => onCopy(e, true);
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!editing || t?.closest?.('.dsl-editor') || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
      // A copied picture (a screenshot, an image from a page) becomes an Icon showing it.
      const pics = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (pics.length) {
        e.preventDefault();
        void addImages(pics, pointerAt.current);
        return;
      }
      const text = e.clipboardData?.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      pasteText(text, pointerAt.current);
    };
    document.addEventListener('copy', copy);
    document.addEventListener('cut', cut);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', cut);
      document.removeEventListener('paste', paste);
    };
  }, [editing, copySelection, cutSelection, pasteText, addImages]);

  /**
   * Make module: the element becomes an instance of a new module holding its
   * parts (defined at the end of this file), and the canvas opens the module,
   * where parts are added and edited.
   */
  const makeModule = useCallback(
    (path: string, label: string) => {
      if (!editing) return;
      const name = moduleName(label, new Set([...Object.keys(project.kinds), ...project.modules]));
      const r = ws.edit(file, [{ op: 'makeModule', path, name }], { status: `made ${label} a module (${name})` });
      if (!r.ok) return;
      viewWith.current = { key: key(file, name), bundle };
      go({ file, view: name });
    },
    [editing, project, ws, file, go, bundle],
  );

  /** One level up: the one before the open level in the row above the canvas, with the block it was opened from selected. */
  const up = useCallback(() => {
    const parent = levels.at(-2);
    const from = levels.at(-1)?.from;
    if (parent) go({ file: parent.file, view: parent.view, ...(from ? { selected: from } : {}) }, from, levels);
  }, [levels, go]);

  const canPresent = useMemo(() => presentationSteps(bundle, current.file).length > 0, [bundle, current.file]);
  const listed = listing && sidePanels.open.right;
  const rows = useMemo(() => (listed ? stepRows(bundle, current.file) : []), [listed, bundle, current.file]);
  const stepName = (row: StepRow): string => {
    const v = bundle.views[key(current.file, row.step.view)];
    const label = (id: string) => v?.nodes.find((n) => n.id === id)?.label || id;
    if (row.step.node) return label(row.step.node);
    if (row.step.edge) {
      const e = v?.edges.find((x) => x.id === row.step.edge);
      return e?.label || (e ? `${label(e.source)} → ${label(e.target)}` : row.step.edge);
    }
    return row.depth === 0 ? 'Look at the whole page' : `Look inside ${v?.title ?? row.step.view}`;
  };
  /** Shows a step's shape or line, selected, on the level it is told on. */
  const pickStep = (row: StepRow) => {
    const { view: level, node, edge } = row.step;
    setSelectedArrow(undefined);
    if (level === current.view) setSelectedEdge(edge);
    else pickedEdge.current = edge;
    go({ file: current.file, view: level, ...(node ? { selected: node } : {}) }, node);
  };
  const changeShow = (setup: ReturnType<typeof setStep>, what: string) => ws.setShow(current.file, setup, what);
  useEffect(() => {
    // PowerPoint's key for the slide show, from anywhere (menus and the DSL text keep their keys to themselves)
    // but an open dialog. Ctrl+R still reloads.
    const onF5 = (e: KeyboardEvent) => {
      if (e.key !== 'F5' || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (canPresent && !document.querySelector('[aria-modal="true"]')) (setMenu(undefined), setPresenting(current.file));
    };
    addEventListener('keydown', onF5, true);
    return () => removeEventListener('keydown', onF5, true);
  }, [canPresent, current.file]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const side = panelKey(e);
      if (side) {
        e.preventDefault();
        sidePanels.toggle(side);
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        if (!document.querySelector('[aria-modal="true"]')) (setMenu(undefined), setHelping(true));
        return;
      }
      // The DSL panel's text editor handles its own keys (its Undo is this one too).
      if (target?.closest?.('.dsl-editor')) return;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !typing && (e.key === 'z' || e.key === 'Z' || e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        travel(e.key.toLowerCase() === 'z' && !e.shiftKey);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyP') {
        // Print the diagram, not the editor around it (draw.io).
        e.preventDefault();
        printRef.current();
        return;
      }
      if (mod && e.shiftKey && e.code === 'KeyH' && !typing) {
        e.preventDefault();
        canvas.current?.fit();
        return;
      }
      if (mod && e.key === 'j') {
        e.preventDefault();
        setPanel((t) => (t ? undefined : 'dsl'));
        return;
      }
      if (!typing && editing) {
        // Draw order (draw.io: Ctrl+Shift+F / Ctrl+Shift+B; Figma: Ctrl+] / Ctrl+[).
        const order: OrderChange | undefined = !mod ? undefined : e.shiftKey && e.code === 'KeyF' ? 'front' : e.shiftKey && e.code === 'KeyB' ? 'back' : !e.shiftKey && e.code === 'BracketRight' ? 'forward' : !e.shiftKey && e.code === 'BracketLeft' ? 'backward' : undefined;
        if (order) {
          e.preventDefault();
          reorder(order);
          return;
        }
        // Align (draw.io: Alt+Shift+L/C/R/T/M/B), distribute (Figma: Alt+Shift+H/V), Tidy up (Figma: Ctrl+Alt+T).
        const how = ARRANGE_KEYS.find((k) => k.code === e.code && k.mod === !!mod && e.altKey && (mod || e.shiftKey))?.how;
        if (how && editableSelection.length > 1) {
          e.preventDefault();
          arrange(how);
          return;
        }
        if (mod && !e.shiftKey && e.code === 'KeyD') {
          e.preventDefault();
          duplicate();
          return;
        }
        if (mod && !e.shiftKey && e.code === 'KeyA') {
          e.preventDefault();
          selectAll();
          return;
        }
        // Ctrl+Arrow (DrillFlow): a connected shape of the same kind that way, selected, so the next press goes on from it.
        const towards = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' } as const)[e.key as 'ArrowLeft'];
        if (towards && mod && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          const n = selection.length === 1 ? nodeOf(current.selected) : undefined;
          const info = elementOf(n?.element);
          if (!n || !info || !view || view.sequence) return;
          if (!quickAddable(n, !!info.instanceOf, view.id)) {
            // It has no quick-add arrows either; a key press that does nothing needs saying why.
            if (info.instanceOf) setNotice(`${info.label} connects through its ports: draw the line from one.`);
            return;
          }
          // After a flowchart's start or decision comes a step, not another of them.
          const step = flowchart && (info.shape === 'oval' || info.shape === 'diamond') ? shapeChoices(choices, 'Flowchart', true).find((c) => c.shape === 'rounded')?.name : undefined;
          quickAdd(n.id, towards, step ? { kind: step } : {});
          return;
        }
        // Arrow keys nudge the selection: 1 px, 10 px with Shift (draw.io).
        const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
        if (dir && !mod && !e.altKey && (editableSelection.length || selectedArrow)) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          if (selectedArrow) ws.arrows(file, current.view, { op: 'move', id: selectedArrow, dx: dir[0] * step, dy: dir[1] * step });
          else ws.nudge(file, current.view, editableSelection, dir[0] * step, dir[1] * step);
          return;
        }
        // Typing on one selected shape starts editing its label with that character (draw.io).
        if (!mod && !e.altKey && e.key.length === 1 && e.key !== ' ' && editableSelection.length === 1 && selection.length === 1 && !renaming) {
          e.preventDefault();
          setRenameText(e.key);
          setRenaming(editableSelection[0]);
          return;
        }
        // On a selected line: its label.
        const line = selectedEdge ?? selectedArrow;
        if (!mod && !e.altKey && e.key.length === 1 && e.key !== ' ' && line && !editableSelection.length && !labeling) {
          e.preventDefault();
          if (!view?.edges.find((x) => x.id === line)?.connections) setLabeling({ id: line, text: e.key });
          return;
        }
      }
      // With a shape or a line selected, ? is typed into its label (above).
      if (e.key === '?' && !typing) {
        e.preventDefault();
        setHelping(true);
        return;
      }
      // Ctrl+F is draw.io's and Office's key; Ctrl+K and / work too.
      if ((mod && !e.shiftKey && !e.altKey && (e.code === 'KeyF' || e.key === 'k')) || (e.key === '/' && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (typing) (e.target as HTMLInputElement).blur();
        else if (menu) setMenu(undefined);
        else if (picker) setPicker(undefined);
        else if (selectedArrow) setSelectedArrow(undefined);
        else if (selectedEdge) setSelectedEdge(undefined);
        else if (current.selected) select(undefined);
        else up();
      } else if (typing) {
        return;
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.ctrlKey || e.metaKey) && e.shiftKey && editing && selectedEdge && view?.sequence) {
        // Visual Paradigm's keys: a message swaps places with its neighbour (ADR-0027).
        e.preventDefault();
        const slots = view.sequence.slots;
        const i = slots.findIndex((x) => x.before === selectedEdge);
        const to = e.key === 'ArrowUp' ? slots[i - 1] : slots[i + 2];
        if (i >= 0 && to) ws.edit(file, [{ op: 'moveMessage', id: selectedEdge, at: { owner: to.owner, ...(to.before ? { before: to.before } : {}) } }], { status: 'moved the message' });
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && editing && current.selected && CLASS_SHAPES.has(elementOf(nodeOf(current.selected)?.element)?.shape ?? '')) {
        // StarUML's Quick Edit keys: Ctrl+Enter adds a field, Ctrl+Shift+Enter a method (ADR-0026).
        e.preventDefault();
        requestRow(current.selected, e.shiftKey && !ENTITY_SHAPES.has(elementOf(nodeOf(current.selected)?.element)?.shape ?? '') ? 'methods' : 'fields');
      } else if (e.key === 'Enter' && current.selected && nodeOf(current.selected)?.drillable) open(current.selected);
      else if (e.key === 'F2' && editing && (selectedEdge || selectedArrow)) {
        e.preventDefault();
        editing.startLabel?.((selectedEdge ?? selectedArrow)!);
      } else if (e.key === 'F2' && current.selected && editing) {
        e.preventDefault();
        editing.startRename(current.selected);
      } else if (e.key === 'Delete' && editing && (selectedArrow || selectedEdge || current.selected)) {
        // Only Delete deletes: Backspace goes up a level, as in the viewer.
        e.preventDefault();
        remove();
      } else if (e.key === 'Backspace') up();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [current, select, up, open, nodeOf, elementOf, requestRow, view, picker, selectedEdge, selectedArrow, editing, remove, travel, menu, reorder, selectAll, editableSelection, selection, renaming, ws, file, duplicate, sidePanels.toggle, quickAdd, flowchart, choices]);

  /** The right-click menu's items, for what was clicked (draw.io's menu, trimmed to what the editor can do). */
  const menuItems = useMemo((): MenuItem[] => {
    if (!menu) return [];
    const t = menu.target;
    const del: MenuItem = { label: 'Delete', shortcut: 'Del', run: remove };
    // Also given to the system clipboard, for other windows.
    const toClipboard = (text: string | undefined) => text !== undefined && navigator.clipboard?.writeText?.(text).catch(() => undefined);
    if (t.kind === 'edge' && view?.sequence) {
      // A message of a sequence (ADR-0027): what it is, its return, a frame around it, a note.
      const slots = view.sequence.slots;
      const i = slots.findIndex((x) => x.before === t.id);
      const here = slots[i];
      const next = slots[i + 1];
      const info = bundle.connections[key(current.file, t.id)];
      const spot = (x: { owner: string; before?: string }) => ({ owner: x.owner, ...(x.before ? { before: x.before } : {}) });
      const kind = info?.message ?? 'call';
      const to = elementOf(info?.to)?.label.replace(/\n/g, ' ') ?? 'the participant';
      const setKind = (k: string) => ws.edit(file, [{ op: 'setConnectionAttribute', id: t.id, key: 'message', ...(k === 'call' ? {} : { value: k }) }], { status: `made the message a ${k}` });
      const wrap = (k: string, label: string) => {
        if (!here) return;
        const { id } = freshPath(here.owner, k);
        ws.edit(file, [{ op: 'wrapMessages', ids: [t.id], kind: k, name: id, label }], { status: `put the message in a ${k}` });
      };
      return [
        { label: 'Edit label', shortcut: 'F2', run: () => editing?.startLabel?.(t.id) },
        'separator',
        ...(info && next && info.from !== info.to
          ? [{ label: 'Add the return', run: () => ws.edit(file, [{ op: 'insertMessage', from: { path: info.to }, to: { path: info.from }, message: 'return', at: spot(next) }], { status: 'added the return' }) }]
          : []),
        { label: 'Call (solid line)', disabled: kind === 'call', run: () => setKind('call') },
        { label: 'Return (dashed)', disabled: kind === 'return', run: () => setKind('return') },
        { label: 'Async (open head)', disabled: kind === 'async', run: () => setKind('async') },
        // Only the first message a participant is in can bring it in.
        { label: `Creates ${to}`, disabled: kind === 'create' || !info || info.from === info.to || view.edges.find((e) => e.source === info.to || e.target === info.to)?.id !== t.id, run: () => setKind('create') },
        { label: `Ends ${to}`, disabled: kind === 'destroy', run: () => setKind('destroy') },
        'separator',
        { label: 'Put in a loop', run: () => wrap('loop', 'repeat') },
        { label: 'Put in alt (if / else)', run: () => wrap('alt', 'condition') },
        { label: 'Put in opt (optional)', run: () => wrap('opt', 'condition') },
        ...(here && info
          ? [{ label: 'Add a note here', run: () => ws.edit(file, [{ op: 'addNote', id: freshPath(here.owner, 'note').id, label: 'Note', on: info.from, at: spot(here) }], { status: 'added a note' }) }]
          : []),
        ...(here && info && info.from !== info.to
          ? [{ label: 'Add a note over both', run: () => ws.edit(file, [{ op: 'addNote', id: freshPath(here.owner, 'note').id, label: 'Note', on: [info.from, info.to], at: spot(here) }], { status: 'added a note' }) }]
          : []),
        { label: 'Move up', shortcut: 'Ctrl+Shift+↑', disabled: i < 1, run: () => slots[i - 1] && ws.edit(file, [{ op: 'moveMessage', id: t.id, at: spot(slots[i - 1]!) }], { status: 'moved the message up' }) },
        { label: 'Move down', shortcut: 'Ctrl+Shift+↓', disabled: !slots[i + 2], run: () => slots[i + 2] && ws.edit(file, [{ op: 'moveMessage', id: t.id, at: spot(slots[i + 2]!) }], { status: 'moved the message down' }) },
        'separator',
        del,
      ];
    }
    if (t.kind === 'edge') {
      // A route shaped by hand goes back to the router's (ADR-0024).
      const shaped = !!view?.edges.find((e) => e.id === t.id)?.bends?.length;
      const conn = view?.edges.find((e) => e.id === t.id)?.connection;
      // Free ends pick their sides as boxes move; locked ones stay on their points.
      const drawn = view?.edges.find((e) => e.id === t.id);
      const ends: MenuItem[] = [
        { label: 'Lock ends', disabled: !!drawn?.sourceAnchor && !!drawn.targetAnchor, run: () => ws.lockEnds(file, current.view, t.id, true) },
        { label: 'Free ends', disabled: !drawn?.sourceAnchor && !drawn?.targetAnchor && !shaped, run: () => ws.lockEnds(file, current.view, t.id, false) },
      ];
      if (view?.edges.find((e) => e.id === t.id)?.connections)
        return [
          { label: 'Show every line', run: () => void ws.setLines(file, current.view, 'all') },
          ...ends,
          { label: 'Reset route', disabled: !shaped, run: () => ws.bend(file, current.view, t.id, undefined) },
          'separator',
          del,
        ];
      return [
        { label: 'Edit label', shortcut: 'F2', run: () => editing?.startLabel?.(t.id) },
        ...(conn ? [{ label: isBetweenTables(conn) ? 'One or many…' : 'Connection type…', run: () => setRelPick({ connection: conn, screen: menu.screen }) }] : []),
        ...ends,
        { label: 'Reset route', disabled: !shaped, run: () => ws.bend(file, current.view, t.id, undefined) },
        'separator',
        del,
      ];
    }
    if (t.kind === 'frame') {
      // A sequence's frame: switch it to another (loop, alt, opt…); what it holds stays.
      const info = elementOf(t.element);
      if (view?.sequence?.groups.some((g) => g.element === t.element)) {
        // A group of participants: named, taken away, or deleted with what it holds.
        const apart = diagramModel && ungroupOps(diagramModel, t.element);
        return [
          { label: 'Edit label', shortcut: 'F2', run: () => editing?.startRename(t.element) },
          { label: 'Ungroup', disabled: !apart, run: () => apart && ws.edit(file, apart, { status: `took the group ${info?.label ?? ''} apart` }).ok && select(undefined) },
          'separator',
          { label: 'Cut', shortcut: 'Ctrl+X', run: () => toClipboard(cutSelection()) },
          { label: 'Copy', shortcut: 'Ctrl+C', run: () => toClipboard(copySelection()) },
          { label: 'Duplicate', shortcut: 'Ctrl+D', run: duplicate },
          'separator',
          del,
        ];
      }
      return [
        ...FRAMES.map((f) => ({ label: `Make it ${f.label}`, disabled: f.kind === info?.kind, run: () => ws.edit(file, [{ op: 'setKind', path: t.element, kind: f.kind }], { status: `made the frame ${f.kind}` }) })),
        'separator',
        { label: 'Cut', shortcut: 'Ctrl+X', run: () => toClipboard(cutSelection()) },
        { label: 'Copy', shortcut: 'Ctrl+C', run: () => toClipboard(copySelection()) },
        { label: 'Duplicate', shortcut: 'Ctrl+D', run: duplicate },
        'separator',
        del,
      ];
    }
    if (t.kind === 'arrow') return [{ label: 'Edit label', shortcut: 'F2', run: () => editing?.startLabel?.(t.id) }, 'separator', del];
    if (t.kind === 'pane') {
      return [
        { label: 'Add a shape here…', shortcut: 'Double-click', run: () => setPicker({ at: t.at, parent: t.parent, screen: menu.screen }) },
        'separator',
        { label: ws.history.undo ? `Undo ${ws.history.undo}` : 'Undo', shortcut: 'Ctrl+Z', disabled: !ws.history.undo, run: () => travel(true) },
        { label: ws.history.redo ? `Redo ${ws.history.redo}` : 'Redo', shortcut: 'Ctrl+Y', disabled: !ws.history.redo, run: () => travel(false) },
        'separator',
        { label: 'Paste here', shortcut: 'Ctrl+V', run: () => pasteFromMenu(t.at) },
        'separator',
        { label: 'Select all', shortcut: 'Ctrl+A', run: selectAll },
        ...(!view?.sequence ? ['separator' as const, { label: 'Arrange page', disabled: !canArrangePage, run: arrangePage }] : []),
        ...(view?.sequence ? ['separator' as const, { label: 'Number the messages', checked: numbered, run: () => setNumbered(!numbered) }] : []),
      ];
    }
    const one = editableSelection.length === 1 ? nodeOf(editableSelection[0]) : undefined;
    const container = !!one && (one.role === 'block' || (one.role === 'frame' && one.drillable)) && one.element !== current.view;
    const items: MenuItem[] = [];
    const info = elementOf(one?.element);
    if (one) {
      items.push({ label: 'Edit label', shortcut: 'F2', run: () => editing?.startRename(one.id) });
      if (info?.instanceOf) items.push({ label: 'Open module', shortcut: 'Enter', run: () => open(one.id) });
      else if (one.drillable) items.push({ label: 'Open this level', shortcut: 'Enter', run: () => open(one.id) });
      if (info && CLASS_SHAPES.has(info.shape)) {
        items.push({ label: 'Add field', shortcut: 'Ctrl+Enter', run: () => requestRow(one.id, 'fields') });
        if (!ENTITY_SHAPES.has(info.shape)) items.push({ label: 'Add method', shortcut: 'Ctrl+Shift+Enter', run: () => requestRow(one.id, 'methods') });
      }
      if (info && !info.instanceOf && !info.definition) items.push({ label: 'Make module', run: () => makeModule(info.path, info.label) });
      if (container) items.push({ label: one.role === 'frame' ? 'Collapse' : 'Expand here', run: () => editing?.toggleCollapse(one.id) });
      items.push('separator');
    }
    if (view?.sequence) {
      const lanes = view.nodes.filter((n) => n.lifeline).sort((a, b) => a.x - b.x);
      const picked = editableSelection.filter((id) => lanes.some((n) => n.id === id));
      const parent = picked.length === editableSelection.length ? groupParent(current.view, picked) : undefined;
      if (parent) items.push({ label: 'Put in a group', run: () => putInGroup(parent, picked) }, 'separator');
      if (one && info?.kind === 'note' && diagramModel) {
        // Where a note stands: beside a participant, over it, or over several.
        const on = noteLinks(diagramModel, view, one.id);
        const side = on.length > 1 ? 'over' : (findElement(diagramModel.elements, one.id)?.side ?? 'right');
        const put = (to: string[], where: string, status: string) => to.length && ws.edit(file, [{ op: 'placeNote', path: one.id, on: to, side: where }], { status });
        items.push(
          ...(['left', 'right', 'over'] as const).map((s): MenuItem => ({ label: { left: 'On the left', right: 'On the right', over: 'Over the line' }[s], checked: side === s, disabled: !on.length || on.length > 1, run: () => void put(on, s, `moved the note ${s === 'over' ? 'over the line' : `to the ${s}`}`) })),
          { label: 'Linked to', items: lanes.map((n): MenuItem => ({ label: n.label.replace(/\n/g, ' '), checked: on.includes(n.id), disabled: on.length === 1 && on[0] === n.id, run: () => void put(on.includes(n.id) ? on.filter((p) => p !== n.id) : [...on, n.id], side, 'changed what the note is linked to') })) },
          'separator',
        );
      }
    }
    items.push(
      { label: 'Cut', shortcut: 'Ctrl+X', run: () => toClipboard(cutSelection()) },
      { label: 'Copy', shortcut: 'Ctrl+C', run: () => toClipboard(copySelection()) },
      { label: 'Duplicate', shortcut: 'Ctrl+D', run: duplicate },
      'separator',
    );
    items.push(
      { label: 'To front', shortcut: 'Ctrl+Shift+F', run: () => reorder('front') },
      { label: 'To back', shortcut: 'Ctrl+Shift+B', run: () => reorder('back') },
      { label: 'Bring forward', shortcut: 'Ctrl+]', run: () => reorder('forward') },
      { label: 'Send backward', shortcut: 'Ctrl+[', run: () => reorder('backward') },
      'separator',
    );
    if (editableSelection.length > 1) {
      items.push(
        { label: 'Tidy up', shortcut: 'Ctrl+Alt+T', run: () => arrange('tidy') },
        { label: 'Align left', shortcut: 'Alt+Shift+L', run: () => arrange('left') },
        { label: 'Align top', shortcut: 'Alt+Shift+T', run: () => arrange('top') },
        { label: 'Distribute horizontally', shortcut: 'Alt+Shift+H', disabled: editableSelection.length < 3, run: () => arrange('distribute-h') },
        { label: 'Distribute vertically', shortcut: 'Alt+Shift+V', disabled: editableSelection.length < 3, run: () => arrange('distribute-v') },
        'separator',
      );
    }
    items.push(del);
    return items;
  }, [menu, remove, ws, travel, selectAll, editableSelection, nodeOf, current.view, editing, open, reorder, arrange, view, file, elementOf, makeModule, cutSelection, copySelection, duplicate, pasteFromMenu, requestRow, bundle, current.file, freshPath, diagramModel, numbered, setNumbered, putInGroup, select, flowchart, canArrangePage, arrangePage]);

  /** The module the canvas shows, when it shows one's definition: edits there change every instance. */
  const shownModule = useMemo(() => {
    const name = current.view.split('.')[0]!;
    if (!name || !elementOf(name)?.definition) return undefined;
    const uses = Object.values(bundle.elements).filter((e) => e.instanceOf === name).length;
    return { name, label: elementOf(name)!.label, uses };
  }, [bundle, current.view, elementOf]);

  // ------------------------------------------------------------ pages
  /** The New page window, and the kind it starts with. */
  const [newPage, setNewPage] = useState<PageKind>();
  const [deleting, setDeleting] = useState<string>();
  // In a steady order (the main page first, then by file), the same before and after a reload.
  const pages: PageTab[] = bundle.diagrams
    .map((d): PageTab => ({ file: d.file, title: d.title, kind: d.page ?? 'general', main: d.file === project.root }))
    .sort((a, b) => Number(b.main) - Number(a.main) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const pageDir = project.root.includes('/') ? project.root.slice(0, project.root.lastIndexOf('/')) : '';
  const openPage = (f: string) => go({ file: f, view: '' });
  // The pages opened in this project, as tabs; remembered until next time.
  const tabsKey = `abstractify.tabs.${bundle.project}`;
  const [opened, setOpened] = useState<string[]>(() => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(tabsKey) ?? '[]');
      return Array.isArray(v) ? v.filter((f): f is string => typeof f === 'string') : [];
    } catch {
      return [];
    }
  });
  useEffect(() => setOpened((o) => (o.includes(current.file) ? o : [...o, current.file])), [current.file]);
  useEffect(() => localStorage.setItem(tabsKey, JSON.stringify(opened)), [tabsKey, opened]);
  const tabs = openTabs(opened, pages.map((p) => p.file), current.file);
  const closeTabs = (files: string[]) => {
    const next = afterClosing(tabs, files, current.file);
    setOpened(tabs.filter((f) => !files.includes(f)));
    if (next) openPage(next);
  };
  const pageActions = {
    editable: stale.length === 0,
    onOpen: openPage,
    onRename: (f: string, title: string) => void ws.edit(f, [{ op: 'setAttribute', path: '', key: 'title', value: title }], { status: `renamed the page to ${title}` }),
    onDuplicate: duplicatePage,
    onDelete: (f: string) => setDeleting(f),
  };
  const addPage = (title: string, text: string, from?: Parameters<typeof ws.addPage>[2]) => {
    const f = pageFile(title, ws.fileNames(), pageDir);
    if (ws.addPage(f, text, from)) {
      // The page arrives with the next build: wait for it there instead of falling back.
      viewWith.current = { key: key(f, ''), bundle };
      go({ file: f, view: '' });
    }
  };

  const diagram = project.diagrams.find((d) => d.file === current.file);
  // ------------------------------------------------------------ modules
  // A page never draws the modules defined beside it: the Hierarchy lists them, to open or delete.
  const modules = diagram?.definitions ?? [];
  const [moduleMenu, setModuleMenu] = useState<{ path: string; screen: { x: number; y: number } }>();
  const openModule = (name: string) => {
    const home = pageHome(project, current.file);
    go({ file: current.file, view: name }, undefined, [{ file: current.file, view: home }, { file: current.file, view: name, from: name }]);
  };
  const deleteModule = (path: string) => {
    const el = diagramModel && findIn(diagramModel.elements, path);
    if (!el) return;
    const inside = countInside(el);
    // A module still placed somewhere is refused by the edit, which says where: no question first.
    const placed = Object.values(bundle.elements).some((e) => e.instanceOf === path);
    if (inside > 0 && !placed && !confirm(`Delete the module ${el.label} and the ${inside} element${inside > 1 ? 's' : ''} inside it?`)) return;
    const r = ws.edit(file, [{ op: 'deleteElement', path }], { status: `deleted the module ${el.label}` });
    if (r.ok && current.view.split('.')[0] === path) go({ file: current.file, view: pageHome(project, current.file) });
  };
  const selectedArrowInfo = selectedArrow ? view?.arrows?.find((x) => x.id === selectedArrow) : undefined;
  const selectedInfo = elementOf(nodeOf(current.selected)?.element ?? current.selected);
  // ------------------------------------------------------------ properties panel
  /** The selected element as written (inline style, tech…), for the properties panel. */
  const selectedEl = selectedInfo && diagramModel ? findIn(diagramModel.elements, selectedInfo.path) : undefined;
  const selectedLine = selectedEdge ? view?.edges.find((e) => e.id === selectedEdge) : undefined;
  const lineConns = selectedLine?.connections;
  const connId = lineConns ? lineConns.find((c) => c === pickedConn) : selectedLine?.connection;
  const selectedConn = connId && diagramModel ? diagramModel.connections.find((c) => c.id === connId) : undefined;
  /** A style change applies to the whole selection, the main element first: one edit, so one undo step. */
  const stylePaths = selectedInfo ? [selectedInfo.path, ...editableSelection.map((id) => nodeOf(id)?.element).filter((p): p is string => !!p && p !== selectedInfo.path && !!elementOf(p))] : [];
  const editDiagram = (ops: EditOp[], status: string) => ws.edit(file, ops, { status });
  const errors = ws.diagnostics.filter((d) => d.severity === 'error');

  function duplicatePage(f: string) {
    const d = bundle.diagrams.find((x) => x.file === f);
    const text = ws.text(f);
    if (!d || text === undefined) return;
    const title = copyTitle(d.title, bundle.diagrams.map((x) => x.title));
    addPage(title, retitle(text, title), f);
  }

  // ------------------------------------------------------------ menu bar
  /** A file name for what is exported: the page's title (and the level shown, below the top). */
  const exportName = () => {
    const page = bundle.diagrams.find((d) => d.file === current.file)?.title ?? bundle.project;
    const level = current.view ? elementOf(current.view)?.label : undefined;
    return slug([page, level].filter(Boolean).join(' ')).replace(/_/g, '-') || 'diagram';
  };
  const download = (name: string, href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
  };
  const exportImage = async (format: 'svg' | 'png') => {
    const url = await canvas.current?.image(format);
    if (url) download(`${exportName()}.${format}`, url);
    else alert('There is nothing on this page to export yet.');
  };
  const [exporting, setExporting] = useState(false);
  const saving = useSaving(ws);
  const exportPage = async (name: string, include: boolean) => {
    // The server exports what is on disk.
    const unsaved = await ws.saveNow();
    if (unsaved) return `Your last changes are not saved, so they would be missing. ${unsaved}`;
    const r = await exportHtml(include);
    if (!r.ok) return `Could not export: ${r.error}`;
    const url = URL.createObjectURL(new Blob([r.html], { type: 'text/html' }));
    download(name, url);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    saving.say({ text: `Exported ${name}, ${include ? 'with the project' : 'for viewing only'}` });
    return undefined;
  };
  /** File > Print (draw.io): the page shown, as a picture, in the browser's print dialog. */
  const print = async () => {
    const url = await canvas.current?.image('png');
    if (!url) return void alert('There is nothing on this page to print yet.');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write('<!doctype html><title></title><style>@page{margin:12mm}html,body{margin:0}img{display:block;max-width:100%;max-height:100vh;margin:auto}</style><img>');
    doc.close();
    const img = doc.querySelector('img')!;
    img.onload = () => {
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      setTimeout(() => frame.remove(), 1000);
    };
    img.src = url;
  };
  printRef.current = () => void print();
  const toClipboard = (text: string | undefined) => text !== undefined && navigator.clipboard?.writeText?.(text).catch(() => undefined);
  const somethingSelected = !!(selection.length || selectedEdge || selectedArrow);
  const projects = useProjectMenu(saving.current);
  const menus: Menu[] = [
    {
      name: 'File',
      items: () => [
        ...projects.items,
        'separator',
        { label: 'New page…', disabled: !editable, run: () => setNewPage('general') },
        { label: 'Rename page…', disabled: !editable, run: () => setRenamePage({ file: current.file, n: Date.now() }) },
        { label: 'Duplicate page', disabled: !editable, run: () => duplicatePage(current.file) },
        { label: 'Delete page…', disabled: !editable, run: () => setDeleting(current.file) },
        'separator',
        { label: 'Import image…', disabled: !editing || !!view?.sequence, run: () => importInput.current?.click() },
        'separator',
        { label: 'Export as PNG…', disabled: !view?.nodes.length, run: () => void exportImage('png') },
        { label: 'Export as SVG…', disabled: !view?.nodes.length, run: () => void exportImage('svg') },
        { label: 'Export as HTML…', run: () => setExporting(true) },
        'separator',
        { label: 'Print…', shortcut: 'Ctrl+P', disabled: !view?.nodes.length, run: () => void print() },
      ],
    },
    {
      name: 'Edit',
      items: () => [
        { label: 'Undo', shortcut: 'Ctrl+Z', disabled: !ws.history.undo, run: () => travel(true) },
        { label: 'Redo', shortcut: 'Ctrl+Y', disabled: !ws.history.redo, run: () => travel(false) },
        'separator',
        { label: 'Cut', shortcut: 'Ctrl+X', disabled: !editing || !selectedPaths().length, run: () => toClipboard(cutSelection()) },
        { label: 'Copy', shortcut: 'Ctrl+C', disabled: !editing || !selectedPaths().length, run: () => toClipboard(copySelection()) },
        { label: 'Paste', shortcut: 'Ctrl+V', disabled: !editing, run: () => { const c = canvas.current?.center(); if (c) pasteFromMenu(c.at); } },
        { label: 'Duplicate', shortcut: 'Ctrl+D', disabled: !editing || !selectedPaths().length, run: duplicate },
        { label: 'Delete', shortcut: 'Del', disabled: !editing || !somethingSelected, run: remove },
        'separator',
        { label: 'Select all', shortcut: 'Ctrl+A', disabled: !editing, run: selectAll },
        { label: 'Edit label', shortcut: 'F2', disabled: !editing || !current.selected, run: () => current.selected && editing?.startRename(current.selected) },
        'separator',
        { label: 'Find…', shortcut: 'Ctrl+F', run: () => searchRef.current?.focus() },
      ],
    },
    {
      name: 'View',
      items: () => [
        { label: 'Present', shortcut: 'F5', disabled: !canPresent, run: () => setPresenting(current.file) },
        { label: 'Presentation steps', checked: listed, disabled: !editable, run: () => (setListing(!listed), !listed && !sidePanels.open.right && sidePanels.toggle('right')) },
        'separator',
        { label: 'One line between two boxes', checked: !!view?.grouped, disabled: !editing || !view || !!view.sequence || flowchart, run: () => (setSelectedEdge(undefined), void ws.setLines(file, current.view, view?.grouped ? 'all' : 'grouped')) },
        'separator',
        { label: 'Grid', shortcut: 'Ctrl+Shift+G', checked: !!canvas.current?.grid(), disabled: !editing, run: () => canvas.current?.toggleGrid() },
        'separator',
        { label: 'Zoom in', run: () => canvas.current?.zoomIn() },
        { label: 'Zoom out', run: () => canvas.current?.zoomOut() },
        { label: 'Actual size (100 %)', run: () => canvas.current?.actualSize() },
        { label: 'Fit', shortcut: 'Ctrl+Shift+H', run: () => canvas.current?.fit() },
        'separator',
        ...panelItems(sidePanels),
        { label: 'DSL text', shortcut: 'Ctrl+J', checked: panel === 'dsl', run: () => setPanel((t) => (t === 'dsl' ? undefined : 'dsl')) },
        { label: 'Problems', checked: panel === 'problems', run: () => setPanel((t) => (t === 'problems' ? undefined : 'problems')) },
        'separator',
        { label: 'Light theme', checked: theme === 'light', run: () => chooseTheme('light') },
        { label: 'Dark theme', checked: theme === 'dark', run: () => chooseTheme('dark') },
        { label: 'Theme of the system', checked: theme === 'system', run: () => chooseTheme('system') },
        'separator',
        { label: 'Dark canvas', checked: sheet === 'dark', run: toggleSheet },
      ],
    },
    {
      name: 'Arrange',
      items: () => {
        const n = editing ? editableSelection.length : 0;
        return [
          { label: 'To front', shortcut: 'Ctrl+Shift+F', disabled: n < 1, run: () => reorder('front') },
          { label: 'To back', shortcut: 'Ctrl+Shift+B', disabled: n < 1, run: () => reorder('back') },
          { label: 'Bring forward', shortcut: 'Ctrl+]', disabled: n < 1, run: () => reorder('forward') },
          { label: 'Send backward', shortcut: 'Ctrl+[', disabled: n < 1, run: () => reorder('backward') },
          'separator',
          { label: 'Align left', shortcut: 'Alt+Shift+L', disabled: n < 2, run: () => arrange('left') },
          { label: 'Align center', shortcut: 'Alt+Shift+C', disabled: n < 2, run: () => arrange('center') },
          { label: 'Align right', shortcut: 'Alt+Shift+R', disabled: n < 2, run: () => arrange('right') },
          { label: 'Align top', shortcut: 'Alt+Shift+T', disabled: n < 2, run: () => arrange('top') },
          { label: 'Align middle', shortcut: 'Alt+Shift+M', disabled: n < 2, run: () => arrange('middle') },
          { label: 'Align bottom', shortcut: 'Alt+Shift+B', disabled: n < 2, run: () => arrange('bottom') },
          'separator',
          { label: 'Distribute horizontally', shortcut: 'Alt+Shift+H', disabled: n < 3, run: () => arrange('distribute-h') },
          { label: 'Distribute vertically', shortcut: 'Alt+Shift+V', disabled: n < 3, run: () => arrange('distribute-v') },
          'separator',
          { label: 'Tidy up', shortcut: 'Ctrl+Alt+T', disabled: n < 2, run: () => arrange('tidy') },
          { label: 'Arrange page', disabled: !canArrangePage, run: arrangePage },
        ];
      },
    },
    {
      name: 'Help',
      items: () => [{ label: 'Keyboard shortcuts…', shortcut: 'F1', run: () => setHelping(true) }],
    },
  ];

  return (
    <>
    <div className="app editor" inert={!!presenting}>
      <header className="bar">
        <div className="bar-left">
          <Logo />
          <MenuBar menus={menus} />
          <span className="history-btns">
            <button className="icon-btn" aria-label="Undo" title={ws.history.undo ? `Undo ${ws.history.undo} (Ctrl+Z)` : 'Nothing to undo'} disabled={!ws.history.undo} onClick={() => travel(true)}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5 2.5 6.5l3 3M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button className="icon-btn" aria-label="Redo" title={ws.history.redo ? `Redo ${ws.history.redo} (Ctrl+Y)` : 'Nothing to redo'} disabled={!ws.history.redo} onClick={() => travel(false)}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5l3 3-3 3M13 6.5H6.5a3.5 3.5 0 0 0 0 7H9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </span>
        </div>
        <input
          ref={importInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            const c = canvas.current?.center();
            if (files.length) void addImages(files, c?.at, c?.parent);
          }}
        />
        <div className="bar-right">
          <LookButtons dark={dark} onDark={() => chooseTheme(dark ? 'light' : 'dark')} sheet={sheet} onSheet={toggleSheet} />
          <Search bundle={bundle} file={current.file} inputRef={searchRef} onPick={(path) => reveal(path)} />
          <PanelButtons {...sidePanels} />
        </div>
      </header>

      <div className={sidePanels.className}>
        <aside className="explorer" aria-label="Explorer">
          {/* Its own library per kind of page, so one starts at its top with its own folding. */}
          <Library key={`${current.file}|${shapesFor}`} file={current.file} disabled={!editable} choices={choices} page={shapesFor} />
          {/* Docked under the shapes, each with its own folding and scrolling: they stay in view as the diagram grows. */}
          <section className={`tree-section${pagesOpen ? ' open' : ''}`}>
            <h3 className="panel-title">
              <button className="section-toggle" aria-expanded={pagesOpen} title="All the pages of the project" onClick={() => setPagesOpen((o) => !o)}>
                <span className="chevron" aria-hidden="true" />
                Pages
              </button>
              {editable && (
                <button className="page-add" title="New page" aria-label="New page in the project" onClick={() => setNewPage('general')}>
                  +
                </button>
              )}
            </h3>
            {pagesOpen && <PageTree {...pageActions} diagrams={bundle.diagrams} pages={pages} current={current.file} onNew={setNewPage} />}
          </section>
          <section className={`tree-section${treeOpen ? ' open' : ''}`}>
            <h3 className="panel-title">
              <button className="section-toggle" aria-expanded={treeOpen} title="What is on the open page" onClick={() => setTreeOpen((o) => !o)}>
                <span className="chevron" aria-hidden="true" />
                Hierarchy
              </button>
            </h3>
            {treeOpen && diagram && (
              <div className="section-body">
                <Tree elements={diagram.elements} view={current.view} selected={current.selected} onPick={(p) => reveal(p)} onOpen={open} hasView={(p) => !!bundle.views[key(current.file, p)]} />
                {modules.length > 0 && (
                  <>
                    <h4 className="tree-group">Modules</h4>
                    <Tree
                      elements={modules}
                      view={current.view}
                      selected={current.selected}
                      onPick={(p) => (p.includes('.') ? reveal(p) : openModule(p))}
                      onOpen={(p) => (p.includes('.') ? open(p) : openModule(p))}
                      hasView={(p) => !!bundle.views[key(current.file, p)]}
                      onMenu={(path, screen) => !path.includes('.') && setModuleMenu({ path, screen })}
                    />
                  </>
                )}
                {moduleMenu && (
                  <ContextMenu
                    items={[
                      { label: 'Open', run: () => openModule(moduleMenu.path) },
                      { label: 'Delete', disabled: !editable, run: () => deleteModule(moduleMenu.path) },
                    ]}
                    screen={moduleMenu.screen}
                    onClose={() => setModuleMenu(undefined)}
                  />
                )}
              </div>
            )}
          </section>
        </aside>

        <div className="center">
          <LevelRow
            names={levels.map((l, i) => (l.from ? bundle.elements[key(levels[i - 1]!.file, l.from)]?.label : bundle.diagrams.find((d) => d.file === l.file)?.title) || l.file)}
            onOpen={(i) => go({ file: levels[i]!.file, view: levels[i]!.view }, undefined, levels)}
            onUp={up}
            inside={() =>
              insideOf(bundle, levels).map(({ path, levels: to }) => {
                const el = bundle.elements[key(current.file, path)]!;
                const deeper = insideOf(bundle, to).length;
                const { file, view } = to.at(-1)!;
                return { label: el.label, icon: <TreeIcon el={el} />, ...(deeper ? { note: `${deeper} inside` } : {}), run: () => go({ file, view }, undefined, to) };
              })
            }
            open={sidePanels.open}
            onSide={sidePanels.toggle}
          />
          <main className="stage">
            {ws.configError && (
              <div className="banner" role="status">
                {ws.configError}. Using the last good project settings.
              </div>
            )}
            {stale.length > 0 && (
              <div className="banner" role="status">
                {stale.join(', ')} has a syntax error: the canvas may be out of date until it is fixed.
              </div>
            )}
            {shownModule && stale.length === 0 && (
              <div className="banner module-banner" role="status">
                Module <b>{shownModule.label}</b> ({shownModule.name}): {shownModule.uses === 0 ? 'not placed anywhere yet.' : `changes here apply to ${shownModule.uses === 1 ? 'its instance' : `all ${shownModule.uses} instances`}.`}
              </div>
            )}
            {editing && view && !view.sequence && view.nodes.length === 0 && !current.view && (
              <div className="canvas-empty" role="status">
                <b>An empty page.</b> Drag a shape from the left onto it to start.
                {modules.length > 0 && ' Its modules are listed in the Hierarchy panel.'}
              </div>
            )}
            {editing && view?.sequence && !view.nodes.length && !view.sequence.fragments.length && (
              <div className="canvas-empty" role="status">
                <b>An empty sequence.</b> Drag a shape from the left onto it: each one is a participant.
              </div>
            )}
            <div className="canvas-wrap">{view && <Canvas key={key(current.file, current.view)} bundle={bundle} view={view} selected={current.selected} actions={actions} centerOn={centerOn} editing={editing} handle={canvas} onStatus={status.set} tools={<ArrangeButtons only={['left', 'center', 'distribute-h']} count={editing ? editableSelection.length : 0} onArrange={arrange} />} />}</div>
            {quick && editing && (
              <QuickPicker
                key={`${quick.node} ${quick.side}`}
                shapes={shapesFor === 'flowchart' ? shapeChoices(choices, 'Flowchart', true).filter((c) => c.name !== 'lane') : [...(shapesFor === 'entity' ? shapeChoices(choices, 'Entities') : []), ...shapeChoices(choices, 'Basic').filter((c) => c.name !== 'person')]}
                same={elementOf(nodeOf(quick.node)?.element)}
                at={quick}
                onPick={(kind) => quickAdd(quick.node, quick.side, { kind, ...(quick.at ? { at: quick.at } : {}) })}
                onRelate={(o) => quickAdd(quick.node, quick.side, { ...o, ...(quick.at ? { at: quick.at } : {}) })}
                onClose={closeQuick}
              />
            )}
            {menu && menuItems.length > 0 && <ContextMenu items={menuItems} screen={menu.screen} onClose={() => setMenu(undefined)} />}
            <div className="canvas-notice" role="status">{notice && <span>{notice}</span>}</div>
            {ask && <AskMenu ask={ask} onClose={() => setAsk(undefined)} />}
            {relPick && (
              <RelationPicker
                screen={relPick.screen}
                tables={isBetweenTables(relPick.connection)}
                current={bundle.connections[key(current.file, relPick.connection)]?.relation}
                onPick={(r) => {
                  const id = relPick.connection;
                  setRelPick(undefined);
                  relate(id, r);
                }}
                onClose={() => setRelPick(undefined)}
              />
            )}
            {picker && (
              <Picker
                choices={choices}
                page={shapesFor}
                screen={picker.screen}
                onPick={(c) => {
                  setPicker(undefined);
                  if (view?.sequence) dropInSequence(dragOf(c), picker.at);
                  else create(dragOf(c), picker.parent, picker.at, c.label);
                }}
                onClose={() => setPicker(undefined)}
              />
            )}
          </main>
          {projects.dialog}
          {helping && <ShortcutsDialog onClose={() => setHelping(false)} />}
          {exporting && <ExportHtmlDialog name={`${slug(bundle.project).replace(/_/g, '-') || 'diagrams'}.html`} onExport={exportPage} onClose={() => setExporting(false)} />}
          {newPage && (
            <NewPageDialog
              suggest={(k) => {
                const base = PAGE_NAMES[k];
                const titles = new Set(bundle.diagrams.map((d) => d.title));
                if (!titles.has(base)) return base;
                for (let i = 2; ; i++) if (!titles.has(`${base} ${i}`)) return `${base} ${i}`;
              }}
              first={newPage}
              onClose={() => setNewPage(undefined)}
              onCreate={({ title, kind, template }) => {
                setNewPage(undefined);
                const text = pageText(kind, title, template);
                if (template) void templateLayout(text).then((layout) => addPage(title, text, layout));
                else addPage(title, text);
              }}
            />
          )}
          {deleting && (
            <ConfirmDialog
              title="Delete this page?"
              text={
                pages.some((p) => p.file !== deleting)
                  ? `"${pages.find((p) => p.file === deleting)?.title ?? deleting}" and its file ${deleting} will be deleted. This cannot be undone.`
                  : `"${pages[0]?.title ?? deleting}" is the only page: a blank page takes its place.`
              }
              action="Delete page"
              onClose={() => setDeleting(undefined)}
              onYes={() => {
                const f = deleting;
                setDeleting(undefined);
                // To the first page that stays; the only page stays itself, emptied.
                if (f === current.file) go({ file: afterClosing(tabs, [f], f) ?? pages.find((p) => p.file !== f)?.file ?? f, view: '' });
                setOpened((o) => o.filter((x) => x !== f));
                void ws.removePage(f);
              }}
            />
          )}
          {panel && (
            <BottomPanel
              tab={panel}
              onTab={setPanel}
              onClose={() => setPanel(undefined)}
              height={panelHeight}
              onHeight={setPanelHeight}
              file={shownFile}
              files={ws.fileNames()}
              onFile={(f) => setTextFile(f === current.file ? undefined : f)}
              text={ws.text(shownFile) ?? ''}
              diagnostics={ws.diagnostics}
              focus={textFocus}
              onType={(t) => ws.type(shownFile, t)}
              onUndo={() => travel(true)}
              onRedo={() => travel(false)}
              onPick={pickProblem}
              stale={stale}
            />
          )}
          <PagesBar
            {...pageActions}
            pages={tabs.map((f) => pages.find((p) => p.file === f)!)}
            current={current.file}
            onNew={() => setNewPage('general')}
            onClose={closeTabs}
            renameRequest={renamePage}
          />
        </div>

        <aside className="properties" aria-label={listed ? 'Presentation steps' : 'Properties'}>
          {listed ? (
            <StepList
              rows={rows}
              name={stepName}
              selected={rows.find((r) => r.step.view === current.view && (r.step.node ? r.step.node === current.selected : !!r.step.edge && r.step.edge === selectedEdge))?.key}
              ordered={!!bundle.present?.[current.file]?.order}
              onPick={pickStep}
              onSkip={(row, on) => changeShow(setStep(bundle.present?.[current.file], 'skip', row.key, on), on ? 'skipped a step' : 'put a step back')}
              onJoin={(row, on) => changeShow(setStep(bundle.present?.[current.file], 'with', row.key, on), on ? 'joined a step to the one before' : 'gave a step its own stop')}
              onMove={(from, to, after) => {
                const setup = moveStep(bundle, current.file, from, to, after);
                if (setup) changeShow(setup, 'moved a step');
              }}
              onReset={() => changeShow({ ...bundle.present?.[current.file], order: [] }, 'reset the order of the steps')}
              onPresent={() => setPresenting(current.file)}
              onClose={() => setListing(false)}
            />
          ) : (
          <>
          <h3 className="panel-title">Properties</h3>
          <div className="properties-body">
          {selection.length > 1 && (
            <div className="multi-selected" role="status">
              {selection.length} selected · Delete removes them all, dragging one moves them all
            </div>
          )}
          {editing && editableSelection.length > 1 && <ArrangeBar count={editableSelection.length} onArrange={arrange} />}
          {selectedArrowInfo && editing ? (
            <ArrowProperties
              key={selectedArrowInfo.id}
              arrow={selectedArrowInfo}
              onLook={(look, what) => ws.arrows(file, current.view, { op: 'look', id: selectedArrowInfo.id, look, label: what })}
              onDelete={remove}
              onClose={() => setSelectedArrow(undefined)}
            />
          ) : selectedConn && diagramModel ? (
            <ConnectionProperties
              key={selectedConn.id}
              conn={selectedConn}
              inSequence={!!view?.sequence}
              style={bundle.connections[key(current.file, selectedConn.id)]?.style ?? selectedConn.style}
              tagStyles={diagramModel.tagStyles}
              fromLabel={elementOf(selectedConn.from.path)?.label ?? selectedConn.from.path}
              toLabel={elementOf(selectedConn.to.path)?.label ?? selectedConn.to.path}
              edit={editDiagram}
              tables={isBetweenTables(selectedConn.id)}
              onRelate={(r) => relate(selectedConn.id, r)}
              onClose={() => (lineConns ? setPickedConn(undefined) : setSelectedEdge(undefined))}
            />
          ) : lineConns ? (
            <div className="details">
              <h2 className="d-title">{lineConns.length} connections</h2>
              <p className="muted">They share this line. Pick one to change it.</p>
              <LineList
                lines={lineConns.flatMap((c) => bundle.connections[key(current.file, c)] ?? [])}
                nameOf={(path) => elementOf(path)?.label.replace(/\n/g, ' ') ?? path}
                onPick={setPickedConn}
              />
            </div>
          ) : selectedInfo ? (
            <Details
              info={selectedInfo}
              bundle={bundle}
              file={current.file}
              canOpen={!!bundle.views[key(current.file, selectedInfo.path)] && selectedInfo.path !== current.view}
              onOpen={() => open(selectedInfo.path)}
              onReveal={reveal}
              onClose={() => select(undefined)}
              editor={
                editing && selectedEl && diagramModel ? (
                  <ElementProperties
                    key={selectedInfo.path}
                    info={selectedInfo}
                    el={selectedEl}
                    kindStyle={project.kinds[selectedInfo.kind]?.style}
                    tagStyles={diagramModel.tagStyles}
                    choices={choices}
                    stylePaths={stylePaths}
                    shapes={stylePaths.map((p) => {
                      const n = view?.nodes.find((x) => x.element === p);
                      return { shape: elementOf(p)?.shape ?? 'rectangle', role: n?.role, named: !!n?.lifeline };
                    })}
                    node={nodeOf(current.selected)}
                    edit={editDiagram}
                    onRenamed={follow}
                    onShowText={() => setPanel('dsl')}
                  />
                ) : undefined
              }
            />
          ) : editing && diagramModel ? (
            <DiagramProperties title={diagramModel.title} file={current.file} edit={editDiagram} {...(view?.sequence ? { numbered, setNumbered } : {})} />
          ) : (
            <div className="details empty-props">
              <div className="d-kind">Diagram</div>
              <h2 className="d-title">{diagram?.title || current.file}</h2>
              <code className="d-path">{current.file}</code>
              <p className="muted">Select an element to see its properties.</p>
            </div>
          )}
          </div>
          </>
          )}
        </aside>
      </div>
      <StatusBar
        store={status}
        canvas={canvas}
        selected={selection.length || (selectedEdge || selectedArrow ? 1 : 0)}
        live={ws.live}
        status={ws.status}
        save={ws.save}
        note={saving.note}
        errors={errors.length}
        dsl={panel === 'dsl'}
        onProblems={() => setPanel((t) => (t === 'problems' ? undefined : 'problems'))}
        onDsl={() => setPanel((t) => (t === 'dsl' ? undefined : 'dsl'))}
      />
    </div>
    {presenting && (
      <Present
        bundle={bundle}
        file={presenting}
        onExit={(last) => {
          setPresenting(undefined);
          if (last && last.view !== current.view) go({ file: presenting, view: last.view });
        }}
      />
    )}
    </>
  );
}

/** `value`, but what appears in it only once `key` has not changed for `ms`; what is gone goes at once. */
function useSettled(value: string[], key: string | undefined, ms: number): string[] {
  const [settled, setSettled] = useState(value);
  const names = value.join('\n');
  useEffect(() => {
    if (!names) return setSettled([]);
    const t = setTimeout(() => setSettled(names.split('\n')), ms);
    return () => clearTimeout(t);
  }, [names, key, ms]);
  return names ? settled : value;
}

function findIn(elements: Element[], path: string): Element | undefined {
  for (const e of elements) {
    if (e.path === path) return e;
    if (path.startsWith(e.path + '.')) return findIn(e.children, path);
  }
  return undefined;
}

/** The deepest element whose statement contains this offset of its file. */
function innermostAt(elements: Element[], offset: number): Element | undefined {
  for (const e of elements) {
    if (offset >= e.span.offset && offset < e.span.endOffset) return (e.instanceOf ? undefined : innermostAt(e.children, offset)) ?? e;
  }
  return undefined;
}

const countInside = (el: Element): number => (el.instanceOf ? 0 : el.children.reduce((n, c) => n + 1 + countInside(c), 0));

/** Tile size per shape, so a circle reads as a circle and a person stands upright. */
const TILE: Record<string, [number, number]> = {
  circle: [34, 34], diamond: [40, 34], cylinder: [30, 36], document: [34, 38],
  or: [32, 32], sum: [32, 32], tape: [34, 32], cross: [32, 32], collate: [30, 34], switch: [34, 34], sort: [40, 34], corner: [32, 32], tee: [34, 32],
  'arrow-up': [26, 38], 'arrow-down': [26, 38], 'double-arrow-v': [26, 38], 'off-page': [32, 36], 'loop-limit': [40, 30],
  note: [32, 36], text: [40, 20], class: [36, 38], interface: [36, 38], entity: [36, 38], 'link-table': [36, 38], actor: [28, 40], component: [40, 30], box3d: [40, 32],
  initial: [18, 18], final: [20, 20], bar: [40, 6], destroy: [18, 18],
  lifeline: [26, 40], 'actor-lifeline': [22, 40], activation: [10, 36], fragment: [42, 32],
};

/** Bare text has no outline: its icon is a letter. */
function TextGlyph({ w, h }: { w: number; h: number }) {
  return (
    <text x={w / 2} y={h / 2} textAnchor="middle" dominantBaseline="central" fill="currentColor" fontSize={Math.min(22, h * 1.1)} fontWeight={600} fontFamily="Georgia, serif">
      T
    </text>
  );
}

/** Two lanes of a flowchart, with their names in a band. */
function LaneGlyph({ w, h }: { w: number; h: number }) {
  return (
    <g fill="none" stroke="currentColor" strokeWidth={1.3}>
      <rect x={0.75} y={0.75} width={w - 1.5} height={h - 1.5} />
      <path d={`M${w / 2} 0.75V${h - 0.75}M0.75 ${h * 0.28}H${w - 0.75}`} />
    </g>
  );
}

/** A class box with the colour and icon it will have (ADR-0040): the class kinds of the palette differ in nothing else. */
function ClassTile({ c, w, h }: { c: Pick<KindChoice, 'shape' | 'stereotype'>; w: number; h: number }) {
  const type = classType(c.shape, c.stereotype);
  const hue = `var(--class-${type})`;
  const head = h * 0.3;
  const icon = h * 0.44;
  return (
    <g stroke={hue} fill="none" strokeWidth={1.4}>
      <rect x={0.75} y={0.75} width={w - 1.5} height={h - 1.5} rx={3} />
      <path d={`M0.75,${head} V3.75 a3,3 0 0 1 3,-3 H${w - 3.75} a3,3 0 0 1 3,3 V${head} z`} fill={hue} fillOpacity={0.25} />
      {c.shape === 'link-table' && <path d={`M0.75,${head - 3} H${w - 0.75} M0.75,${head} H${w - 0.75}`} strokeWidth={1} />}
      <svg x={(w - icon) / 2} y={head + (h - head - icon) / 2} width={icon} height={icon} viewBox="0 0 24 24">
        <path d={CLASS_ICONS[type]} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </g>
  );
}

/** One shape to drag onto the canvas, drawn as it looks. */
function ShapeTile({ c }: { c: KindChoice }) {
  const [w, h] = TILE[c.name] ?? [44, 30];
  return (
    <li draggable title={c.label} aria-label={c.label} onDragStart={(e) => (e.dataTransfer.setData(KIND_MIME, dragOf(c)), (e.dataTransfer.effectAllowed = 'copy'))}>
      <svg width={48} height={40} viewBox={`${-(48 - w) / 2} ${-(40 - h) / 2} 48 40`} aria-hidden="true">
        {c.name === 'container' ? (
          <>
            <rect x={0.75} y={0.75} width={w - 1.5} height={h - 1.5} rx={4} fill="none" stroke="currentColor" strokeWidth={1.3} strokeDasharray="3 2" />
            <line x1={0.75} y1={8} x2={w - 0.75} y2={8} stroke="currentColor" strokeWidth={1} />
          </>
        ) : c.name === 'lane' ? (
          <LaneGlyph w={w} h={h} />
        ) : c.name === 'text' ? (
          <TextGlyph w={w} h={h} />
        ) : CLASS_SHAPES.has(c.shape) ? (
          <ClassTile c={c} w={w} h={h} />
        ) : (
          <ShapeOutline shape={c.shape} w={w} h={h} fill="none" stroke="currentColor" strokeWidth={1.3} />
        )}
      </svg>
    </li>
  );
}

/** The sections opened or closed by hand, page by page, until the editor is closed. */
const openSections = new Map<string, Record<string, boolean>>();

/**
 * The shapes to drag onto the canvas, in palettes (draw.io's libraries): the
 * page's own open, the others folded until opened. Pictures only: the name
 * shows on hover, and the search finds shapes by it.
 */
function Library({ choices, page, file, disabled }: { choices: KindChoice[]; page: PageKind; file: string; /** Editing is paused: greyed out, in its place. */ disabled: boolean }) {
  // A page starts with its own shapes open and the rest folded.
  const memory = `${file}|${page}`;
  const [open, setOpen] = useState<Record<string, boolean>>(() => openSections.get(memory) ?? { [ownPalette(page)]: true });
  useEffect(() => void openSections.set(memory, open), [memory, open]);
  const list = pagePalettes(choices, page);
  return (
    <section className="library">
      <h3 className="panel-title">Shapes</h3>
      <div className="library-body" inert={disabled}>
      {list.map((p) => {
        const shown = !!open[p.name];
        return (
          <div key={p.name} className={`library-group${shown ? ' open' : ''}`}>
            <h3>
              <button className="section-toggle" aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [p.name]: !shown }))}>
                <span className="chevron" aria-hidden="true" />
                {p.name}
              </button>
            </h3>
            {shown && (
              <ul className="shape-grid" aria-label={`${p.name} shapes`}>
                {p.items.map((c) => (
                  <ShapeTile key={`${c.name}:${c.label}`} c={c} />
                ))}
                {p.name === 'Basic' && <ArrowTile label="Arrow" />}
                {p.name === 'Entities' && <ArrowTile label="1 to many" relation="one-to-many" />}
                {p.name === 'Entities' && <ArrowTile label="1 to 1" relation="one-to-one" />}
              </ul>
            )}
          </div>
        );
      }).flatMap((group, i) => (list[i]!.name === 'Basic' ? [group, ...(['Icons', 'Technologies'] as const).map((name) => {
        // Pictures under Basic (draw.io's Clipart, D2's icons), folded until opened.
        const shown = !!open[name];
        return (
          <div key={name} className={`library-group${shown ? ' open' : ''}`}>
            <h3>
              <button className="section-toggle" aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [name]: !shown }))}>
                <span className="chevron" aria-hidden="true" />
                {name}
              </button>
            </h3>
            {shown && <IconPalette palette={name} />}
          </div>
        );
      })] : [group]))}
      {page === 'sequence' && <p className="library-hint">Drop a shape where its column goes. To send a message, drag from one dashed line to another. Right-click a message to put it in a loop or an if.</p>}
      </div>
    </section>
  );
}

/** The palette's arrow: dropped, a loose arrow that becomes a connection once both ends are on shapes. */
function ArrowTile({ label, relation }: { label: string; /** Between two tables: how many on each side. */ relation?: string }) {
  return (
    <li className="arrow-tile" draggable title={`${label}: drag onto the canvas. It becomes a connection once both ends are on shapes`} aria-label={label} onDragStart={(e) => (e.dataTransfer.setData(ARROW_MIME, relation ?? 'arrow'), (e.dataTransfer.effectAllowed = 'copy'))}>
      {relation ? (
        <RelationGlyph relation={relation} />
      ) : (
      <svg width={40} height={34} viewBox="0 0 48 40" aria-hidden="true">
        <line x1={6} y1={20} x2={38} y2={20} stroke="currentColor" strokeWidth={1.4} />
        <path d="M36,15 L44,20 L36,25 z" fill="currentColor" />
      </svg>
      )}
    </li>
  );
}

/**
 * The shape picker of a quick-add arrow (draw.io): the shape's own kind first,
 * then the core shapes. Opens beyond the arrow, on its side. Arrow keys and
 * Enter work; Escape, a click elsewhere, a scroll or leaving the window closes it.
 */
function QuickPicker({ shapes, same, at, onPick, onRelate, onClose }: { shapes: KindChoice[]; same: ElementInfo | undefined; at: { side: 'top' | 'right' | 'bottom' | 'left'; screen: { x: number; y: number } }; onPick: (kind: string) => void; onRelate: (o: { kind: string; relation: string; reverse?: boolean; label: string }) => void; onClose: () => void }) {
  const items: { name: string; label: string; shape: string; icon?: string }[] = [...(same && !same.instanceOf ? [{ ...shapes.find((c) => c.name === same.kind), name: same.kind, label: same.kindLabel, shape: same.shape }] : []), ...shapes.filter((c) => c.name !== same?.kind)];
  // From a class: a related class in one step (Visual Paradigm's Resource Catalog; ADR-0026).
  const table = !!same && ENTITY_SHAPES.has(same.shape);
  const related = !same || !CLASS_SHAPES.has(same.shape) ? [] : table ? QUICK_TABLES : QUICK_RELATIONS;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus({ preventScroll: true });
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    addEventListener('pointerdown', away, true);
    addEventListener('wheel', away, true);
    addEventListener('blur', onClose);
    return () => {
      removeEventListener('pointerdown', away, true);
      removeEventListener('wheel', away, true);
      removeEventListener('blur', onClose);
    };
  }, [onClose]);
  const w = 5 * 42 + 10;
  const h = Math.ceil(items.length / 5) * 38 + 10 + (related.length ? related.length * 30 + 8 : 0);
  const { x, y } = at.screen;
  const left = at.side === 'right' ? x + 14 : at.side === 'left' ? x - 14 - w : x - w / 2;
  const top = at.side === 'bottom' ? y + 14 : at.side === 'top' ? y - 14 - h : y - h / 2;
  return (
    <div
      ref={ref}
      className="quick-picker"
      role="menu"
      aria-label="Add a connected shape"
      style={{ left: Math.max(4, Math.min(left, innerWidth - w - 4)), top: Math.max(4, Math.min(top, innerHeight - h - 4)) }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') return onClose();
        const all = [...e.currentTarget.querySelectorAll('button')];
        const to = pickerStep(all.indexOf(document.activeElement as HTMLButtonElement), e.key, related.length, items.length, 5);
        if (to !== undefined) (e.preventDefault(), all[to]?.focus());
      }}
    >
      {related.map((r) => (
        <button key={r.relation + (r.reverse ? '-up' : '')} role="menuitem" className="quick-rel" title={r.title} onClick={() => onRelate({ kind: table ? 'entity' : same!.kind, relation: r.relation, label: r.label, ...(r.reverse ? { reverse: true } : {}) })}>
          <RelationGlyph relation={table && r.reverse ? 'many-to-one' : r.relation} />
          <span>{r.text}</span>
        </button>
      ))}
      {items.map((c, i) => {
        const [tw, th] = TILE[c.shape] ?? [44, 30];
        return (
          <button key={c.name} role="menuitem" className={i === 0 && same ? 'same' : ''} title={`${c.label}, connected`} onClick={() => onPick(c.name)}>
            <svg width={32} height={28} viewBox={`${-(32 - tw * 0.62) / 2} ${-(28 - th * 0.62) / 2} 32 28`} aria-hidden="true">
              {c.icon ? <IconGlyph name={c.icon} x={(tw * 0.62 - 24) / 2} y={(th * 0.62 - 24) / 2} size={24} /> : c.name === 'text' ? <TextGlyph w={tw * 0.62} h={th * 0.62} /> : <ShapeOutline shape={c.name === 'container' ? 'rectangle' : c.shape} w={tw * 0.62} h={th * 0.62} fill="none" stroke="currentColor" strokeWidth={1.3} />}
            </svg>
          </button>
        );
      })}
    </div>
  );
}

/** A class's quick-add choices: a new class, already related to it. */
const QUICK_RELATIONS: { relation: string; reverse?: boolean; text: string; label: string; title: string }[] = [
  { relation: 'inheritance', reverse: true, text: 'Subclass', label: 'Subclass', title: 'A new class that extends this one' },
  { relation: 'composition', text: 'Part', label: 'Part', title: 'A new class this one owns (composition)' },
  { relation: 'aggregation', text: 'Has', label: 'Item', title: 'A new class this one has (aggregation)' },
  { relation: 'association', text: 'Linked class', label: 'Class', title: 'A new class linked to this one (association)' },
];

/** A table's: a new table, already related to it. */
const QUICK_TABLES: typeof QUICK_RELATIONS = [
  { relation: 'one-to-many', text: 'Has many', label: 'Entity', title: 'A new table: many of its rows belong to one of these' },
  { relation: 'one-to-many', reverse: true, text: 'Belongs to', label: 'Entity', title: 'A new table: one of its rows has many of these' },
  { relation: 'one-to-one', text: 'Has one', label: 'Entity', title: 'A new table with one row for each of these' },
];

type ThroughLine = Pick<Extract<ThroughPorts, { ok: true }>, 'from' | 'to' | 'setup' | 'via'>;

/** " through the new port Antenna of Radio link (all 3 copies have it now)". */
function viaText(p: ThroughLine): string {
  return p.via
    .map((v) => (v.added ? ` through the new port ${v.port.label} of ${v.moduleLabel}${copiesText(v.copies)}` : ` through the port ${v.port.label} of ${v.moduleLabel}`))
    .join(' and');
}

const copiesText = (n: number) => (n > 1 ? `, so ${n === 2 ? 'both' : `all ${n}`} copies have it` : '');

interface Ask {
  title: string;
  options: { label: string; run: () => void }[];
  screen: { x: number; y: number };
}

/** A short question where the line was dropped. Escape or a click elsewhere: nothing is drawn. */
function AskMenu({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && close.current();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), close.current());
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key, true);
    return () => (removeEventListener('pointerdown', away, true), removeEventListener('keydown', key, true));
  }, [ask]);
  const w = 260;
  const h = ask.options.length * 32 + 64;
  return (
    <div ref={ref} className="relation-picker" role="menu" aria-label={ask.title} style={{ left: Math.max(4, Math.min(ask.screen.x + 12, innerWidth - w - 4)), top: Math.max(4, Math.min(ask.screen.y + 12, innerHeight - h - 4)), width: w }}>
      <div className="rp-title">{ask.title}</div>
      {ask.options.map((o) => (
        <button key={o.label} role="menuitem" onClick={() => (onClose(), o.run())}>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * What a line means (UML), as pictures: opened after a line is drawn between
 * two classes, or from a line's menu. Escape or a click elsewhere keeps it as it is.
 */
function RelationPicker({ screen, tables, current, onPick, onClose }: { screen: { x: number; y: number }; /** The line is between two tables. */ tables: boolean; current: string | undefined; onPick: (r: string | undefined) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key, true);
    return () => (removeEventListener('pointerdown', away, true), removeEventListener('keydown', key, true));
  }, [onClose]);
  const w = 250;
  const choices: readonly string[] = tables ? TABLE_CHOICES : CLASS_RELATIONS;
  const h = (choices.length + 1) * 32 + 30;
  return (
    <div ref={ref} className="relation-picker" role="menu" aria-label="What the line means" style={{ left: Math.max(4, Math.min(screen.x + 12, innerWidth - w - 4)), top: Math.max(4, Math.min(screen.y + 12, innerHeight - h - 4)), width: w }}>
      <div className="rp-title">{tables ? 'How many on each side?' : 'What does this line mean?'}</div>
      {choices.map((r) => (
        <button key={r} role="menuitem" className={r === current ? 'on' : ''} onClick={() => onPick(r)}>
          <RelationGlyph relation={r} />
          <span>{relationLabel(r)}</span>
        </button>
      ))}
      <button role="menuitem" className={!current ? 'on' : ''} onClick={() => onPick(undefined)}>
        <svg width="42" height="20" viewBox="0 0 42 20" aria-hidden="true">
          <line x1="2" y1="10" x2="34" y2="10" stroke="currentColor" strokeWidth="1.4" />
          <path d="M32,6 L40,10 L32,14 z" fill="currentColor" />
        </svg>
        <span>Plain line</span>
      </button>
    </div>
  );
}

const ARRANGE_KEYS: { code: string; mod: boolean; how: Arrange }[] = [
  { code: 'KeyL', mod: false, how: 'left' },
  { code: 'KeyC', mod: false, how: 'center' },
  { code: 'KeyR', mod: false, how: 'right' },
  { code: 'KeyT', mod: false, how: 'top' },
  { code: 'KeyM', mod: false, how: 'middle' },
  { code: 'KeyB', mod: false, how: 'bottom' },
  { code: 'KeyH', mod: false, how: 'distribute-h' },
  { code: 'KeyV', mod: false, how: 'distribute-v' },
  { code: 'KeyT', mod: true, how: 'tidy' },
];

/** Icons: a bar for the line kept, boxes against it. */
const ARRANGE_TOOLS: { how: Arrange; title: string; d: string; needs?: number }[] = [
  { how: 'left', title: 'Align left (Alt+Shift+L)', d: 'M4 3v16M7 6h9v4H7zM7 13h6v4H7z' },
  { how: 'center', title: 'Align centres (Alt+Shift+C)', d: 'M11 3v16M6 6h10v4H6zM8 13h6v4H8z' },
  { how: 'right', title: 'Align right (Alt+Shift+R)', d: 'M18 3v16M6 6h9v4H6zM9 13h6v4H9z' },
  { how: 'top', title: 'Align tops (Alt+Shift+T)', d: 'M3 4h16M6 7h4v9H6zM13 7h4v6h-4z' },
  { how: 'middle', title: 'Align middles (Alt+Shift+M)', d: 'M3 11h16M6 6h4v10H6zM13 8h4v6h-4z' },
  { how: 'bottom', title: 'Align bottoms (Alt+Shift+B)', d: 'M3 18h16M6 6h4v9H6zM13 9h4v6h-4z' },
  { how: 'distribute-h', title: 'Distribute horizontally: equal space between (Alt+Shift+H)', d: 'M3 4v14M19 4v14M8 7h6v8H8z', needs: 3 },
  { how: 'distribute-v', title: 'Distribute vertically: equal space between (Alt+Shift+V)', d: 'M4 3h14M4 19h14M7 8h8v6H7z', needs: 3 },
  { how: 'tidy', title: 'Tidy up: even rows and columns (Ctrl+Alt+T)', d: 'M4 4h5v5H4zM13 4h5v5h-5zM4 13h5v5H4zM13 13h5v5h-5z' },
];

/**
 * Where you are: one level up, then the levels down to the open one, marked as the page tabs mark theirs.
 * After it, a short block with a double arrow opens the menu of blocks to go into; it is left out when there are none.
 */
function LevelRow({ names, onOpen, onUp, inside, open, onSide }: { names: string[]; onOpen: (level: number) => void; onUp: () => void; /** The menu of the double arrow. */ inside: () => MenuItem[]; open: SidePanels['open']; onSide: SidePanels['toggle'] }) {
  const last = names.length - 1;
  const next = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const items = inside();
  const into = `Go to a block inside ${names[last]}`;
  const edge = (
    <svg className="level-edge" width="9" height="27" viewBox="0 0 9 27" aria-hidden="true">
      <path d="M0 0l9 13.5L0 27" fill="none" stroke="currentColor" />
    </svg>
  );
  const toggleMenu = () => {
    const r = next.current!.getBoundingClientRect();
    setMenu((m) => (m ? undefined : { x: r.left, y: r.bottom + 2 }));
  };
  return (
    <nav className="level-row" aria-label="Levels">
      {/* Shown only where the window is too narrow for the side panels. */}
      <button type="button" className={`side-toggle${open.left ? ' on' : ''}`} aria-pressed={open.left} onClick={() => onSide('left')}>Shapes</button>
      <button type="button" className="level-up" title={last > 0 ? 'Up one level (Backspace)' : 'You are at the top level'} aria-label="Up one level" disabled={last < 1} onClick={onUp}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 13V3.5M4 7.5l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {names.map((name, i) => (
        <Fragment key={i}>
          {i === last ? (
            <span className="level on" aria-current="page" title={name}>{name}</span>
          ) : (
            <button type="button" className="level" title={`Go to ${name}`} onClick={() => onOpen(i)}>{name}</button>
          )}
          {edge}
        </Fragment>
      ))}
      {items.length > 0 && (
        <>
          <button ref={next} type="button" className={`level level-next${menu ? ' open' : ''}`} title={into} aria-label={into} aria-haspopup="menu" aria-expanded={!!menu} onClick={toggleMenu}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 2l4 4-4 4M6 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {edge}
        </>
      )}
      {menu && items.length > 0 && <ContextMenu label={into} items={items} screen={menu} onClose={closeMenu} keepOpenIn={next} />}
      <button type="button" className={`side-toggle end${open.right ? ' on' : ''}`} aria-pressed={open.right} onClick={() => onSide('right')}>Properties</button>
    </nav>
  );
}

/** The buttons of the arrangements named (all of them unless `only` says), greyed out while too few shapes are selected. */
function ArrangeButtons({ count, onArrange, only }: { count: number; onArrange: (how: Arrange) => void; only?: Arrange[] }) {
  return ARRANGE_TOOLS.filter((t) => !only || only.includes(t.how)).map((t) => (
    <button key={t.how} type="button" title={t.title} aria-label={t.title} disabled={count < (t.needs ?? 2)} onClick={() => onArrange(t.how)}>
      <svg viewBox="0 0 22 22" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <path d={t.d} />
      </svg>
    </button>
  ));
}

/** Align, distribute and Tidy up for a selection (draw.io's Arrange panel, Figma's alignment row). */
function ArrangeBar({ count, onArrange }: { count: number; onArrange: (how: Arrange) => void }) {
  return (
    <div className="arrange-bar" role="toolbar" aria-label="Arrange">
      <ArrangeButtons count={count} onArrange={onArrange} />
    </div>
  );
}

/**
 * The shape picker on double-click (draw.io): a search box over pictures of
 * the shapes, in the left panel's order. Type to filter, arrows to move, Enter to add.
 */
const PICKER_COLS = 6;
function Picker({ choices, page, screen, onPick, onClose }: { choices: KindChoice[]; page: PageKind; screen: { x: number; y: number }; onPick: (c: KindChoice) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const all = pagePalettes(choices, page);
  // Searching: every palette's shapes once each (a shape may have another name in another palette).
  const flat = all.flatMap((p) => p.items).filter((c, n, list) => list.findIndex((x) => x.name === c.name && x.label === c.label) === n);
  const groups = q.trim() ? [{ title: '', items: matchKinds(flat, q) }] : all.map((p) => ({ title: p.name, items: p.items }));
  const order = groups.flatMap((g) => g.items);
  const w = PICKER_COLS * 44 + 30; // the grid, the padding and a scrollbar
  const left = Math.max(4, Math.min(screen.x, innerWidth - w - 4));
  const top = Math.max(4, Math.min(screen.y, innerHeight - 380));
  const current = order[i];
  return (
    <div className="picker" style={{ left, top, width: w }} role="dialog" aria-label="Add a shape">
      <input
        autoFocus
        placeholder="Search shapes"
        aria-label="Search shapes"
        value={q}
        onChange={(e) => (setQ(e.target.value), setI(0))}
        onBlur={(e) => !e.currentTarget.parentElement?.contains(e.relatedTarget) && onClose()}
        onKeyDown={(e) => {
          const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: PICKER_COLS, ArrowUp: -PICKER_COLS }[e.key];
          if (move) (e.preventDefault(), setI((v) => Math.max(0, Math.min(order.length - 1, v + move))));
          else if (e.key === 'Enter' && current) onPick(current);
          else if (e.key === 'Escape') onClose();
        }}
      />
      <div className="picker-body">
        {groups.map((g) => (
          <section key={g.title || 'found'}>
            {g.title && <h4>{g.title}</h4>}
            <div className="picker-grid" role="listbox" aria-label={g.title || 'Shapes found'}>
              {g.items.map((c) => {
                const n = order.indexOf(c);
                const [tw, th] = TILE[c.shape] ?? [44, 30];
                return (
                  <button key={`${c.name}:${c.label}`} role="option" aria-selected={n === i} aria-label={c.label} title={c.label} className={n === i ? 'active' : ''} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setI(n)} onClick={() => onPick(c)}>
                    <svg width={36} height={30} viewBox={`${-(36 - tw * 0.7) / 2} ${-(30 - th * 0.7) / 2} 36 30`} aria-hidden="true">
                      {c.icon ? <IconGlyph name={c.icon} x={(tw * 0.7 - 26) / 2} y={(th * 0.7 - 26) / 2} size={26} /> : c.name === 'text' ? <TextGlyph w={tw * 0.7} h={th * 0.7} /> : c.name === 'lane' ? <LaneGlyph w={tw * 0.7} h={th * 0.7} /> : CLASS_SHAPES.has(c.shape) ? <ClassTile c={c} w={tw * 0.7} h={th * 0.7} /> : <ShapeOutline shape={c.name === 'container' ? 'rectangle' : c.shape} w={tw * 0.7} h={th * 0.7} fill="none" stroke="currentColor" strokeWidth={1.3} />}
                    </svg>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {!order.length && <p className="picker-none">No shape matches “{q}”</p>}
      </div>
      <div className="picker-name">{current?.label ?? '\u00a0'}</div>
    </div>
  );
}

/** A part in the hierarchy, as it looks: its own picture, a chip for a module, else its shape. */
function TreeIcon({ el }: { el: Pick<Element, 'icon' | 'instanceOf' | 'definition' | 'kind' | 'shape'> }) {
  if (el.icon && ICONS[el.icon])
    return (
      <svg className="t-icon" viewBox="0 0 24 24" aria-hidden="true">
        <IconGlyph name={el.icon} size={24} />
      </svg>
    );
  if (el.instanceOf || el.definition)
    return (
      <svg className="t-icon" viewBox="0 0 16 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
        <rect x="4" y="2" width="8" height="10" rx="1" />
        <path d="M1.5 5H4M1.5 9H4M12 5h2.5M12 9h2.5" />
      </svg>
    );
  // Drawn as in the palette and scaled down; the lines keep their width (editor.css).
  const [w, h] = TILE[el.shape] ?? [44, 30];
  return (
    <svg className="t-icon" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {el.shape === 'text' ? <TextGlyph w={w} h={h} /> : el.kind === 'lane' ? <LaneGlyph w={w} h={h} /> : <ShapeOutline shape={el.shape === 'container' || el.shape === 'sequence' ? 'rectangle' : el.shape} w={w} h={h} fill="none" stroke="currentColor" strokeWidth={1.2} />}
    </svg>
  );
}

/** The element hierarchy (Vivado's hierarchy pane): click to show, double-click to open. */
function Tree({ elements, view, selected, onPick, onOpen, hasView, onMenu }: { elements: Element[]; view: string; selected?: string | undefined; onPick: (path: string) => void; onOpen: (path: string) => void; hasView: (path: string) => boolean; onMenu?: (path: string, screen: { x: number; y: number }) => void }) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const calls = useRef({ onPick, onOpen, hasView, onMenu });
  calls.current = { onPick, onOpen, hasView, onMenu };
  // Every edit makes the elements anew; the list is only drawn again when it says something else.
  const says = useMemo(() => {
    const of = (e: Element): unknown => [e.path, e.label, e.tech, e.shape, e.icon, e.instanceOf, e.instanceOf ? 0 : e.children.map(of)];
    return JSON.stringify(elements.map(of));
  }, [elements]);
  const row = (el: Element, depth: number): React.ReactNode => {
    const kids = el.instanceOf ? [] : el.children;
    const isClosed = closed.has(el.path);
    return (
      <li key={el.path}>
        <div
          className={`t-row ${el.path === selected ? 'selected' : ''} ${el.path === view ? 'in-view' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          onContextMenu={(e) => calls.current.onMenu && (e.preventDefault(), calls.current.onMenu(el.path, { x: e.clientX, y: e.clientY }))}
        >
          {kids.length ? (
            <button
              className="t-twist"
              aria-label={isClosed ? 'Expand' : 'Collapse'}
              aria-expanded={!isClosed}
              onClick={() =>
                setClosed((s) => {
                  const n = new Set(s);
                  if (n.has(el.path)) n.delete(el.path);
                  else n.add(el.path);
                  return n;
                })
              }
            >
              <span className="chevron" aria-hidden="true" />
            </button>
          ) : (
            <span className="t-twist" />
          )}
          <button className="t-label" onClick={() => calls.current.onPick(el.path)} onDoubleClick={() => calls.current.hasView(el.path) && calls.current.onOpen(el.path)} title={el.path} aria-label={el.label}>
            <TreeIcon el={el} />
            <span className="t-name">{el.label}</span>
            <span className="t-kind">{el.tech}</span>
          </button>
        </div>
        {kids.length > 0 && !isClosed && <ul>{kids.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => <ul className="tree">{elements.map((e) => row(e, 0))}</ul>, [says, view, selected, closed]);
}

/** The view a page opens on: a sequence page opens on its sequence (ADR-0028). */
function pageHome(project: Project, file: string): string {
  const d = project.diagrams.find((x) => x.file === file);
  if (d?.page !== 'sequence') return '';
  return d.elements.find((e) => e.kind === 'sequence')?.path ?? '';
}
