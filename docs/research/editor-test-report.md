# Editor test report (2026-12-23)

Version tested: main at `cf2283a`. Nothing in the code was changed during the test. All tests ran on private copies.

**Result:** 33 problems: 6 serious, 14 medium, 13 small. No crash, and no diagram text was lost or damaged.

**Since then:** the serious problems (1 to 6) and the medium ones (7 to 20) are fixed and were checked again. Number 13 is better, not gone: see there. The small ones are open; 34 was added while checking.

"Cause" is marked *confirmed* when it was read in the code and matches what was seen, otherwise *not checked*.

## Serious

### 1. Blocks jump when you edit something else (fixed)
A block you haven't moved by hand is pushed away when a hand-placed block is on top of it, or merely within 36 px of it. It happens on the next text change, not when you place the block, so it looks random.

- **Steps:** new class page with the example. Drop a class to the right of Customer. Edit Customer's field to something longer. Customer jumps down about 125 px and its connection to Order is squashed ([before](editor-test-images/01-class-before.jpg), [after](editor-test-images/01-class-after.jpg)). In a copy of the irrigation example, "Cloud backend" jumped about 500 px.
- **Expected:** a block stays where it is unless you move it (draw.io).
- **Cause (confirmed):** `separate` in `packages/layout/src/reconcile.ts` pushes blocks apart on every rebuild, keeping a 36 px gap.
- Undo puts it back.

### 2. An empty container can't be filled (fixed)
Drop a Container from the palette: it looks like a plain rectangle. Drag a shape onto it, or drop one from the palette: the shape lands on top or behind, not inside ([picture](editor-test-images/02-empty-container.jpg)). Making the container bigger doesn't help. Dragging the last part out of a container turns it back into such a rectangle, and it can't be filled again. The only way seen to put the first part in is the text.

- **Expected:** draw.io drops a 200 x 200 frame that takes shapes at once (checked).
- **Cause (confirmed):** `dropParent` in `packages/viewer/src/data.ts` accepts only nodes drawn as frames, and an empty container isn't drawn as one.

### 3. A loop / alt / opt frame can't be deleted (fixed)
In a sequence, right-click a message > Put in a loop. Clicking the frame doesn't select it, and its right-click menu has no Delete. Selected in the Hierarchy, Delete and Edit > Delete do nothing and show no message.

- **Cause (confirmed), two parts:** `remove` in `packages/editor/src/App.tsx` looks for the frame among the drawn nodes, where frames aren't listed. Below that, `packages/core/src/edit.ts` also refuses to delete a frame that has messages in it ("a connection would change unexpectedly"). Both need fixing.

### 4. A frame with messages can't be copied, pasted or duplicated (fixed)
Refused with "a connection would appear unexpectedly". Found by script, not repeated by hand. Same check in `edit.ts` as 3 (confirmed).

### 5. A connection from a block to itself is never drawn (fixed)
`a -> a "retry"` in the text gives no line and no warning: "No problems". It can't be drawn with the mouse either.

- **Expected:** Mermaid and D2 both draw it ([Mermaid](editor-test-images/05-mermaid.jpg)).
- **Cause (confirmed):** `packages/layout/src/views.ts` skips connections whose two ends are the same block; `App.tsx` ignores the mouse gesture.

### 6. Long labels run out of their box (fixed)
The box stops growing at 280 px wide; the text wraps but the box doesn't get taller, so lines spill out above and below ([picture](editor-test-images/05-odd-input.jpg)).

- **Expected:** Mermaid and D2 make the box fit the text.
- **Cause (confirmed):** `elementSize` in `packages/layout/src/measure.ts` doesn't count wrapped lines.

## Medium

7. **Undo history disappears when the file changes elsewhere** (fixed), in another tab or another program: Ctrl+Z then says "nothing to undo" for that page. Cause confirmed and deliberate (`forget` in `packages/editor/src/model.ts`): undoing past the outside change would overwrite it. Whether to keep it is a choice.
8. **Editing a part of a module loses hand-placed positions** (fixed) where that module is used on other pages, and undo doesn't bring them back. Cause confirmed: undo restores only the edited file's layout.
9. **Changing an id in the text loses that block's position** (fixed) and the bends of its lines. Cutting a line and pasting it back after a pause does the same. Undo restores them.
10. **In a window 900 px wide or less, Shapes and Properties vanish** (fixed) with no way to show them. Cause confirmed: `editor.css:100-103`.
11. **No label on a connection by double-click, F2 or typing.** (fixed) It is only in Properties > Details, and not in the right-click menu. The same goes for an existing sequence message.
12. **SVG export is made for browsers only.** (fixed) The picture is a web page wrapped in an SVG (`foreignObject`), which Word, PowerPoint and Inkscape generally don't show. Not opened in those programs here. A small diagram is also 0.9 MB.
13. **Large diagrams freeze on each edit.** (better) At 500 blocks: label change 1.3 s, duplicate 1.5 s, nudge and undo 0.7 s. HTML export: 500 blocks 5 s, 1,000 blocks 15 s.
    - After the fixes, old and new version side by side on the same (then slower) computer, longest freeze at 500 blocks: duplicate 1.4-1.5 s before, 0.6-0.7 s now; undo 0.6-0.7 s before, 0.4-0.45 s now; nudge 0.36-0.4 s before, 0.3 s now. What is left is mostly the drawing library going over all shapes.
    - HTML export with a saved layout: about 2 s for 500 or 1,000 blocks. The first layout of a new diagram that size is not faster (7 s and 20 s, both run at once): that is the layout engine. Asking it for less effort saved little at 500 blocks, so the setting stayed.
