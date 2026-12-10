import { monaco } from './monaco';

/** One color set: the CSS variables of index.css plus what only the editor needs. */
interface Palette {
  dark: boolean;
  bg: string; panel: string; raised: string; line: string; fg: string; muted: string;
  accent: string; accentFg: string; danger: string; success: string; hover: string;
  keyword: string; string: string; number: string; name: string;
  func: string; comment: string; select: string; lineHl: string; gutter: string;
}

const PALETTES = {
  light: {
    dark: false, bg: '#EEF1F5', panel: '#FBFCFD', raised: '#FFFFFF', line: '#D9DFE7', fg: '#1C232E', muted: '#5F6977',
    accent: '#1F5FA8', accentFg: '#FFFFFF', danger: '#B4232C', success: '#23804F', hover: '#E3E8EF',
    keyword: '#1F5FA8', string: '#8A4B08', number: '#0E7C66', name: '#7B3FB0',
    func: '#A3278F', comment: '#7A8594', select: '#CFE0F5', lineHl: '#EEF1F5', gutter: '#8A93A1',
  },
  dark: {
    dark: true, bg: '#0F1318', panel: '#161B22', raised: '#1C222B', line: '#29313C', fg: '#D8DEE7', muted: '#8B95A3',
    accent: '#4C8FD6', accentFg: '#0B1220', danger: '#E5605A', success: '#4CB782', hover: '#222A35',
    keyword: '#7DB3F0', string: '#E3B072', number: '#6FD0B5', name: '#C9A0F0',
    func: '#E79AD3', comment: '#6B7584', select: '#264B73', lineHl: '#1D232C', gutter: '#5D6775',
  },
  midnight: {
    dark: true, bg: '#16161E', panel: '#1A1B26', raised: '#24283B', line: '#2F3549', fg: '#C0CAF5', muted: '#8089B3',
    accent: '#7AA2F7', accentFg: '#16161E', danger: '#F7768E', success: '#9ECE6A', hover: '#292E42',
    keyword: '#BB9AF7', string: '#9ECE6A', number: '#FF9E64', name: '#7DCFFF',
    func: '#7AA2F7', comment: '#565F89', select: '#33467C', lineHl: '#1F2335', gutter: '#4B5275',
  },
  nord: {
    dark: true, bg: '#2B303B', panel: '#2E3440', raised: '#3B4252', line: '#434C5E', fg: '#D8DEE9', muted: '#9AA5B8',
    accent: '#88C0D0', accentFg: '#2E3440', danger: '#D57780', success: '#A3BE8C', hover: '#3F4758',
    keyword: '#81A1C1', string: '#A3BE8C', number: '#B48EAD', name: '#8FBCBB',
    func: '#88C0D0', comment: '#6C7A96', select: '#434C5E', lineHl: '#353B49', gutter: '#5C677D',
  },
  mocha: {
    dark: true, bg: '#181825', panel: '#1E1E2E', raised: '#2A2B3C', line: '#3A3C51', fg: '#CDD6F4', muted: '#9399B2',
    accent: '#CBA6F7', accentFg: '#1E1E2E', danger: '#F38BA8', success: '#A6E3A1', hover: '#313244',
    keyword: '#CBA6F7', string: '#A6E3A1', number: '#FAB387', name: '#89DCEB',
    func: '#89B4FA', comment: '#6C7086', select: '#45475A', lineHl: '#262637', gutter: '#585B70',
  },
  forest: {
    dark: true, bg: '#161B18', panel: '#1B211E', raised: '#222A26', line: '#2E3833', fg: '#D3DDD6', muted: '#8A9A90',
    accent: '#6FBF8B', accentFg: '#10160F', danger: '#E8736B', success: '#7CCB8F', hover: '#28322D',
    keyword: '#6FBF8B', string: '#E0B872', number: '#7FC8D6', name: '#C3A6E8',
    func: '#E59ACB', comment: '#647268', select: '#2F4A3A', lineHl: '#202723', gutter: '#55635A',
  },
  graphite: {
    dark: true, bg: '#181818', panel: '#1E1E1E', raised: '#252526', line: '#333333', fg: '#D4D4D4', muted: '#9D9D9D',
    accent: '#3794FF', accentFg: '#0B1220', danger: '#F14C4C', success: '#89D185', hover: '#2A2D2E',
    keyword: '#569CD6', string: '#CE9178', number: '#B5CEA8', name: '#9CDCFE',
    func: '#DCDCAA', comment: '#6A9955', select: '#264F78', lineHl: '#232323', gutter: '#6E7681',
  },
  paper: {
    dark: false, bg: '#EFE8DA', panel: '#FBF8F1', raised: '#FFFDF8', line: '#DDD3C0', fg: '#3B3A36', muted: '#756F63',
    accent: '#A65424', accentFg: '#FFFFFF', danger: '#B3261E', success: '#2E7D4F', hover: '#E9E0CF',
    keyword: '#A65424', string: '#56711A', number: '#0F7B7B', name: '#7B4BA8',
    func: '#9A3D7E', comment: '#8F8676', select: '#E6D8B8', lineHl: '#F3EDE0', gutter: '#A39A88',
  },
  solar: {
    dark: false, bg: '#EEE8D5', panel: '#FDF6E3', raised: '#FFFBF0', line: '#DDD6C1', fg: '#3F5359', muted: '#5F7479',
    accent: '#1F78B8', accentFg: '#FFFFFF', danger: '#C7302B', success: '#5F7A00', hover: '#E8E1CC',
    keyword: '#6F8000', string: '#1F8A82', number: '#D33682', name: '#6C71C4',
    func: '#1F78B8', comment: '#93A1A1', select: '#E3DCC3', lineHl: '#F5EFDC', gutter: '#A7B0AD',
  },
} satisfies Record<string, Palette>;

