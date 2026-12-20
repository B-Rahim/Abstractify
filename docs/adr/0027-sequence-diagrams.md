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
- **Activation bars are worked out:** a call opens a bar on the participant it reaches, and a return from it closes the bar. Async messages open none.
- **Order is kept:** inside a sequence, its fragments and its parts, `fmt` keeps elements and connections in the order written and never moves a connection in or out. Elsewhere it formats as before.
- **Its own layout, not ELK:** heads sit in a row, spaced so that message labels fit, and each message takes the next row. A sequence is shown as one block in its parent's view; opening it shows the sequence. Positions there come from the order, so its parts are not dragged (drawing it by hand is step 4).

## Considered options

- **Explicit order numbers (`order: 3`).** Rejected: every insert renumbers.
- **PlantUML's keywords (`alt … else … end`, `activate`).** Rejected for now: a grammar change, and blocks already say where a fragment starts and ends.
- **A separate view listing messages between elements declared elsewhere.** Kept as a later option: a message to an outside element already makes it a participant.
- **`type: return`.** Rejected: `type` holds protocol names (ADR-0026).
