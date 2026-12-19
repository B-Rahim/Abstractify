// Abstractify DSL grammar. Syntax only: name resolution and all semantic
// checks happen in the model builder (src/model/build.ts), so errors can be
// written for agents. See docs/design.md "DSL syntax".
grammar Abstractify

entry Document:
    (items+=TopItem)*;

TopItem:
    Module | Library | Styles | Port | Connection | Element | Attribute;

// `id = kind "Label" { ... }`. The kind may be qualified (`library.kind`).
Element:
    name=Id '=' kind=Path (label=Str)? (body=Body)?;

Body:
    '{' (items+=BodyItem)* '}';

BodyItem:
    Styles | Port | Connection | Element | Attribute;

// `a -> b -> c "label" { ... }`, optionally named: `bus1 = a -> b`.
Connection:
    (name=Id '=')? from=Path (steps+=ConnectionStep)+ (label=Str)? (body=Block)?;

ConnectionStep:
    op=Arrow to=Path;

Arrow returns string:
    '->' | '<-' | '<->' | '--';

Module:
    'module' name=Id (label=Str)? body=Body;

Port:
    'port' name=Id (label=Str)? (body=Block)?;

Library:
    'library' name=Id (label=Str)? '{' (kinds+=KindDef)* '}';

KindDef:
    'kind' name=Id (label=Str)? (body=Block)?;

Styles:
    'styles' '{' (rules+=TagRule)* '}';

TagRule:
    'tag' name=Id body=Block;

// `key: value`, or `key { ... }` for nested blocks (style, metadata).
Attribute:
    key=Id ((':' value=Value) | value=Block) ','?;

Block:
    '{' (entries+=Attribute)* '}';

Value:
    StringValue | NumberValue | IdValue | ListValue | Block;

StringValue:
    value=Str;

NumberValue:
    value=NUMBER;

IdValue:
    value=Path;

ListValue:
    '[' (items+=Value (',' items+=Value)*)? ','? ']';

Path returns string:
    Id ('.' Id)*;

// Every keyword must also be listed here, or it stops being usable as an id.
Id returns string:
    ID | 'module' | 'port' | 'library' | 'kind' | 'styles' | 'tag';

Str returns string:
    STRING | TRIPLE_STRING;

hidden terminal WS: /\s+/;
hidden terminal COMMENT: /#[^\n\r]*/;

// A hyphen is allowed only before a letter or digit, so `a->b` and `a--b`
// still lex as an id, an arrow and an id.
terminal ID: /[A-Za-z_][A-Za-z0-9_]*(-[A-Za-z0-9_]+)*/;
terminal NUMBER returns number: /-?[0-9]+(\.[0-9]+)?/;
terminal TRIPLE_STRING: /"""[\s\S]*?"""/;
terminal STRING: /"(\\.|[^"\\\r\n])*"/;
