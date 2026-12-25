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
