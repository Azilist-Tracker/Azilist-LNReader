import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMMKVString } from 'react-native-mmkv';
import type {
  SearchResult,
  TrackerName,
  UserListEntry,
} from '@services/Trackers';
import {
  getLinks,
  TRACKED_NOVEL_PREFIX,
  type TrackLink as TrackedNovel,
} from '@services/Trackers/trackLinks';
import {
  editEntry,
  linkNovel,
  trackChapterRead,
  unlinkNovel,
} from '@services/Trackers/trackSync';
import type { TrackerMetadata } from './useTracker';
import { getMMKVObject, MMKVStorage } from '@utils/mmkv/mmkv';

export { TRACKED_NOVEL_PREFIX };
const TRACKED_NOVEL_MIGRATION = 'TRACKED_NOVEL_MIGRATION_V1';

const getOldStorageKey = (novelId: number | 'NO_ID') => {
  return `${TRACKED_NOVEL_PREFIX}_${novelId}`;
};

export const useTrackedNovel = (novelId: number | 'NO_ID') => {
  const [migrated, setMigrated] = useMMKVString(
    `${TRACKED_NOVEL_MIGRATION}_${novelId}`,
  );

  const [trackedNovels, setTrackedNovels] = useState<
    Partial<Record<TrackerName, TrackedNovel>>
  >({});

  /**
   * Loads all tracked novel data for this novelId across all trackers.
   * Performs one-time migration from old single-tracker format if needed.
   */
  useEffect(() => {
    if (novelId === 'NO_ID') {
      return;
    }

    if (migrated !== 'true') {
      const oldKey = getOldStorageKey(novelId);
      const oldData = getMMKVObject<TrackedNovel>(oldKey);

      if (oldData) {
        MMKVStorage.remove(oldKey);
      }

      setMigrated('true');
    }

    const loadedNovels: Partial<Record<TrackerName, TrackedNovel>> = {};
    getLinks({ novelId }).forEach(({ trackerName, link }) => {
      loadedNovels[trackerName] = link;
    });

    // oxlint-disable-next-line react/set-state-in-effect
    setTrackedNovels(loadedNovels);

    // A link saved elsewhere (the tracking sheet, auto-link while reading) shows here at once.
    const prefix = `${TRACKED_NOVEL_PREFIX}_${novelId}_`;
    const listener = MMKVStorage.addOnValueChangedListener(changedKey => {
      if (!changedKey.startsWith(prefix)) {
        return;
      }
      const trackerName = changedKey.slice(prefix.length) as TrackerName;
      const data = getMMKVObject<TrackedNovel>(changedKey);
      setTrackedNovels(previous => {
        const next = { ...previous };
        if (data) {
          next[trackerName] = data;
        } else {
          delete next[trackerName];
        }
        return next;
      });
    });
    return () => listener.remove();
  }, [novelId, migrated, setMigrated]);

  const getTrackedNovel = useCallback(
    (trackerName: TrackerName): TrackedNovel | undefined => {
      return trackedNovels[trackerName];
    },
    [trackedNovels],
  );

  const isTrackedOn = useCallback(
    (trackerName: TrackerName): boolean => {
      return !!trackedNovels[trackerName];
    },
    [trackedNovels],
  );

  const getTrackedOn = useCallback((): TrackerName[] => {
    return Object.keys(trackedNovels) as TrackerName[];
  }, [trackedNovels]);

  // The links are read from storage: the listener above shows what these change.

  const trackNovel = useCallback(
    (tracker: TrackerMetadata, novel: SearchResult) =>
      novelId === 'NO_ID'
        ? Promise.resolve()
        : linkNovel(novelId, tracker.name, novel),
    [novelId],
  );

  const untrackNovel = useCallback(
    (trackerName: TrackerName, fromTracker = false) =>
      novelId === 'NO_ID'
        ? Promise.resolve()
        : unlinkNovel(novelId, trackerName, fromTracker),
    [novelId],
  );

  const updateTrackedNovel = useCallback(
    (tracker: TrackerMetadata, data: Partial<UserListEntry>) =>
      novelId === 'NO_ID'
        ? Promise.resolve()
        : editEntry(novelId, tracker.name, data),
    [novelId],
  );

  /**
   * A chapter was read: every tracker the novel is linked to follows (a novel
   * Azilist already has links itself first).
   */
  const updateAllTrackedNovels = useCallback(
    ({ progress }: { progress: number }) =>
      novelId === 'NO_ID'
        ? Promise.resolve()
        : trackChapterRead(novelId, progress),
    [novelId],
  );

  const trackedNovel = useMemo(() => {
    const tracked = Object.values(trackedNovels)[0];
    return tracked;
  }, [trackedNovels]);

  const trackNovelCompat = useCallback(
    (tracker: TrackerMetadata, novel: SearchResult) => {
      return trackNovel(tracker, novel);
    },
    [trackNovel],
  );

  const untrackNovelCompat = useCallback(() => {
    const firstTracker = Object.keys(trackedNovels)[0] as TrackerName;
    if (firstTracker) {
      void untrackNovel(firstTracker);
    }
  }, [trackedNovels, untrackNovel]);

  if (novelId === 'NO_ID') {
    return {
      trackedNovel: undefined,
      trackNovel: () => Promise.resolve(),
      untrackNovel: () => {},
      updateTrackedNovel: () => Promise.resolve(),
      trackedNovels: {},
      getTrackedNovel: () => undefined,
      isTrackedOn: () => false,
      getTrackedOn: () => [],
      trackNovelOn: () => Promise.resolve(),
      untrackNovelFrom: () => Promise.resolve(),
      updateAllTrackedNovels: () => Promise.resolve(),
    };
  }

  return {
    trackedNovel,
    trackNovel: trackNovelCompat,
    untrackNovel: untrackNovelCompat,
    updateTrackedNovel,
    trackedNovels,
    getTrackedNovel,
    isTrackedOn,
    getTrackedOn,
    trackNovelOn: trackNovel,
    untrackNovelFrom: untrackNovel,
    updateAllTrackedNovels,
  };
};
