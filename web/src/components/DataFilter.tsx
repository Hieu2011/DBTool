import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DbKind, ResultColumn } from '../types';
import { quoteIdent } from '../sql/identifiers';
import { IconClose, IconFilter } from './icons';

interface Props {
  /** The condition the grid is showing now ('' = every row). */
  strApplied: string;
  arrColumns: ResultColumn[];
  strKind: DbKind;
  boolBusy: boolean;
  onApply: (strFilter: string) => void;
}

/** back: how far the caret steps back into what was inserted (between the quotes / brackets). */
interface Item { label: string; insert: string; note?: string; back?: number }

const OPERATORS: Item[] = [
  { label: '=', insert: '= ' }, { label: '<>', insert: '<> ' }, { label: '>', insert: '> ' }, { label: '>=', insert: '>= ' },
  { label: '<', insert: '< ' }, { label: '<=', insert: '<= ' },
  { label: 'LIKE', insert: "LIKE '%%'", back: 2 }, { label: 'NOT LIKE', insert: "NOT LIKE '%%'", back: 2 },
  { label: 'IN', insert: 'IN ()', back: 1 }, { label: 'NOT IN', insert: 'NOT IN ()', back: 1 },
  { label: 'BETWEEN', insert: 'BETWEEN  AND ', back: 5 },
  { label: 'IS NULL', insert: 'IS NULL ' }, { label: 'IS NOT NULL', insert: 'IS NOT NULL ' },
];
const AFTER: Item[] = [
  { label: 'AND', insert: 'AND ' }, { label: 'OR', insert: 'OR ' }, { label: 'ORDER BY', insert: 'ORDER BY ' },
  { label: 'ASC', insert: 'ASC' }, { label: 'DESC', insert: 'DESC' },
];
const WORDS: Item[] = [{ label: 'NOT', insert: 'NOT ' }, { label: 'NULL', insert: 'NULL' }];
const ORACLE_VALUES: Item[] = [
  { label: 'SYSDATE', insert: 'SYSDATE', note: 'now' }, { label: 'TRUNC(SYSDATE)', insert: 'TRUNC(SYSDATE)', note: 'today 00:00' },
  { label: 'TO_DATE', insert: "TO_DATE('', 'YYYY-MM-DD')", back: 16, note: 'date from text' },
  { label: 'UPPER', insert: 'UPPER()', back: 1 }, { label: 'LOWER', insert: 'LOWER()', back: 1 }, { label: 'TRIM', insert: 'TRIM()', back: 1 },
  { label: 'NVL', insert: 'NVL(, )', back: 3 }, { label: 'ROWNUM', insert: 'ROWNUM ' },
];
const PG_VALUES: Item[] = [
  { label: 'now()', insert: 'now()', note: 'now' }, { label: 'current_date', insert: 'current_date', note: 'today' },
  { label: 'ILIKE', insert: "ILIKE '%%'", back: 2, note: 'LIKE, any case' },
  { label: 'upper', insert: 'upper()', back: 1 }, { label: 'lower', insert: 'lower()', back: 1 }, { label: 'trim', insert: 'trim()', back: 1 },
  { label: 'coalesce', insert: 'coalesce(, )', back: 3 }, { label: 'true', insert: 'true' }, { label: 'false', insert: 'false' },
];

const CHAR_W = 7.62; // Cascadia Mono 13px

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'IN', 'LIKE', 'ILIKE', 'BETWEEN', 'IS', 'NULL', 'ORDER', 'BY', 'ASC', 'DESC', 'EXISTS', 'SELECT', 'FROM',
  'WHERE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'TRUE', 'FALSE', 'ANY', 'ALL', 'ESCAPE', 'NULLS', 'FIRST', 'LAST', 'SIMILAR', 'TO']);
const TOKEN = /('(?:[^']|'')*'?)|("[^"]*"?)|(\d+(?:\.\d+)?)|([A-Za-z_][\w$#]*)|(\s+|.)/g;

