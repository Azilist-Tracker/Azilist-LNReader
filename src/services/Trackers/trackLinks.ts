/**
 * What links the novels to the trackers, kept in MMKV: one link per novel and
 * tracker, with the entry as the tracker last gave it.
 */
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import type {
  AuthenticationResult,
  SearchResult,
  TrackerName,
  UserListEntry,
} from './index';

export const TRACKED_NOVEL_PREFIX = 'TRACKED_NOVEL_PREFIX';
const TRACKERS_KEY = 'TRACKERS';

export type TrackLink = SearchResult & UserListEntry;

export const getLinkKey = (
  novelId: number | 'NO_ID',
  trackerName: TrackerName,
) => `${TRACKED_NOVEL_PREFIX}_${novelId}_${trackerName}`;

export const getLink = (novelId: number, trackerName: TrackerName) =>
  getMMKVObject<TrackLink>(getLinkKey(novelId, trackerName));

export const isLinked = (novelId: number, trackerName: TrackerName) =>
  MMKVStorage.contains(getLinkKey(novelId, trackerName));

export const saveLink = (
  novelId: number,
  trackerName: TrackerName,
  link: TrackLink,
) => setMMKVObject(getLinkKey(novelId, trackerName), link);

export const removeLink = (novelId: number, trackerName: TrackerName) =>
  MMKVStorage.remove(getLinkKey(novelId, trackerName));

const LINK_KEY = new RegExp(`^${TRACKED_NOVEL_PREFIX}_(\\d+)_([A-Za-z]+)$`);

/** Every link of a novel, or of a tracker, or all of them. */
export const getLinks = ({
  novelId,
  trackerName,
}: {
  novelId?: number;
  trackerName?: TrackerName;
}) =>
  MMKVStorage.getAllKeys().flatMap(key => {
    const match = key.match(LINK_KEY);
    if (!match) {
      return [];
    }
    const id = Number(match[1]);
    const name = match[2] as TrackerName;
    if (
      (novelId !== undefined && id !== novelId) ||
      (trackerName !== undefined && name !== trackerName)
    ) {
      return [];
    }
    const link = getMMKVObject<TrackLink>(key);
    return link ? [{ novelId: id, trackerName: name, link }] : [];
  });

/** The logins, whatever screen asks for them. */
export const getTrackerAuths = (): Partial<
  Record<TrackerName, AuthenticationResult<any>>
> => {
  const trackers =
    getMMKVObject<
      Partial<Record<TrackerName, { auth: AuthenticationResult<any> }>>
    >(TRACKERS_KEY) ?? {};
  return Object.fromEntries(
    Object.entries(trackers).map(([name, tracker]) => [name, tracker.auth]),
  );
};

/** Carries the links of a novel over to another one (source migration). */
export const moveLinks = (fromNovelId: number, toNovelId: number) =>
  getLinks({ novelId: fromNovelId }).forEach(({ trackerName, link }) => {
    if (!isLinked(toNovelId, trackerName)) {
      saveLink(toNovelId, trackerName, link);
    }
    removeLink(fromNovelId, trackerName);
  });

// ---- settings

const booleanSetting = (key: string, initial: boolean) => ({
  key,
  get: () => MMKVStorage.getBoolean(key) ?? initial,
  set: (value: boolean) => MMKVStorage.set(key, value),
});

export const trackSettings = {
  /** Reading a novel Azit already has links it. */
  autoLinkAzit: booleanSetting('AZIT_AUTO_LINK', true),
  /** Opening a novel marks the chapters read elsewhere. */
  syncFromTrackers: booleanSetting('TRACK_SYNC_FROM_TRACKERS', true),
  /** Marking chapters read by hand updates the trackers. */
  updateOnMarkRead: booleanSetting('TRACK_UPDATE_ON_MARK_READ', true),
};

// ---- the page being read

const readingPages = new Map<number, string>();

/** The path of the chapter a novel is being read at: it becomes its shortcut in Azit. */
export const noteReadingPage = (novelId: number, chapterPath: string) =>
  readingPages.set(novelId, chapterPath);
export const getReadingPage = (novelId: number) => readingPages.get(novelId);
