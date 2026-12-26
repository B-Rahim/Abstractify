# Flowchart pages, with lanes

Agents could draw a flowchart from ovals and diamonds, but it read badly: a loop ("no, again") lifted a later question above earlier steps, lines stopped short of the diamonds, and nothing showed who does a step (the user, 2026-12-25: "what lacks for the flow charts, so that the agent could write good flow charts").

## Decision

- **`page: flowchart`** is a page type beside `sequence` and `class` (ADR-0028). It is in the New page window, and under Flows in an exported file. A general page is laid out as before; one that becomes a flowchart is arranged again, unless something on it was placed by hand.
- **Steps are read in the order they are written.** ELK breaks loops by that order (`cycleBreaking: MODEL_ORDER`), so only what goes back goes up.
- **`lane "Guest" { ... }`** is a new kind: a column for one person or system. Lanes stand at the top level only, side by side, equally high, and always open. In the file a lane is an ordinary element with children, so paths, moving a step to another lane, copy and rename work as for a container.
- **Lanes have their own layout** (`lanes.ts`). ELK's partitions go along the flow, not across it. Steps get rows by the longest way to them; a step handed to another lane goes beside the one before it when nothing stands between. Lines leave and arrive at the middles of sides, or beside the middle where that is taken; straight ones are drawn first, then short ones, and they cross and run over each other as little as possible (see the end). Labels stand near the step a line leaves.
- **A dragged lane changes places** with the others; it never goes into one. A step dragged past a lane's side makes the lane wider. The step stays where it is dropped and the lanes on that side make room; while it is dragged only its lines follow (2026-12-25: lanes that made room during the drag took the lines off the steps).
- **Lines reach the outline** of a diamond, circle or oval, on every page. This is drawing only: stored layouts did not change.
- **`check` warns, it does not refuse**: an answer without a label, a step with several ways out that is no decision, lanes on a page that is no flowchart. These are the first warnings; the exit code stays 0. The guide asks agents to fix them.

## Considered

- **Containers as lanes.** They look alike in the text, but differ in size and stand anywhere; a reader sees groups, not who does what.
- **Lanes as rows.** Common too. One direction keeps the text and the layout simple; rows can come later.
- **A `lane:` key on each step** (Mermaid and PlantUML switch lanes in the middle of the steps). A step would be in no place of its own, and dragging it to another lane would not be a move.
- **Warnings as errors.** A diagram in progress would not pass `check`, and the editor would refuse the first of two answers drawn.

## The same place is near, not equal (2026-12-26)

An agent's "no" left a decision through its top, on top of the line arriving there, and seemed to come from the step above. The router does charge for that, but it looked places up by their exact coordinates. Boxes stand on whole pixels, so the middles of an odd and an even one differ by half a pixel; the arriving line had been drawn straight at 801, the decision's middle was 800.5, and the place counted as free. Whether it happened depended on the widths of the two boxes.

Drawn lines and their ends are now compared by distance, within the same pixel by which a line may be straightened (`SAME` in `route.ts`). Remembering each line as it was before it was straightened would not do: lines stored earlier are known only as drawn.

A stored page keeps its lines until it changes or is arranged again.

## Crossings count, and options share a side (2026-12-26)

A diamond is a choice between two or more options, and the arriving line takes one of its four sides. With three options in lanes two lines crossed; with four, two also ran on top of each other. The router had no price for a crossing, offered only the middle of each side, and drew each line once, not knowing those after it.

- **A crossing costs as much as a detour of 300 px.** Getting onto another line costs 600, however short the stretch: a line that turns onto another and off on its far side has crossed it too. The short stretch at a box counts as well.
- **Beside the middle.** A line may also attach at a quarter or three quarters of a side, when that is better than the middles still free.
- **A second look.** Lines in each other's way are drawn once more when all are there. More rounds found next to nothing.
- **Straight lines first** now means that no step stands between the two. An answer that skips the step below it used to count as straight and could take the side of a line that was.

| 150 generated flowcharts | before | after |
|---|---|---|
| crossings | 615 | 110 |
| lines on top of each other | 32 | 0 |
| corners | 1683 | 1488 |

The lines got 1% shorter in all. It takes longer: 36 ms instead of 25 for a chart of 15 steps, 0.4 s instead of 0.12 for one of 80.

Pricing crossings without pricing how a line gets onto another brought the overlaps to 110: the router ran along lines to avoid crossing them.