14. **Fit doesn't show everything.** (fixed) It leaves no margin at the bottom or left, so the diagram touches or is hidden by the edge. It also stops at 10 %, too close for 500 blocks. The 10 % limit is confirmed (`minZoom` in `Canvas.tsx`); the missing margin is not traced (the code asks for 6 %).
15. **Collapse buttons look attached to the wrong frame.** (fixed) They keep their size when zoomed out and float off the corner, so in nested containers one frame's button sits on its parent's corner ([picture](editor-test-images/collapse-buttons.jpg)).
16. **Tidy up mixes unrelated blocks into the flow.** (fixed) With everything selected, two loose blocks were moved between connected steps ([picture](editor-test-images/tidy-up.jpg)).
17. **A line break in a label is shown as a space.** (fixed) `"Line one\nLine two"` stays on one line; D2 and Mermaid break it.
18. **New shapes don't line up.** (fixed) A dropped shape grows to the right when you name it, so shapes dropped in a column have different centres and their connections get kinks. draw.io keeps the size.
19. **Typing in an empty class goes to its name.** (fixed) Double-clicking the empty fields area of a class edits the name, so typing a field renames the class.
20. **The canvas flickers while you type in the text panel.** (fixed) Each unfinished line dims it, moves it down for the yellow banner, and greys the side panels.

## Small

21. Lines stop short of clouds and slanted shapes ([picture](editor-test-images/cloud-gap.jpg)): they end at the invisible box around the shape.
22. Pasting twice with the pointer in the same place stacks the copies exactly on top of each other.
23. Ctrl+click doesn't add to the selection, only Shift+click.
24. Duplicate reports "pasted", and its undo "undid pasted".
25. After reconnecting a line, the status says "1 selected" but nothing is.
26. Cut doesn't ask before removing a container with contents; Delete does (read in the code).
27. Opening the text panel changes the zoom.
28. "Make module" is offered on a class box, then refused with a technical message.
29. Right-clicking a line in a plain flowchart offers "What it means (UML)…".
30. While a large project opens, it briefly shows a red "offline" and the wrong zoom.
31. In a folder with diagrams but no `main.abs`, `abstract check` reports an error in an `abstractify.yml` that doesn't exist. Given a file instead of a folder, it prints a raw program error.
32. A file with only modules shows each module twice in its top view (already known).
33. **A closed container gets 16 px shorter at the first edit after its first layout** (70 to 54). Found while checking the fixes; nothing else moves. Cause not checked; the same before the fixes.
34. The expand button on a closed sequence reports "expanded" but nothing opens: a sequence is always one block on its page (ADR-0027), so the button should not be there.

## What works well

- About 9,000 random text edits and 300 random editing sessions: no crash, no lost element or connection, comments kept, text restored exactly by undo.
- Stopping the program while editing: a clear red warning, and the change was saved by itself when it came back.
- Two tabs on one project stay in step, even when both edit the same label.
- Moving, aligning, distributing, bending and reconnecting lines, dragging in and out of filled containers.
- Arabic, accents, emoji, Chinese, quotes and HTML characters; 15 nested levels; several lines between the same two blocks.
- PNG export matches the canvas, light and dark. Present mode works.
- Layout of the same cloud diagram is about as good as Mermaid's.
- The project's own tests: 631 pass, 1 expected failure.

## Not covered

- Drawing with the grid on, inserting icons and images, the arrows that add a connected block, and loose arrows.
- Real printing, and opening the SVG in Word or Inkscape.
- The 45-block board and the cloud diagram were written as text and then opened, not drawn by mouse. Many mouse actions were simulated by script.
- DrillFlow was not run. In draw.io only containers and dropping shapes were checked live; other remarks about it come from general knowledge.
- Reopening an exported HTML by hand; the project's own tests cover it.
