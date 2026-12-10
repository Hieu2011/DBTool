/**
 * Reads a procedure's / function's code: its parameters (with defaults) and its body.
 * Text only, no parser: used to prefill the Execute form and to build a copy of the body
 * with sample values in place of the parameters. Imports nothing, so node can run it.
 */
export interface SourceParameter {
  name: string;
  mode: 'IN' | 'OUT' | 'INOUT';
  /** Type as written (may be TABLE.COLUMN%TYPE). */
  type: string;
  /** Default expression as written. */
  defaultSql?: string;
}

export interface RoutineSource { parameters: SourceParameter[]; declarations: string; body: string }

interface Token { kind: 'word' | 'string' | 'comment' | 'number' | 'symbol'; text: string; start: number; end: number }

const WORD = /[A-Za-z_\u0080-￿][\w$#\u0080-￿]*/y;
const NUMBER = /\d[\w.]*/y;
const DOLLAR_TAG = /\$(?:[A-Za-z_][\w]*)?\$/y;

function tokenize(strSql: string, boolPg: boolean): Token[] {
  const arrTokens: Token[] = [];
  const add = (strKind: Token['kind'], intStart: number, intEnd: number) => {
    arrTokens.push({ kind: strKind, text: strSql.slice(intStart, intEnd), start: intStart, end: intEnd });
    return intEnd;
  };
  const quoted = (intOpen: number, strQuote: string) => {
    let intPos = intOpen + 1;
    while (intPos < strSql.length) {
      if (strSql[intPos] !== strQuote) intPos++;
      else if (strSql[intPos + 1] === strQuote) intPos += 2;
      else return intPos + 1;
    }
    return strSql.length;
  };

  let intPos = 0;
  while (intPos < strSql.length) {
    const strChar = strSql[intPos];
    const strNext = strSql[intPos + 1];
    if (/\s/.test(strChar)) { intPos++; continue; }
    if (strChar === '-' && strNext === '-') {
      const intEol = strSql.indexOf('\n', intPos);
      intPos = add('comment', intPos, intEol < 0 ? strSql.length : intEol);
      continue;
    }
    if (strChar === '/' && strNext === '*') {
      const intClose = strSql.indexOf('*/', intPos + 2);
      intPos = add('comment', intPos, intClose < 0 ? strSql.length : intClose + 2);
      continue;
    }
    if (strChar === "'") { intPos = add('string', intPos, quoted(intPos, "'")); continue; }
    if (strChar === '"') { intPos = add('word', intPos, quoted(intPos, '"')); continue; }
    if (boolPg && strChar === '$') {
      DOLLAR_TAG.lastIndex = intPos;
      const arrTag = DOLLAR_TAG.exec(strSql);
      if (arrTag) {
        const intClose = strSql.indexOf(arrTag[0], intPos + arrTag[0].length);
        intPos = add('string', intPos, intClose < 0 ? strSql.length : intClose + arrTag[0].length);
        continue;
      }
    }
    WORD.lastIndex = intPos;
    const arrWord = WORD.exec(strSql);
    if (arrWord) { intPos = add('word', intPos, intPos + arrWord[0].length); continue; }
    NUMBER.lastIndex = intPos;
    const arrNumber = NUMBER.exec(strSql);
    if (arrNumber) { intPos = add('number', intPos, intPos + arrNumber[0].length); continue; }
    intPos = add('symbol', intPos, intPos + (strChar === ':' && strNext === '=' ? 2 : 1));
  }
  return arrTokens;
}

const isWord = (objToken: Token | undefined, ...arrWords: string[]) =>
  objToken?.kind === 'word' && arrWords.includes(objToken.text.toUpperCase());
const isSymbol = (objToken: Token | undefined, strText: string) => objToken?.kind === 'symbol' && objToken.text === strText;
const bare = (strName: string) => strName.replace(/^"|"$/g, '');

/** DECLARE ... BEGIN body END of a block: the first BEGIN and the last END. */
function splitBlock(strCode: string, boolPg: boolean): { declarations: string; body: string } | null {
  const arrTokens = tokenize(strCode, boolPg).filter(objToken => objToken.kind !== 'comment');
  const objBegin = arrTokens.find(objToken => isWord(objToken, 'BEGIN'));
  const objEnd = [...arrTokens].reverse().find(objToken => isWord(objToken, 'END'));
  if (!objBegin || !objEnd || objEnd.start <= objBegin.end) return null;
  return {
    declarations: strCode.slice(0, objBegin.start).replace(/^\s*declare\b/i, ''),
    body: strCode.slice(objBegin.end, objEnd.start),
  };
}

export function parseRoutine(strDdl: string, boolPg: boolean): RoutineSource | null {
  const arrTokens = tokenize(strDdl, boolPg).filter(objToken => objToken.kind !== 'comment');
  let intAt = arrTokens.findIndex(objToken => isWord(objToken, 'PROCEDURE', 'FUNCTION'));
  if (intAt < 0) return null;
  intAt++; // the name, maybe schema.name
  while (isSymbol(arrTokens[intAt + 1], '.')) intAt += 2;
  intAt++;

  const arrParameters: SourceParameter[] = [];
  if (isSymbol(arrTokens[intAt], '(')) {
    let intDepth = 0;
    let arrPart: Token[] = [];
    const flush = () => {
      const objParameter = readParameter(strDdl, arrPart, boolPg);
      if (objParameter) arrParameters.push(objParameter);
      arrPart = [];
    };
    for (; intAt < arrTokens.length; intAt++) {
      const objToken = arrTokens[intAt];
      if (isSymbol(objToken, '(') && intDepth++ === 0) continue;
      if (isSymbol(objToken, ')') && --intDepth === 0) { flush(); intAt++; break; }
      if (isSymbol(objToken, ',') && intDepth === 1) flush();
      else arrPart.push(objToken);
    }
  }

  if (boolPg) {
    // The code is the dollar-quoted string after the header.
    const objCode = arrTokens.slice(intAt).find(objToken => objToken.kind === 'string' && objToken.text.startsWith('$'));
    if (!objCode) return null;
    const strInner = objCode.text.replace(/^\$\w*\$/, '').replace(/\$\w*\$$/, '');
    return { parameters: arrParameters, ...(splitBlock(strInner, true) ?? { declarations: '', body: strInner }) };
  }

  const objIs = arrTokens.slice(intAt).find(objToken => isWord(objToken, 'IS', 'AS'));
  if (!objIs) return null;
  const objBlock = splitBlock(strDdl.slice(objIs.end), false);
  return objBlock ? { parameters: arrParameters, ...objBlock } : null;
}

/** Oracle: name [IN] [OUT] [NOCOPY] type [:= | DEFAULT expr]. PostgreSQL: [mode] name type [DEFAULT | = expr]. */
function readParameter(strDdl: string, arrPart: Token[], boolPg: boolean): SourceParameter | null {
  let intAt = 0;
  let strMode: SourceParameter['mode'] = 'IN';
  const readMode = () => {
    if (isWord(arrPart[intAt], 'IN')) {
      intAt++;
      if (isWord(arrPart[intAt], 'OUT')) { intAt++; strMode = 'INOUT'; }
    } else if (isWord(arrPart[intAt], 'OUT')) { intAt++; strMode = 'OUT'; }
    else if (isWord(arrPart[intAt], 'INOUT')) { intAt++; strMode = 'INOUT'; }
    else if (boolPg && isWord(arrPart[intAt], 'VARIADIC')) intAt++;
  };
  if (boolPg) readMode();
  const objName = arrPart[intAt++];
  if (objName?.kind !== 'word') return null;
  readMode();
  if (isWord(arrPart[intAt], 'NOCOPY')) intAt++;

  const intTypeStart = intAt;
  while (intAt < arrPart.length && !isSymbol(arrPart[intAt], ':=') && !isWord(arrPart[intAt], 'DEFAULT') && !(boolPg && isSymbol(arrPart[intAt], '='))) intAt++;
  if (intAt === intTypeStart) return null; // PostgreSQL: a parameter without a name
  const strType = strDdl.slice(arrPart[intTypeStart].start, arrPart[intAt - 1].end);
  const strDefault = intAt + 1 < arrPart.length ? strDdl.slice(arrPart[intAt + 1].start, arrPart[arrPart.length - 1].end).trim() : undefined;
  return { name: bare(objName.text), mode: strMode, type: strType, defaultSql: strDefault || undefined };
}

/** A default that is a plain value, as the Execute form wants it typed (no quotes). Expressions give undefined. */
export function defaultInput(strDefaultSql: string | undefined): string | undefined {
  if (!strDefaultSql) return undefined;
  // PostgreSQL prints 'x'::character varying
  const strSql = strDefaultSql.replace(/^('(?:[^']|'')*'|[+-]?[\d.]+)\s*::[\w\s"()[\].,]+$/, '$1').trim();
  if (/^[+-]?\d+(\.\d+)?$/.test(strSql) || /^(true|false)$/i.test(strSql)) return strSql;
  const arrText = /^'((?:[^']|'')*)'$/.exec(strSql);
  return arrText ? arrText[1].replace(/''/g, "'") : undefined;
}

