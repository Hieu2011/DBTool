import { useEffect, useRef, useState } from 'react';
import type { Connection, ConnectionFolder, FolderLayout } from '../types';
import { addFolder, chainOf, colorOf, countIn, deleteFolder, FOLDER_COLORS, FOLDER_ICONS, folderOf, isInside, moveConnection, moveFolder, pathOf, renameFolder, setExpanded, setStyle } from '../folders';
import { KIND_LABEL } from '../types';
import { envVar } from '../envColor';
import {
  IconChevronDown, IconChevronRight, IconClose, IconCloud, IconDatabase, IconFlag, IconFolder, IconFolderOpen, IconFolderPlus, IconHeart, IconPackage,
  IconPencil, IconPlus, IconRefresh, IconRocket, IconServer, IconStar, IconTrash, IconTrigger, KindIcon,
} from './icons';
import type { TreeStatus } from './useOuterScroll';
import { ContextMenu, type MenuItem } from './ContextMenu';

/** What the sidebar hands each tree: the one filter box and the Refresh button of its connection's row. */
export interface TreeControl {
  filter: string; onFilter: (strFilter: string) => void; refresh: number;
  onStatus: (strStatus: TreeStatus) => void;
  onError: (strMessage: string, boolRefresh: boolean) => void;
}

const STATUS_COLOR: Record<TreeStatus, string> = { idle: 'var(--muted)', loading: 'var(--env-amber)', ok: 'var(--success)', failed: 'var(--danger)' };
const STATUS_LABEL: Record<TreeStatus, string> = { idle: 'Not connected', loading: 'Connecting…', ok: 'Connected', failed: 'Connection failed' };

interface Props {
  arrConnections: Connection[];
  /** Folders that group the connections (kept on the server). */
  objFolders: FolderLayout;
  onFolders: (objLayout: FolderLayout) => void;
  strActiveId: string | null;
  /** Connections that have at least one tab open. */
  hsOpenIds: Set<string>;
  strError: string | null;
  onOpen: (strId: string) => void;
  /** The user opened this group without opening a tab: menu commands then target it. */
  onSelect: (strId: string) => void;
  /** strFolderId: the folder the new connection goes into. */
  onNew: (strFolderId?: string) => void;
  onEdit: (objConnection: Connection) => void;
  onDelete: (objConnection: Connection) => void;
  /** Right-click menu: a new editor tab on the connection, and closing everything it has open. */
  onNewTab: (strId: string) => void;
  onDisconnect: (strId: string) => void;
  /** The tree of a connection just loaded: tabs whose session had failed connect again. */
  onTreeConnected: (strId: string) => void;
  intWidth: number;
  /** Hidden keeps the sidebar mounted, so the object trees keep what is open and loaded. */
  boolHidden: boolean;
  /** Latest connect / disconnect of a connection from its tabs: connected unfolds it, disconnected folds it and drops its tree. */
  objLink: { id: string; connected: boolean; serial: number } | null;
  /** State of each connection as its editor tabs see it; it wins over what the tree knows. */
  dicTabStatus: Record<string, TreeStatus>;
  /** The object / key tree of one connection, shown under its row. */
  renderTree: (objConnection: Connection, boolActive: boolean, objControl: TreeControl) => React.ReactNode;
}

const DRAG_TYPE = 'text/dbstudio-item';

/** Glyph of each FOLDER_ICONS key. */
const FOLDER_GLYPH: Record<(typeof FOLDER_ICONS)[number], typeof IconFolder> = {
  star: IconStar, database: IconDatabase, server: IconServer, rocket: IconRocket, cloud: IconCloud, heart: IconHeart, flag: IconFlag, bolt: IconTrigger, box: IconPackage,
};
const glyphOf = (strIcon: string | null | undefined, boolOpen: boolean) =>
  FOLDER_GLYPH[strIcon as keyof typeof FOLDER_GLYPH] ?? (boolOpen ? IconFolderOpen : IconFolder);
const capital = (strText: string) => strText[0].toUpperCase() + strText.slice(1);
const colorDot = (strColor: string) => <span className="h-2.5 w-2.5 rounded-full" style={{ background: strColor }} />;

