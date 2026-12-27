import { useCallback, useEffect } from 'react';
import type { NovelInfo } from '@database/types';
import { getString } from '@i18n/translations';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import { showToast } from '@utils/showToast';

// Loaded once the page is up: they bring every tracker with them.
const loadReadingList = () =>
  require('@services/Trackers/readingList') as typeof import('@services/Trackers/readingList');
const loadTrackSync = () =>
  require('@services/Trackers/trackSync') as typeof import('@services/Trackers/trackSync');

/**
 * Brings a library novel and its trackers in step when its page opens, and
 * again (`sync`) once it was linked. Never in the way: a tracker that can't be
 * reached is left for later.
 */
export const useTrackerSync = (
  novel: Pick<NovelInfo, 'id' | 'inLibrary'> | undefined,
  refreshChapters: () => void,
) => {
  const novelId = novel?.id;
  const inLibrary = !!novel?.inLibrary;

  const sync = useCallback(async () => {
    if (novelId === undefined) {
      return;
    }
    try {
      // The novel can have just been added from a tracker's reading list.
      const added = await loadReadingList().linkAddedNovel();
      if (added) {
        showToast(
          getString('trackingScreen.linkedTo', {
            title: added.entry.title,
            name: getTrackerLabel(added.trackerName),
          }),
        );
      }
      const count = added?.synced || (await loadTrackSync().syncNovel(novelId));
      if (count) {
        refreshChapters();
        showToast(getString('trackingScreen.syncedChapters', { count }));
      }
    } catch {
      // Tried again the next time the novel is opened.
    }
  }, [novelId, refreshChapters]);

  useEffect(() => {
    if (inLibrary) {
      void sync();
    }
  }, [inLibrary, sync]);

  return sync;
};
