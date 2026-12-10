import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import type { Connection, DbObjectInfo, SchemaMetadata, Workspace } from './types';
import { ConnectionList } from './components/ConnectionList';
import { useConnectionFolders } from './useConnectionFolders';
import { moveConnection } from './folders';
import { Toaster } from './components/Toaster';
import { ConnectionDialog, type DialogState } from './components/ConnectionDialog';
import { FORMAT_ACTION, QueryWorkspace, type EditorHandle, type SessionState } from './components/QueryWorkspace';
import type { TreeStatus } from './components/useOuterScroll';
import { MenuBar, type MenuDef } from './components/MenuBar';
import { ApiError } from './api';
import { ObjectTree } from './components/ObjectTree';
import { RedisTree } from './components/RedisTree';
import { ObjectViewer } from './components/ObjectViewer';
import { selectAllQuery } from './sql/dialect';
import { envVar } from './envColor';
import { RoutineRunner } from './components/RoutineRunner';
import { HistoryDialog } from './components/HistoryDialog';
import { FindObjectDialog } from './components/FindObjectDialog';
import { SessionsDialog } from './components/SessionsDialog';
import { SnippetsDialog } from './components/SnippetsDialog';
import { UpdateDialog } from './components/UpdateDialog';
import { showToast } from './toast';
import { CODE_FONTS, INITIAL_LOOK, THEMES, UI_FONTS, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, applyFonts, applyTheme, applyZoom, clampZoom, installedFonts, isThemeId, type ThemeId } from './theme';
import { getSnippets, setSnippets } from './sql/snippets';
import { IconCheck, IconClose, IconHistory, IconPlay, IconPlus, IconSidebar, IconSqlFile, IconTable } from './components/icons';

/** A connection can have several tabs: editors (each with its own DB session) and object viewers. */
type AppTab =
  | {
    id: string; connectionId: string; kind: 'query'; number: number; initialSql?: string; autoRun?: boolean;
    /** Set for a tab opened from, or saved to, a .sql file: its file name and full path. */
    title?: string; filePath?: string;
    /** Brought back from the last run: it connects when it is first used, not all of them at start. */
    restored?: boolean;
  }
  | { id: string; connectionId: string; kind: 'object'; object: DbObjectInfo }
  /** The form that runs a procedure / function. */
  | { id: string; connectionId: string; kind: 'routine'; object: DbObjectInfo };

const SIDEBAR_DEFAULT = 288;
const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 720;

const sameObject =(objLeft: DbObjectInfo, objRight: DbObjectInfo) =>
  objLeft.schema === objRight.schema && objLeft.name === objRight.name && objLeft.type === objRight.type &&
  (objLeft.signature ?? null) === (objRight.signature ?? null);