const without = (hsSet: Set<string>, strId: string) => { const hsNext = new Set(hsSet); hsNext.delete(strId); return hsNext; };

/**
 * Sidebar: one tree for everything. Each connection is a top-level node with its objects under it, and the whole
 * list scrolls as one (the trees virtualize their rows against this scroller, see useOuterScroll).
 */
export function ConnectionList({
  arrConnections, objFolders, onFolders, strActiveId, hsOpenIds, strError, onOpen, onSelect, onNew, onEdit, onDelete, onNewTab, onDisconnect, onTreeConnected, intWidth, boolHidden, objLink, dicTabStatus, renderTree,
}: Props) {
  const [hsExpanded, setHsExpanded] = useState<Set<string>>(new Set());
  // A tree stays mounted once shown: collapsing a connection must not drop what it loaded.
  const [hsMounted, setHsMounted] = useState<Set<string>>(new Set());
  const [strFilter, setStrFilter] = useState('');
  const [dicRefresh, setDicRefresh] = useState<Record<string, number>>({});
  const [dicStatus, setDicStatus] = useState<Record<string, TreeStatus>>({});
  const [objFailure, setObjFailure] = useState<{ id: string; message: string; refresh: boolean } | null>(null);
  // A tree got through (Retry) where a tab had failed: without this the tab's failure keeps the icon red.
  const refTreeStatus = useRef<Record<string, TreeStatus>>({});
  const refOnTreeConnected = useRef(onTreeConnected);
  refOnTreeConnected.current = onTreeConnected;
  useEffect(() => {
    for (const [strId, strStatus] of Object.entries(dicStatus))
      if (strStatus === 'ok' && refTreeStatus.current[strId] !== 'ok') refOnTreeConnected.current(strId);
    refTreeStatus.current = dicStatus;
  }, [dicStatus]);
  const retry = (strId: string) => setDicRefresh(dicPrev => ({ ...dicPrev, [strId]: (dicPrev[strId] ?? 0) + 1 }));
  const [objMenu, setObjMenu] = useState<{ x: number; y: number; id: string; folder: boolean } | null>(null);
  // Folder being renamed (a new folder starts this way) and the drop target while dragging ('root' = top level).
  const [objEdit, setObjEdit] = useState<{ id: string; name: string } | null>(null);
  const [strDrop, setStrDrop] = useState<string | null>(null);
  const refDrag = useRef<{ kind: 'conn' | 'folder'; id: string } | null>(null);
  const objFailed = objFailure ? arrConnections.find(objItem => objItem.id === objFailure.id) : undefined;

  useEffect(() => {
    if (!objFailure) return;
    const onKey = (objEvent: KeyboardEvent) => objEvent.key === 'Escape' && setObjFailure(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [objFailure]);

  const expand = (strId: string) => {
    setHsExpanded(hsPrev => (hsPrev.has(strId) ? hsPrev : new Set(hsPrev).add(strId)));
    setHsMounted(hsPrev => (hsPrev.has(strId) ? hsPrev : new Set(hsPrev).add(strId)));
  };

  const toggle = (strId: string) => {
    if (hsExpanded.has(strId)) setHsExpanded(hsPrev => without(hsPrev, strId));
    else { expand(strId); onSelect(strId); }
  };

  useEffect(() => {
    if (!objLink) return;
    const strId = objLink.id;
    if (objLink.connected) {
      expand(strId);
      // A tab got through where the tree had failed: the tree tries again.
      if (dicStatus[strId] === 'failed') retry(strId);
      return;
    }
    // Unmounted: the tree's own connection state goes with it, and unfolding it later connects afresh.
    setHsExpanded(hsPrev => without(hsPrev, strId));
    setHsMounted(hsPrev => without(hsPrev, strId));
    setDicStatus(dicPrev => ({ ...dicPrev, [strId]: 'idle' }));
  }, [objLink]);

  const arrConnectionIds = arrConnections.map(objItem => objItem.id);
  const createFolder = (strParentId: string | null, strMoveId?: string) => {
    const objAdded = addFolder(objFolders, 'New folder', strParentId);
    onFolders(strMoveId ? moveConnection(objAdded.objLayout, strMoveId, objAdded.strId) : objAdded.objLayout);
    setObjEdit({ id: objAdded.strId, name: 'New folder' });
  };
  const commitEdit = () => {
    if (!objEdit) return;
    const strName = objEdit.name.trim();
    if (strName) onFolders(renameFolder(objFolders, objEdit.id, strName.slice(0, 100)));
    setObjEdit(null);
  };
  const removeFolder = (objFolder: ConnectionFolder) => {
    const intIn = countIn(objFolders, objFolder.id, arrConnectionIds);
    const strNote = intIn ? `\n\nThe ${intIn} connection(s) inside move up one level; none is deleted.` : '';
    if (window.confirm(`Delete folder "${objFolder.name}"?${strNote}`)) onFolders(deleteFolder(objFolders, objFolder.id));
  };
  /** Menu entries that move something into a folder (or out to the top level). */
  const moveEntries = (strCurrent: string | null, fnMove: (strFolderId: string | null) => void, strSkipId?: string): MenuItem[] => [
    { label: 'Top level', disabled: strCurrent === null, onSelect: () => fnMove(null) },
    ...objFolders.folders.filter(objItem => !strSkipId || !isInside(objFolders, objItem.id, strSkipId))
      .map((objItem): MenuItem => ({ label: pathOf(objFolders, objItem.id), disabled: strCurrent === objItem.id, onSelect: () => fnMove(objItem.id) })),
  ];

  const startDrag = (objEvent: React.DragEvent, strKind: 'conn' | 'folder', strId: string) => {
    objEvent.stopPropagation();
    objEvent.dataTransfer.setData(DRAG_TYPE, strId);
    objEvent.dataTransfer.effectAllowed = 'move';
    refDrag.current = { kind: strKind, id: strId };
  };
  const endDrag = () => { refDrag.current = null; setStrDrop(null); };
  /** Drop on a folder (null = top level). */
  const dropOn = (strFolderId: string | null) => {
    const objDrag = refDrag.current;
    endDrag();
    if (!objDrag) return;
    onFolders(objDrag.kind === 'conn' ? moveConnection(objFolders, objDrag.id, strFolderId) : moveFolder(objFolders, objDrag.id, strFolderId));
  };
  /** A folder takes the drag unless it is the dragged folder or sits under it. */
  const canDrop = (strFolderId: string) => !!refDrag.current && (refDrag.current.kind === 'conn' || !isInside(objFolders, strFolderId, refDrag.current.id));

  /** Right-click on a folder row. */
  const folderMenuItems = (strId: string): MenuItem[] => {
    const objFolder = objFolders.folders.find(objItem => objItem.id === strId);
    if (!objFolder) return [];
    const strColor = colorOf(objFolders, strId);
    const strHex = strColor ? FOLDER_COLORS[strColor] : 'var(--muted)';
    const Glyph = glyphOf(objFolder.icon, false);
    return [
      { kind: 'header', label: objFolder.name },
      { label: 'New connection here…', icon: <IconPlus intSize={14} />, onSelect: () => onNew(strId) },
      { label: 'New subfolder', icon: <IconFolderPlus intSize={14} />, onSelect: () => createFolder(strId) },
      { label: 'Rename', icon: <IconPencil intSize={14} />, onSelect: () => setObjEdit({ id: strId, name: objFolder.name }) },
      { label: 'Move to folder', items: moveEntries(objFolder.parentId, strTo => onFolders(moveFolder(objFolders, strId, strTo)), strId) },
      { kind: 'separator' },
      { label: 'Color', icon: colorDot(strHex), items: [
        { label: objFolder.parentId ? 'Same as parent' : 'None', disabled: !objFolder.color, onSelect: () => onFolders(setStyle(objFolders, strId, { color: null })) },
        { kind: 'separator' },
        ...Object.entries(FOLDER_COLORS).map(([strKey, strValue]): MenuItem => ({
          label: capital(strKey), icon: colorDot(strValue), disabled: objFolder.color === strKey, onSelect: () => onFolders(setStyle(objFolders, strId, { color: strKey })),
        })),
      ] },
      { label: 'Icon', icon: <span style={{ color: strHex }}><Glyph intSize={14} /></span>, items: [
        { label: 'Folder', icon: <IconFolder intSize={14} />, disabled: !objFolder.icon, onSelect: () => onFolders(setStyle(objFolders, strId, { icon: null })) },
        ...FOLDER_ICONS.map((strKey): MenuItem => {
          const Item = FOLDER_GLYPH[strKey];
          return { label: capital(strKey), icon: <Item intSize={14} />, disabled: objFolder.icon === strKey, onSelect: () => onFolders(setStyle(objFolders, strId, { icon: strKey })) };
        }),
      ] },
      { kind: 'separator' },
      { label: 'Delete folder', icon: <IconTrash intSize={14} />, danger: true, onSelect: () => removeFolder(objFolder) },
    ];
  };

  /** Right-click on a connection row. */
  const menuItems = (strId: string): MenuItem[] => {
    const objConnection = arrConnections.find(objItem => objItem.id === strId);
    if (!objConnection) return [];
    const strStatus = dicTabStatus[strId] ?? dicStatus[strId] ?? 'idle';
    return [
      { kind: 'header', label: objConnection.name },
      // Unfolding mounts the tree, which connects; a tree that already failed tries again.
      { label: 'Connect', disabled: strStatus === 'ok' || strStatus === 'loading',
        onSelect: () => { if (hsMounted.has(strId)) retry(strId); expand(strId); onSelect(strId); } },
      { label: 'Disconnect', disabled: strStatus === 'idle', onSelect: () => onDisconnect(strId) },
      { kind: 'separator' },
      { label: 'New SQL tab', icon: <IconPlus intSize={14} />, onSelect: () => { expand(strId); onNewTab(strId); } },
      { label: 'Refresh', icon: <IconRefresh intSize={14} />, disabled: !hsMounted.has(strId), onSelect: () => retry(strId) },
      { kind: 'separator' },
      { label: 'Move to folder', icon: <IconFolder intSize={14} />,
        items: [...moveEntries(folderOf(objFolders, strId), strTo => onFolders(moveConnection(objFolders, strId, strTo))),
          { kind: 'separator' }, { label: 'New folder…', icon: <IconFolderPlus intSize={14} />, onSelect: () => createFolder(null, strId) }] },
      { kind: 'separator' },
      { label: 'Edit connection…', icon: <IconPencil intSize={14} />, onSelect: () => onEdit(objConnection) },
      { label: 'Delete connection', icon: <IconTrash intSize={14} />, danger: true, onSelect: () => onDelete(objConnection) },
    ];
  };

  // The connection of the active tab opens by itself.
  useEffect(() => {
    if (!strActiveId) return;
    expand(strActiveId);
    // Its folders open too, or the active connection would stay hidden.
    const arrClosed = chainOf(objFolders, folderOf(objFolders, strActiveId))
      .filter(strFolder => !objFolders.folders.find(objItem => objItem.id === strFolder)?.expanded);
    if (arrClosed.length) onFolders(setExpanded(objFolders, arrClosed, true));
  }, [strActiveId]);

  // A deleted connection leaves no tree behind.
  useEffect(() => {
    const hsIds = new Set(arrConnections.map(objItem => objItem.id));
    setHsMounted(hsPrev => ([...hsPrev].every(strId => hsIds.has(strId)) ? hsPrev : new Set([...hsPrev].filter(strId => hsIds.has(strId)))));
  }, [arrConnections]);

  const renderConnection = (objConnection: Connection) => {
    const strId = objConnection.id;
    const boolActive = strId === strActiveId;
    const boolExpanded = hsExpanded.has(strId);
    const boolOpen = hsOpenIds.has(strId);
    const Chevron = boolExpanded ? IconChevronDown : IconChevronRight;
    const strStatus = dicTabStatus[strId] ?? dicStatus[strId] ?? 'idle';
    return (
      <section key={strId} aria-label={objConnection.name}>
        {/* h-9 = TREE_STICKY_TOP: stays on top while its own tree scrolls under it */}
        <div
          tabIndex={0}
          aria-expanded={boolExpanded}
          onClick={() => { expand(strId); onOpen(strId); }}
          onKeyDown={objEvent => {
            if (objEvent.target !== objEvent.currentTarget) return;
            if (objEvent.key === 'Enter') { expand(strId); onOpen(strId); }
            if (objEvent.key === 'ArrowRight') { expand(strId); onSelect(strId); }
            if (objEvent.key === 'ArrowLeft') setHsExpanded(hsPrev => without(hsPrev, strId));
          }}
          onDoubleClick={() => onEdit(objConnection)}
          draggable
          onDragStart={objEvent => startDrag(objEvent, 'conn', strId)}
          onDragEnd={endDrag}
          onContextMenu={objEvent => { objEvent.preventDefault(); setObjMenu({ x: objEvent.clientX, y: objEvent.clientY, id: strId, folder: false }); }}
          title={`Name: ${objConnection.name}\n${KIND_LABEL[objConnection.kind]}: ${objConnection.host}:${objConnection.port}${objConnection.database ? `/${objConnection.database}` : ''}${objConnection.username ? `\nUser: ${objConnection.username}` : ''}`}
          className={`group sticky top-0 z-20 flex h-9 items-center gap-1.5 pl-1.5 pr-1.5 ${boolActive ? 'bg-panel' : 'bg-bg'} hover:bg-hover`}
          style={{ boxShadow: `inset 3px 0 0 ${boolActive || objConnection.color !== 'slate' ? envVar(objConnection.color) : 'transparent'}` }}
        >
          <button className="icon-btn icon-btn-sm h-5 min-w-5 px-0" aria-label={boolExpanded ? 'Collapse' : 'Expand'}
            onClick={objEvent => { objEvent.stopPropagation(); toggle(strId); }}
            onDoubleClick={objEvent => objEvent.stopPropagation()}>
            <Chevron intSize={14} />
          </button>
          <KindIcon strKind={objConnection.kind} intSize={17} boolMuted={strStatus !== 'ok'} />
          <span className={`shrink-0 truncate ${boolOpen ? 'font-semibold' : 'font-medium'}`} style={{ maxWidth: '60%' }}>{objConnection.name}</span>
          <span className="min-w-0 flex-1 truncate text-[11px] italic text-muted">{objConnection.host}:{objConnection.port}</span>
          {/* Reload and Edit show on hover; Delete / Disconnect live in the right-click menu */}
          {boolExpanded && (
            <button className={`icon-btn icon-btn-sm group-hover:inline-flex group-focus-within:inline-flex ${strStatus === 'loading' ? 'inline-flex' : 'hidden'}`} aria-label={`Refresh ${objConnection.name}`}
              title="Connect again and reload the list" onClick={objEvent => { objEvent.stopPropagation(); retry(strId); }}>
              <IconRefresh intSize={14} className={strStatus === 'loading' ? 'spin' : ''} />
            </button>
          )}
          <button className="icon-btn icon-btn-sm hidden group-hover:inline-flex group-focus-within:inline-flex" aria-label={`Edit ${objConnection.name}`}
            title="Edit connection" onClick={objEvent => { objEvent.stopPropagation(); onEdit(objConnection); }}>
            <IconPencil intSize={14} />
          </button>
          <span className={`mx-1 h-2 w-2 shrink-0 rounded-full ${strStatus === 'loading' ? 'dot-pulse' : ''}`} title={STATUS_LABEL[strStatus]}
            style={{ background: STATUS_COLOR[strStatus], opacity: strStatus === 'idle' ? 0.45 : 1 }} />
        </div>

        {hsMounted.has(strId) && (
          <div className={`pl-3 ${boolExpanded ? '' : 'hidden'}`}>
            {renderTree(objConnection, boolActive, {
              filter: strFilter, onFilter: setStrFilter, refresh: dicRefresh[strId] ?? 0,
              onStatus: strNext => setDicStatus(dicPrev => (dicPrev[strId] === strNext ? dicPrev : { ...dicPrev, [strId]: strNext })),
              onError: (strMessage, boolRefresh) => setObjFailure({ id: strId, message: strMessage, refresh: boolRefresh }),
            })}
          </div>
        )}
      </section>
    );
  };

  const renderFolder = (objFolder: ConnectionFolder): React.ReactNode => {
    const strId = objFolder.id;
    const arrKids = objFolders.folders.filter(objItem => objItem.parentId === strId);
    const arrInside = arrConnections.filter(objItem => folderOf(objFolders, objItem.id) === strId);
    const boolEditing = objEdit?.id === strId;
    const strColor = colorOf(objFolders, strId);
    const strHex = strColor ? FOLDER_COLORS[strColor] : null;
    const Glyph = glyphOf(objFolder.icon, objFolder.expanded);
    return (
      <div key={strId}>
        <div
          draggable={!boolEditing}
          onDragStart={objEvent => startDrag(objEvent, 'folder', strId)}
          onDragEnd={endDrag}
          onDragOver={objEvent => { if (canDrop(strId)) { objEvent.preventDefault(); objEvent.stopPropagation(); setStrDrop(strId); } }}
          onDrop={objEvent => { if (canDrop(strId)) { objEvent.preventDefault(); objEvent.stopPropagation(); dropOn(strId); } }}
          onClick={() => onFolders(setExpanded(objFolders, [strId], !objFolder.expanded))}
          onDoubleClick={() => setObjEdit({ id: strId, name: objFolder.name })}
          onContextMenu={objEvent => { objEvent.preventDefault(); setObjMenu({ x: objEvent.clientX, y: objEvent.clientY, id: strId, folder: true }); }}
          className={`folder-row group flex h-8 cursor-pointer items-center gap-1.5 pl-1.5 pr-2 hover:bg-hover ${boolEditing ? 'folder-new' : ''} ${strDrop === strId ? 'bg-hover outline outline-1 -outline-offset-1 outline-accent' : ''}`}
          style={strHex ? { boxShadow: `inset 3px 0 0 ${strHex}` } : undefined}
        >
          <span className="grid h-5 min-w-5 place-items-center text-muted">{objFolder.expanded ? <IconChevronDown intSize={14} /> : <IconChevronRight intSize={14} />}</span>
          <span className="folder-icon" style={{ color: strHex ?? 'var(--muted)' }}><Glyph intSize={17} /></span>
          {boolEditing ? (
            <input autoFocus className="field h-6 min-w-0 flex-1 py-0" value={objEdit.name} maxLength={100} spellCheck={false}
              onFocus={objEvent => objEvent.target.select()} onClick={objEvent => objEvent.stopPropagation()} onDoubleClick={objEvent => objEvent.stopPropagation()}
              onChange={objEvent => setObjEdit({ id: strId, name: objEvent.target.value })} onBlur={commitEdit}
              onKeyDown={objEvent => { if (objEvent.key === 'Enter') commitEdit(); if (objEvent.key === 'Escape') setObjEdit(null); }} />
          ) : (
            <>
              <span className="min-w-0 truncate font-medium" title={objFolder.name}>{objFolder.name}</span>
              <span className={`shrink-0 rounded-full px-1.5 text-[11px] tabular-nums ${strHex ? 'font-semibold' : 'text-muted'}`}
                style={strHex ? { color: strHex, background: `color-mix(in srgb, ${strHex} 16%, transparent)` } : undefined}>
                {countIn(objFolders, strId, arrConnectionIds)}
              </span>
              <button className="icon-btn icon-btn-sm ml-auto hidden shrink-0 group-hover:inline-flex" aria-label={`New connection in ${objFolder.name}`}
                title="New connection in this folder" onClick={objEvent => { objEvent.stopPropagation(); onNew(strId); }}
                onDoubleClick={objEvent => objEvent.stopPropagation()}>
                <IconPlus intSize={14} />
              </button>
            </>
          )}
        </div>
        {/* hidden, not unmounted: the object trees inside keep what they loaded */}
        <div className={`pl-3 ${objFolder.expanded ? '' : 'hidden'}`}>
          {arrKids.map(renderFolder)}
          {arrInside.map(renderConnection)}
          {arrKids.length === 0 && arrInside.length === 0 && <p className="px-3 py-1 text-[11px] italic text-muted">Empty - drag connections here</p>}
        </div>
      </div>
    );
  };


  return (
    <aside className={`shrink-0 flex-col bg-bg ${boolHidden ? 'hidden' : 'flex'}`} style={{ width: intWidth }}>
      <div className="flex h-9 shrink-0 items-center justify-between pl-3 pr-1.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          Connections
          {arrConnections.length > 0 && <span className="ml-1.5 font-normal tabular-nums">{arrConnections.length}</span>}
        </h2>
        <div className="flex items-center">
          <button className="icon-btn icon-btn-sm" onClick={() => createFolder(null)} aria-label="New folder" title="New folder">
            <IconFolderPlus className="text-env-amber" />
          </button>
          <button className="icon-btn icon-btn-sm" onClick={() => onNew()} aria-label="New connection" title="New connection">
            <IconPlus />
          </button>
        </div>
      </div>

      <div className="relative shrink-0 px-2 pb-1.5">
        <input className="field h-7 pr-7" placeholder="Filter objects (tables, procedures, schemas…)" spellCheck={false}
          value={strFilter} onChange={objEvent => setStrFilter(objEvent.target.value)}
          onKeyDown={objEvent => { if (objEvent.key === 'Escape') setStrFilter(''); }} />
        {strFilter && (
          <button className="icon-btn icon-btn-sm absolute right-3 top-0.5" aria-label="Clear the filter" onClick={() => setStrFilter('')}>
            <IconClose intSize={12} />
          </button>
        )}
      </div>

      {objMenu && <ContextMenu intX={objMenu.x} intY={objMenu.y} arrItems={objMenu.folder ? folderMenuItems(objMenu.id) : menuItems(objMenu.id)} onClose={() => setObjMenu(null)} />}

      {strError && (
        <p className="m-3 rounded border border-danger/40 p-2 text-danger">
          Can't reach the local API: {strError}
        </p>
      )}

      <div data-tree-scroll className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden ${strDrop === 'root' ? 'bg-hover/40' : ''}`}
        onDragOver={objEvent => { if (refDrag.current) { objEvent.preventDefault(); setStrDrop('root'); } }}
        onDrop={objEvent => { objEvent.preventDefault(); dropOn(null); }}>
        {/* one child: the trees watch its height to know where they start */}
        <div className="pb-2">
          {objFolders.folders.filter(objItem => !objFolders.folders.some(objUp => objUp.id === objItem.parentId)).map(objItem => renderFolder(objItem))}
          {arrConnections.filter(objItem => folderOf(objFolders, objItem.id) === null).map(renderConnection)}
          {arrConnections.length === 0 && !strError && (
            <p className="px-3 py-4 text-muted">No connections yet. Add one to get started.</p>
          )}
        </div>
      </div>
      {objFailure && objFailed && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/35" onMouseDown={() => setObjFailure(null)}>
          <div role="alertdialog" aria-label="Connection error" onMouseDown={objEvent => objEvent.stopPropagation()}
            className="w-[34rem] max-w-[90vw] rounded-md border border-line bg-raised text-[13px] shadow-2xl" style={{ borderTop: '3px solid var(--danger)' }}>
            <div className="flex items-center gap-2.5 border-b border-line py-2 pl-4 pr-2">
              <KindIcon strKind={objFailed.kind} intSize={20} />
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{objFailure.refresh ? 'Refresh error' : 'Connection error'}</h2>
              <button type="button" className="icon-btn" onClick={() => setObjFailure(null)} aria-label="Close" title="Close (Esc)"><IconClose /></button>
            </div>
            <div className="p-4">
              <p className="mb-2.5">
                {objFailure.refresh ? 'Could not reload' : 'Could not connect to'} <b>{objFailed.name}</b>
                <span className="text-muted"> ({KIND_LABEL[objFailed.kind]} · {objFailed.host}:{objFailed.port})</span>
              </p>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-danger/40 bg-danger/10 px-3 py-2 font-mono text-xs text-danger"
                style={{ userSelect: 'text' }}>{objFailure.message}</pre>
            </div>
            <div className="flex items-center gap-2 border-t border-line px-4 py-3">
              <button className="btn" onClick={() => navigator.clipboard.writeText(objFailure.message)}>Copy details</button>
              <span className="flex-1" />
              <button className="btn" onClick={() => { setObjFailure(null); onEdit(objFailed); }}>Edit connection…</button>
              <button className="btn" onClick={() => { setObjFailure(null); retry(objFailed.id); }}>Retry</button>
              <button className="btn btn-primary" autoFocus onClick={() => setObjFailure(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
