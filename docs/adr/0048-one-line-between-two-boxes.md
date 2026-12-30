# On a crowded page, one line between two boxes

A page with many connections became a tangle: 54 lines and 184 crossings on one real page (2026-12-25; the user approved a mock-up of this).

## Decision

On a crowded page all connections between the same two boxes are drawn as **one line**. Its label is the first connection's, with the number of others: `guest events +2`. A click on it lists them all.

- Outside parts are shown as the largest box they belong to that the page is not inside of, so ten parts of one screen are one box.
- The names where lines enter a closed box go. **Ports a module declares stay apart**: they are its pins, and which one a line is on matters.
- The text does not change. Every connection stays its own, and as many as wanted can still be drawn between two boxes.
- **Crowded** means at least 30 lines, of which this takes away a quarter or more. Never flowcharts, sequences, or pages whose lines say what they mean (class and entity diagrams).
- It is decided **once**, when a page is first laid out or first opened from an older version. A page on which anything was placed by hand stays as it is, and so does one that grows crowded later: a page never changes its look under the user's hands.
- **View > One line between two boxes** switches a page either way. Only the lines change: every box stays where it is (2026-12-30; before, each way kept its own arrangement, and the first switch arranged the page anew). A line shaped by hand the other way comes back if its boxes have not moved since.

In the editor a line for several connections shows its list in Properties; picking one opens that connection. Delete asks first when it would delete them all. To move one connection's end to another box, every line is shown first.

## Why not something else

Bach, Riche, Hurter, Marriott and Dwyer (*Towards Unambiguous Edge Bundling*, 2017) had people follow connections in drawings made less dense in different ways. Drawing one line to a group was read more correctly and faster than bundled or merging curves, which look simpler but make it unclear what is connected to what. Tools such as yFiles let lines share a stretch; that keeps every line and most of the crossings.

## Stored

The sidecar's view has `lines: "grouped" | "all"`, and `other`: the page as drawn the other way, once it was. A grouped edge has `connections`, all of them, with `connection` the first.
