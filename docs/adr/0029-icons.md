# Icons and technology logos

The user asked for an Icons section under Basic, "lots of icons" like draw.io's, and a Technologies section with only well-known platforms (AWS, Linux, GitHub, Android, some DevOps tools), not languages or frontend frameworks (2026-12-21).

## What others do

- **draw.io** has generic picture libraries (Clipart: Computer, Finance, Networking, People, Telecommunication, Various; Signs: Animals, Food, Healthcare, Nature, People, Safety, Science, Sports, Tech, Transportation, Travel; Network; Office) and separate vendor libraries (AWS, Azure, GCP, Kubernetes, Cisco…).
- **D2** has `icon:` on any shape (a small picture in the corner) and `shape: image` (only the picture, its label under it), with a hosted library: Essentials (user, database, server, key, warning…), Dev (logos), Tech, and the clouds.

Neither states a licence for its icon files, so none are copied.

## Decision

**`icon` is an element attribute, as in D2**: `icon: "database"`. On the new core shape `icon` the picture is the whole element, its name under it; on any other shape it is a small picture (18 px) in the top-left corner. A kind may set one (`kind db "Database" { shape: cylinder, icon: "database" }`) and its elements take it unless they set their own. The name is any string; an unknown one is drawn as a dashed box with a question mark, so it is seen and fixed, rather than refused (a later step may allow URLs, as D2 does).

**The pictures are built in**, copied from two MIT-licensed sets into `packages/viewer/src/icons.data.ts` by `packages/viewer/scripts/build-icons.mjs` (about 130 kB for 200 icons), so the editor and exported pages need no network:

- **Icons**: Tabler Icons, outline style, in 13 groups named after draw.io's and D2's (Essentials, Computer, Networking, Telecommunication, People, Files and data, Communication, Security, Finance, Tech and IoT, Transport and places, Science and health, Nature). Each picture is in one group only. Drawn in the element's line colour, so the Style tab recolours them.
- **Technologies**: Devicon logos in their own colours, in 8 groups (Cloud, Operating systems, Code hosting, DevOps, Databases, Messaging, Monitoring, Hardware), about 30 in all. A logo heavier than 25 kB is taken in its plain variant (Linux's coloured one is 190 kB). Logos are drawn as images, so their own ids and colours do not clash with the page.

**In the editor** both are folded sections under Basic, each with a search box over its groups. A tile dropped on the canvas adds `id = icon "Name" { icon: "name" }` in one edit (one undo step). The Details tab has an Icon field, with the names offered as you type, to change the picture or put one on any shape.

## Pictures of the project (2026-12-21)

The user then asked to import images. **A picture is a file of the project, named by its path in `icon:`** (`icon: "images/plan.png"`), as D2 names a picture by URL, rather than embedded in the text as draw.io embeds it in its XML: the DSL stays readable and the picture can be changed with any program.

- **In the editor** a picture is added with **File > Import image…** in the top bar (as draw.io and other tools import; it goes in the middle of the canvas as shown), by dropping a file from the computer on the canvas, or by pasting one (a screenshot). Each becomes an Icon named after the file, sized 160 x 142 and resizable; the Icon field of the Details tab also takes a path. There is no Image tile in the palette: the user found a palette tile or a double-click that opens a file picker unfamiliar, and wants the menu every tool has.
- **The server** saves it in `images/` (`PUT /api/image`, a name made safe, up to 12 MB; the same bytes reuse the file, another picture of the same name gets `-2`) and shows it (`GET /api/image?file=…`, with the token, only picture types inside the project; an SVG with a sandboxing policy).
- **An export** puts each picture it shows inside the page as a data URI (`bundle.images`), so it stands alone.
- A path that leads nowhere is drawn as a dashed box.

## A person is the user icon (2026-12-25)

The user wanted one look for a person, the icon's, and first had the Person tile taken out of the Basic palette. Diagrams whose text says `person` still drew the old shape, a head over a box. Now `person` is an Icon with the picture `user`: the same text, and `icon:` can still choose another picture (`man`). A library kind with `shape: person` follows. The old drawing is gone.

An Icon also has room for its `tech` under the name, and a `fill` on it no longer changes the colour of its name, which stands on the page.