/** The text cut into colored pieces, for the layer drawn under the (transparent) input. */
function colorize(strText: string, hsColumns: Set<string>): { text: string; color?: string; bold?: boolean }[] {
  const arrParts: { text: string; color?: string; bold?: boolean }[] = [];
  for (const arrMatch of strText.matchAll(TOKEN)) {
    const strPart = arrMatch[0];
    if (arrMatch[1]) arrParts.push({ text: strPart, color: 'var(--syn-string)' });
    else if (arrMatch[3]) arrParts.push({ text: strPart, color: 'var(--syn-number)' });
    else if (arrMatch[2] || arrMatch[4]) {
      const strName = strPart.replace(/"/g, '').toUpperCase();
      if (hsColumns.has(strName)) arrParts.push({ text: strPart, color: 'var(--syn-name)' });
      else if (arrMatch[4] && KEYWORDS.has(strName)) arrParts.push({ text: strPart, color: 'var(--syn-keyword)', bold: true });
      else arrParts.push({ text: strPart });
    } else arrParts.push({ text: strPart });
  }
  return arrParts;
}
const starts = (arrItems: Item[], strWord: string) => arrItems.filter(objItem => objItem.label.toUpperCase().startsWith(strWord));

/** What fits at the caret. auto: nothing typed yet, so the list is only an offer (Enter still applies the filter). */
function suggest(strBefore: string, arrColumns: Item[], arrValues: Item[]): { items: Item[]; word: string } {
  if ((strBefore.split("'").length - 1) % 2 === 1) return { items: [], word: '' }; // inside a string
  const strWord = /(?<![\w$#])[A-Za-z_][\w$#]*$/.exec(strBefore)?.[0] ?? '';
  if (!strWord && /[\w"')]$/.test(strBefore)) return { items: [], word: '' }; // right behind a number or a bracket
  const strRest = strBefore.slice(0, strBefore.length - strWord.length).trimEnd();
  const strUpper = strWord.toUpperCase();
  const strPrev = (/([A-Za-z_][\w$#]*|"[^"]+")$/.exec(strRest)?.[0] ?? '').replace(/"/g, '').toUpperCase();
  const columns = () => [
    ...starts(arrColumns, strUpper),
    ...arrColumns.filter(objItem => strUpper !== '' && !objItem.label.toUpperCase().startsWith(strUpper) && objItem.label.toUpperCase().includes(strUpper)),
  ];

  let arrItems: Item[];
  if (strPrev && arrColumns.some(objItem => objItem.label.toUpperCase() === strPrev) && !/\bORDER\s+BY\b[^()]*$/i.test(strRest))
    arrItems = starts(OPERATORS, strUpper);
  else if (strRest === '' || /(\b(AND|OR|NOT|BY|WHERE|WHEN|THEN|ELSE)|[(,])$/i.test(strRest))
    arrItems = strWord ? [...columns(), ...starts(arrValues, strUpper), ...starts(WORDS, strUpper)] : columns();
  else if (/([=<>!|+\-*/]|\b(LIKE|IN|BETWEEN|AND))$/i.test(strRest))
    arrItems = strWord ? [...columns(), ...starts(arrValues, strUpper), ...starts(WORDS, strUpper)] : [];
  else {
    arrItems = starts(AFTER, strUpper);
    if (strWord && arrItems.length === 0) arrItems = [...columns(), ...starts(arrValues, strUpper)];
  }
  // Fully typed already: nothing to offer.
  if (arrItems.length === 1 && arrItems[0].label.toUpperCase() === strUpper) arrItems = [];
  return { items: arrItems.slice(0, 60), word: strWord };
}

/** DBeaver-style filter line: the WHERE condition of the table's SELECT, typed with suggestions. Enter applies. */
export function DataFilter({ strApplied, arrColumns, strKind, boolBusy, onApply }: Props) {
  const [strText, setStrText] = useState(strApplied);
  const [intCaret, setIntCaret] = useState(strApplied.length);
  const [boolOpen, setBoolOpen] = useState(false);
  const [intActive, setIntActive] = useState(-1);
  const [objBox, setObjBox] = useState<{ left: number; top: number } | null>(null);
  const refInput = useRef<HTMLInputElement>(null);
  const refList = useRef<HTMLDivElement>(null);
  const refPaint = useRef<HTMLSpanElement>(null);
  const refCaretNext = useRef<number | null>(null); // where the caret goes once the accepted text is in the box

  useEffect(() => { setStrText(strApplied); }, [strApplied]);

  const arrColumnItems = useMemo<Item[]>(
    () => arrColumns.map(objColumn => ({ label: objColumn.name, insert: `${quoteIdent(objColumn.name, strKind)} `, note: objColumn.dataType })),
    [arrColumns, strKind]);
  const objSuggest = useMemo(
    () => suggest(strText.slice(0, intCaret), arrColumnItems, strKind === 'Oracle' ? ORACLE_VALUES : PG_VALUES),
    [strText, intCaret, arrColumnItems, strKind]);
  const arrItems = boolOpen ? objSuggest.items : [];
  const arrParts = useMemo(
    () => colorize(strText, new Set(arrColumns.map(objColumn => objColumn.name.toUpperCase()))),
    [strText, arrColumns]);
  // The colored layer follows the input when a long condition scrolls sideways.
  const syncScroll = () => { if (refPaint.current) refPaint.current.style.transform = `translateX(${-(refInput.current?.scrollLeft ?? 0)}px)`; };
  useLayoutEffect(syncScroll);

  // A typed word selects its best match; an offer after a space selects nothing, so Enter still applies.
  useEffect(() => { setIntActive(objSuggest.word ? 0 : -1); }, [objSuggest]);

  // The list hangs under the caret, outside the toolbar (its ancestors clip).
  useLayoutEffect(() => {
    if (arrItems.length === 0 || !refInput.current) { setObjBox(null); return; }
    const objRect = refInput.current.getBoundingClientRect();
    const intLeft = objRect.left + (intCaret - objSuggest.word.length) * CHAR_W - refInput.current.scrollLeft;
    setObjBox({ left: Math.max(objRect.left, Math.min(intLeft, objRect.right - 260, window.innerWidth - 300)), top: objRect.bottom + 2 });
  }, [arrItems.length, intCaret, objSuggest.word.length]);

  useEffect(() => { refList.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [intActive]);

  const accept = (objItem: Item) => {
    const intStart = intCaret - objSuggest.word.length;
    const intNext = intStart + objItem.insert.length - (objItem.back ?? 0);
    setStrText(strText.slice(0, intStart) + objItem.insert + strText.slice(intCaret));
    setIntCaret(intNext);
    setBoolOpen(true);
    refCaretNext.current = intNext;
  };
  // After the commit, not in a frame callback: a covered window gets no frames.
  useLayoutEffect(() => {
    if (refCaretNext.current === null) return;
    refInput.current?.setSelectionRange(refCaretNext.current, refCaretNext.current);
    refCaretNext.current = null;
  }, [strText]);

  const apply = (strNext: string) => {
    setBoolOpen(false);
    onApply(strNext.trim().replace(/;+\s*$/, ''));
  };

  const boolChanged = strText.trim() !== strApplied;

  return (
    <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-3">
      <span className={`flex shrink-0 items-center gap-1 text-xs font-semibold ${strApplied ? 'text-accent' : 'text-muted'}`}>
        <IconFilter intSize={13} />WHERE
      </span>
      {/* The input's own text is transparent: the colored copy under it is what shows. */}
      {/* The frame is this div's: an input with padding of its own reports a scrollLeft that is off by that padding. */}
      <div className={`relative h-6 min-w-0 flex-1 rounded border bg-raised px-2 focus-within:border-accent ${strApplied ? 'border-accent' : 'border-line'}`}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-2 right-2 flex items-center overflow-hidden whitespace-pre font-mono text-[13px]">
        <span ref={refPaint} className="inline-block">
          {arrParts.map((objPart, intIndex) => (
            <span key={intIndex} style={objPart.color ? { color: objPart.color } : undefined} className={objPart.bold ? 'font-bold' : undefined}>{objPart.text}</span>
          ))}
        </span>
      </div>
      <input ref={refInput} value={strText} onScroll={syncScroll} spellCheck={false} autoComplete="off" aria-label="Filter rows: SQL condition"
        placeholder={strKind === 'Oracle' ? "STATUS = 1 AND NAME LIKE '%abc%'  (Enter to apply, Ctrl+Space for suggestions)" : "status = 1 AND name ILIKE '%abc%'  (Enter to apply, Ctrl+Space for suggestions)"}
        title="A SQL condition on this table's columns; ORDER BY is allowed too. Enter applies it, an empty line shows every row."
        onChange={objEvent => { setStrText(objEvent.target.value); setIntCaret(objEvent.target.selectionStart ?? objEvent.target.value.length); setBoolOpen(true); }}
        onSelect={objEvent => setIntCaret(objEvent.currentTarget.selectionStart ?? 0)}
        onFocus={() => setBoolOpen(true)}
        onBlur={() => setBoolOpen(false)}
        onKeyDown={objEvent => {
          if (objEvent.key === ' ' && objEvent.ctrlKey) { setBoolOpen(true); setIntActive(0); objEvent.preventDefault(); return; }
          if (arrItems.length > 0) {
            if (objEvent.key === 'ArrowDown') { setIntActive(intPrev => (intPrev + 1) % arrItems.length); objEvent.preventDefault(); return; }
            if (objEvent.key === 'ArrowUp') { setIntActive(intPrev => (intPrev <= 0 ? arrItems.length - 1 : intPrev - 1)); objEvent.preventDefault(); return; }
            if ((objEvent.key === 'Enter' || objEvent.key === 'Tab') && intActive >= 0) { accept(arrItems[intActive]); objEvent.preventDefault(); return; }
            if (objEvent.key === 'Tab') { accept(arrItems[0]); objEvent.preventDefault(); return; }
            if (objEvent.key === 'Escape') { setBoolOpen(false); objEvent.preventDefault(); return; }
          }
          if (objEvent.key === 'Enter') apply(strText);
          else if (objEvent.key === 'Escape') { setStrText(strApplied); setBoolOpen(false); }
        }}
        className="relative block h-full w-full border-0 bg-transparent p-0 font-mono text-[13px] text-transparent caret-fg placeholder:text-muted/70"
        style={{ outline: 'none' }} /* the app-wide :focus-visible ring is not in a layer; the frame shows the focus */ />
      </div>
      {(strText || strApplied) && (
        <button className="icon-btn icon-btn-sm shrink-0" aria-label="Clear filter" title="Clear the filter: show every row"
          onClick={() => { setStrText(''); apply(''); }}>
          <IconClose intSize={13} />
        </button>
      )}
      <button className={`btn h-6 shrink-0 px-2 ${boolChanged ? 'btn-primary' : ''}`} disabled={boolBusy} onClick={() => apply(strText)}
        title="Read the rows that match (Enter)">Apply</button>

      {objBox && arrItems.length > 0 && (
        <div ref={refList} role="listbox" style={{ left: objBox.left, top: objBox.top }}
          className="fixed z-50 max-h-64 w-[260px] overflow-auto rounded-md border border-line bg-panel py-1 text-xs shadow-2xl">
          {arrItems.map((objItem, intIndex) => (
            // mousedown, not click: the input must keep the focus
            <div key={`${objItem.label}|${objItem.insert}`} role="option" aria-selected={intIndex === intActive}
              onMouseDown={objEvent => { objEvent.preventDefault(); accept(objItem); }}
              className={`flex cursor-pointer items-center gap-2 px-2.5 py-1 ${intIndex === intActive ? 'bg-accent text-accent-fg' : 'hover:bg-hover'}`}>
              <span className="min-w-0 flex-1 truncate font-mono">{objItem.label}</span>
              {objItem.note && <span className={`shrink-0 text-[11px] ${intIndex === intActive ? '' : 'text-muted'}`}>{objItem.note}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
