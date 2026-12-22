import type { Diagnostic, SourceSpan } from '@abstractify/core';
import { isDark, onThemeChange } from '@abstractify/viewer/theme';
import { useEffect, useRef } from 'react';
import { monaco } from './monaco';

/** Where the panel should look: a problem to fix (selected, focused) or the element selected on the canvas (marked). */
export interface TextFocus {
  span: SourceSpan;
  /** A problem: select the range and put the caret there. Otherwise only mark and reveal the element's first line. */
  select: boolean;
  /** Changes on every request, so the same place can be asked for twice. */
  seq: number;
}

export interface DslEditorProps {
  file: string;
  /** The file's text in the model: what the canvas and the disk see. */
  text: string;
  diagnostics: readonly Diagnostic[];
  focus: TextFocus | undefined;
  onType(text: string): void;
  onUndo(): void;
  onRedo(): void;
}

const LANG = 'abstractify';
let registered = false;

/** Colours for the DSL (Monarch, as LikeC4 and D2's playground do before a language server). */
function register(): void {
  if (registered) return;
  registered = true;
  monaco.languages.register({ id: LANG, extensions: ['.abs'] });
  monaco.languages.setLanguageConfiguration(LANG, {
    comments: { lineComment: '#' },
    brackets: [
      ['{', '}'],
      ['[', ']'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '"', close: '"', notIn: ['string'] },
    ],
    surroundingPairs: [{ open: '"', close: '"' }],
    folding: { offSide: false },
    wordPattern: /[A-Za-z_][A-Za-z0-9_]*(-[A-Za-z0-9_]+)*/,
  });
  const id = /[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*/;
  monaco.languages.setMonarchTokensProvider(LANG, {
    tokenizer: {
      root: [
        [/#.*$/, 'comment'],
        [/"""/, 'string', '@triple'],
        [/"/, 'string', '@string'],
        [/\b(module|port|kind|library|styles|tag)\b/, 'keyword'],
        [/<->|->|<-|--/, 'operator'],
        // `id = kind`: the id, then its kind.
        [new RegExp(`(${id.source})(\\s*)(=)(\\s*)(${id.source})`), ['variable', '', 'delimiter', '', 'type']],
        // `key:` of an attribute.
        [new RegExp(`${id.source}(?=\\s*:)`), 'attribute.name'],
        [/\b(true|false)\b/, 'constant'],
        [/-?\d+(\.\d+)?/, 'number'],
        [id, 'identifier'],
        [/[{}[\]]/, '@brackets'],
        [/[=:,.]/, 'delimiter'],
      ],
      string: [
        [/[^"\\]+/, 'string'],
        [/\\./, 'string.escape'],
        [/"/, 'string', '@pop'],
      ],
      triple: [
        [/"""/, 'string', '@pop'],
        [/[^"]+|"/, 'string'],
      ],
    },
  });
  const rules = (dark: boolean): monaco.editor.ITokenThemeRule[] => [
    { token: 'comment', foreground: dark ? '9a9a9a' : '6a6a6a', fontStyle: 'italic' },
    { token: 'string', foreground: dark ? 'e8a87c' : 'a3420e' },
    { token: 'keyword', foreground: dark ? '5cc99a' : '17805a', fontStyle: 'bold' },
    { token: 'type', foreground: dark ? '8cc4e8' : '1f5f8f' },
    { token: 'variable', foreground: dark ? 'ededed' : '1f1f1f', fontStyle: 'bold' },
    { token: 'attribute.name', foreground: dark ? 'b4b4b4' : '5c5c5c' },
    { token: 'operator', foreground: dark ? '5cc99a' : '17805a' },
    { token: 'number', foreground: dark ? 'b5e08c' : '3d7a12' },
    { token: 'constant', foreground: dark ? 'b5e08c' : '3d7a12' },
  ];
  // The frame's greys and its one accent (styles.css).
  const colors = (accent: string, field: string, panel: string, hover: string, bracket: string): monaco.editor.IColors => ({
    // Brackets in one grey, not Monaco's gold, purple and blue.
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, bracket])),
    'editor.background': field,
    'editorGutter.background': field,
    'editorCursor.foreground': accent,
    'editor.selectionBackground': `${accent}40`,
    'editorWidget.background': panel,
    'editorSuggestWidget.background': panel,
    'editorHoverWidget.background': panel,
    'list.hoverBackground': hover,
    'editorSuggestWidget.selectedBackground': `${accent}40`,
    'editorSuggestWidget.highlightForeground': accent,
    'editorSuggestWidget.focusHighlightForeground': accent,
    focusBorder: accent,
  });
  monaco.editor.defineTheme('abs-light', { base: 'vs', inherit: true, rules: rules(false), colors: colors('#17805a', '#ffffff', '#f4f4f4', '#e2e2e2', '#5c5c5c') });
  monaco.editor.defineTheme('abs-dark', { base: 'vs-dark', inherit: true, rules: rules(true), colors: colors('#45b985', '#2a2a2a', '#383838', '#474747', '#b4b4b4') });
}