function sampleSql(objParameter: SourceParameter, strCatalogType: string | undefined, boolPg: boolean): string {
  const strType = (strCatalogType || objParameter.type).toLowerCase();
  const boolDate = /date|time/.test(strType);
  // A date: today as a literal (also for a default of "now"), so the value is visible and easy to change.
  const boolNow = /^(sysdate|systimestamp|current_date|current_timestamp|localtimestamp|now\(\))$/i.test(objParameter.defaultSql ?? '');
  if (objParameter.defaultSql && !/^null(\s*::.*)?$/i.test(objParameter.defaultSql) && !(boolDate && boolNow)) return objParameter.defaultSql;
  if (/bool/.test(strType)) return 'true';
  if (boolDate) {
    const dtNow = new Date();
    const strToday = `${dtNow.getFullYear()}-${String(dtNow.getMonth() + 1).padStart(2, '0')}-${String(dtNow.getDate()).padStart(2, '0')}`;
    return boolPg ? `'${strToday}'::${strType === 'date' ? 'date' : 'timestamp'}` : `TO_DATE('${strToday}', 'YYYY-MM-DD')`;
  }
  if (/num|int|dec|float|double|real|serial|money/.test(strType) && !strType.includes('[')) return '1';
  // Text: NULL casts to anything; a made-up word fails where the routine parses it ('1,2' as ids).
  return boolPg ? `NULL::${/char|text/.test(strType) ? 'text' : strType}` : 'NULL';
}

