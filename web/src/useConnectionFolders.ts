import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { EMPTY_LAYOUT } from './folders';
import type { FolderLayout } from './types';

/** The sidebar folders, kept on the server (folders.json); saves are batched. */
export function useConnectionFolders() {
  const [objLayout, setObjLayout] = useState<FolderLayout>(EMPTY_LAYOUT);
  const refLoaded = useRef(false);
  const refTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    api.connectionFolders().then(objNext => { setObjLayout(objNext); refLoaded.current = true; }).catch(() => {});
  }, []);
  const update = useCallback((objNext: FolderLayout) => {
    setObjLayout(objNext);
    // Nothing is saved over a layout that never loaded.
    if (!refLoaded.current) return;
    window.clearTimeout(refTimer.current);
    refTimer.current = window.setTimeout(() => { api.saveConnectionFolders(objNext).catch(() => {}); }, 300);
  }, []);
  return [objLayout, update] as const;
}
