/**
 * Folding for query editors: every statement that spans two or more lines folds as one group,
 * a SELECT that starts a line folds its whole query, and indentation blocks still fold on their own.
 * Other models (DDL viewer) return null and keep Monaco's indentation folding.
 */
import type * as Monaco from 'monaco-editor/editor/editor.api.js';
import { splitStatements } from './statements';

/** 1-based, inclusive lines. */
export interface Fold { start: number; end: number }

const hsModels =new WeakSet<Monaco.editor.ITextModel>();

/** Turns statement folding on for a model. */
export function foldByStatement(objModel: Monaco.editor.ITextModel) {
  hsModels.add(objModel);
}

/** Line pairs (1-based, inclusive) of the statements worth folding. */
export function statementFolds(strSql: string, strDialect: 'pgsql' | 'oracle', lineOf: (intOffset: number) => number) {
  const arrFolds: Fold[] = [];
  let intLastEnd = 0;
  for (const objStatement of splitStatements(strSql, strDialect)) {
    const strLast = strSql[objStatement.stop - 1];
    const boolTerminated = objStatement.stop > objStatement.end && (strLast === ';' || strLast === '/');
    const intStart = lineOf(objStatement.start);
    const intEnd = lineOf(boolTerminated ? objStatement.stop - 1 : objStatement.end - 1);
    // Ranges must not share a line: `select 1; select` + next line keeps only the first.
    if (intEnd > intStart && intStart > intLastEnd) {
      arrFolds.push({ start: intStart, end: intEnd });
      intLastEnd = intEnd;
    }
  }
  return arrFolds;
}

/** Indentation blocks: a line folds the deeper-indented lines under it. Blank lines never end a block. */
export function indentFolds(strSql: string, intTabSize: number) {
  const arrFolds: Fold[] = [];
  const arrOpen: { indent: number; line: number }[] = [];
  let intLastCode = 0;
  const closeTo = (intIndent: number) => {
    while (arrOpen.length && arrOpen[arrOpen.length - 1].indent >= intIndent) {
      const objOpen = arrOpen.pop()!;
      if (intLastCode > objOpen.line) arrFolds.push({ start: objOpen.line, end: intLastCode });
    }
  };

  strSql.split('\n').forEach((strLine, intIndex) => {
    if (!strLine.trim()) return;
    let intIndent = 0;
    for (const strChar of strLine) {
      if (strChar === ' ') intIndent++;
      else if (strChar === '\t') intIndent += intTabSize - (intIndent % intTabSize);
      else break;
    }
    closeTo(intIndent);
    arrOpen.push({ indent: intIndent, line: intIndex + 1 });
    intLastCode = intIndex + 1;
  });
  closeTo(0);
  return arrFolds;
}

/** A query that starts a line: folds up to its closing paren, the next query beside it, or the statement's end. */
export interface QueryFold extends Fold { sibling: boolean }

const QUERY_START = /^select$/i;
const QUERY_BREAK = /^(select|union|intersect|minus|except)$/i;

