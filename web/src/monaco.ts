import * as monaco from 'monaco-editor/editor/editor.api.js';
import './monacoContrib';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { StandaloneServices } from 'monaco-editor/editor/standalone/browser/standaloneServices.js';
import { IStorageService } from 'monaco-editor/platform/storage/common/storage.js';

// Load Monaco from the bundle (no CDN): the app must work offline.
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

// The details pane of the suggestion list (a column's type and comment, a table's columns) starts open, as in dbForge.
// Monaco keeps that switch in its storage service (memory only here), off by default; Ctrl+Space still toggles it.
try { StandaloneServices.get(IStorageService).store('expandSuggestionDocs', true, 0, 0); } catch { /* internal API moved: the pane starts closed */ }

// Column (block) selection from the keyboard, as in dbForge / Visual Studio: Alt + Shift + arrows.
monaco.editor.addKeybindingRules((['Up', 'Down', 'Left', 'Right'] as const).map(strArrow => ({
  keybinding: monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode[`${strArrow}Arrow`],
  command: `cursorColumnSelect${strArrow}`,
  when: 'textInputFocus',
})));

// MongoDB shell statements and scripts: no language service, only colors, brackets and comments.
const arrPairs = [
  { open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' },
  { open: '"', close: '"' }, { open: "'", close: "'" },
];
monaco.languages.register({ id: 'mongodb' });
monaco.languages.setLanguageConfiguration('mongodb', {
  comments: { lineComment: '//', blockComment: ['/*', '*/'] },
  brackets: [['{', '}'], ['[', ']'], ['(', ')']],
  autoClosingPairs: arrPairs,
  surroundingPairs: arrPairs,
});
monaco.languages.setMonarchTokensProvider('mongodb', {
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@comment'],
      [/"(?:[^"\\]|\\.)*"/, 'string'],
      [/'(?:[^'\\]|\\.)*'/, 'string'],
      [/`(?:[^`\\]|\\.)*`/, 'string'],
      [/\b(?:true|false|null|undefined|db|use|show)\b/, 'keyword'],
      [/\b(?:const|let|var|function|return|if|else|for|while|do|break|continue|of|in|new|try|catch|finally|throw|typeof|instanceof|switch|case|default)\b/, 'keyword'],
      [/\b(?:ObjectId|ISODate|NumberLong|NumberInt|NumberDecimal|Date|UUID|BinData|Timestamp)\b/, 'type'],
      [/\$[\w$]*/, 'keyword'],
      [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'],
      [/[{}()[\]]/, '@brackets'],
    ],
    comment: [
      [/[^/*]+/, 'comment'],
      [/\*\//, 'comment', '@pop'],
      [/[/*]/, 'comment'],
    ],
  },
});

// Redis console: one command per line, as in redis-cli.
monaco.languages.register({ id: 'redis' });
monaco.languages.setLanguageConfiguration('redis', {
  comments: { lineComment: '#' },
  autoClosingPairs: [{ open: '"', close: '"' }, { open: "'", close: "'" }],
  surroundingPairs: [{ open: '"', close: '"' }, { open: "'", close: "'" }],
});
monaco.languages.setMonarchTokensProvider('redis', {
  tokenizer: {
    root: [
      [/^\s*#.*$/, 'comment'],
      [/^\s*[A-Za-z][\w.]*/, 'keyword'], // the command
      [/"(?:[^"\\]|\\.)*"/, 'string'],
      [/'(?:[^'\\]|\\.)*'/, 'string'],
      [/(?<=\s)-?\d+(?:\.\d+)?(?=\s|$)/, 'number'],
    ],
  },
});

// SQL: a name written right before `(` is a function call and gets its own color (token `predefined`).
// The stock grammars only know a fixed list of functions (none of Oracle's, no user functions).
const DATA_TYPES = ['varchar', 'varchar2', 'nvarchar', 'nvarchar2', 'char', 'nchar', 'character', 'number', 'numeric', 'decimal',
  'float', 'raw', 'timestamp', 'time', 'interval', 'bit', 'varbit'];
/** Pseudo-columns and functions written without parentheses: same color as a call. */
const BARE_FUNCTIONS = ['ROWNUM', 'ROWID', 'SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'CURRENT_USER',
  'NEXTVAL', 'CURRVAL'];
function withFunctionCalls(objLanguage: monaco.languages.IMonarchLanguage): monaco.languages.IMonarchLanguage {
  const arrRoot = [...objLanguage.tokenizer.root];
  const intWord = arrRoot.findIndex(objRule => Array.isArray(objRule) && objRule[0] instanceof RegExp && objRule[0].source.startsWith('[\\w@#$]+'));
  arrRoot.splice(intWord < 0 ? 0 : intWord, 0,
    // INSERT INTO t(a, b) / CREATE TABLE t(...): a table, not a call.
    [/(into|table)(\s+)([a-zA-Z_][\w$#.]*)(?=\()/, ['keyword', 'white', 'identifier']],
    [/[a-zA-Z_][\w$#]*(?=\()/, {
    cases: {
      '@operators': 'operator', '@builtinFunctions': 'predefined', '@keywords': 'keyword', '@dataTypes': 'identifier', '@default': 'predefined',
    },
  }]);  return {
    ...objLanguage,
    dataTypes: DATA_TYPES,
    builtinVariables: [...(objLanguage.builtinVariables as string[] ?? []), ...BARE_FUNCTIONS],
    tokenizer: { ...objLanguage.tokenizer, root: arrRoot },
  };
}
// Registered after the stock factories (monacoContrib), so these replace them.
monaco.languages.registerTokensProviderFactory('sql', {
  create: async () => withFunctionCalls((await import('monaco-editor/languages/definitions/sql/sql.js')).language),
});
monaco.languages.registerTokensProviderFactory('pgsql', {
  create: async () => withFunctionCalls((await import('monaco-editor/languages/definitions/pgsql/pgsql.js')).language),
});

const objBase = {
  light: { bg: '#FBFCFD', fg: '#1C232E', line: '#EEF1F5', select: '#CFE0F5', gutter: '#8A93A1' },
  dark: { bg: '#161B22', fg: '#D8DEE7', line: '#1D232C', select: '#264B73', gutter: '#5D6775' },
};

monaco.editor.defineTheme('dbstudio-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: '1F5FA8', fontStyle: 'bold' },
    { token: 'string', foreground: '8A4B08' },
    { token: 'string.sql', foreground: '8A4B08' }, // the base theme paints SQL strings pure red
    { token: 'number', foreground: '0E7C66' },
    { token: 'predefined', foreground: 'A3278F' }, // function calls
    { token: 'predefined.sql', foreground: 'A3278F' },
    { token: 'comment', foreground: '7A8594', fontStyle: 'italic' },
  ],
  colors: {
    'editor.background': objBase.light.bg,
    'editor.foreground': objBase.light.fg,
    'editor.lineHighlightBackground': objBase.light.line,
    'editor.selectionBackground': objBase.light.select,
    'editorLineNumber.foreground': objBase.light.gutter,
  },
});

monaco.editor.defineTheme('dbstudio-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: '7DB3F0', fontStyle: 'bold' },
    { token: 'string', foreground: 'E3B072' },
    { token: 'string.sql', foreground: 'E3B072' }, // the base theme paints SQL strings pure red
    { token: 'number', foreground: '6FD0B5' },
    { token: 'predefined', foreground: 'E79AD3' }, // function calls
    { token: 'predefined.sql', foreground: 'E79AD3' },
    { token: 'comment', foreground: '6B7584', fontStyle: 'italic' },
  ],
  colors: {
    'editor.background': objBase.dark.bg,
    'editor.foreground': objBase.dark.fg,
    'editor.lineHighlightBackground': objBase.dark.line,
    'editor.selectionBackground': objBase.dark.select,
    'editorLineNumber.foreground': objBase.dark.gutter,
  },
});

const objMedia = window.matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => monaco.editor.setTheme(objMedia.matches ? 'dbstudio-dark' : 'dbstudio-light');
applyTheme();
objMedia.addEventListener('change', applyTheme);

export { monaco };
