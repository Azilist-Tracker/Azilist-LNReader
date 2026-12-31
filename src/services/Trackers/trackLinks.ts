/**
 * What links the novels to the trackers, kept in MMKV: one link per novel and
 * tracker, with the entry as the tracker last gave it.
 */
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import type {
  AuthenticationResult,
  AzitName,
  SearchResult,
  TrackerName,
  UserListEntry,
} from './index';

export const TRACKED_NOVEL_PREFIX = 'TRACKED_NOVEL_PREFIX';
export const TRACKERS_KEY = 'TRACKERS';

/** Any of the linked Azilist sites. */
export const isAzit = (name: string): name is AzitName =>
  name === 'Azit' || name.startsWith('Azit-');

/** A novel's title on a tracker, and its entry there. */
export type TrackLink = SearchResult &
  UserListEntry & {
    /** The chapters read when the user took them back by hand (Azilist). */
    setBackFrom?: number;
  };

const getLinkKey = (novelId: number | 'NO_ID', trackerName: TrackerName) =>
  `${TRACKED_NOVEL_PREFIX}_${novelId}_${trackerName}`;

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

const LINK_KEY = new RegExp(
  `^${TRACKED_NOVEL_PREFIX}_(\\d+)_([A-Za-z]+|Azit-[\\w.-]+)$`,
);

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

type Logins = Partial<Record<TrackerName, { auth: AuthenticationResult<any> }>>;

/** The logins without the Azilist sites that are turned off. */
export const withoutOffSites = <T extends Logins>(trackers: T): T =>
  Object.fromEntries(
    Object.entries(trackers).filter(([, tracker]) => !tracker?.auth?.meta?.off),
  ) as T;

/** The logins in use, whatever screen asks for them. */
export const getTrackerAuths = (): Partial<
  Record<TrackerName, AuthenticationResult<any>>
> =>
  Object.fromEntries(
    Object.entries(
      withoutOffSites(getMMKVObject<Logins>(TRACKERS_KEY) ?? {}),
    ).map(([name, tracker]) => [name, tracker!.auth]),
  );

/** The Azilist sites in use, in the user's order: the first one is the main site. */
export const getAzitNames = (): AzitName[] =>
  Object.keys(getTrackerAuths()).filter(isAzit);

/**
 * The AniList title a novel is linked to, or the one an Azilist site says it is:
 * it finds the same title on another site, whose own ids are different.
 */
export const getAniListId = (novelId: number): number | undefined => {
  const links = getLinks({ novelId });
  const id = Number(
    links.find(({ trackerName }) => trackerName === 'AniList')?.link.id ??
      links.find(({ link }) => link.anilistId)?.link.anilistId,
  );
  return Number.isInteger(id) && id > 0 ? id : undefined;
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
  /** Reading a novel an Azilist site already has links it there. */
  autoLinkAzit: booleanSetting('AZIT_AUTO_LINK', true),
  /** Opening a novel marks the chapters read elsewhere. */
  syncFromTrackers: booleanSetting('TRACK_SYNC_FROM_TRACKERS', true),
  /** Marking chapters read by hand updates the trackers. */
  updateOnMarkRead: booleanSetting('TRACK_UPDATE_ON_MARK_READ', true),
};

// ---- the page being read

const readingPages = new Map<number, string>();

/** The path of the chapter a novel is being read at: it becomes its shortcut in Azilist. */
export const noteReadingPage = (novelId: number, chapterPath: string) =>
  readingPages.set(novelId, chapterPath);
export const getReadingPage = (novelId: number) => readingPages.get(novelId);