/** Folds of every SELECT that is the first word of its line, subqueries included. */
export function queryFolds(strSql: string) {
  const arrFolds: QueryFold[] = [];
  const arrOpen: { line: number; depth: number }[] = [];
  let [intLine, intDepth, intLastCode, intCodeLine] = [1, 0, 0, 0];
  const close = (intMinDepth: number, intEnd: number, boolSibling: boolean) => {
    while (arrOpen.length && arrOpen[arrOpen.length - 1].depth >= intMinDepth) {
      const objOpen = arrOpen.pop()!;
      if (intEnd > objOpen.line) arrFolds.push({ start: objOpen.line, end: intEnd, sibling: boolSibling });
    }
  };
  // Marks the line as having code; true when this is its first token.
  const code = () => {
    const boolFirst = intCodeLine !== intLine;
    if (boolFirst) { intLastCode = intCodeLine; intCodeLine = intLine; }
    return boolFirst;
  };

  for (let intAt = 0; intAt < strSql.length; intAt++) {
    const strChar = strSql[intAt];
    if (strChar === '\n') { intLine++; continue; }
    if (strChar === ' ' || strChar === '\t' || strChar === '\r') continue;
    if (strChar === '-' && strSql[intAt + 1] === '-') {
      const intStop = strSql.indexOf('\n', intAt);
      intAt = (intStop < 0 ? strSql.length : intStop) - 1;
      continue;
    }
    if (strChar === '/' && strSql[intAt + 1] === '*') {
      const intStop = strSql.indexOf('*/', intAt + 2);
      const intNext = intStop < 0 ? strSql.length : intStop + 2;
      for (let intSkip = intAt; intSkip < intNext; intSkip++) if (strSql[intSkip] === '\n') intLine++;
      intAt = intNext - 1;
      continue;
    }
    const boolFirst = code();
    if (strChar === "'" || strChar === '"') {
      let intStop = intAt + 1;
      while (intStop < strSql.length && strSql[intStop] !== strChar) { if (strSql[intStop] === '\n') intLine++; intStop++; }
      intAt = intStop;
      intCodeLine = intLine;
    } else if (strChar === '(') intDepth++;
    else if (strChar === ')') {
      // A paren alone at the start of its line stays visible under the folded query.
      close(intDepth, boolFirst ? intLastCode : intLine, false);
      intDepth = Math.max(0, intDepth - 1);
    } else if (strChar === ';') close(intDepth, intLine, false);
    else if (/[A-Za-z_]/.test(strChar)) {
      let intStop = intAt + 1;
      while (intStop < strSql.length && /[\w$#]/.test(strSql[intStop])) intStop++;
      const strWord = strSql.slice(intAt, intStop);
      intAt = intStop - 1;
      if (boolFirst && QUERY_BREAK.test(strWord)) {
        const boolQuery = QUERY_START.test(strWord);
        if (arrOpen.length && arrOpen[arrOpen.length - 1].depth === intDepth) close(intDepth, intLastCode, boolQuery);
        if (boolQuery) arrOpen.push({ line: intLine, depth: intDepth });
      }
    }
  }
  close(0, intCodeLine, false);
  return arrFolds;
}

/** Statement folds, the queries inside them, and the indentation blocks that fit inside (or between) both. */
export function mergeFolds(arrStatements: Fold[], arrIndents: Fold[], arrQueries: QueryFold[] = []) {
  // Several queries in one statement (no semicolon between them): the first line folds its own query, not all of them.
  const arrOuter = arrStatements.filter(objFold => !arrQueries.some(objQuery => objQuery.sibling && objQuery.start === objFold.start));
  const arrInner = arrQueries.filter(objQuery => !arrOuter.some(objFold => objFold.start === objQuery.start))
    .map(objQuery => {
      const objOwner = arrOuter.find(objFold => objQuery.start >= objFold.start && objQuery.start <= objFold.end);
      return { start: objQuery.start, end: objOwner ? Math.min(objQuery.end, objOwner.end) : objQuery.end };
    })
    .filter(objFold => objFold.end > objFold.start);
  if (arrInner.length) {
    // Innermost owner first, so an indentation block is cut at the query it sits in.
    arrStatements = [...arrOuter, ...arrInner].sort((objA, objB) => (objA.end - objA.start) - (objB.end - objB.start));
  }
  const arrFolds = [...arrStatements];
  for (const objIndent of arrIndents) {
    const objOwner = arrStatements.find(objFold => objIndent.start >= objFold.start && objIndent.start <= objFold.end);
    let intEnd = objIndent.end;
    if (objOwner) {
      // The statement's own first line already has its fold.
      if (objIndent.start === objOwner.start) continue;
      intEnd = Math.min(intEnd, objOwner.end);
    } else {
      const intNext = Math.min(...arrStatements.filter(objFold => objFold.start > objIndent.start).map(objFold => objFold.start));
      if (Number.isFinite(intNext)) intEnd = Math.min(intEnd, intNext - 1);
    }
    if (intEnd > objIndent.start) arrFolds.push({ start: objIndent.start, end: intEnd });
  }
  return arrFolds.sort((objA, objB) => objA.start - objB.start || objB.end - objA.end);
}

/** Fold ranges of a statement-folded model; null for any other model. */
function foldsOf(objModel: Monaco.editor.ITextModel) {
  if (!hsModels.has(objModel)) return null;
  const strSql = objModel.getValue();
  const strLanguage = objModel.getLanguageId();
  const arrStatements = statementFolds(
    strSql,
    strLanguage === 'pgsql' ? 'pgsql' : 'oracle',
    intOffset => objModel.getPositionAt(intOffset).lineNumber,
  );
  const boolSql = strLanguage === 'pgsql' || strLanguage === 'sql';
  return mergeFolds(arrStatements, indentFolds(strSql, objModel.getOptions().tabSize), boolSql ? queryFolds(strSql) : []);
}

/** Where a semicolon belongs when the folded group is a SELECT / WITH query that has none: after its last code. Null otherwise. */
function semicolonSpot(objModel: Monaco.editor.ITextModel, objFold: Fold): { lineNumber: number; column: number } | null {
  const strLanguage = objModel.getLanguageId();
  if (strLanguage !== 'pgsql' && strLanguage !== 'sql') return null;
  const strSql = objModel.getValue();
  const objStatement = splitStatements(strSql, strLanguage === 'pgsql' ? 'pgsql' : 'oracle')
    .find(objItem => objModel.getPositionAt(objItem.start).lineNumber === objFold.start);
  if (!objStatement || !/^(select|with)\b/i.test(strSql.slice(objStatement.start))) return null;
  const objEnd = objModel.getPositionAt(objStatement.end);
  if (objEnd.lineNumber <= objFold.end) {
    const strLast = strSql[objStatement.stop - 1];
    const boolTerminated = objStatement.stop > objStatement.end && (strLast === ';' || strLast === '/');
    return boolTerminated || objEnd.lineNumber < objFold.end ? null : { lineNumber: objEnd.lineNumber, column: objEnd.column };
  }
  // Several queries with nothing between them: the group is the first one and ends before the next.
  const strLine = objModel.getLineContent(objFold.end).replace(/\s*--.*$/, '').trimEnd();
  return strLine && !strLine.endsWith(';') ? { lineNumber: objFold.end, column: strLine.length + 1 } : null;
}

/**
 * Folding a group with its arrow puts the caret after the dots of the folded line; typing there
 * continues at the real end of the group (which opens it), not at the end of its first line.
 * Unfolding a group puts the cursor back where it was inside it.
 */
export function attachFoldCursor(objEditor: Monaco.editor.IStandaloneCodeEditor) {
  const dicSaved = new Map<number, Monaco.Position>();
  let intExpand = 0;
  let intCollapse = 0;
  // Width of the folded-line dots (Monaco draws them after the line end, so the caret sits before them).
  const dotsWidth = (elHost: HTMLElement) => {
    const objStyle = getComputedStyle(elHost.querySelector('.view-lines') ?? elHost);
    const objCanvas = document.createElement('canvas').getContext('2d');
    if (!objCanvas) return 0;
    objCanvas.font = objStyle.fontSize + ' ' + objStyle.fontFamily;
    return Math.ceil(objCanvas.measureText('\u22EF').width + parseFloat(objStyle.fontSize) * 0.4);
  };
  // A caret at the end of a folded line is drawn after the dots, not between the text and them.
  const placeCaret = () => {
    const elHost = objEditor.getDomNode();
    const objModel = objEditor.getModel();
    const arrSelections = objEditor.getSelections() ?? [];
    if (!elHost || !objModel) return;
    const objAt = arrSelections.length === 1 && arrSelections[0].isEmpty() ? arrSelections[0].getPosition() : null;
    const boolAfter = !!objAt && objAt.column === objModel.getLineMaxColumn(objAt.lineNumber)
      && (objEditor.getLineDecorations(objAt.lineNumber) ?? []).some(objItem => objItem.options.afterContentClassName === 'inline-folded');
    if (boolAfter) elHost.style.setProperty('--fold-dots', dotsWidth(elHost) + 'px');
    elHost.classList.toggle('caret-after-fold', boolAfter);
  };
  // The caret after the dots stands for the end of the folded group.
  const toGroupEnd = () => {
    const objModel = objEditor.getModel();
    const objAt = objEditor.getPosition();
    if (!objModel || !objAt || !objEditor.getDomNode()?.classList.contains('caret-after-fold')) return;
    const objFold = foldsOf(objModel)?.find(objItem => objItem.start === objAt.lineNumber);
    if (!objFold || objFold.end > objModel.getLineCount()) return;
    objEditor.setPosition({ lineNumber: objFold.end, column: objModel.getLineMaxColumn(objFold.end) });
  };
  /** Adds an empty line after the folded group the caret stands behind and goes there. False when the caret is elsewhere. */
  const lineUnderGroup = () => {
    const objModel = objEditor.getModel();
    const objAt = objEditor.getPosition();
    if (!objModel || !objAt || !objEditor.getDomNode()?.classList.contains('caret-after-fold')) return false;
    const objFold = foldsOf(objModel)?.find(objItem => objItem.start === objAt.lineNumber);
    if (!objFold || objFold.end > objModel.getLineCount()) return false;
    // Written outside the hidden lines when there is a line below, so the group has no reason to open.
    const boolLast = objFold.end === objModel.getLineCount();
    const intColumn = boolLast ? objModel.getLineMaxColumn(objFold.end) : 1;
    const intLine = boolLast ? objFold.end : objFold.end + 1;
    const at = (intAtLine: number, intAtColumn: number) => ({ startLineNumber: intAtLine, startColumn: intAtColumn, endLineNumber: intAtLine, endColumn: intAtColumn });
    // A finished query that was left without its semicolon gets one (anh, 2026-12-02).
    const objSpot = semicolonSpot(objModel, objFold);
    const boolSameSpot = !!objSpot && objSpot.lineNumber === intLine && objSpot.column === intColumn;
    objEditor.pushUndoStop();
    objEditor.executeEdits('dbstudio.fold', [
      ...(objSpot && !boolSameSpot ? [{ range: at(objSpot.lineNumber, objSpot.column), text: ';' }] : []),
      { range: at(intLine, intColumn), text: (boolSameSpot ? ';' : '') + objModel.getEOL() },
    ]);
    objEditor.setPosition({ lineNumber: objFold.end + 1, column: 1 });
    objEditor.pushUndoStop();
    // An edit on the hidden last line (end of the file, or the added semicolon) makes Monaco open the group: fold it again.
    if (boolLast || objSpot) window.setTimeout(() => objEditor.trigger('dbstudio.fold', 'editor.fold', { selectionLines: [objFold.start - 1] }), 300);
    return true;
  };
  const arrSubs = [
    objEditor.onKeyDown(objEvent => {
      const objKey = objEvent.browserEvent;
      const boolCommand = objKey.ctrlKey || objKey.metaKey;
      // Enter after the dots: a new line under the folded group, which stays folded.
      if (objKey.key === 'Enter' && !boolCommand && !objKey.altKey && !objKey.shiftKey && lineUnderGroup()) {
        objEvent.preventDefault();
        objEvent.stopPropagation();
        return;
      }
      const boolEdit = boolCommand
        ? objKey.key.toLowerCase() === 'v' && !objKey.altKey
        : !objKey.altKey && (objKey.key.length === 1 || ['Enter', 'Backspace', 'Tab', 'Process'].includes(objKey.key));
      if (boolEdit) toGroupEnd();
    }),
    objEditor.onDidCompositionStart(toGroupEnd),
    objEditor.onDidChangeCursorSelection(placeCaret),
    objEditor.onDidChangeModelDecorations(placeCaret),
    objEditor.onDidChangeModelContent(() => dicSaved.clear()),
    objEditor.onMouseDown(objEvent => {
      intExpand = 0;
      intCollapse = 0;
      const intLine = objEvent.target.position?.lineNumber;
      const elTarget = objEvent.target.element;
      const objModel = objEditor.getModel();
      if (!intLine || !elTarget || !objModel) return;
      if (elTarget.classList.contains('codicon-folding-collapsed') || elTarget.classList.contains('inline-folded')) intExpand = intLine;
      else if (elTarget.classList.contains('codicon-folding-expanded')) {
        intCollapse = intLine;
        const objAt = objEditor.getPosition();
        const objFold = foldsOf(objModel)?.find(objItem => objItem.start === intLine);
        if (objAt && objFold && objAt.lineNumber > objFold.start && objAt.lineNumber <= objFold.end) dicSaved.set(intLine, objAt);
        else dicSaved.delete(intLine);
      }
    }),
    objEditor.onMouseUp(() => {
      const intFolded = intCollapse;
      intCollapse = 0;
      if (intFolded) {
        // The fold toggles after this event.
        window.setTimeout(() => {
          const objModel = objEditor.getModel();
          if (!objModel || intFolded > objModel.getLineCount()) return;
          const boolFolded = (objEditor.getLineDecorations(intFolded) ?? []).some(objItem => objItem.options.afterContentClassName === 'inline-folded');
          if (!boolFolded) return;
          objEditor.setPosition({ lineNumber: intFolded, column: objModel.getLineMaxColumn(intFolded) });
          objEditor.focus();
        }, 60);
        return;
      }
      const intLine = intExpand;
      intExpand = 0;
      const objSaved = dicSaved.get(intLine);
      if (!objSaved) return;
      dicSaved.delete(intLine);
      // The fold toggles after this event.
      window.setTimeout(() => {
        const objAt = objEditor.getPosition();
        const objModel = objEditor.getModel();
        if (!objAt || !objModel || objAt.lineNumber !== intLine || !objEditor.getSelection()?.isEmpty()) return;
        if (objSaved.lineNumber <= objModel.getLineCount()) objEditor.setPosition(objSaved);
      }, 60);
    }),
  ];
  return () => arrSubs.forEach(objSub => objSub.dispose());
}

let boolRegistered = false;

export function registerSqlFolding(objMonaco: typeof Monaco) {
  if (boolRegistered) return;
  boolRegistered = true;

  const objProvider: Monaco.languages.FoldingRangeProvider = {
    provideFoldingRanges(objModel) {
      return foldsOf(objModel);
    },
  };

  objMonaco.languages.registerFoldingRangeProvider('pgsql', objProvider);
  objMonaco.languages.registerFoldingRangeProvider('sql', objProvider);
}
