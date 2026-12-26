# Abstractify DSL guide for agents

Abstractify describes architecture and block diagrams as text. Write `.abs` files, run `abstract check`, fix what it reports, then run `abstract fmt`. Layout is automatic: never write positions.

The command is `abstract`. On Windows, `abstractify` may open the app's window instead.

| Command | What it does |
|---|---|
| `abstract check [dir]` | lists the problems; `ok:` when there are none. Exit code 1 on errors |
| `abstract fmt [dir]` | rewrites the files in the standard form |
| `abstract view [dir]` | opens the project to look at, read-only: nothing in the project is written |
| `abstract export [dir] -o file.html` | writes the result as one HTML file to share (without `-o`: `out/index.html` in the project) |
| `abstract export [dir] -o page.png` | writes one picture, to look at your drawing: see "Look at your drawing" |

`dir` is the project's folder; without it, the current one.

### Look at your drawing

`check` finds mistakes in the text; it does not say whether a drawing is easy to read. When `check` says `ok:`, export a picture, open it and look:

```
abstract export docs/diagrams -o main.png                               the first page
abstract export docs/diagrams --page orders -o orders.png               the page orders.abs
abstract export docs/diagrams --page orders --level cloud.api -o api.png  inside the block cloud.api
abstract export docs/diagrams --format png -o pictures                  every page and every level, in the folder pictures
```

Look for lines that cross or run through many boxes, labels that are hard to read, and levels with too much on them. Then change the text (split a crowded level into containers, shorten labels, remove what does not help the reader), run `check` and export again.

- The output's ending chooses the format: `.png`, `.svg` or `.pdf`. PNG is the one to look at; SVG and PDF stay sharp in documents.
- In a folder, a picture is named after its page and level: `orders.png`, `orders.cloud.api.png`.
- Exporting pictures changes nothing in the project. It needs Edge, Chrome or Brave on the computer; no window opens.
- For a person, `abstract view` opens the project to click through.

## A project

A project is a folder with `.abs` files. No command makes one: create the folder and write the files.

```
my-system/
  abstractify.yml     # name, root diagram, enabled libraries (optional)
  system.abs          # a diagram (the root)
  modules.abs         # reusable modules, visible project-wide
  system.layout.json  # where things are on system.abs; written by the editor and by export
```

```yaml
name: Smart irrigation
root: system.abs
```

`root` is the page that opens first. Without `abstractify.yml` it is `main.abs`, and the project is named after its folder. `check` reads every `.abs` file in the folder and the folders inside it.

**Never write, edit or delete a `.layout.json` file**: it holds what a person arranged by hand. When you change a page's text, a page nobody arranged is drawn afresh, and an arranged one keeps its places. If an arranged page has become hard to read, tell the user: **Arrange > Arrange page** in the editor draws it again.

## Elements

```
id = kind "Label" { attributes and children }
```

- `id`: letters, digits, `_`, and `-` between them. Unique within its container.
- `kind`: a core shape, a kind from one of the project's libraries, or a module name.
- `"Label"`: optional, defaults to the id. Always double quotes.
- Braces are optional. An element with children is a container.

```
backend = container "Cloud backend" {
  description: "Receives telemetry"
  api = rounded  "Ingest API"   { tech: "Go", tags: [service] }
  db  = cylinder "Telemetry DB" { tech: "PostgreSQL", tags: [critical] }
  api -> db "writes"
}
```

**Core shapes:** rectangle, rounded, circle, oval, diamond, hexagon, cylinder, parallelogram, document, cloud, `person` (the `user` icon with the name under it), package, queue, `icon` (a picture with its name under it), and `container` (a neutral frame).

**Also:** note (a page with a folded corner), text (words without a shape).

**UML shapes:** class, interface, actor, component, box3d (a node), initial (the start dot), final (the end dot), bar (fork or join). A use case is an `oval`, a state a `rounded`.