function dedent(strText: string) {
  const arrLines = strText.replace(/^\s*\n/, '').trimEnd().split('\n');
  const intIndent = Math.min(...arrLines.filter(strLine => strLine.trim()).map(strLine => strLine.length - strLine.trimStart().length));
  return arrLines.map(strLine => strLine.slice(Number.isFinite(intIndent) ? intIndent : 0)).join('\n');
}

const QUERY_START = ['SELECT', 'WITH', 'INSERT', 'UPDATE', 'DELETE', 'MERGE'];
/** Words a statement can follow directly, without a `;` in between. */
const STATEMENT_OPENERS = ['THEN', 'ELSE', 'LOOP', 'BEGIN'];
const NOT_VARIABLES = new Set(['CURSOR', 'TYPE', 'SUBTYPE', 'PRAGMA', 'PROCEDURE', 'FUNCTION', 'BEGIN', 'END', 'DECLARE']);

const isCursor = (objParameter: SourceParameter, dicTypes: Record<string, string>) =>
  /cursor/i.test(dicTypes[objParameter.name.toLowerCase()] || objParameter.type);

/** Index of the `;` that ends the statement (bracket depth 0), or the token count when there is none. */
function statementEnd(arrTokens: Token[], intFrom: number) {
  let intDepth = 0;
  for (let intIndex = intFrom; intIndex < arrTokens.length; intIndex++) {
    const objToken = arrTokens[intIndex];
    if (isSymbol(objToken, '(')) intDepth++;
    else if (isSymbol(objToken, ')')) intDepth--;
    else if (isSymbol(objToken, ';') && intDepth <= 0) return intIndex;
  }
  return arrTokens.length;
}

