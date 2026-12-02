/**
 * Enter at the end of a SELECT / WITH query that looks finished adds its missing semicolon (anh, 2026-12-02).
 * Typing a clause keyword on the next line (WHERE, AND, ORDER…) takes the semicolon back.
 */
import type * as Monaco from 'monaco-editor/editor/editor.api.js';
import { splitStatements } from './statements';

// A query ending with one of these is still being written.
const DANGLING = new Set(('select from where and or not on join inner left right full outer cross natural by group order having union all '
  + 'intersect minus except as in like ilike between is case when then else distinct into with limit offset exists any some using over '
  + 'partition connect start prior fetch for').split(' '));
// First word of the next line that continues the query above.
const CONTINUES = new Set(('from where and or on join inner left right full outer cross natural group order having union intersect minus '
  + 'except limit offset fetch for connect start window using as into').split(' '));
// First word of what may follow a finished query.
const STARTS = new Set(('select with insert update delete merge create alter drop truncate begin declare call exec execute grant revoke '
  + 'comment explain commit rollback set show do analyze vacuum lock savepoint').split(' '));

interface Scan { end: number; depth: number; from: boolean; word: string; char: string; open: boolean }

/** Reads code only: end of the last code character, paren depth, top-level FROM, last word / character. */
function scan(strSql: string): Scan {
  const objScan: Scan = { end: 0, depth: 0, from: false, word: '', char: '', open: false };
  for (let intAt = 0; intAt < strSql.length; intAt++) {
    const strChar = strSql[intAt];
    if (/\s/.test(strChar)) continue;
    if (strChar === '-' && strSql[intAt + 1] === '-') {
      const intStop = strSql.indexOf('\n', intAt);
      if (intStop < 0) break;
      intAt = intStop;
      continue;
    }
    if (strChar === '/' && strSql[intAt + 1] === '*') {
      const intStop = strSql.indexOf('*/', intAt + 2);
      if (intStop < 0) { objScan.open = true; break; }
      intAt = intStop + 1;
      continue;
    }
    objScan.word = '';
    if (strChar === "'" || strChar === '"') {
      const intStop = strSql.indexOf(strChar, intAt + 1);
      if (intStop < 0) { objScan.open = true; break; }
      intAt = intStop;
    } else if (strChar === '(') objScan.depth++;
    else if (strChar === ')') objScan.depth--;
    else if (/[A-Za-z_]/.test(strChar)) {
      let intStop = intAt + 1;
      while (intStop < strSql.length && /[\w$#]/.test(strSql[intStop])) intStop++;
      objScan.word = strSql.slice(intAt, intStop).toLowerCase();
      if (objScan.word === 'from' && objScan.depth === 0) objScan.from = true;
      intAt = intStop - 1;
    }
    objScan.char = strSql[intAt];
    objScan.end = intAt + 1;
  }
  return objScan;
}

/** First word of the code in the text, lower case; '' when the code starts with something else or there is none. */
function firstWord(strSql: string) {
  const strCode = strSql.replace(/^(\s+|--[^\n]*|\/\*[\s\S]*?\*\/)+/, '');
  return { word: /^[A-Za-z_]+/.exec(strCode)?.[0].toLowerCase() ?? '', empty: !strCode, length: strSql.length - strCode.length };
}

/** Offset where the query that ends right before `intOffset` misses its semicolon; -1 when it is not a finished query. */
export function missingSemicolon(strSql: string, strDialect: 'pgsql' | 'oracle', intOffset: number) {
  const objStatement = splitStatements(strSql, strDialect).filter(objItem => objItem.start < intOffset).pop();
  if (!objStatement || !/^(select|with)\b/i.test(strSql.slice(objStatement.start))) return -1;
  const objScan = scan(strSql.slice(objStatement.start, intOffset));
  if (objScan.open || objScan.depth !== 0 || !objScan.from) return -1;
  if (DANGLING.has(objScan.word) || (!objScan.word && !/[\w$#)'"\]]/.test(objScan.char))) return -1;
  const objNext = firstWord(strSql.slice(intOffset));
  if (!objNext.empty && !STARTS.has(objNext.word)) return -1;
  return objStatement.start + objScan.end;
}

export function attachAutoSemicolon(objEditor: Monaco.editor.IStandaloneCodeEditor) {
  const objAdded = objEditor.createDecorationsCollection();
  let boolOwn = false;
  const edit = (objRange: Monaco.IRange, strText: string) => {
    boolOwn = true;
    objEditor.pushUndoStop();
    objEditor.executeEdits('dbstudio.semicolon', [{ range: objRange, text: strText }]);
    objEditor.pushUndoStop();
    boolOwn = false;
  };
  // The added semicolon goes away when the next line turns out to continue the query.
  const review = () => {
    const objModel = objEditor.getModel();
    const objRange = objAdded.getRange(0);
    if (!objModel || !objRange) return;
    if (objModel.getValueInRange(objRange) !== ';') { objAdded.clear(); return; }
    const intFrom = objModel.getOffsetAt(objRange.getEndPosition());
    const objNext = firstWord(objModel.getValue().slice(intFrom));
    if (objNext.empty) return;
    const objAt = objEditor.getPosition();
    // Still typing that word.
    if (objNext.word && objAt && objModel.getOffsetAt(objAt) === intFrom + objNext.length + objNext.word.length) return;
    objAdded.clear();
    if (CONTINUES.has(objNext.word)) edit(objRange, '');
  };
  const objSub = objEditor.onDidChangeModelContent(objEvent => {
    if (boolOwn) return;
    const objModel = objEditor.getModel();
    if (!objModel) return;
    if (objEvent.isFlush) { objAdded.clear(); return; }
    if (objAdded.length) window.setTimeout(review, 0);
    const strLanguage = objModel.getLanguageId();
    if (objEvent.isUndoing || objEvent.isRedoing || (strLanguage !== 'pgsql' && strLanguage !== 'sql')) return;
    // One plain Enter.
    const objChange = objEvent.changes[0];
    if (objEvent.changes.length !== 1 || objChange.rangeLength !== 0 || !/^\r?\n[ \t]*$/.test(objChange.text)) return;
    const intSpot = missingSemicolon(objModel.getValue(), strLanguage === 'pgsql' ? 'pgsql' : 'oracle', objChange.rangeOffset);
    if (intSpot < 0) return;
    const objSpot = objModel.getPositionAt(intSpot);
    // Only from the query's last line.
    if (objSpot.lineNumber !== objChange.range.startLineNumber) return;
    const intVersion = objModel.getVersionId();
    window.setTimeout(() => {
      if (objEditor.getModel() !== objModel || objModel.getVersionId() !== intVersion) return;
      const objRange = { startLineNumber: objSpot.lineNumber, startColumn: objSpot.column, endLineNumber: objSpot.lineNumber, endColumn: objSpot.column };
      edit(objRange, ';');
      objAdded.set([{ range: { ...objRange, endColumn: objSpot.column + 1 }, options: { stickiness: 1 } }]);
    }, 0);
  });
  return () => { objSub.dispose(); objAdded.clear(); };
}