**Advanced shapes** (draw.io's Advanced palette): manual-input, loop-limit, off-page, delay, display, tape, step, callout, stored-data, arrow-left, arrow-right, arrow-up, arrow-down, double-arrow, double-arrow-v, cross, corner, tee, or, sum, sort, collate, switch.

Kinds with a section of their own below: entity and link-table (Entity diagrams), lane (Flowcharts), sequence and its parts (Sequence diagrams). `lifeline`, `actor-lifeline`, `activation`, `fragment` and `destroy` are loose symbols for a sequence drawn by hand: use a `sequence` instead.

There is no `service`, `database` or `api` kind. Use the shape that fits:

| For | Kind |
|---|---|
| service, API, controller, component of a program | `rectangle` or `rounded`; `container` when it has parts |
| database, table, cache, file storage | `cylinder` |
| message queue, topic, event stream | `queue` |
| user, role | `person` |
| system outside this one | `cloud`, or any shape with `tags: [external]` |
| a process: its steps, choices, who does what | a `page: flowchart` file (see Flowcharts) |
| decision: a choice between two or more options | `diamond` |
| file, report | `document` |
| class, interface | `class`, `interface` |
| the tables of a database and their keys | a `page: entity` file (see Entity diagrams) |

Nothing domain-specific is built in. Give elements a meaning with tags and style the tags (see Styles by tag). A project that wants its own kinds can write a library in any of its files. **It works only when `abstractify.yml` enables it**; otherwise `check` says `unknown kind`:

```
library lab "Lab" {
  kind probe "Probe" { shape: rounded, style { fill: "#dff3fa", stroke: "#0e8fb8" } }
}
```

```yaml
root: main.abs
libraries: [lab]
```

Then `p1 = probe "Probe 1"` works in every file of the project.

## Attributes

| Key | Value | Example |
|---|---|---|
| `description` | string, or `"""` for multi-line | `description: "One per field"` |
| `tech` | string | `tech: "ESP32"` |
| `link` | string (URL) | `link: "https://..."` |
| `tooltip` | string | |
| `collapsed` | `true`/`false` | `collapsed: true` shows a container as one block |
| `tags` | list | `tags: [critical, external]` |
| `style` | block | `style { fill: "#eef", stroke-dash: 4 }` |
| `metadata` | block, any keys | `metadata { owner: "team-a" }` |
| `fields`, `methods` | list of strings (class boxes; tables have only `fields`) | `fields: ["-id: int"]`, `methods: ["+total(): Money"]` |
| `stereotype` | string | `stereotype: "abstract"` shows «abstract» and sets the name in italics |
| `icon` | string: a built-in icon's name | `icon: "database"`: the picture of an `icon` element, or a small one in the corner of any other shape. Only the names under Icons work; or a picture of the project, by its path: `icon: "images/plan.png"` (png, jpg, gif, webp, svg). A kind can set one for all its elements |

Any other key is an error. Put your own keys in `metadata { }`.

Text goes in double quotes. The words the language knows go without: `true`, and the values of `page:`, `relation:`, `message:`, `side:`, `shape:` and of arrowheads.

**Style keys:** fill, stroke, stroke-width, stroke-dash, border-radius, opacity, shadow, font, font-size, font-color, bold, italic, underline, and for connections source-arrowhead and target-arrowhead (`none`, `arrow`, `open`, `triangle`, `diamond`, `filled-diamond`, `crowfoot`, and the crow's feet `cf-one`, `cf-one-required`, `cf-many`, `cf-many-required`). Quote colours: `"#ff0000"` (an unquoted `#` starts a comment).

### Icons

Copy a name from here exactly: any other is drawn as a `?`, and `check` warns about it. When none fits, leave the icon out.

| Group | Names |
|---|---|
| Essentials | user, users, search, settings, star, flag, info-circle, alert-triangle, circle-x, circle-check, alarm, bulb, link, home, bookmark, tag, clock, refresh, trash, pencil |
| Computer | device-laptop, device-desktop, server, database, server-2, cpu, device-sd-card, keyboard, mouse, printer, terminal-2, code, app-window, api, box, bug, device-floppy, robot |
| Networking | router, switch-horizontal, wall, wifi, world, cloud, cloud-upload, cloud-download, network, antenna, satellite, shield-lock, load-balancer, topology-star-3, plug-connected |
| Telecommunication | phone, device-mobile, device-tablet, antenna-bars-5, bluetooth, radio, device-sim, broadcast, access-point, nfc |
| People | user-shield, user-dollar, user-code, headset, users-group, user-check, user-question, man, woman, mood-happy |
| Files and data | file, folder, archive, file-text, file-spreadsheet, photo, movie, file-type-pdf, chart-bar, chart-pie, chart-line, report-analytics, table, files, file-zip, clipboard-list |
| Communication | mail, message, messages, bell, calendar, inbox, send, speakerphone, video, rss |
| Security | lock, lock-open, key, shield, fingerprint, eye, certificate, password, id-badge-2, shield-check |
| Finance | cash, credit-card, wallet, shopping-cart, receipt, building-bank, coin, file-invoice, moneybag, trending-up, basket, discount |
| Tech and IoT | cpu-2, battery-2, plug, power, temperature, droplet, gauge, engine, lamp, solar-panel, bolt, camera, microphone, device-speaker, wave-sine, circuit-resistor |
| Transport and places | car, truck, plane, ship, train, bike, building, building-factory-2, building-warehouse, building-store, map-pin, map, building-hospital, school |
| Science and health | flask, atom, heart, first-aid-kit, microscope, dna, pill, stethoscope, heartbeat, brain |
| Nature | sun, cloud-rain, leaf, tree, ripple, flame, snowflake, wind, moon, plant, mountain, paw |
| Cloud | aws, microsoft-azure, google-cloud, cloudflare |
| Operating systems | linux, windows, apple, android, ubuntu |
| Code hosting | git, github, gitlab |
| DevOps | docker, kubernetes, terraform, jenkins, nginx |
| Databases | postgresql, mysql, mongodb, redis |
| Messaging | kafka, rabbitmq |
| Monitoring | prometheus, grafana |
| Hardware | raspberry-pi, arduino |

## Connections

```
a -> b              # directed
a <- b              # same as b -> a
a <-> b             # both ways
a -- b              # undirected (a bus, a wire)
a -> b "label" { type: "REST", tags: [async] }
bus1 = a -> b       # optional name
a -> b -> c         # a chain; fmt expands it to one line per connection
```

- Only a single connection can have a name, not a chain.
- **References are paths.** A name is looked up in the current container first, then in the containers around it. Use dots to go inside: `node.pwr.batt`.
- **Every referenced element must be declared.** A typo is an error, never a new box.
- Write a connection inside the smallest container that holds both ends. `fmt` moves it there if you don't.

### Class diagrams

A `class` or `interface` box lists its rows: `fields` and `methods`, each a string such as `"-id: int"` or `"{abstract} +pay(): bool"` (visibility `+ - # ~`, then name, `(params)` for a method, `: Type`). A connection's `relation` (no quotes) says what it means, and sets its heads and line:

```
card -> payment { relation: inheritance }     # hollow triangle at the parent
payment -> payable { relation: realization }  # dashed, hollow triangle
order -> line { relation: composition, from-label: "1", to-label: "1..*" }  # filled diamond at the owner
order -> payment { relation: aggregation }    # hollow diamond at the owner
order -> product { relation: dependency }     # dashed, open arrow
customer -> order "places" { relation: association }
```

Which end to start from: `inheritance` and `realization` from the child to the parent, `dependency` from the user to what it uses, `composition` and `aggregation` **from the owner to the part** (the diamond is at the start). `from-label` and `to-label` put short text (a multiplicity) by each end. `type` stays a free protocol name. Parents are laid out above their children.

A class box gets its colour and icon from what it says it is, so say it with `stereotype`: `model`, `entity`, `record` or `enumeration` for one that holds data, `exception` or `error` for an error, `interface` or `protocol` for a contract. Any other class is a plain one. Set `style` only when a colour of your own is needed.

### Entity diagrams

`page: entity` at the top of a file makes it an entity diagram: the tables of a database, or the main things a system keeps, and how many of one belong to another. An `entity` is a table with its columns as `fields`: `"name: type"`, then `PK` for the primary key, `FK` for a foreign key, `UK` for a unique one. A `link-table` joins two tables that each have many of the other.

```
title: "Orders"
page: entity

customer = entity "Customer" {
  fields: ["id: int PK", "name: string", "email: string UK"]
}
order = entity "Order" {
  fields: ["id: int PK", "customer_id: int FK", "placed_at: datetime"]
}
product = entity "Product" {
  fields: ["id: int PK", "name: string"]
}
order_line = link-table "Order line" {
  fields: ["order_id: int PK FK", "product_id: int PK FK", "quantity: int"]
}

customer -> order "places" { relation: one-to-many }
order -> order_line { relation: one-to-many }
product -> order_line { relation: one-to-many }
```

- Write the line **from the one to the many**, so to the table that has the foreign key. The relations are `one-to-many`, `one-to-one` and `many-to-many`; there is no `many-to-one`.
- **Every foreign key needs its line.** `check` warns about one without. Name it after its table (`customer_id` for `customer`) and it can say which.
- Use a `link-table` and two `one-to-many` lines when the database has a table in between; `many-to-many` is for a sketch without it.
- When none or at least one matters, set the ends: `style { target-arrowhead: cf-many }` is none or more, `cf-many-required` one or more, `cf-one` one or none, `cf-one-required` exactly one.
- Classes of a program belong on a `page: class` file, tables on this one.

### Flowcharts

`page: flowchart` at the top of a file makes it a flowchart: how a process goes, step by step, with its choices. (A sequence shows one exact exchange of messages in time order; use a flowchart when there are choices and loops.)

```
title: "Order a parcel"
page: flowchart

customer = lane "Customer" {
  start = oval "Start"
  order = rounded "Place the order"
  done = oval "Parcel received"
}
shop = lane "Shop" {
  stock = diamond "In stock?"
  buy = rounded "Order from the supplier"
  ship = rounded "Ship it"
}

customer.start -> customer.order
customer.order -> shop.stock
shop.stock -> shop.ship "yes"
shop.stock -> shop.buy "no"
shop.buy -> shop.stock "arrived"
shop.ship -> customer.done
```

- **One start and a clear end**, both `oval`. Steps are `rounded` and begin with a verb. Input or output is a `parallelogram`.
- **Every choice is a `diamond` with a question**, and **every way out of it has a label**: the option it stands for. Two or more options: "yes" and "no", or "card", "cash" and "transfer". Ask one question with three answers rather than two yes-or-no questions in a row. A step that is not a choice has one way out; use a `bar` when several things start at once.
- **Lanes when several people or systems take part.** A `lane` is a column: put each step in the lane of who does it. Lanes stand at the top level of the file, in the order written, and hold steps, not other lanes. Write the one who starts first. Without lanes when only one takes part.
- **Write the connections in the order of the flow**, the main way first and the loops back last. The chart is laid out in that order.
- Keep it to about 15 steps. A longer process is several pages, or steps that are containers with `collapsed: true`.

A choice between three options:

```
title: "Take a payment"
page: flowchart

start = oval "Order ready"
how = diamond "How do they pay?"
card = rounded "Charge the card"
cash = rounded "Count the cash"
transfer = rounded "Wait for the transfer"
receipt = rounded "Print the receipt"
done = oval "Paid"

start -> how
how -> card "card"
how -> cash "cash"
how -> transfer "transfer"
card -> receipt
cash -> receipt
transfer -> receipt
receipt -> done
```

### Sequence diagrams

A `sequence` holds a sequence diagram, written in the order things happen. Its own elements are the participants (their shape is the head). Its connections are messages, one row each, top to bottom. `message:` (no quotes) says what kind: `call` (default), `return` (dashed), `async`, `create` (brings its target in at that point; only as the target's first message) or `destroy` (ends its target, with a cross). Fragments are `alt`, `opt`, `loop`, `par`, `break` and `critical`, with the label as the guard; an `alt` or `par` is split into `case` parts: write every branch, the first one too, as a `case`. A `note` is linked to its participant with `--`; linked to several, it spans them. `side: left`, `right` (default) or `over` says where it stands beside one. A `container` around participants, with no messages to itself, draws a box around their columns (a group). `numbered: true` on the sequence numbers the messages. Activation bars are worked out from calls and returns.

```
login = sequence "Login" {
  numbered: true
  user = actor "User"
  web = rectangle "Browser"
  back = container "Back end" {
    api = rectangle "API"
    session = rectangle "Session"
  }
  user -> web "sign in"
  web -> back.api "login()"
  check = alt {
    ok = case "valid" {
      back.api -> back.session "new" { message: create }
      back.api -> web "token" { message: return }
    }
    bad = case "invalid" { back.api -> web "401" { message: return } }
  }
  memo = note "session kept" { side: left }
  memo -- web
  web -> back.session "sign out" { message: destroy }
}
```

Inside a sequence, `fmt` keeps everything in the order written. The sequence shows as one block; open it to see the diagram.

## Modules and ports

A module is defined once and placed many times. It is self-contained: inside it, only its own ports and parts are visible.

```
module RadioLink "Radio link" {
  port uart "UART"
  port rf   "RF"

  tx  = rectangle "Transceiver"
  ant = circle    "Antenna"

  uart -> tx
  tx -> ant
  ant -> rf
}
```

Place it like any kind, and connect through its ports:

```
radio = RadioLink "LoRa link"
node.mcu <-> radio.uart "UART"
```

- `port` is only allowed in modules. A plain container gets its ports automatically from connections that cross its border.
- Connecting to a module's internals (`radio.tx`) is an error. Use a port, or the instance as a whole (`technician -> radio`).
- Instances start collapsed. Their bodies may only set attributes.

## Styles by tag

At the top level of a file:

```
styles {
  tag critical { stroke-width: 3 }
  tag external { stroke-dash: 4 }
}
```

They hold for that file only: repeat the block in each file that uses the tags.

The effective style is the kind's style, then the tag styles, then inline `style { }`. Modules and containers without a colour get one automatically (the same for every instance of a module).

## Files

- A file is a diagram (a page in the editor). An optional `title: "..."` goes at the top, and an optional `page: flowchart`, `page: sequence`, `page: class` or `page: entity` says what kind of page it is: a sequence page holds one `sequence` and the editor opens straight on it.
- Elements are local to their file. To reuse a part in several diagrams, make it a module.
- Comments start with `#`.

## How to write a good diagram

- Keep each level to roughly 5–12 elements. Group the rest into containers and set `collapsed: true` on the details readers can open later.
- Use tags for meaning (`tags: [sensor]`) and `tech:` for the technology, not the label.
- Label connections with what flows ("ADC", "writes", "AXI-Stream"). Use `type:` for the protocol; it shows only when a reader points at the line, so put what everyone must see in the label.

## Document a code base

Work from the top down, and read the code before drawing a part of it.

1. **Find the edges.** Start files, routes, scheduled jobs, message consumers, configuration and deployment files show what runs, who calls it and what it stores.
2. **Draw the overview** in the root file: users, the programs that run, databases, queues and outside systems, 5 to 12 blocks. Run `check`.
3. **Go into one block at a time.** Put its parts inside it and set `collapsed: true`, so a reader opens it when needed. Follow the folders or modules of the code, then the main classes. Stop where the code is easier to read than a picture; leave out helpers, tests and generated code.
4. **Add pages for what a structure can't show:** a `page: flowchart` file for each process with choices, loops or several people (what a user goes through, an order from start to end), a `page: sequence` file for the few exchanges between parts whose exact order matters, a `page: class` file for the main data types, and a `page: entity` file for the tables of its database. Elements are local to their file, so declare them again there, with the same labels.
5. **Check it against the code.** Every block and line must come from something you read. If you are not sure, leave it out and tell the user. Run `check` until it prints `ok:`, then `fmt`.

Say where a block comes from in its `description`, with the path from the top of the repository. Label a line with what goes over it, and draw it between the parts that really talk, also when they are deep inside: a closed container shows it at its border.

```
title: "Shop back end"

customer = person "Customer"
shop = container "Shop API" {
  description: "The web server. src/main.ts"
  tech: "Node.js"
  collapsed: true
  routes = rectangle "Routes" { description: "src/routes/" }
  orders = container "Orders" {
    description: "Places and cancels orders. src/orders/"
    collapsed: true
    service = rectangle "OrderService" { description: "src/orders/service.ts" }
    store = rectangle "OrderRepository" { description: "src/orders/repository.ts" }
    service -> store "save, find"
  }
  routes -> orders.service "place order"
}
db = cylinder "Shop database" { tech: "PostgreSQL" }
events = queue "Order events" { tech: "RabbitMQ" }
mail = rectangle "Mail worker" { description: "src/workers/mail.ts" }

customer -> shop.routes "orders" { type: "HTTPS" }
shop.orders.store -> db "reads, writes"
shop.orders.service -> events "order placed"
events -> mail "order placed"
```

## Errors

`abstract check` prints one problem per entry:

```
system.abs:12:9: error[unknown-kind]: unknown kind `sensr`. Did you mean `sensor`?
  help: Kinds are core shapes (...), kinds from enabled libraries, or modules.
```

The format is `file:line:column: severity[code]: message`, then an optional `help:` line. Apply the suggestion and run `check` again until it prints `ok:`. A `warning` does not make `check` fail, but it says what a reader will stumble on: fix it too.

| Code | Meaning |
|---|---|
| `syntax` | the text does not parse |
| `unknown-kind`, `ambiguous-kind` | the kind does not exist, or two libraries define it |
| `unknown-reference` | a connection names something not declared |
| `unknown-port`, `module-internal` | wrong port, or a connection into a module's internals |
| `duplicate-id`, `duplicate-attribute` | two things with the same id in one container, or a key set twice |
| `unknown-attribute`, `unknown-style`, `invalid-value` | a wrong key or value |
| `invalid-attribute` | a key that this kind does not have, such as `methods` on a table |
| `named-chain` | a chain `a -> b -> c` with a name |
| `misplaced-styles` | a `styles` block inside something |
| `port-outside-module`, `instance-body`, `module-cycle`, `module-name-taken`, `duplicate-module`, `module-shadows-kind` | a module rule is broken (`duplicate-module`: two modules in the project share a name; `module-shadows-kind`: a module is named like a kind; `module-name-taken`: a module and an element of the same file share a name) |
| `misplaced-lane` | a lane inside something else |
| `unlabelled-answer`, `split-without-decision`, `lane-outside-flowchart` | warnings about a flowchart |
| `unknown-icon`, `missing-picture` | warnings: an `icon` that is not in the list, or a picture that is not in the project |
| `foreign-key-without-line` | a warning: a table's `FK` has no line to the table it points to |
| `unknown-shape`, `kind-shadows-shape` | in a library: a kind's `shape` does not exist, or the kind is named like a core shape |
| `unknown-library`, `missing-root` | a problem in abstractify.yml |