/** Declared variables by lower-case name, with the initial value as written (undefined: none). */
function readVariables(strDeclarations: string, boolPg: boolean) {
  const dicVariables = new Map<string, string | undefined>();
  const arrTokens = tokenize(strDeclarations, boolPg).filter(objToken => objToken.kind !== 'comment');
  for (let intAt = 0; intAt < arrTokens.length;) {
    const intEnd = statementEnd(arrTokens, intAt);
    const arrPart = arrTokens.slice(intAt, intEnd);
    intAt = intEnd + 1;
    const objName = arrPart[0];
    if (objName?.kind !== 'word' || objName.text.startsWith('"') || NOT_VARIABLES.has(objName.text.toUpperCase())) continue;
    if (arrPart.length < 2 || isWord(arrPart[1], 'CURSOR', 'ALIAS', 'EXCEPTION')) continue;
    const intInit = arrPart.findIndex((objToken, intIndex) => intIndex > 0 && (isSymbol(objToken, ':=') || isWord(objToken, 'DEFAULT')));
    dicVariables.set(objName.text.toLowerCase(), intInit > 0 && arrPart[intInit + 1]
      ? strDeclarations.slice(arrPart[intInit + 1].start, arrPart[arrPart.length - 1].end)
      : undefined);
  }
  return dicVariables;
}

/** A query of the body. cut: where the statement starts (OPEN c FOR / RETURN QUERY included); stop: before its `;`. */
const EMPTY_CURSOR = /\b(limit\s+0|where\s+(1\s*=\s*[02]|0\s*=\s*1|1\s*<>\s*1|false))\s*$/i;

interface QuerySpan{ cut: number; start: number; stop: number; end: number; into?: { start: number; end: number }; dml: boolean }
/** Where a variable gets a value: an expression (v := expr) or a query (SELECT ... INTO v). */
interface ValueSource { at: number; text: string; query: boolean }

const oneLine = (strText: string) => {
  const strFlat = strText.replace(/\s+/g, ' ').trim();
  return strFlat.length > 100 ? `${strFlat.slice(0, 100)}…` : strFlat;
};

function commentOut(strText: string) {
  if (!strText.trim()) return '';
  return dedent(strText).split('\n')
    .map(strLine => (!strLine.trim() || strLine.trimStart().startsWith('--') ? strLine : `-- ${strLine}`))
    .join('\n');
}

/**
 * The routine's queries as statements that run on their own from an editor tab, to debug it part by part:
 * every input parameter is replaced by a sample value (its default when it has one), every variable by the
 * expression or query that sets it, `OPEN cursor FOR` / `RETURN QUERY` / `INTO variable` are dropped, and code that
 * only works inside the routine (IF, RAISE, assignments, RETURN) stays as comments. Null when the code could not be read.
 * dicTypes: real parameter types by lower-case name (the catalog knows what %TYPE stands for).
 * strSchema (Oracle): the routine's schema; unqualified tables in the body resolve there, not in the login schema.
 */
