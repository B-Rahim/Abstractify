# Entity diagrams

A database was drawn with class boxes: a key was a word in a row, and "one customer has many orders" was two bits of text at the ends of a line. The user asked for entity-relationship diagrams (2026-12-25), and chose a page type and a shapes section of their own, beside UML and not inside it.

## Decision

- **`page: entity`**, called Entities: in New page, in the Shapes panel (its section is the open one) and as a menu of an exported project.
- **Two kinds, `entity` and `link-table`**, drawn as class boxes without methods, in one colour. A link table has a double line under its name.
- **Keys are written in the row**: `"customer_id: int FK"`. `PK`, `FK` and `UK` at its end are drawn as marks in front of the name.
- **Three relations**, `one-to-many`, `one-to-one` and `many-to-many`, written from the one to the many, with crow's feet: two bars for one, three toes for many. "None" and "at least one" are line ends with D2's names (`cf-one`, `cf-many`, and `-required`).
- **The editor relates two tables as one to many** when a line is drawn between them, and offers the others at once. "Many to one" turns the line around. The section has tiles for the two usual lines.
- **`check` warns about a foreign key without its line** (`foreign-key-without-line`). When the key is named after a table (`customer_id`), the line must go to that one; any other needs a line to some table.

## Considered

- **More class shapes in the UML section.** Tables and classes answer different questions, and a table has no methods or visibility.
- **Lines from row to row**, as DBML tools draw them. The key marks already say which rows; the lines would tie the layout to the order of the rows. It can come later.
- **`many-to-one`.** Two ways to write the same line. The error says to turn it around.
- **Drawing the missing line from the foreign key.** What is on the canvas would no longer be what the text says.
