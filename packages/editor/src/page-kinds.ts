import { buildProject } from '@abstractify/core';
import { buildBundle, lockEnds, type Sidecar } from '@abstractify/layout';
import { slug } from './edits';

/**
 * Pages (draw.io's page tabs): each page is one diagram file of the project.
 * A new page has a type, written at the top of its file (`page: sequence`),
 * which picks the shapes the editor offers and how the canvas behaves.
 */
export type PageKind = 'general' | 'flowchart' | 'class' | 'entity' | 'sequence';

export const PAGE_KINDS: { kind: PageKind; label: string; hint: string }[] = [
  { kind: 'general', label: 'General', hint: 'Boxes and arrows, placed freely' },
  { kind: 'flowchart', label: 'Flowchart', hint: 'The steps of a process and its decisions, in lanes if you like' },
  { kind: 'class', label: 'Class diagram', hint: 'Classes with fields and methods, and how they relate' },
  { kind: 'entity', label: 'Entities', hint: 'Tables with their keys, and how many of one belong to another' },
  { kind: 'sequence', label: 'Sequence diagram', hint: 'Who sends what to whom, in time order' },
];

/** The name a new page of each kind is offered. */
export const PAGE_NAMES: Record<PageKind, string> = { general: 'Page', flowchart: 'Flowchart', class: 'Classes', entity: 'Entities', sequence: 'Sequence' };

const quote = (s: string) => JSON.stringify(s);

/** A template's first drawing: the ends of its lines are locked where the layout put them. */
export async function templateLayout(text: string): Promise<Sidecar> {
  const project = buildProject({ name: 'template', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] });
  let sidecar = (await buildBundle(project)).sidecars['main.abs']!;
  for (const [id, { view }] of Object.entries(sidecar.views)) {
    if (view.sequence) continue; // messages have no points to lock
    for (const e of view.edges) sidecar = lockEnds(sidecar, id, e.id, true);
  }
  return sidecar;
}

/** The text of a new page: blank, or a small example to start from. */
export function pageText(kind: PageKind, title: string, template: boolean): string {
  const head = `title: ${quote(title)}\n${kind === 'general' ? '' : `page: ${kind}\n`}`;
  if (kind === 'sequence') {
    const id = slug(title);
    if (!template) return `${head}\n${id} = sequence ${quote(title)} {\n}\n`;
    return `${head}
${id} = sequence ${quote(title)} {
  user   = actor     "User"
  app    = rectangle "App"
  server = rectangle "Server"

  user -> app "open the page"
  app -> server "fetch data"
  server -> app "data" { message: return }
  app -> user "show it" { message: return }
}
`;
  }
  if (!template) return head;
  if (kind === 'flowchart') {
    return `${head}
customer = lane "Customer" {
  start = oval "Start"
  order = rounded "Place the order"
  done  = oval "Done"
}

shop = lane "Shop" {
  stock  = diamond "In stock?"
  ship   = rounded "Ship it"
  refuse = rounded "Say it is sold out"
}

customer.start -> customer.order
customer.order -> shop.stock
shop.stock -> shop.ship "yes"
shop.stock -> shop.refuse "no"
shop.ship -> customer.done
shop.refuse -> customer.done
`;
  }
  if (kind === 'entity') {
    return `${head}
customer = entity "Customer" {
  fields: ["id: int PK", "name: string", "email: string UK"]
}

order = entity "Order" {
  fields: ["id: int PK", "customer_id: int FK", "placed_at: datetime"]
}

product = entity "Product" {
  fields: ["id: int PK", "name: string", "price: decimal"]
}

order_line = link-table "Order line" {
  fields: ["order_id: int PK FK", "product_id: int PK FK", "quantity: int"]
}

customer -> order "places" { relation: one-to-many }
order -> order_line { relation: one-to-many }
product -> order_line { relation: one-to-many }
`;
  }
  if (kind === 'class') {
    return `${head}
customer = class "Customer" {
  fields: ["-name: string"]
  methods: ["+placeOrder(): Order"]
}

order = class "Order" {
  fields: ["-date: Date"]
  methods: ["+total(): Money"]
}

customer -> order "places" { relation: association, from-label: "1", to-label: "0..*" }
`;
  }
  return `${head}
start = rounded   "Start"
work  = rectangle "Do the work"
done  = rounded   "Done"

start -> work
work -> done
`;
}

/** The pages shown as tabs (ADR-0045): the opened ones that still exist, and always the one on the canvas. */
export function openTabs(opened: readonly string[], files: readonly string[], current: string): string[] {
  const tabs = opened.filter((f, i) => files.includes(f) && opened.indexOf(f) === i);
  return tabs.includes(current) || !files.includes(current) ? tabs : [...tabs, current];
}

/** The page to go to when these tabs close: the next one that stays, else the one before; none when the page on the canvas stays. */
export function afterClosing(tabs: readonly string[], closing: readonly string[], current: string): string | undefined {
  if (!closing.includes(current)) return undefined;
  const at = tabs.indexOf(current);
  const stays = (f: string) => !closing.includes(f);
  return tabs.slice(at + 1).find(stays) ?? tabs.slice(0, at).reverse().find(stays);
}

/** A free file name for a page called `title`, next to the main page (`dir`, '' for the project folder). */
export function pageFile(title: string, taken: Iterable<string>, dir = ''): string {
  const names = new Set(taken);
  const base = (dir ? `${dir}/` : '') + (slug(title).replace(/_/g, '-') || 'page');
  if (!names.has(`${base}.abs`)) return `${base}.abs`;
  for (let i = 2; ; i++) if (!names.has(`${base}-${i}.abs`)) return `${base}-${i}.abs`;
}

/** A page's text with its title changed (Duplicate names the copy). */
export function retitle(text: string, title: string): string {
  const line = `title: ${quote(title)}`;
  return /^title:.*$/m.test(text) ? text.replace(/^title:.*$/m, line) : `${line}\n${text}`;
}

/** "Copy of X", then "Copy of X 2"… among the titles in use. */
export function copyTitle(title: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  const base = `Copy of ${title}`;
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}
