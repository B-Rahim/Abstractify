import {
  createDefaultCoreModule,
  createDefaultSharedCoreModule,
  DefaultValueConverter,
  EmptyFileSystem,
  inject,
  type AstNode,
  type CstNode,
  type GrammarAST,
  type LangiumCoreServices,
  type ValueType,
} from 'langium';
import { AbstractifyGeneratedModule, AbstractifyGeneratedSharedModule } from './generated/module.js';
import type { Document } from './generated/ast.js';
import { offsetToPosition, type Diagnostic, type SourceSpan } from './diagnostics.js';

/** Removes quotes, resolves escapes and dedents `"""` blocks. */
class AbstractifyValueConverter extends DefaultValueConverter {
  protected override runConverter(rule: GrammarAST.AbstractRule, input: string, cstNode: CstNode): ValueType {
    // String tokens are only ever reached through the `Str` datatype rule, which
    // Langium converts again after its tokens: convert once, at the `Str` level.
    if (rule.name === 'STRING' || rule.name === 'TRIPLE_STRING') return input;
    if (rule.name === 'Str') {
      return input.startsWith('"""') ? dedentTriple(input.slice(3, -3)) : unquote(input);
    }
    return super.runConverter(rule, input, cstNode);
  }
}

function unquote(input: string): string {
  return input.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
}

/** `"""` text: drop the first and last line breaks, then the common indentation. */
export function dedentTriple(raw: string): string {
  let lines = raw.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 1 && lines[0]!.trim() === '') lines = lines.slice(1);
  if (lines.length > 1 && lines[lines.length - 1]!.trim() === '') lines = lines.slice(0, -1);
  const indents = lines.filter((l) => l.trim() !== '').map((l) => l.match(/^[ \t]*/)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join('\n');
}

let services: LangiumCoreServices | undefined;

function getServices(): LangiumCoreServices {
  if (!services) {
    const shared = inject(createDefaultSharedCoreModule(EmptyFileSystem), AbstractifyGeneratedSharedModule);
    services = inject(createDefaultCoreModule({ shared }), AbstractifyGeneratedModule, {
      parser: { ValueConverter: () => new AbstractifyValueConverter() },
    });
    shared.ServiceRegistry.register(services);
  }
  return services;
}

export interface ParsedFile {
  file: string;
  text: string;
  ast: Document;
  diagnostics: Diagnostic[];
}

/** Parses one `.abs` file. Syntax errors are reported, never thrown. */
export function parseFile(file: string, text: string): ParsedFile {
  // One edit parses the same text several times (format, build, find the place), and a build the files it didn't touch.
  const key = `${file}\n${text}`;
  const had = parsed.get(key);
  if (had) return { ...had, diagnostics: [...had.diagnostics] };
  const fresh = parseText(file, text);
  if (parsed.size >= 24) parsed.delete(parsed.keys().next().value!);
  parsed.set(key, fresh);
  return { ...fresh, diagnostics: [...fresh.diagnostics] };
}

/** The files parsed last; a syntax tree is only read, never changed. */
const parsed = new Map<string, ParsedFile>();

function parseText(file: string, text: string): ParsedFile {
  const result = getServices().parser.LangiumParser.parse<Document>(text);
  const diagnostics: Diagnostic[] = [];
  for (const e of result.lexerErrors) {
    const span = spanFromOffsets(file, text, e.offset, e.offset + (e.length ?? 1));
    const ch = text.slice(e.offset, e.offset + 1);
    diagnostics.push({
      severity: 'error',
      code: 'syntax',
      message: lexerMessage(ch),
      span,
    });
  }
  for (const e of result.parserErrors) {
    const tok = e.token;
    const offset = Number.isFinite(tok.startOffset) ? tok.startOffset : text.length;
    const span = spanFromOffsets(file, text, offset, offset + (tok.image?.length || 1));
    diagnostics.push({ severity: 'error', code: 'syntax', message: parserMessage(tok.image, e.message), span });
  }
  return { file, text, ast: result.value, diagnostics: dedupeByLine(diagnostics) };
}

function lexerMessage(ch: string): string {
  if (ch === "'") return 'unexpected `\'`. Labels use double quotes: "like this"';
  if (ch === '"') return 'unterminated string. Close it with `"` on the same line, or use """ for multi-line text';
  return `unexpected character \`${ch}\``;
}

function parserMessage(image: string | undefined, raw: string): string {
  if (!image) return 'unexpected end of file. Is a closing `}` missing?';
  if (image === '}') return 'unexpected `}`. Is there an extra closing brace, or an unfinished statement before it?';
  if (image === '=') return 'unexpected `=`. Declarations look like `id = kind "Label"`, with a single id on the left';
  const expecting = raw.match(/Expecting:?\s*(?:one of these possible Token sequences:)?([\s\S]*?)but found/);
  const hint = expecting?.[1] ? summarizeExpected(expecting[1]) : '';
  return `unexpected \`${image}\`${hint}`;
}

function summarizeExpected(s: string): string {
  const tokens = [...new Set([...s.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!.split(',')[0]!.trim()))].slice(0, 4);
  return tokens.length ? `. Expected ${tokens.map((t) => (t.startsWith("'") ? '`' + t.slice(1, -1) + '`' : t)).join(' or ')}` : '';
}

/** One syntax error per line: later errors on a line are usually knock-on effects. */
function dedupeByLine(ds: Diagnostic[]): Diagnostic[] {
  const seen = new Set<number>();
  return ds.filter((d) => (seen.has(d.span.line) ? false : (seen.add(d.span.line), true)));
}

export function spanFromOffsets(file: string, text: string, start: number, end: number): SourceSpan {
  const a = offsetToPosition(text, start);
  const b = offsetToPosition(text, end);
  return { file, line: a.line, column: a.column, endLine: b.line, endColumn: b.column, offset: start, endOffset: end };
}

export function spanOf(file: string, text: string, node: AstNode | undefined): SourceSpan {
  const cst = node?.$cstNode;
  if (!cst) return { file, line: 1, column: 1, endLine: 1, endColumn: 1, offset: 0, endOffset: 0 };
  return spanFromOffsets(file, text, cst.offset, cst.end);
}