export function debugScript(strDdl: string, boolPg: boolean, strTitle: string, dicTypes: Record<string, string> = {}, strSchema?: string): string | null {
  const objSource = parseRoutine(strDdl, boolPg);
  if (!objSource || !objSource.body.trim()) return null;
  const strBody = objSource.body;

  const dicValues = new Map<string, string>();
  for (const objParameter of objSource.parameters) {
    if (objParameter.mode === 'OUT' || isCursor(objParameter, dicTypes)) continue;
    dicValues.set(objParameter.name.toLowerCase(), sampleSql(objParameter, dicTypes[objParameter.name.toLowerCase()], boolPg));
  }
  const hsParameters = new Set(objSource.parameters.map(objParameter => objParameter.name.toLowerCase()));

  // ---- statements of the body: queries, and what sets each variable ----
  const dicInitial = readVariables(objSource.declarations, boolPg);
  const dicSources = new Map<string, ValueSource[]>();
  const addSource = (strName: string, objValue: ValueSource) => {
    const strKey = strName.toLowerCase();
    if (hsParameters.has(strKey)) return; // a parameter keeps its sample value
    dicSources.set(strKey, [...(dicSources.get(strKey) ?? []), objValue]);
  };
  const arrTokens = tokenize(strBody, boolPg).filter(objToken => objToken.kind !== 'comment');
  const arrSpans: QuerySpan[] = [];
  let boolStart = true;
  for (let intIndex = 0; intIndex < arrTokens.length; intIndex++) {
    const objToken = arrTokens[intIndex];
    const boolOpens = isSymbol(objToken, ';') || isWord(objToken, ...STATEMENT_OPENERS);
    if (!boolStart) { boolStart = boolOpens; continue; }
    boolStart = boolOpens;

    let intFirst = intIndex;
    if (isWord(objToken, 'OPEN') && arrTokens[intIndex + 1]?.kind === 'word' && isWord(arrTokens[intIndex + 2], 'FOR')) intFirst = intIndex + 3;
    else if (boolPg && isWord(objToken, 'RETURN') && isWord(arrTokens[intIndex + 1], 'QUERY')) intFirst = intIndex + 2;
    const objFirst = arrTokens[intFirst];
    if (!isWord(objFirst, ...QUERY_START) && !(intFirst !== intIndex && isSymbol(objFirst, '('))) {
      // v := expression;
      if (objToken.kind === 'word' && isSymbol(arrTokens[intIndex + 1], ':=') && arrTokens[intIndex + 2]) {
        const intEnd = statementEnd(arrTokens, intIndex + 2);
        if (intEnd > intIndex + 2) addSource(objToken.text, { at: objToken.start, text: strBody.slice(arrTokens[intIndex + 2].start, arrTokens[intEnd - 1].end), query: false });
        intIndex = intEnd;
        boolStart = true;
      }
      continue;
    }

    const intEnd = statementEnd(arrTokens, intFirst);
    const intStop = arrTokens[intEnd]?.start ?? strBody.length;
    // OPEN c FOR SELECT 1 LIMIT 0: an empty cursor, nothing to debug.
    if (intFirst !== intIndex && EMPTY_CURSOR.test(strBody.slice(objFirst.start, intStop))) {
      intIndex = intEnd;
      boolStart = true;
      continue;
    }
    const objSpan: QuerySpan = { cut: objToken.start, start: objFirst.start, stop: intStop, end: arrTokens[intEnd]?.end ?? strBody.length, dml: isWord(objFirst, 'INSERT', 'UPDATE', 'DELETE', 'MERGE') };
    // SELECT ... INTO v [, v2]: the query runs without it, and stands for v where v is used.
    if (!objSpan.dml) {
      let intDepth = 0;
      for (let intAt = intFirst; intAt < intEnd; intAt++) {
        if (isSymbol(arrTokens[intAt], '(')) intDepth++;
        else if (isSymbol(arrTokens[intAt], ')')) intDepth--;
        if (intDepth !== 0 || !isWord(arrTokens[intAt], 'INTO') || isWord(arrTokens[intAt - 1], 'INSERT', 'MERGE')) continue;
        const intFrom = isWord(arrTokens[intAt - 1], 'COLLECT') && isWord(arrTokens[intAt - 2], 'BULK') ? intAt - 2 : intAt;
        let intTarget = intAt + 1;
        if (boolPg && isWord(arrTokens[intTarget], 'STRICT')) intTarget++;
        const arrTargets: string[] = [];
        while (arrTokens[intTarget]?.kind === 'word' && intTarget < intEnd) {
          let strTarget = arrTokens[intTarget].text;
          while (isSymbol(arrTokens[intTarget + 1], '.') && arrTokens[intTarget + 2]?.kind === 'word') { intTarget += 2; strTarget += `.${arrTokens[intTarget].text}`; }
          arrTargets.push(strTarget);
          if (!isSymbol(arrTokens[intTarget + 1], ',')) break;
          intTarget += 2;
        }
        if (arrTargets.length === 0) break;
        objSpan.into = { start: arrTokens[intFrom].start, end: arrTokens[Math.min(intTarget, intEnd - 1)].end };
        if (arrTargets.length === 1 && !arrTargets[0].includes('.')) {
          addSource(arrTargets[0], {
            at: objSpan.start,
            text: strBody.slice(objSpan.start, objSpan.into.start) + strBody.slice(objSpan.into.end, intStop).replace(/^[ \t]+/, ''),
            query: true,
          });
        }
        break;
      }
    }
    arrSpans.push(objSpan);
    intIndex = intEnd;
    boolStart = true;
  }

  // ---- values: the first place that sets a variable wins, its initial value otherwise ----
  const sourceOf = (strName: string): ValueSource | undefined => {
    const arrSet = [...(dicSources.get(strName) ?? [])].sort((objLeft, objRight) => objLeft.at - objRight.at);
    if (arrSet.length > 0) return arrSet[0];
    const strInitial = dicInitial.get(strName);
    return strInitial === undefined ? undefined : { at: -1, text: strInitial, query: false };
  };
  const hsUsed = new Set<string>();
  /** The text with parameters and variables replaced. arrBusy: variables being resolved (a := a + 1 stays). */
  const substitute = (strText: string, arrBusy: string[]): string => {
    const arrPart = tokenize(strText, boolPg).filter(objToken => objToken.kind !== 'comment');
    let strResult = strText;
    for (let intIndex = arrPart.length - 1; intIndex >= 0; intIndex--) {
      const objToken = arrPart[intIndex];
      if (objToken.kind !== 'word' || objToken.text.startsWith('"')) continue;
      const objPrev = arrPart[intIndex - 1];
      const objNext = arrPart[intIndex + 1];
      // Not a column (t.v_id), a bind, an assignment target or a named argument (v_id => ...).
      if (isSymbol(objPrev, '.') || isSymbol(objPrev, ':') || isSymbol(objNext, '.') || isSymbol(objNext, ':=')) continue;
      if (isSymbol(objNext, '=') && isSymbol(arrPart[intIndex + 2], '>')) continue;
      const strName = objToken.text.toLowerCase();
      let strValue = dicValues.get(strName);
      if (strValue === undefined && !hsParameters.has(strName) && !arrBusy.includes(strName)) {
        const objValue = sourceOf(strName);
        if (objValue) {
          const strInner = substitute(objValue.text, [...arrBusy, strName]).trim();
          strValue = /^([+-]?[\d.]+|'(?:[^']|'')*'|null|true|false)$/i.test(strInner) ? strInner : `(${strInner})`;
          hsUsed.add(strName);
        }
      }
      if (strValue === undefined) continue;
      // The name stays next to its value.
      strResult = `${strResult.slice(0, objToken.start)}${strValue} /* ${objToken.text} */${strResult.slice(objToken.end)}`;
    }
    return strResult;
  };

  // ---- output: queries as they are, the rest as comments ----
  const arrParts: string[] = [];
  let intLast = 0;
  for (const objSpan of arrSpans) {
    const strBefore = commentOut(strBody.slice(intLast, objSpan.cut));
    if (strBefore) arrParts.push(strBefore);
    const strQuery = objSpan.into
      ? strBody.slice(objSpan.start, objSpan.into.start) + strBody.slice(objSpan.into.end, objSpan.end).replace(/^[ \t]+/, '')
      : strBody.slice(objSpan.start, objSpan.end);
    // Keep the first line's indent so the query dedents as one block.
    const strIndent = ' '.repeat(objSpan.start - (strBody.lastIndexOf('\n', objSpan.start - 1) + 1));
    const strRunnable = dedent(strIndent + substitute(strQuery, []));
    arrParts.push(strRunnable.endsWith(';') ? strRunnable : `${strRunnable};`);
    intLast = objSpan.end;
  }
  const strRest = commentOut(strBody.slice(intLast));
  if (strRest) arrParts.push(strRest);

  const arrHead = [
    `-- Debug copy of ${strTitle}: its queries with sample values in place of the parameters and variables. Running it does not change the routine.`,
    '-- Code that only works inside the routine (IF, RAISE, assignments, RETURN) is kept as comments.',
  ];
  if (arrSpans.some(objSpan => objSpan.dml)) arrHead.push('-- ! It contains INSERT / UPDATE / DELETE statements: they change data when run.');
  if (dicValues.size > 0) arrHead.push('-- Parameters:');
  for (const [strName, strValue] of dicValues) arrHead.push(`--   ${strName} = ${strValue}`);
  if (hsUsed.size > 0) arrHead.push('-- Variables, replaced by what sets them:');
  for (const strName of hsUsed) {
    const objValue = sourceOf(strName)!;
    const boolSeveral = (dicSources.get(strName)?.length ?? 0) > 1;
    arrHead.push(`--   ${strName} = ${oneLine(objValue.text)}${boolSeveral ? '   (set more than once: the first one is used)' : ''}`);
  }
  const strSession = !boolPg && strSchema
    ? `\n\n-- Names without a schema resolve in the routine's schema. Run this once; it stays for this tab.\nALTER SESSION SET CURRENT_SCHEMA = "${strSchema.replace(/"/g, '')}";`
    : '';
  return `${arrHead.join('\n')}${strSession}\n\n${arrParts.join('\n\n')}\n`;
}
