import { useCallback, useEffect, useMemo, useState } from 'react';

import { getJSON, getString, setJSON, setString, STORAGE_KEYS, storageKeyFor } from '@/lib/storage';

import { DEFAULT_VIDEO_LAYOUT, parseLayout, parseWatched, withWatched, type VideoLayout } from '../utils/videoHub';

/**
 * What the Video Hub remembers on this phone: the layout the person chose (cards or list) and which videos they have opened
 * (the "Watched" tick). Both are best-effort: a storage failure only means the choice is forgotten.
 */
export function useVideoHubPrefs(userId: string | null | undefined) {
  const [layout, setLayoutState] = useState<VideoLayout>(DEFAULT_VIDEO_LAYOUT);
  // The ids belong to one user: after an account switch the old list is simply ignored until the new one is read.
  const [stored, setStored] = useState<{ userId: string; ids: string[] } | null>(null);
  const watched = useMemo(() => (stored && stored.userId === userId ? stored.ids : []), [stored, userId]);

  useEffect(() => {
    let live = true;
    void getString(STORAGE_KEYS.videoHubView).then((v) => {
      if (live) setLayoutState(parseLayout(v));
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!userId) return undefined;
    let live = true;
    void getJSON<unknown>(storageKeyFor(STORAGE_KEYS.videoHubWatched, userId)).then((v) => {
      if (live) setStored({ userId, ids: parseWatched(v) });
    });
    return () => {
      live = false;
    };
  }, [userId]);

  const setLayout = useCallback((next: VideoLayout) => {
    setLayoutState(next);
    void setString(STORAGE_KEYS.videoHubView, next);
  }, []);

  const markWatched = useCallback(
    (id: string) => {
      if (!userId) return;
      const next = withWatched(watched, id);
      if (next.length === watched.length) return;
      setStored({ userId, ids: next });
      void setJSON(storageKeyFor(STORAGE_KEYS.videoHubWatched, userId), next);
    },
    [userId, watched],
  );

  return { layout, setLayout, watched, markWatched };
}
