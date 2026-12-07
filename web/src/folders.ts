import type { ConnectionFolder, FolderLayout } from './types';

/** Pure helpers for the sidebar folders; every change returns a new layout. */
export const EMPTY_LAYOUT: FolderLayout = { folders: [], assignments: {} };

/** Folder colors (same keys as FolderStore.Colors); mid tones that read on the light and the dark theme. */
export const FOLDER_COLORS: Record<string, string> = {
  red: '#E5484D', orange: '#F76B15', amber: '#E2A30C', green: '#30A46C', teal: '#12A594', blue: '#3E8EED', purple: '#8E4EC6', pink: '#E93D82',
};
/** Icons a folder can take besides the folder itself (same keys as FolderStore.Icons). */
export const FOLDER_ICONS = ['star', 'database', 'server', 'rocket', 'cloud', 'heart', 'flag', 'bolt', 'box'] as const;

export const newId = () => (typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

/** The folder a connection sits in; null = top level (also when its folder is gone). */
export function folderOf(objLayout: FolderLayout, strConnectionId: string): string | null {
  const strFolder = objLayout.assignments[strConnectionId];
  return strFolder && objLayout.folders.some(objItem => objItem.id === strFolder) ? strFolder : null;
}

/** Ids from the folder up to the top level, the folder itself included. */
export function chainOf(objLayout: FolderLayout, strFolderId: string | null): string[] {
  const arrChain: string[] = [];
  let strAt = strFolderId;
  while (strAt && !arrChain.includes(strAt)) {
    arrChain.push(strAt);
    strAt = objLayout.folders.find(objItem => objItem.id === strAt)?.parentId ?? null;
  }
  return arrChain;
}

/** True when strId is strAncestorId or sits somewhere under it. */
export const isInside = (objLayout: FolderLayout, strId: string | null, strAncestorId: string) => chainOf(objLayout, strId).includes(strAncestorId);

export const pathOf = (objLayout: FolderLayout, strFolderId: string) =>
  chainOf(objLayout, strFolderId).reverse().map(strId => objLayout.folders.find(objItem => objItem.id === strId)?.name ?? '').join(' / ');

/** Connections under the folder, subfolders included. */
export function countIn(objLayout: FolderLayout, strFolderId: string, arrConnectionIds: string[]) {
  return arrConnectionIds.filter(strId => isInside(objLayout, folderOf(objLayout, strId), strFolderId)).length;
}

/** Color key of the folder: its own, else the nearest parent's; null = none set. */
export function colorOf(objLayout: FolderLayout, strFolderId: string): string | null {
  for (const strId of chainOf(objLayout, strFolderId)) {
    const strColor = objLayout.folders.find(objItem => objItem.id === strId)?.color;
    if (strColor && FOLDER_COLORS[strColor]) return strColor;
  }
  return null;
}

export const setStyle = (objLayout: FolderLayout, strId: string, objStyle: { color?: string | null; icon?: string | null }): FolderLayout =>
  ({ ...objLayout, folders: objLayout.folders.map(objItem => (objItem.id === strId ? { ...objItem, ...objStyle } : objItem)) });

/** A top-level folder takes the next palette color; a subfolder shows its parent's. */
export function addFolder(objLayout: FolderLayout, strName: string, strParentId: string | null) {
  const arrKeys = Object.keys(FOLDER_COLORS);
  const strColor = strParentId ? null : arrKeys[objLayout.folders.filter(objItem => !objItem.parentId).length % arrKeys.length];
  const objFolder: ConnectionFolder = { id: newId(), name: strName, parentId: strParentId, expanded: true, color: strColor };
  // A new subfolder opens its parent so it is seen.
  const arrFolders = objLayout.folders.map(objItem => (objItem.id === strParentId ? { ...objItem, expanded: true } : objItem));
  return { objLayout: { ...objLayout, folders: [...arrFolders, objFolder] }, strId: objFolder.id };
}

export const renameFolder = (objLayout: FolderLayout, strId: string, strName: string): FolderLayout =>
  ({ ...objLayout, folders: objLayout.folders.map(objItem => (objItem.id === strId ? { ...objItem, name: strName } : objItem)) });

export const setExpanded = (objLayout: FolderLayout, arrIds: string[], boolExpanded: boolean): FolderLayout =>
  ({ ...objLayout, folders: objLayout.folders.map(objItem => (arrIds.includes(objItem.id) ? { ...objItem, expanded: boolExpanded } : objItem)) });

/** Subfolders and connections go up to the parent; no connection is deleted. */
export function deleteFolder(objLayout: FolderLayout, strId: string): FolderLayout {
  const strParent = objLayout.folders.find(objItem => objItem.id === strId)?.parentId ?? null;
  const dicAssign: Record<string, string> = {};
  for (const [strConnection, strFolder] of Object.entries(objLayout.assignments)) {
    if (strFolder !== strId) dicAssign[strConnection] = strFolder;
    else if (strParent) dicAssign[strConnection] = strParent;
  }
  return {
    folders: objLayout.folders.filter(objItem => objItem.id !== strId).map(objItem => (objItem.parentId === strId ? { ...objItem, parentId: strParent } : objItem)),
    assignments: dicAssign,
  };
}

export function moveConnection(objLayout: FolderLayout, strConnectionId: string, strFolderId: string | null): FolderLayout {
  const dicAssign = { ...objLayout.assignments };
  if (strFolderId) dicAssign[strConnectionId] = strFolderId;
  else delete dicAssign[strConnectionId];
  return strFolderId ? setExpanded({ ...objLayout, assignments: dicAssign }, chainOf(objLayout, strFolderId), true) : { ...objLayout, assignments: dicAssign };
}

/** Into itself or one of its own subfolders is refused (returns the layout as is). */
export function moveFolder(objLayout: FolderLayout, strId: string, strParentId: string | null): FolderLayout {
  if (strParentId && isInside(objLayout, strParentId, strId)) return objLayout;
  const objNext = { ...objLayout, folders: objLayout.folders.map(objItem => (objItem.id === strId ? { ...objItem, parentId: strParentId } : objItem)) };
  return strParentId ? setExpanded(objNext, chainOf(objLayout, strParentId), true) : objNext;
}