export type ThemeId = 'system' | keyof typeof PALETTES;

/** Menu order. System follows the Windows app mode, as the app did before it had themes. */
export const THEMES: { id: ThemeId; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'paper', label: 'Paper' },
  { id: 'solar', label: 'Solar Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'nord', label: 'Nord' },
  { id: 'mocha', label: 'Mocha' },
  { id: 'forest', label: 'Forest' },
  { id: 'graphite', label: 'Graphite' },
];

const CSS_VARS: [string, keyof Palette][] = [
  ['--bg', 'bg'], ['--panel', 'panel'], ['--raised', 'raised'], ['--line', 'line'], ['--fg', 'fg'], ['--muted', 'muted'],
  ['--accent', 'accent'], ['--accent-fg', 'accentFg'], ['--danger', 'danger'], ['--success', 'success'], ['--hover', 'hover'],
  ['--syn-keyword', 'keyword'], ['--syn-string', 'string'], ['--syn-number', 'number'], ['--syn-name', 'name'],
];

export const isThemeId = (objValue: unknown): objValue is ThemeId =>
  typeof objValue === 'string' && THEMES.some(objTheme => objTheme.id === objValue);

const objSystemDark = window.matchMedia('(prefers-color-scheme: dark)');
let strCurrent: ThemeId = 'system';

/** The host window: zoom is the browser's own, the native dialogs take the theme's colors. Absent in a plain browser (dev). */
function tellHost(objMessage: Record<string, unknown>) {
  (window as { chrome?: { webview?: { postMessage: (objValue: unknown) => void } } }).chrome?.webview?.postMessage(objMessage);
}

const hex = (strColor: string) => strColor.slice(1);

export function applyTheme(strTheme: ThemeId) {
  strCurrent = strTheme;
  const objPalette: Palette = strTheme === 'system' ? PALETTES[objSystemDark.matches ? 'dark' : 'light'] : PALETTES[strTheme];
  const objStyle = document.documentElement.style;
  // System: the stylesheet's own light / dark rules decide, nothing inline.
  for (const [strVar, strKey] of CSS_VARS) {
    if (strTheme === 'system') objStyle.removeProperty(strVar);
    else objStyle.setProperty(strVar, String(objPalette[strKey]));
  }
  if (strTheme === 'system') objStyle.removeProperty('color-scheme');
  else objStyle.setProperty('color-scheme', objPalette.dark ? 'dark' : 'light');

  monaco.editor.defineTheme('dbstudio', {
    base: objPalette.dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: hex(objPalette.keyword), fontStyle: 'bold' },
      { token: 'string', foreground: hex(objPalette.string) },
      { token: 'string.sql', foreground: hex(objPalette.string) }, // the base theme paints SQL strings pure red
      { token: 'number', foreground: hex(objPalette.number) },
      { token: 'predefined', foreground: hex(objPalette.func) }, // function calls
      { token: 'predefined.sql', foreground: hex(objPalette.func) },
      { token: 'comment', foreground: hex(objPalette.comment), fontStyle: 'italic' },
    ],
    colors: {
      'editor.background': objPalette.panel,
      'editor.foreground': objPalette.fg,
      'editor.lineHighlightBackground': objPalette.lineHl,
      'editor.selectionBackground': objPalette.select,
      'editorLineNumber.foreground': objPalette.gutter,
      'editorCursor.foreground': objPalette.fg,
      'editorWidget.background': objPalette.raised,
      'editorWidget.border': objPalette.line,
      'editorSuggestWidget.background': objPalette.raised,
      'editorSuggestWidget.border': objPalette.line,
      'editorSuggestWidget.foreground': objPalette.fg,
      'editorSuggestWidget.selectedBackground': objPalette.hover,
      'editorSuggestWidget.selectedForeground': objPalette.fg,
      'editorSuggestWidget.highlightForeground': objPalette.accent,
      'editorSuggestWidget.focusHighlightForeground': objPalette.accent,
      'input.background': objPalette.panel,
      'input.foreground': objPalette.fg,
      'input.border': objPalette.line,
      'focusBorder': objPalette.accent,
    },
  });
  monaco.editor.setTheme('dbstudio');

  tellHost({
    type: 'theme', dark: objPalette.dark, panel: objPalette.panel, bg: objPalette.bg, line: objPalette.line, fg: objPalette.fg,
    accent: objPalette.accent, accentFg: objPalette.accentFg, hover: objPalette.hover,
  });
}