export default function App() {
  const [arrConnections, setArrConnections] = useState<Connection[]>([]);
  const [objFolders, setObjFolders] = useConnectionFolders();
  const [arrTabs, setArrTabs] = useState<AppTab[]>([]);
  const [strActiveTabId, setStrActiveTabId] = useState<string | null>(null);
  const [dicMetadata, setDicMetadata] = useState<Record<string, SchemaMetadata | undefined>>({});
  const [objDialog, setObjDialog] = useState<DialogState>(null);
  // Folder a new connection was asked for in (sidebar folder row).
  const refNewFolder = useRef<string | null>(null);
  const [strLoadError, setStrLoadError] = useState<string | null>(null);
  // Tabs with an uncommitted transaction: closing one asks first.
  const refTxTabIds = useRef(new Set<string>());
  // The editor and the object tree both ask for metadata when a connection opens: share one request.
  const refMetadataLoads = useRef(new Map<string, Promise<SchemaMetadata>>());

  // Editors by tab id, for the menu: Save needs the text, Query > Run needs the editor.
  const refEditors = useRef(new Map<string, EditorHandle>());
  // Tabs edited since they were opened / saved.
  const [hsDirty, setHsDirty] = useState<Set<string>>(new Set());
  // Object tabs whose Source was edited and not compiled yet.
  const [hsSourceDirty, setHsSourceDirty] = useState<Set<string>>(new Set());
  const markSource = useCallback((strTabId: string, boolDirty: boolean) => {
    setHsSourceDirty(hsPrev => {
      if (hsPrev.has(strTabId) === boolDirty) return hsPrev;
      const hsNext = new Set(hsPrev);
      if (boolDirty) hsNext.add(strTabId); else hsNext.delete(strTabId);
      return hsNext;
    });
  }, []);
  // Tabs are reordered by dragging: the tab being dragged, and where it would land.
  const refDragTab = useRef<string | null>(null);
  const [objDropTab, setObjDropTab] = useState<{ id: string; after: boolean } | null>(null);
  const moveTab = (strId: string, strTargetId: string, boolAfter: boolean) => setArrTabs(arrPrev => {
    const objMoved = arrPrev.find(objTab => objTab.id === strId);
    if (!objMoved || strId === strTargetId) return arrPrev;
    const arrNext = arrPrev.filter(objTab => objTab.id !== strId);
    const intTarget = arrNext.findIndex(objTab => objTab.id === strTargetId);
    if (intTarget < 0) return arrPrev;
    arrNext.splice(intTarget + (boolAfter ? 1 : 0), 0, objMoved);
    return arrNext;
  });

  /** Closing this tab loses work: a changed file, or routine code not saved to the database. */
  const isUnsaved = (objTab: AppTab) => (objTab.kind === 'query' ? !!objTab.filePath && hsDirty.has(objTab.id) : hsSourceDirty.has(objTab.id));
  // What the global shortcuts call: replaced on every render so they see current state.
  const refShortcuts = useRef<Record<string, () => void>>({});

  const [intSidebarWidth, setIntSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const [boolSidebarOpen, setBoolSidebarOpen] = useState(true);
  // Long lines of the editors continue on the next row instead of scrolling sideways.
  const [boolWordWrap, setBoolWordWrap] = useState(true);
  const toggleWordWrap = useCallback(() => setBoolWordWrap(boolPrev => !boolPrev), []);
  const [boolHistory, setBoolHistory] = useState(false);
  const [boolFindObject, setBoolFindObject] = useState(false);
  const [boolSessions, setBoolSessions] = useState(false);
  const [boolSnippets, setBoolSnippets] = useState(false);
  const [boolUpdate, setBoolUpdate] = useState(false);

  // One quiet check at start, only when an update link is set; the update itself is always the user's click.
  useEffect(() => {
    api.updateConfig().then(objConfig => (objConfig.url ? api.checkUpdate() : null)).then(objInfo => {
      if (objInfo?.available) showToast('info', `DbStudio ${objInfo.latestVersion} is available`, 'Help > Check for updates… installs it.');
    }).catch(() => {});
  }, []);

  // Snippets feed every editor's autocomplete.
  useEffect(() => { api.snippets().then(setSnippets).catch(() => {}); }, []);

  // Sidebar width / visibility live in the app's settings file: browser storage is lost on every start.
  const refSettingsLoaded = useRef(false);
  // Look of the app (View menu): theme, window zoom, fonts. '' = the default font.
  const [strTheme, setStrTheme] = useState<ThemeId>(INITIAL_LOOK.theme);
  const [decZoom, setDecZoom] = useState(INITIAL_LOOK.zoom);
  const [strUiFont, setStrUiFont] = useState(INITIAL_LOOK.uiFont);
  const [strCodeFont, setStrCodeFont] = useState(INITIAL_LOOK.codeFont);
  const arrUiFonts = useMemo(() => installedFonts(UI_FONTS), []);
  const arrCodeFonts = useMemo(() => installedFonts(CODE_FONTS), []);
  useEffect(() => applyTheme(strTheme), [strTheme]);
  useEffect(() => applyZoom(decZoom), [decZoom]);
  useEffect(() => applyFonts(strUiFont, strCodeFont), [strUiFont, strCodeFont]);
  const zoomBy = (decDelta: number) => setDecZoom(decPrev => clampZoom(decPrev + decDelta));
  // Ctrl + wheel zooms the window (the browser's own handling is off, it would not be remembered).
  useEffect(() => {
    const onWheel = (objEvent: WheelEvent) => {
      if (!objEvent.ctrlKey || objEvent.deltaY === 0) return;
      objEvent.preventDefault();
      setDecZoom(decPrev => clampZoom(decPrev + (objEvent.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
    };
    window.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => window.removeEventListener('wheel', onWheel, { capture: true });
  }, []);
  useEffect(() => {
    api.settings().then(dicSettings => {
      const intWidth = Number(dicSettings.sidebarWidth);
      if (Number.isFinite(intWidth) && intWidth >= SIDEBAR_MIN && intWidth <= SIDEBAR_MAX) setIntSidebarWidth(intWidth);
      if (typeof dicSettings.sidebarOpen === 'boolean') setBoolSidebarOpen(dicSettings.sidebarOpen);
      if (typeof dicSettings.wordWrap === 'boolean') setBoolWordWrap(dicSettings.wordWrap);
      if (isThemeId(dicSettings.theme)) setStrTheme(dicSettings.theme);
      if (typeof dicSettings.zoom === 'number') setDecZoom(clampZoom(dicSettings.zoom));
      if (typeof dicSettings.uiFont === 'string') setStrUiFont(dicSettings.uiFont);
      if (typeof dicSettings.codeFont === 'string') setStrCodeFont(dicSettings.codeFont);
    }).catch(() => {}).finally(() => { refSettingsLoaded.current = true; });
  }, []);
  useEffect(() => {
    if (!refSettingsLoaded.current) return;
    const intTimer = setTimeout(() => {
      api.saveSettings({
        sidebarWidth: intSidebarWidth, sidebarOpen: boolSidebarOpen, wordWrap: boolWordWrap,
        theme: strTheme, zoom: decZoom, uiFont: strUiFont, codeFont: strCodeFont,
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(intTimer);
  }, [intSidebarWidth, boolSidebarOpen, boolWordWrap, strTheme, decZoom, strUiFont, strCodeFont]);

  // App shortcuts (Ctrl+B sidebar, Ctrl+N / O / S / W for the File menu). Capture phase: the editor must not eat them.
  useEffect(() => {
    const onKeyDown = (objEvent: KeyboardEvent) => {
      if (!objEvent.ctrlKey || objEvent.altKey) return;
      const strKey = `${objEvent.shiftKey ? 'shift+' : ''}${objEvent.key.toLowerCase()}`;
      const fnAction = refShortcuts.current[strKey];
      if (!fnAction) return;
      // Find / Replace inside an editor is Monaco's own business (also the read-only DDL / Source views).
      if ((strKey === 'f' || strKey === 'h') && (objEvent.target as Element | null)?.closest?.('.monaco-editor')) return;
      if (strKey === 'f' && (objEvent.target as Element | null)?.closest?.('[data-grid]')) return; // a result grid finds in itself
      // Ctrl+S in a routine's Source editor compiles it.
      if (strKey === 's' && (objEvent.target as Element | null)?.closest?.('[data-source-editor]')) return;
      objEvent.preventDefault();
      objEvent.stopPropagation();
      fnAction();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const registerEditor = useCallback((strTabId: string, objHandle: EditorHandle | null) => {
    if (objHandle) refEditors.current.set(strTabId, objHandle);
    else refEditors.current.delete(strTabId);
  }, []);

  // ---- editor tabs survive closing the app (server side: workspace.json, kept a week) ----
  const refSession = useRef({ arrTabs, strActiveTabId, hsDirty });
  refSession.current = { arrTabs, strActiveTabId, hsDirty };
  const refRestored = useRef(false); // nothing is saved before the last session was read: it would be overwritten
  const refSaveTimer = useRef<number | undefined>(undefined);

  const snapshot = useCallback((): Workspace => {
    const objNow = refSession.current;
    return {
      activeTabId: objNow.strActiveTabId,
      tabs: objNow.arrTabs.flatMap(objTab => (objTab.kind === 'query'
        ? [{
          id: objTab.id, connectionId: objTab.connectionId, number: objTab.number, title: objTab.title ?? null, filePath: objTab.filePath ?? null,
          text: refEditors.current.get(objTab.id)?.getSql() ?? objTab.initialSql ?? '', dirty: objNow.hsDirty.has(objTab.id),
        }]
        : [])),
    };
  }, []);

  const scheduleSave = useCallback(() => {
    if (!refRestored.current) return;
    clearTimeout(refSaveTimer.current);
    refSaveTimer.current = window.setTimeout(() => { api.saveWorkspace(snapshot()).catch(() => {}); }, 600);
  }, [snapshot]);

  useEffect(scheduleSave, [arrTabs, strActiveTabId, hsDirty, scheduleSave]);

  // The host window calls this just before it closes.
  useEffect(() => {
    window.__dbstudioSaveTabs = () => {
      clearTimeout(refSaveTimer.current);
      if (refRestored.current) api.saveWorkspaceSync(snapshot());
    };
    return () => { delete window.__dbstudioSaveTabs; };
  }, [snapshot]);

  const refRestoreStarted = useRef(false);
  useEffect(() => {
    if (refRestoreStarted.current) return;
    refRestoreStarted.current = true;
    Promise.all([api.listConnections(), api.workspace()]).then(([arrKnown, objSaved]) => {
      // Tabs of a connection deleted meanwhile have nowhere to run.
      const arrSaved = (objSaved?.tabs ?? []).filter(objTab => arrKnown.some(objItem => objItem.id === objTab.connectionId));
      if (arrSaved.length === 0) return;
      const arrRestored: AppTab[] = arrSaved.map(objTab => ({
        id: objTab.id, connectionId: objTab.connectionId, kind: 'query', number: objTab.number, initialSql: objTab.text,
        title: objTab.title ?? undefined, filePath: objTab.filePath ?? undefined, restored: true,
      }));
      const strActive = arrSaved.find(objTab => objTab.id === objSaved?.activeTabId)?.id ?? arrSaved[0].id;
      setArrTabs(arrPrev => [...arrRestored, ...arrPrev]);
      setStrActiveTabId(strPrev => strPrev ?? strActive);
      setHsDirty(hsPrev => new Set([...hsPrev, ...arrSaved.filter(objTab => objTab.dirty).map(objTab => objTab.id)]));
    }).catch(() => {}).finally(() => { refRestored.current = true; });
  }, []);

  const markDirty = useCallback((strTabId: string) => {
    setHsDirty(hsPrev => (hsPrev.has(strTabId) ? hsPrev : new Set(hsPrev).add(strTabId)));
    scheduleSave();
  }, [scheduleSave]);

  const startSidebarResize = (objEvent: React.PointerEvent) => {
    objEvent.preventDefault();
    const intStartX = objEvent.clientX;
    const intStartWidth = intSidebarWidth;
    const move = (objMoveEvent: PointerEvent) =>
      setIntSidebarWidth(Math.min(Math.max(intStartWidth + objMoveEvent.clientX - intStartX, SIDEBAR_MIN),
        Math.min(SIDEBAR_MAX, window.innerWidth - 320)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'col-resize'; // keeps the cursor while the pointer outruns the handle
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const reload = useCallback(async () => {
    try {
      setArrConnections(await api.listConnections());
      setStrLoadError(null);
    } catch (objEx) {
      setStrLoadError((objEx as Error).message);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const objActiveTab = arrTabs.find(objTab => objTab.id === strActiveTabId);
  // Outlives the tabs, so File > New SQL tab still has a connection after the last one closes.
  const [strSelectedId, setStrSelectedId] = useState<string | null>(null);
  const strActiveConnectionId = objActiveTab?.connectionId;
  useEffect(() => { if (strActiveConnectionId) setStrSelectedId(strActiveConnectionId); }, [strActiveConnectionId]);
  const objActiveConnection = arrConnections.find(objItem => objItem.id === objActiveTab?.connectionId);

  const addTab = (objTab: AppTab) => {
    setArrTabs([...arrTabs, objTab]);
    setStrActiveTabId(objTab.id);
  };

  const newQueryTab = (strConnectionId: string, strInitialSql?: string, boolAutoRun = false) => {
    const arrNumbers = arrTabs.map(objTab => (objTab.kind === 'query' && objTab.connectionId === strConnectionId ? objTab.number : 0));
    addTab({
      id: crypto.randomUUID(), connectionId: strConnectionId, kind: 'query', number: Math.max(0, ...arrNumbers) + 1,
      initialSql: strInitialSql, autoRun: boolAutoRun,
    });
  };

  /** Focuses the connection's latest tab, or opens its first editor. */
  const open = (strConnectionId: string) => {
    if (objActiveTab?.connectionId === strConnectionId) return;
    const objExisting = arrTabs.filter(objTab => objTab.connectionId === strConnectionId).at(-1);
    if (objExisting) setStrActiveTabId(objExisting.id);
    else newQueryTab(strConnectionId);
  };

  /** Object viewer ('object') or Execute form ('routine'): one tab per object, focused if already open. */
  const openObject = (strConnectionId: string, objObject: DbObjectInfo, strTabKind: 'object' | 'routine' = 'object') => {
    const objExisting = arrTabs.find(objTab =>
      objTab.kind === strTabKind && objTab.connectionId === strConnectionId && sameObject(objTab.object, objObject));
    if (objExisting) setStrActiveTabId(objExisting.id);
    else addTab({ id: crypto.randomUUID(), connectionId: strConnectionId, kind: strTabKind, object: objObject });
  };

  const closeTabs = (arrClosing: AppTab[]) => {
    if (arrClosing.length === 0) return;
    const arrNext = arrTabs.filter(objTab => !arrClosing.includes(objTab));
    setArrTabs(arrNext);
    if (objActiveTab && arrClosing.includes(objActiveTab)) {
      // the tab that takes the closed one's place, else the new last tab
      const intIndex = arrTabs.indexOf(objActiveTab);
      setStrActiveTabId(arrNext[Math.min(intIndex, arrNext.length - 1)]?.id ?? null);
    }
  };

  const closeTab = (objTab: AppTab) => {
    if (refTxTabIds.current.has(objTab.id) &&
      !confirm('This tab has an uncommitted transaction. Closing it rolls the transaction back.\n\nClose anyway?')) return;
    if (isUnsaved(objTab) &&
      !confirm(`${objTab.kind === 'query' ? objTab.title : objTab.object.name} has changes that are not saved.\n\nClose without saving?`)) return;
    closeTabs([objTab]);
  };

  const closeAllTabs = () => {
    const boolUnsaved = arrTabs.some(isUnsaved);
    const boolTransaction = arrTabs.some(objTab => refTxTabIds.current.has(objTab.id));
    if ((boolUnsaved || boolTransaction) &&
      !confirm(`Some tabs have ${boolUnsaved ? 'unsaved changes' : ''}${boolUnsaved && boolTransaction ? ' or ' : ''}${
        boolTransaction ? 'an uncommitted transaction' : ''}.\n\nClose them all anyway?`)) return;
    closeTabs(arrTabs);
  };

  const errorText = (objEx: unknown) => (objEx instanceof ApiError ? objEx.detail.message : (objEx as Error).message);

  // ---- File menu ----
  // A SQL tab always runs on one connection: the active tab's, or the only one there is.
  // No tab open: the connection last used or opened in the sidebar.
  const strFileConnectionId = objActiveTab?.connectionId
    ?? arrConnections.find(objItem => objItem.id === strSelectedId)?.id
    ?? (arrConnections.length === 1 ? arrConnections[0].id : undefined);

  const openSqlFiles = async () => {
    if (!strFileConnectionId) { alert('Open a connection first: a SQL file runs on the connection of its tab.'); return; }
    try {
      const arrFiles = await api.openSqlFiles();
      if (arrFiles.length === 0) return;
      const arrNew: AppTab[] = [];
      let strFocus: string | null = null;
      for (const objFile of arrFiles) {
        const objExisting = arrTabs.find(objTab => objTab.kind === 'query' && objTab.filePath?.toLowerCase() === objFile.path.toLowerCase());
        if (objExisting) { strFocus = objExisting.id; continue; }
        const objTab: AppTab = {
          id: crypto.randomUUID(), connectionId: strFileConnectionId, kind: 'query', number: 0,
          initialSql: objFile.text, title: objFile.name, filePath: objFile.path,
        };
        arrNew.push(objTab);
        strFocus = objTab.id;
      }
      if (arrNew.length > 0) setArrTabs(arrPrev => [...arrPrev, ...arrNew]);
      if (strFocus) setStrActiveTabId(strFocus);
    } catch (objEx) {
      alert(`The file could not be opened.\n\n${errorText(objEx)}`);
    }
  };

  const saveActiveTab = async (boolSaveAs: boolean) => {
    if (objActiveTab?.kind !== 'query') return;
    const objHandle = refEditors.current.get(objActiveTab.id);
    if (!objHandle) return;
    const strTabId = objActiveTab.id;
    try {
      const objSaved = await api.saveSqlFile(boolSaveAs ? null : objActiveTab.filePath ?? null,
        objActiveTab.title ?? `${objActiveConnection?.name ?? 'query'}.sql`, objHandle.getSql());
      if (!objSaved) return; // Save dialog cancelled
      setArrTabs(arrPrev => arrPrev.map(objTab => (objTab.id === strTabId && objTab.kind === 'query'
        ? { ...objTab, title: objSaved.name, filePath: objSaved.path }
        : objTab)));
      setHsDirty(hsPrev => { const hsNext = new Set(hsPrev); hsNext.delete(strTabId); return hsNext; });
    } catch (objEx) {
      alert(`The file could not be saved.\n\n${errorText(objEx)}`);
    }
  };

  const remove = async (objConnection: Connection) => {
    if (!confirm(`Delete connection "${objConnection.name}"?`)) return;
    await api.deleteConnection(objConnection.id);
    closeTabs(arrTabs.filter(objTab => objTab.connectionId === objConnection.id));
    await reload();
  };

  /** strSchema: also load that schema (databases read one schema at a time). */
  const loadMetadata = useCallback((strId: string, boolRefresh = false, strSchema?: string) => {
    const dicLoads = refMetadataLoads.current;
    const strLoadKey = `${strId}|${strSchema ?? ''}`;
    const objPending = dicLoads.get(strLoadKey);
    if (objPending && !boolRefresh) return objPending;

    const objLoad = api.metadata(strId, boolRefresh, strSchema)
      .then(objMeta => {
        setDicMetadata(dicPrev => ({ ...dicPrev, [strId]: objMeta }));
        return objMeta;
      })
      .finally(() => { if (dicLoads.get(strLoadKey) === objLoad) dicLoads.delete(strLoadKey); });
    dicLoads.set(strLoadKey, objLoad);
    return objLoad;
  }, []);

  // ---- disconnect a connection: its tabs close their sessions, the sidebar folds it and forgets its tree ----
  const [dicDisconnect, setDicDisconnect] = useState<Record<string, number>>({});
  // Raised when the sidebar tree of a connection loads: its tabs with a failed session try again.
  const [dicReconnect, setDicReconnect] = useState<Record<string, number>>({});
  const reconnectTabs = useCallback((strConnectionId: string) =>
    setDicReconnect(dicPrev => ({ ...dicPrev, [strConnectionId]: (dicPrev[strConnectionId] ?? 0) + 1 })), []);
  const [objLink, setObjLink] = useState<{ id: string; connected: boolean; serial: number } | null>(null);
  const disconnectConnection = useCallback((strConnectionId: string) => {
    const boolTransaction = refSession.current.arrTabs.some(objTab => objTab.connectionId === strConnectionId && refTxTabIds.current.has(objTab.id));
    if (boolTransaction && !confirm('A tab of this connection has an uncommitted transaction. Disconnecting rolls it back.\n\nDisconnect anyway?')) return;
    setDicDisconnect(dicPrev => ({ ...dicPrev, [strConnectionId]: (dicPrev[strConnectionId] ?? 0) + 1 }));
    // The cached schema goes too: with it the tree would still look connected.
    setDicMetadata(dicPrev => ({ ...dicPrev, [strConnectionId]: undefined }));
    setObjLink(objPrev => ({ id: strConnectionId, connected: false, serial: (objPrev?.serial ?? 0) + 1 }));
  }, []);
  const markConnected = useCallback((strConnectionId: string) => {
    setObjLink(objPrev => (objPrev?.id === strConnectionId && objPrev.connected ? objPrev : { id: strConnectionId, connected: true, serial: (objPrev?.serial ?? 0) + 1 }));
  }, []);

  // Session of every editor tab. The sidebar shows, per connection: connected when a tab is, else connecting, else
  // failed when a tab's attempt failed; with no such tab it shows what its own tree knows.
  const [dicSessions, setDicSessions] = useState<Record<string, { connectionId: string; state: SessionState }>>({});
  const trackSession = useCallback((strTabId: string, strConnectionId: string, strState: SessionState | null) => {
    setDicSessions(dicPrev => {
      if (strState === null) {
        if (!(strTabId in dicPrev)) return dicPrev;
        const dicNext = { ...dicPrev };
        delete dicNext[strTabId];
        return dicNext;
      }
      const objOld = dicPrev[strTabId];
      return objOld?.state === strState && objOld.connectionId === strConnectionId ? dicPrev : { ...dicPrev, [strTabId]: { connectionId: strConnectionId, state: strState } };
    });
    if (strState === 'open') markConnected(strConnectionId);
  }, [markConnected]);
  const dicTabStatus = useMemo(() => {
    const dicStates: Record<string, Set<SessionState>> = {};
    for (const objItem of Object.values(dicSessions)) (dicStates[objItem.connectionId] ??= new Set()).add(objItem.state);
    const dicResult: Record<string, TreeStatus> = {};
    for (const [strId, hsStates] of Object.entries(dicStates)) {
      if (hsStates.has('open')) dicResult[strId] = 'ok';
      else if (hsStates.has('opening')) dicResult[strId] = 'loading';
      else if (hsStates.has('failed')) dicResult[strId] = 'failed';
    }
    return dicResult;
  }, [dicSessions]);

  const trackTransaction = useCallback((strTabId: string, boolOpen: boolean) => {
    if (boolOpen) refTxTabIds.current.add(strTabId);
    else refTxTabIds.current.delete(strTabId);
  }, []);

  const arrOpened = arrTabs.flatMap(objTab => {
    const objConnection = arrConnections.find(objItem => objItem.id === objTab.connectionId);
    return objConnection ? [{ objTab, objConnection }] : [];
  });

  /** The toolbar's connection box: the tab keeps its text (and file), its editor restarts on the other connection. */
  const changeTabConnection = useCallback((strTabId: string, strConnectionId: string) => {
    const strSql = refEditors.current.get(strTabId)?.getSql();
    setArrTabs(arrPrev => arrPrev.map(objTab => {
      if (objTab.id !== strTabId || objTab.kind !== 'query' || objTab.connectionId === strConnectionId) return objTab;
      const arrNumbers = arrPrev.map(objOther => (objOther.kind === 'query' && objOther.connectionId === strConnectionId ? objOther.number : 0));
      return {
        ...objTab, connectionId: strConnectionId, initialSql: strSql ?? objTab.initialSql, autoRun: false, restored: false,
        number: objTab.filePath ? 0 : Math.max(0, ...arrNumbers) + 1,
      };
    }));
  }, []);

  const tabLabel = (objTab: AppTab, objConnection: Connection) =>
    objTab.kind === 'query'
      ? objTab.title ?? `${objConnection.name}${objTab.number > 1 ? ` (${objTab.number})` : ''}`
      : objTab.object.name;

  const tabTitle = (objTab: AppTab, objConnection: Connection) =>
    objTab.kind === 'query'
      ? (objTab.filePath ? `${objTab.filePath} (${objConnection.name})` : objConnection.name)
      : `${objTab.kind === 'routine' ? 'Execute ' : ''}${objTab.object.type} ${objTab.object.schema}.${objTab.object.name} (${objConnection.name})`;

  const tabIcon = (objTab: AppTab) =>
    objTab.kind === 'query' ? <IconSqlFile intSize={14} /> : objTab.kind === 'routine' ? <IconPlay intSize={12} /> : <IconTable intSize={14} />;

  // ---- application menu ----
  const objEditor = objActiveTab?.kind === 'query' ? refEditors.current.get(objActiveTab.id) : undefined;
  const boolQueryTab = objActiveTab?.kind === 'query';
  const newTabHere = () => { if (strFileConnectionId) newQueryTab(strFileConnectionId); };
  const editorAction = (strAction: string) => () => objEditor?.trigger(strAction);

  refShortcuts.current = {
    b: () => setBoolSidebarOpen(boolPrev => !boolPrev),
    n: newTabHere,
    o: () => { openSqlFiles(); },
    s: () => { saveActiveTab(false); },
    'shift+s': () => { saveActiveTab(true); },
    w: () => { if (objActiveTab) closeTab(objActiveTab); },
    'shift+h': () => { if (objActiveConnection) setBoolHistory(true); },
    'shift+o': () => { if (objActiveConnection) setBoolFindObject(true); },
    '=': () => zoomBy(ZOOM_STEP), '+': () => zoomBy(ZOOM_STEP), 'shift++': () => zoomBy(ZOOM_STEP),
    '-': () => zoomBy(-ZOOM_STEP),
    '0': () => setDecZoom(1),
    // Focus outside the editor (grid, tree): still the editor's Find / Replace.
    ...(boolQueryTab ? { f: editorAction('actions.find'), h: editorAction('editor.action.startFindReplaceAction') } : {}),
  };

  const objChecked = <IconCheck intSize={14} />;
  const arrMenus: MenuDef[] = [
    {
      label: 'File',
      items: [
        { label: 'New SQL tab', hint: 'Ctrl+N', icon: <IconPlus intSize={14} />, disabled: !strFileConnectionId, onSelect: newTabHere },
        { label: 'Open SQL file…', hint: 'Ctrl+O', icon: <IconSqlFile intSize={14} />, disabled: !strFileConnectionId, onSelect: () => { openSqlFiles(); } },
        { kind: 'separator' },
        { label: 'Save', hint: 'Ctrl+S', disabled: !boolQueryTab, onSelect: () => { saveActiveTab(false); } },
        { label: 'Save as…', hint: 'Ctrl+Shift+S', disabled: !boolQueryTab, onSelect: () => { saveActiveTab(true); } },
        { kind: 'separator' },
        { label: 'Close tab', hint: 'Ctrl+W', disabled: !objActiveTab, onSelect: () => { if (objActiveTab) closeTab(objActiveTab); } },
        { label: 'Close all tabs', disabled: arrTabs.length === 0, onSelect: closeAllTabs },
        { kind: 'separator' },
        { label: 'Exit', hint: 'Alt+F4', onSelect: () => window.close() },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', hint: 'Ctrl+Z', disabled: !boolQueryTab, onSelect: editorAction('undo') },
        { label: 'Redo', hint: 'Ctrl+Y', disabled: !boolQueryTab, onSelect: editorAction('redo') },
        { kind: 'separator' },
        { label: 'Find', hint: 'Ctrl+F', disabled: !boolQueryTab, onSelect: editorAction('actions.find') },
        { label: 'Replace', hint: 'Ctrl+H', disabled: !boolQueryTab, onSelect: editorAction('editor.action.startFindReplaceAction') },
        { kind: 'separator' },
        { label: 'Format SQL', hint: 'Ctrl+Shift+F', disabled: !boolQueryTab, onSelect: editorAction(FORMAT_ACTION) },
        { label: 'Toggle comment', hint: 'Ctrl+/', disabled: !boolQueryTab, onSelect: editorAction('editor.action.commentLine') },
        { label: 'Select all', hint: 'Ctrl+A', disabled: !boolQueryTab, onSelect: editorAction('editor.action.selectAll') },
        { kind: 'separator' },
        { label: 'Snippets…', onSelect: () => setBoolSnippets(true) },
      ],
    },
    {
      label: 'View',
      items: [
        { label: boolSidebarOpen ? 'Hide sidebar' : 'Show sidebar', hint: 'Ctrl+B', icon: <IconSidebar intSize={14} />,
          onSelect: () => setBoolSidebarOpen(boolPrev => !boolPrev) },
        { label: 'Reset sidebar width', onSelect: () => setIntSidebarWidth(SIDEBAR_DEFAULT) },
        { kind: 'separator' },
        { label: 'Word wrap', hint: 'Alt+Z', icon: boolWordWrap ? <IconCheck intSize={14} /> : undefined, onSelect: toggleWordWrap },
        { kind: 'separator' },
        { label: 'Theme', items: THEMES.map(objTheme => ({
          label: objTheme.label, icon: objTheme.id === strTheme ? objChecked : undefined, onSelect: () => setStrTheme(objTheme.id),
        })) },
        { label: 'Interface font', items: ['', ...arrUiFonts].map(strFont => ({
          label: strFont || 'Default', icon: strFont === strUiFont ? objChecked : undefined, onSelect: () => setStrUiFont(strFont),
        })) },
        { label: 'Editor font', items: ['', ...arrCodeFonts].map(strFont => ({
          label: strFont || 'Default', icon: strFont === strCodeFont ? objChecked : undefined, onSelect: () => setStrCodeFont(strFont),
        })) },
        { kind: 'separator' },
        { label: 'Zoom in', hint: 'Ctrl+=', disabled: decZoom >= ZOOM_MAX, onSelect: () => zoomBy(ZOOM_STEP) },
        { label: 'Zoom out', hint: 'Ctrl+-', disabled: decZoom <= ZOOM_MIN, onSelect: () => zoomBy(-ZOOM_STEP) },
        { label: `Reset zoom (${Math.round(decZoom * 100)}%)`, hint: 'Ctrl+0', disabled: decZoom === 1, onSelect: () => setDecZoom(1) },
      ],
    },
    {
      label: 'Query',
      items: [
        { label: 'Run statement', hint: 'Ctrl+Enter', icon: <IconPlay intSize={12} />, disabled: !boolQueryTab, onSelect: () => objEditor?.run(false) },
        { label: 'Run all', hint: 'F5', disabled: !boolQueryTab, onSelect: () => objEditor?.run(true) },
        { label: 'Stop', disabled: !boolQueryTab, onSelect: () => objEditor?.stop() },
        { label: 'Explain plan', hint: 'Ctrl+Shift+E', disabled: !boolQueryTab, onSelect: editorAction('dbstudio.explain') },
        { kind: 'separator' },
        { label: 'Commit', disabled: !boolQueryTab, onSelect: () => objEditor?.commit() },
        { label: 'Rollback', disabled: !boolQueryTab, onSelect: () => objEditor?.rollback() },
        { kind: 'separator' },
        { label: 'History…', hint: 'Ctrl+Shift+H', icon: <IconHistory intSize={14} />, disabled: !objActiveConnection,
          onSelect: () => setBoolHistory(true) },
      ],
    },
    {
      label: 'Connection',
      items: [
        { label: 'New connection…', icon: <IconPlus intSize={14} />, onSelect: () => setObjDialog({ mode: 'new' }) },
        { label: 'Edit this connection…', disabled: !objActiveConnection,
          onSelect: () => { if (objActiveConnection) setObjDialog({ mode: 'edit', connection: objActiveConnection }); } },
        { label: 'Disconnect', disabled: !objActiveConnection,
          onSelect: () => { if (objActiveConnection) disconnectConnection(objActiveConnection.id); } },
        { label: 'Refresh schema', disabled: !objActiveConnection,
          onSelect: () => { if (objActiveConnection) loadMetadata(objActiveConnection.id, true).catch(() => {}); } },
        { kind: 'separator' },
        { label: 'Find object…', hint: 'Ctrl+Shift+O', disabled: !objActiveConnection, onSelect: () => setBoolFindObject(true) },
        { label: 'Sessions and locks…', disabled: !objActiveConnection, onSelect: () => setBoolSessions(true) },
        { kind: 'separator' },
        { label: 'Delete this connection…', danger: true, disabled: !objActiveConnection,
          onSelect: () => { if (objActiveConnection) remove(objActiveConnection); } },
      ],
    },
    {
      label: 'Help',
      items: [
        { label: 'About DbStudio / Check for updates…', onSelect: () => setBoolUpdate(true) },
      ],
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <MenuBar arrMenus={arrMenus} />
      {boolUpdate && (
        <UpdateDialog onClose={() => setBoolUpdate(false)}
          strUnsaved={(() => {
            const boolUnsaved = arrTabs.some(isUnsaved);
            const boolTransaction = arrTabs.some(objTab => refTxTabIds.current.has(objTab.id));
            return boolUnsaved || boolTransaction
              ? `Some tabs have ${boolUnsaved ? 'unsaved changes' : ''}${boolUnsaved && boolTransaction ? ' and ' : ''}${boolTransaction ? 'an uncommitted transaction (it will be rolled back)' : ''}.`
              : null;
          })()} />
      )}
      {boolSnippets && (
        <SnippetsDialog arrInitial={getSnippets()}
          onInsert={objEditor ? strBody => objEditor.insertSnippet(strBody) : null}
          onSaved={setSnippets}
          onClose={() => setBoolSnippets(false)} />
      )}
      {boolFindObject && objActiveConnection && (
        <FindObjectDialog objConnection={objActiveConnection} onOpen={objObject => openObject(objActiveConnection.id, objObject)}
          onClose={() => setBoolFindObject(false)} />
      )}
      {boolSessions && objActiveConnection && <SessionsDialog objConnection={objActiveConnection} onClose={() => setBoolSessions(false)} />}
      {boolHistory && objActiveConnection && (
        <HistoryDialog objConnection={objActiveConnection}
          onInsert={objEditor ? strSql => objEditor.insertText(strSql) : null}
          onOpenTab={strSql => newQueryTab(objActiveConnection.id, strSql)}
          onClose={() => setBoolHistory(false)} />
      )}
      <div className="flex min-h-0 flex-1">
      <ConnectionList
        arrConnections={arrConnections}
        objFolders={objFolders}
        onFolders={setObjFolders}
        strActiveId={objActiveTab?.connectionId ?? strSelectedId}
        onSelect={setStrSelectedId}
        hsOpenIds={new Set(arrTabs.map(objTab => objTab.connectionId))}
        strError={strLoadError}
        onOpen={open}
        onNew={strFolderId => { refNewFolder.current = strFolderId ?? null; setObjDialog({ mode: 'new' }); }}
        onEdit={objConnection => setObjDialog({ mode: 'edit', connection: objConnection })}
        onDelete={remove}
        intWidth={intSidebarWidth}
        boolHidden={!boolSidebarOpen}
        objLink={objLink}
        onDisconnect={disconnectConnection}
        onTreeConnected={reconnectTabs}
        onNewTab={strId => newQueryTab(strId)}
        dicTabStatus={dicTabStatus}
        renderTree={(objConnection, boolActive, objControl) => {
          const objReveal = boolActive && objActiveTab && objActiveTab.kind !== 'query' ? objActiveTab.object : null;
          return objConnection.kind === 'Redis'
            ? (
              <RedisTree
                objConnection={objConnection}
                onOpenObject={objObject => openObject(objConnection.id, objObject)}
                onOpenSql={(strSql, boolAutoRun) => newQueryTab(objConnection.id, strSql, boolAutoRun)}
                objReveal={objReveal}
                intRefresh={objControl.refresh}
                onStatus={objControl.onStatus}
                onError={objControl.onError}
              />
            )
            : (
              <ObjectTree
                objConnection={objConnection}
                objMetadata={dicMetadata[objConnection.id]}
                loadMetadata={loadMetadata}
                onOpenObject={objObject => openObject(objConnection.id, objObject)}
                onOpenSql={(strSql, boolAutoRun) => newQueryTab(objConnection.id, strSql, boolAutoRun)}
                onExecuteRoutine={objRoutine => openObject(objConnection.id, objRoutine, 'routine')}
                objReveal={objReveal}
                strFilter={objControl.filter}
                onFilter={objControl.onFilter}
                intRefresh={objControl.refresh}
                onStatus={objControl.onStatus}
                onError={objControl.onError}
                onOpenData={objObject => newQueryTab(
                  objConnection.id,
                  selectAllQuery(objConnection.kind, objObject.schema, objObject.name),
                  true)}
              />
            );
        }}
      />

      {/* drag to resize the sidebar, double-click for the default width */}
      {boolSidebarOpen && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize, double-click to reset"
          onPointerDown={startSidebarResize}
          onDoubleClick={() => setIntSidebarWidth(SIDEBAR_DEFAULT)}
          className="w-1 shrink-0 cursor-col-resize border-l border-line hover:bg-accent/60 active:bg-accent"
        />
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {/* No scrollbar (it would cover the tabs): the wheel scrolls the strip, and the active tab scrolls itself into view. */}
        <div className="flex h-9 shrink-0 items-end gap-px overflow-x-auto border-b border-line px-1.5 [scrollbar-width:none]" role="tablist"
          onWheel={objEvent => { objEvent.currentTarget.scrollLeft += objEvent.deltaX || objEvent.deltaY; }}>
            <button
              className={`icon-btn icon-btn-sm mb-1 mr-1 ${boolSidebarOpen ? '' : 'text-accent'}`}
              aria-label={boolSidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
              aria-pressed={boolSidebarOpen}
              title={`${boolSidebarOpen ? 'Hide' : 'Show'} the sidebar (Ctrl+B)`}
              onClick={() => setBoolSidebarOpen(boolPrev => !boolPrev)}
            >
              <IconSidebar />
            </button>
            {arrOpened.map(({ objTab, objConnection }) => (
              <div
                key={objTab.id}
                role="tab"
                aria-selected={objTab.id === strActiveTabId}
                ref={objTab.id === strActiveTabId ? objElement => objElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined}
                title={tabTitle(objTab, objConnection)}
                onClick={() => setStrActiveTabId(objTab.id)}
                draggable
                onDragStart={objEvent => {
                  refDragTab.current = objTab.id;
                  objEvent.dataTransfer.effectAllowed = 'move';
                  objEvent.dataTransfer.setData('text/plain', tabLabel(objTab, objConnection));
                }}
                onDragOver={objEvent => {
                  if (!refDragTab.current) return; // something else is being dragged
                  objEvent.preventDefault();
                  objEvent.dataTransfer.dropEffect = 'move';
                  const objRect = objEvent.currentTarget.getBoundingClientRect();
                  const boolAfter = objEvent.clientX > objRect.left + objRect.width / 2;
                  setObjDropTab(objPrev => (objPrev?.id === objTab.id && objPrev.after === boolAfter ? objPrev : { id: objTab.id, after: boolAfter }));
                }}
                onDrop={objEvent => {
                  objEvent.preventDefault();
                  if (refDragTab.current && objDropTab) moveTab(refDragTab.current, objDropTab.id, objDropTab.after);
                }}
                onDragEnd={() => { refDragTab.current = null; setObjDropTab(null); }}
                className={`group flex h-8 max-w-56 shrink-0 items-center gap-2 rounded-t border border-b-0 px-3 ${
                  objTab.id === strActiveTabId ? 'border-line bg-panel' : 'border-transparent text-muted hover:bg-hover'
                }`}
                style={{
                  boxShadow: [
                    objTab.id === strActiveTabId ? `inset 0 2px 0 ${envVar(objConnection.color)}` : '',
                    // where the dragged tab lands
                    objDropTab?.id === objTab.id && refDragTab.current !== objTab.id ? `inset ${objDropTab.after ? '-3px' : '3px'} 0 0 var(--accent)` : '',
                  ].filter(Boolean).join(', ') || undefined,
                }}
              >
                <span style={{ color: envVar(objConnection.color) }}>{tabIcon(objTab)}</span>
                <span className="truncate">{tabLabel(objTab, objConnection)}</span>
                {(objTab.kind === 'query' ? hsDirty.has(objTab.id) : hsSourceDirty.has(objTab.id)) && (
                  <span className="-ml-1 text-accent" title="Not saved" aria-label="Not saved">●</span>
                )}
                <button
                  aria-label={`Close ${tabLabel(objTab, objConnection)}`}
                  onClick={objEvent => { objEvent.stopPropagation(); closeTab(objTab); }}
                  className={`icon-btn icon-btn-sm -mr-1.5 h-5 min-w-5 group-hover:opacity-100 ${objTab.id === strActiveTabId ? '' : 'opacity-0'}`}
                >
                  <IconClose intSize={12} />
                </button>
              </div>
            ))}
            {objActiveTab && (
              <button
                aria-label="New editor tab on this connection"
                title="New editor tab on this connection"
                onClick={() => newQueryTab(objActiveTab.connectionId)}
                className="icon-btn icon-btn-sm mb-1 ml-1"
              >
                <IconPlus intSize={14} />
              </button>
            )}
        </div>

        <div className="relative min-h-0 flex-1">
          {arrOpened.map(({ objTab, objConnection }) => (objTab.kind === 'routine'
            ? (
              <RoutineRunner
                key={objTab.id}
                objConnection={objConnection}
                objRoutine={objTab.object}
                boolActive={objTab.id === strActiveTabId}
              />
            )
            : objTab.kind === 'object'
            ? (
              <ObjectViewer
                key={objTab.id}
                objConnection={objConnection}
                objObject={objTab.object}
                boolActive={objTab.id === strActiveTabId}
                onOpenSql={(strSql, boolAutoRun) => newQueryTab(objConnection.id, strSql, boolAutoRun)}
                onExecute={() => openObject(objConnection.id, objTab.object, 'routine')}
                onDirtyChange={boolDirty => markSource(objTab.id, boolDirty)}
                loadMetadata={loadMetadata}
                objMetadata={dicMetadata[objConnection.id]}
                onOpenObject={objObject => openObject(objConnection.id, objObject)}
                onRenamed={strNewName => setArrTabs(arrPrev => arrPrev.map(objItem => (objItem.id === objTab.id && objItem.kind === 'object'
                  ? { ...objItem, object: { ...objItem.object, name: strNewName } }
                  : objItem)))}
              />
            )
            : (
              <QueryWorkspace
                // another connection = a new editor: session, dialect and metadata all belong to the connection
                key={`${objTab.id}:${objTab.connectionId}`}
                arrConnections={arrConnections}
                onChangeConnection={changeTabConnection}
                strTabId={objTab.id}
                objConnection={objConnection}
                boolActive={objTab.id === strActiveTabId}
                objMetadata={dicMetadata[objConnection.id]}
                loadMetadata={loadMetadata}
                onTransactionChange={trackTransaction}
                onHandle={registerEditor}
                onContentChange={markDirty}
                onOpenSql={strSql => newQueryTab(objConnection.id, strSql, false)}
                onOpenObject={objObject => openObject(objConnection.id, objObject)}
                strInitialSql={objTab.initialSql}
                boolAutoRun={objTab.autoRun}
                boolWordWrap={boolWordWrap}
                intDisconnect={dicDisconnect[objConnection.id] ?? 0}
                intReconnect={dicReconnect[objConnection.id] ?? 0}
                onDisconnect={disconnectConnection}
                onSessionState={trackSession}
                onToggleWordWrap={toggleWordWrap}
                boolLazyConnect={objTab.restored && objTab.id !== strActiveTabId}
              />
            )))}

          {arrOpened.length === 0 && (
            <div className="grid h-full place-items-center text-muted">
              <div className="text-center">
                <p className="mb-3">Pick a connection on the left to start writing queries.</p>
                <button className="btn" onClick={() => setObjDialog({ mode: 'new' })}>New connection</button>
              </div>
            </div>
          )}
        </div>
      </main>
      </div>

      <Toaster />

      {objDialog && (
        <ConnectionDialog
          objState={objDialog}
          onClose={() => { refNewFolder.current = null; setObjDialog(null); }}
          onSaved={async objSaved => {
            const strFolderId = objDialog.mode === 'new' ? refNewFolder.current : null;
            refNewFolder.current = null;
            setObjDialog(null);
            if (strFolderId && objFolders.folders.some(objItem => objItem.id === strFolderId))
              setObjFolders(moveConnection(objFolders, objSaved.id, strFolderId));
            setDicMetadata(dicPrev => ({ ...dicPrev, [objSaved.id]: undefined }));
            await reload();
            open(objSaved.id);
          }}
        />
      )}
    </div>
  );
}
