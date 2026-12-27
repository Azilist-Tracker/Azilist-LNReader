/**
 * "Add from reading list": what the user is reading on a tracker that no novel
 * of the library is linked to, and the link made once one of them is added.
 */
import { getLibraryNovelsFromDb } from '@database/queries/LibraryQueries';
import { getTracker } from '@hooks/persisted/useTracker';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import type { ReadingEntry, TrackerName } from './index';
import { getAzitNames, getLinks, getTrackerAuths, isAzit } from './trackLinks';
import { linkNovel, syncNovel } from './trackSync';

const CACHE_PREFIX = 'TRACK_READING_LIST_';
const CACHE_MS = 6 * 60 * 60 * 1000;

type CachedList = { at: number; entries: ReadingEntry[] };

/**
 * The reading list of a tracker, asked again every 6 hours at most. An older
 * one still serves when the tracker can't be reached (`outdated`).
 */
export const getReadingList = async (
  trackerName: TrackerName,
  refresh = false,
): Promise<{ entries: ReadingEntry[]; outdated: boolean }> => {
  const key = CACHE_PREFIX + trackerName;
  const cached = getMMKVObject<CachedList>(key);
  if (cached && !refresh && Date.now() - cached.at < CACHE_MS) {
    return { entries: cached.entries, outdated: false };
  }
  const auth = getTrackerAuths()[trackerName];
  try {
    const entries = await getTracker(trackerName).getReadingList!(auth!);
    setMMKVObject<CachedList>(key, { at: Date.now(), entries });
    return { entries, outdated: false };
  } catch (error) {
    if (cached) {
      return { entries: cached.entries, outdated: true };
    }
    throw error;
  }
};

/**
 * The list a tab shows, and the tracker its ids are from. For Azilist it is the
 * main site's, else the one of the next site that can be reached.
 */
export const getShownList = async (
  trackerName: TrackerName,
  refresh = false,
) => {
  const names = isAzit(trackerName) ? getAzitNames() : [trackerName];
  let outdated: { entries: ReadingEntry[]; from: TrackerName } | undefined;
  let firstError: unknown;
  for (const from of names) {
    try {
      const list = await getReadingList(from, refresh);
      if (!list.outdated) {
        return { ...list, from };
      }
      outdated ??= { entries: list.entries, from };
    } catch (error) {
      firstError ??= error;
    }
  }
  if (outdated) {
    return { ...outdated, outdated: true };
  }
  throw firstError;
};

/** Another account must not see the list of the one before it. */
export const forgetReadingList = (trackerName: TrackerName) =>
  MMKVStorage.remove(CACHE_PREFIX + trackerName);

const getLibraryIds = async () =>
  (await getLibraryNovelsFromDb()).map(novel => novel.id);

/** The entries no novel of the library is linked to. */
export const withoutLinked = async (
  trackerName: TrackerName,
  entries: ReadingEntry[],
): Promise<ReadingEntry[]> => {
  const library = new Set(await getLibraryIds());
  const linked = new Set(
    getLinks({ trackerName })
      .filter(({ novelId }) => library.has(novelId))
      .map(({ link }) => String(link.id)),
  );
  return entries.filter(entry => !linked.has(String(entry.id)));
};

// ---- the entry being searched

let searched:
  | { trackerName: TrackerName; entry: ReadingEntry; library: Set<number> }
  | undefined;

/** An entry is being searched: the next novel added to the library is it. */
export const startAdding = async (
  trackerName: TrackerName,
  entry: ReadingEntry,
): Promise<void> => {
  searched = { trackerName, entry, library: new Set(await getLibraryIds()) };
};

/** Links the novel added since, if any. Resolves to its entry. */
export const linkAddedNovel = async () => {
  if (!searched) {
    return undefined;
  }
  const { trackerName, entry, library } = searched;
  const added = (await getLibraryIds()).find(id => !library.has(id));
  if (added === undefined || searched?.entry !== entry) {
    return undefined;
  }
  searched = undefined;
  await linkNovel(added, trackerName, entry);
  const synced = await syncNovel(added);
  return { novelId: added, trackerName, entry, synced };
};