objSystemDark.addEventListener('change', () => { if (strCurrent === 'system') applyTheme('system'); });

// ---- fonts ----

/** Empty value = the app's default stack. Only the fonts this PC has are offered (installedFonts). */
export const UI_FONTS = ['Segoe UI', 'Inter', 'Roboto', 'Calibri', 'Tahoma', 'Verdana', 'Arial', 'Trebuchet MS'];
export const CODE_FONTS = ['Cascadia Mono', 'Cascadia Code', 'Consolas', 'JetBrains Mono', 'Fira Code', 'Source Code Pro',
  'Lucida Console', 'Courier New'];

const UI_FALLBACK = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const CODE_FALLBACK = '"Cascadia Mono", "Cascadia Code", Consolas, monospace';

let strCodeFont = '';

/** A font is installed when text set in it measures differently from a generic family's. */
export function installedFonts(arrNames: string[]) {
  const objContext = document.createElement('canvas').getContext('2d');
  if (!objContext) return arrNames;
  const SAMPLE = 'mmmmmmmmmmlliWW@#0O';
  const width = (strFamily: string) => { objContext.font = `72px ${strFamily}`; return objContext.measureText(SAMPLE).width; };
  const arrGeneric = ['monospace', 'serif'];
  const arrBase = arrGeneric.map(width);
  return arrNames.filter(strName => arrGeneric.some((strGeneric, intIndex) => width(`"${strName}", ${strGeneric}`) !== arrBase[intIndex]));
}

const safeFont = (strName: string, arrKnown: string[]) => (arrKnown.includes(strName) ? strName : '');

/** fontFamily of every Monaco editor. */
export const codeFont = () => (strCodeFont ? `"${strCodeFont}", ${CODE_FALLBACK}` : CODE_FALLBACK);

export function applyFonts(strUi: string, strCode: string) {
  const strUiFont = safeFont(strUi, UI_FONTS);
  strCodeFont = safeFont(strCode, CODE_FONTS);
  const objStyle = document.documentElement.style;
  objStyle.setProperty('--ui-font', strUiFont ? `"${strUiFont}", ${UI_FALLBACK}` : UI_FALLBACK);
  objStyle.setProperty('--code-font', codeFont());
  for (const objEditor of monaco.editor.getEditors()) objEditor.updateOptions({ fontFamily: codeFont() });
  monaco.editor.remeasureFonts();
}

// ---- zoom ----

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

export const clampZoom = (decZoom: number) =>
  Number.isFinite(decZoom) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(decZoom * 10) / 10)) : 1;

/** The whole window, like a browser's zoom. */
export function applyZoom(decZoom: number) {
  tellHost({ type: 'zoom', value: clampZoom(decZoom) });
}

// ---- first paint ----

/** The host hands over the saved choices before the page loads, so the app never flashes its default look. */
const objSaved = (window as { __dbstudioUi?: Record<string, unknown> }).__dbstudioUi ?? {};
/** What the app starts with; App reads the settings file again and corrects these if they differ. */
export const INITIAL_LOOK = {
  theme: (isThemeId(objSaved.theme) ? objSaved.theme : 'system') as ThemeId,
  zoom: typeof objSaved.zoom === 'number' ? clampZoom(objSaved.zoom) : 1,
  uiFont: typeof objSaved.uiFont === 'string' ? objSaved.uiFont : '',
  codeFont: typeof objSaved.codeFont === 'string' ? objSaved.codeFont : '',
};
applyTheme(INITIAL_LOOK.theme);
applyFonts(INITIAL_LOOK.uiFont, INITIAL_LOOK.codeFont);