const themeName = () => (isDark() ? 'abs-dark' : 'abs-light');

/**
 * The DSL panel's text editor (Monaco). It shows the model's text and sends
 * typing back; Undo and Redo are the editor's one history (the canvas's too),
 * not Monaco's own. Problems of the file are shown as markers.
 */
export default function DslEditor({ file, text, diagnostics, focus, onType, onUndo, onRedo }: DslEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(undefined);
  const decorations = useRef<monaco.editor.IEditorDecorationsCollection>(undefined);
  /** Set while the panel puts the model's text in: that is not typing. */
  const applying = useRef(false);
  const fileRef = useRef(file);
  const handlers = useRef({ onType, onUndo, onRedo });
  handlers.current = { onType, onUndo, onRedo };

  useEffect(() => {
    register();
    const ed = monaco.editor.create(host.current!, {
      value: text,
      language: LANG,
      theme: themeName(),
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 12,
      lineHeight: 18,
      fontFamily: "ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace",
      tabSize: 2,
      insertSpaces: true,
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      renderLineHighlight: 'line',
      padding: { top: 6 },
      glyphMargin: false,
      folding: true,
      lineNumbersMinChars: 3,
    });
    editor.current = ed;
    decorations.current = ed.createDecorationsCollection();
    ed.onDidChangeModelContent(() => {
      if (!applying.current) handlers.current.onType(ed.getValue());
    });
    // One history for canvas and text: these keys undo the editor's, never Monaco's own.
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, () => handlers.current.onUndo());
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY, () => handlers.current.onRedo());
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, () => handlers.current.onRedo());
    // The editor's theme follows the page's: the user's choice, or the computer's.
    const stop = onThemeChange(() => monaco.editor.setTheme(themeName()));
    return () => {
      stop();
      ed.getModel()?.dispose();
      ed.dispose();
    };
    // Created once; text and file follow below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The model's text, from a canvas edit, an undo, another tab or the disk: put in
  // with the smallest change, so the caret and scroll stay where they are.
  useEffect(() => {
    const ed = editor.current;
    const model = ed?.getModel();
    if (!ed || !model) return;
    const switched = fileRef.current !== file;
    fileRef.current = file;
    const now = model.getValue();
    if (now === text && !switched) return;
    applying.current = true;
    try {
      if (switched) {
        model.setValue(text);
        ed.setScrollTop(0);
      } else {
        let a = 0;
        const max = Math.min(now.length, text.length);
        while (a < max && now.charCodeAt(a) === text.charCodeAt(a)) a++;
        let b = 0;
        while (b < max - a && now.charCodeAt(now.length - 1 - b) === text.charCodeAt(text.length - 1 - b)) b++;
        const from = model.getPositionAt(a);
        const to = model.getPositionAt(now.length - b);
        model.applyEdits([{ range: new monaco.Range(from.lineNumber, from.column, to.lineNumber, to.column), text: text.slice(a, text.length - b) }]);
      }
    } finally {
      applying.current = false;
    }
  }, [file, text]);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (!model) return;
    monaco.editor.setModelMarkers(
      model,
      LANG,
      diagnostics
        .filter((d) => d.span.file === file)
        .map((d) => ({
          severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          message: d.help ? `${d.message}\n${d.help}` : d.message,
          code: d.code,
          startLineNumber: d.span.line,
          startColumn: d.span.column,
          endLineNumber: d.span.endLine,
          endColumn: Math.max(d.span.endColumn, d.span.endLine === d.span.line ? d.span.column + 1 : 1),
        })),
    );
  }, [diagnostics, file, text]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed || !focus || focus.span.file !== file) {
      decorations.current?.clear();
      return;
    }
    const s = focus.span;
    if (focus.select) {
      const range = new monaco.Range(s.line, s.column, s.endLine, Math.max(s.endColumn, s.column));
      decorations.current?.clear();
      ed.setSelection(range);
      ed.focus();
      // The tab may have been hidden until now: measure first, or the reveal scrolls by a size of zero.
      requestAnimationFrame(() => {
        ed.layout();
        ed.revealRangeInCenterIfOutsideViewport(range);
      });
    } else {
      // The element selected on the canvas: its first line, marked; the caret stays.
      decorations.current?.set([{ range: new monaco.Range(s.line, 1, s.line, 1), options: { isWholeLine: true, className: 'dsl-selected-line', linesDecorationsClassName: 'dsl-selected-gutter' } }]);
      if (!ed.hasTextFocus()) ed.revealLineInCenterIfOutsideViewport(s.line);
    }
  }, [focus, file]);

  return <div className="dsl-editor" ref={host} />;
}
