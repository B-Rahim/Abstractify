# Sequence diagrams: a block whose order is time

A sequence diagram shows who talks to whom, in order, top to bottom (study: [uml-sequence-study.md](../research/uml-sequence-study.md), approved 2026-12-20). Until now the Sequence palette had pictures only: lifelines were tall boxes laid out by ELK, and nothing knew that time runs down.

## Decision

**A `sequence` element holds a sequence diagram, written in the order things happen** (D2's `shape: sequence_diagram`), with no grammar change:

```
login = sequence "Login" {
  user = actor "User"
  browser = rectangle "Browser"
  auth = rectangle "AuthService"
  db = cylinder "Database"

  user -> browser "enter credentials"
  browser -> auth "login(user, pw)"
  auth -> auth "hash(pw)"
  auth -> db "findUser(user)"
  db -> auth "row" { message: return }
  check = alt {
    ok = case "password ok" {
      auth -> browser "token" { message: return }
      auth -> db "logLogin(user)" { message: async }
    }
    wrong = case "wrong password" {
      auth -> browser "401 error" { message: return }
    }
  }
  widgets = loop "for each widget" {
    browser -> auth "loadWidget()"
    auth -> browser "widget" { message: return }
  }
  memo = note "session kept in memory"
  memo -- browser
  browser -> user "show dashboard" { message: return }
}
```

- **Participants** are the sequence's own elements of any shape, in the order written: their shape is the head (a person, a cylinder, a box), with a dashed lifeline under it. A message to an element outside the sequence adds it as a participant too.
- **Messages** are connections inside the sequence, in time order, one row each. `message:` says what kind: `call` (the default: solid, filled head), `return` (dashed, open head) or `async` (solid, open head). `type` stays a free protocol name. A message from a participant to itself is a self-message.
- **Fragments** are elements of the kinds `alt`, `opt`, `loop`, `par`, `break` and `critical`, drawn as a frame with a tab naming the kind and the label as its guard. An `alt` (or `par`) is split into parts by `case` elements, each with its own guard, separated by a dashed line.
- **Notes:** a `note` in the sequence takes its own row, beside the participant it is linked to with `--`.
- **Activation bars are worked out:** a call opens a bar on the participant it reaches, and a return from it closes the bar. Async messages open none. Nested bars stand out to the right, so an arrow from the left ends at the outermost one.
- **Order is kept:** inside a sequence, its fragments and its parts, `fmt` keeps elements and connections in the order written and never moves a connection in or out. Elsewhere it formats as before.
- **Its own layout, not ELK:** heads sit in a row, spaced so that message labels fit, and each message takes the next row. A sequence is shown as one block in its parent's view; opening it shows the sequence. Positions there come from the order, so its parts are not dragged (drawing it by hand is step 4).

## Considered options

- **Explicit order numbers (`order: 3`).** Rejected: every insert renumbers.
- **PlantUML's keywords (`alt … else … end`, `activate`).** Rejected for now: a grammar change, and blocks already say where a fragment starts and ends.
- **A separate view listing messages between elements declared elsewhere.** Kept as a later option: a message to an outside element already makes it a participant.
- **`type: return`.** Rejected: `type` holds protocol names (ADR-0026).

## Drawing them by hand (step 4, 2026-12-20)

As in sequencediagram.org and Visual Paradigm:

- **Drag from a lifeline to another** to add a message at that height. It goes in the text at that place in time, inside a fragment if dropped in one, and a box opens to type its label. **Drag down the same lifeline** for a self-message. **Drag into empty space** for a new participant ("Participant", renamed by double-click or F2) and the message to it.
- **Drag a message up or down** to move it in time, into or out of a fragment. **Ctrl+Shift+↑/↓** moves the selected message one place.
- **Right-click a message:** Add the return, Call / Return / Async, Put in a loop / alt / opt, Add a note here, Move up / down, Delete.
- **The side panel** shows Call / Return / Async as pictures for a message, in place of the class relations.
- Shapes in a sequence are renamed but not dragged: their places come from the order.
- New edits in core: `insertMessage` and `addNote` at a place in time (`{ owner, before }`), `moveMessage` and `wrapMessages`. The layout reports these places (`sequence.slots`), so a drop height maps to a place in the text.
- A call that is never answered ends its bar at the participant's last message after it, or right after the call.
- **Drag a participant's head sideways** to move its column (`moveParticipant`): it goes where the pointer lets go, and a drop that changes nothing puts it back.
- Not done: wrapping several selected messages at once (a frame takes one message, and more can be dragged into it).

## Selecting a frame (2026-12-23)

A click on a frame's tab selects the frame. It can then be cut, copied, duplicated and deleted like any part, by key or from its menu; the messages in it go with it. A copy goes at the end of the sequence.

## Numbers, groups, wide notes, and participants that come and go (2026-12-24)

What Mermaid, PlantUML and D2 have and this lacked, again with no grammar change:

- **Numbers:** `numbered: true` on the sequence shows every message as `1. sign in`, counted in the order written, through fragments. The numbers are worked out, never written, so an insert changes one line of text. In the editor: right-click the canvas, or the checkbox in Properties with nothing selected.
- **Groups:** a `container` in the sequence with participants inside, that no message reaches itself, is a box around their columns with its name on top. Groups nest. A container that is talked to, or is empty, stays a participant. Select participants and "Put in a group", drop a Container shape on a participant, or drag a head into or out of a box; a box that loses its last participant goes. "Ungroup" takes the box away; it is off when messages are written inside the container, which would go with it.
- **Notes:** a note linked to several participants spans them. With one, `side:` is `left`, `right` (the default) or `over`.
- **`message: create`** (dashed, open head) sets the target's head in that row, when it is the target's first message; later ones are ordinary lines. **`message: destroy`** ends the target: a cross, and its lifeline and bars stop there, unless a later message still reaches it (another case of an `alt`). A message to itself ends itself.
- **A message keeps its place when its ends are renamed or moved** into another body. Outside sequences a connection moves to the body that holds both its ends; here its place is its time, so it stays and only the names in it change.

Rejected: a new `group` kind (`container` already means a box around parts), and `activate`/`create participant` statements (a line of their own for what the message already says).

## No step is lost (2026-12-24)

A fragment with cases drew only its cases: messages, notes and fragments written beside them were left out with no word, while `check` said ok. They are now a part of the frame at the place where they are written. Before the first case that part has the fragment's own label as its guard, so `alt "kept" { … again = case "again" { … } }` reads as two branches; later ones have none. Messages written in a participant's braces, or in a `case` outside a fragment, are drawn at their place too.

Rejected: an error for steps beside a case. The text has one clear meaning, and an error would break files that are valid today.

## Long notes (2026-12-26)

A note is at most 240 px wide and its text wraps. Its height now counts the wrapped lines, not only those written with `\n`.
