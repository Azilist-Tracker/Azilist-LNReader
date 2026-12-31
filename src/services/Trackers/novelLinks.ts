/**
 * Links novels to the titles of the trackers, by hand or on their own: a novel
 * already in Azilist links itself, on each site that has it.
 */
import { getNovelById } from '@database/queries/NovelQueries';
import { getTracker } from '@hooks/persisted/useTracker';
import { getString } from '@i18n/translations';
import {
  type AzitAuth,
  type AzitEntry,
  type AzitTitleQuery,
  lookupInAzit,
  lookupManyInAzit,
  toLink,
} from './azit';
import {
  forgetMissing,
  isKnownMissing,
  noteMissing,
  refreshEntry,
  sendToSite,
} from './azitSync';
import { getAzitItem, withWaitingChanges } from './azitWaiting';
import type { AzitName, SearchResult, TrackerName } from './index';
import { getNovelPage } from './novelPage';
import { flushWaiting } from './sendUpdates';
import {
  getAniListId,
  getLink,
  getTrackerAuths,
  isAzit,
  isLinked,
  removeLink,
  saveLink,
  type TrackLink,
  trackSettings,
} from './trackLinks';
import { getWaitingFor, stopWaiting } from './waitingUpdates';

/** Links a novel to the title picked in the search of a tracker. */
export const linkNovel = async (
  novelId: number,
  trackerName: TrackerName,
  { libraryStatus: _libraryStatus, ...result }: SearchResult,
): Promise<TrackLink> => {
  const auth = getTrackerAuths()[trackerName];
  if (!auth) {
    throw new Error(getString('trackingScreen.logInFirst'));
  }
  const tracker = getTracker(trackerName);
  const entry = await (tracker.linkEntry ?? tracker.getUserListEntry)(
    result.id,
    auth,
  );
  const link: TrackLink = {
    ...result,
    ...entry,
    totalChapters: entry.totalChapters ?? result.totalChapters,
  };
  // Linked to another title: what waited was for the one before.
  if (String(getLink(novelId, trackerName)?.id) !== String(link.id)) {
    stopWaiting({ novelId, trackerName });
  }
  saveLink(
    novelId,
    trackerName,
    isAzit(trackerName) ? withWaitingChanges(trackerName, link) : link,
  );
  // Its AniList id can now find it on a site that did not know its name.
  forgetMissing();
  return link;
};

/** Reads an entry again from its tracker; what waits for it is sent first. */
export const refreshLink = async (
  novelId: number,
  trackerName: TrackerName,
): Promise<void> => {
  const auth = getTrackerAuths()[trackerName];
  const link = getLink(novelId, trackerName);
  if (!auth || !link) {
    return;
  }
  if (isAzit(trackerName)) {
    if (getAzitItem(trackerName, link.id)) {
      await sendToSite(trackerName);
      const still = getAzitItem(trackerName, link.id);
      if (still) {
        throw new Error(
          still.error ?? getString('trackingScreen.waiting.notSent'),
        );
      }
      return;
    }
    await refreshEntry(novelId, trackerName);
    return;
  }
  if (getWaitingFor({ novelId, trackerName })) {
    await flushWaiting(trackerName);
    const still = getWaitingFor({ novelId, trackerName });
    if (still) {
      throw new Error(
        still.error ?? getString('trackingScreen.waiting.notSent'),
      );
    }
    return;
  }
  const remote = await getTracker(trackerName).getUserListEntry(link.id, auth);
  saveLink(novelId, trackerName, { ...link, ...remote });
};

/** Unlinks a novel; `fromTracker` also takes the entry out of the tracker's list. */
export const unlinkNovel = async (
  novelId: number,
  trackerName: TrackerName,
  fromTracker = false,
): Promise<void> => {
  const auth = getTrackerAuths()[trackerName];
  const link = getLink(novelId, trackerName);
  if (fromTracker && auth && link) {
    await getTracker(trackerName).removeEntry?.(link.id, auth);
  }
  stopWaiting({ novelId, trackerName });
  removeLink(novelId, trackerName);
};

/** What a novel is found by on an Azilist site: its AniList id, its page or its name. */
const toQuery = (novelId: number): AzitTitleQuery | undefined => {
  const novel = getNovelById(novelId);
  if (!novel) {
    return undefined;
  }
  const { novelUrl } = getNovelPage(novel);
  return {
    title: novel.name,
    anilist_id: getAniListId(novelId),
    home_url: novelUrl,
    url: novelUrl,
  };
};

/** The title an Azilist site has for a novel. */
const lookUpNovel = async (novelId: number, name: AzitName) => {
  const auth = getTrackerAuths()[name] as AzitAuth | undefined;
  const query = toQuery(novelId);
  if (!auth || !query) {
    return undefined;
  }
  const entry = await lookupInAzit(auth, query);
  return entry && { inLibrary: entry.in_library, link: toLink(entry, auth) };
};

type Found = 'linked' | 'missing' | 'skipped';

const canLink = (novelId: number, name: AzitName) =>
  !isLinked(novelId, name) && !!getTrackerAuths()[name];

/** Links a novel to the title found for it, if that one is in the library. */
const linkFound = (
  novelId: number,
  name: AzitName,
  entry: AzitEntry | null,
  auth: AzitAuth,
): Found => {
  // A title known to Azilist but not in the library is not one being tracked.
  if (!entry?.in_library) {
    noteMissing(name, novelId);
    return 'missing';
  }
  // It can have been linked by hand, or the site disconnected, meanwhile.
  if (!canLink(novelId, name)) {
    return 'skipped';
  }
  saveLink(
    novelId,
    name,
    withWaitingChanges(name, toLink(entry, auth) as TrackLink),
  );
  return 'linked';
};

/**
 * Links novels to the titles an Azilist site has for them, looked for in one
 * request (`MAX_LOOKUPS` at most). Nothing is created nor changed there.
 */
export const findManyInAzit = async (
  novelIds: number[],
  name: AzitName = 'Azit',
): Promise<Found[]> => {
  const auth = getTrackerAuths()[name] as AzitAuth | undefined;
  const queries = novelIds.map(id =>
    canLink(id, name) ? toQuery(id) : undefined,
  );
  const wanted = queries.filter(query => query !== undefined);
  const entries =
    auth && wanted.length ? await lookupManyInAzit(auth, wanted) : [];
  return novelIds.map((id, index) =>
    queries[index]
      ? linkFound(id, name, entries.shift() ?? null, auth!)
      : 'skipped',
  );
};

/** The same for one novel. */
export const findInAzit = async (
  novelId: number,
  name: AzitName = 'Azit',
): Promise<Found> => {
  const auth = getTrackerAuths()[name] as AzitAuth | undefined;
  const query = canLink(novelId, name) ? toQuery(novelId) : undefined;
  return auth && query
    ? linkFound(novelId, name, await lookupInAzit(auth, query), auth)
    : 'skipped';
};

/**
 * The title of an Azilist site with the AniList id of a novel, to offer first in
 * the search: a name alone can be the one of another title.
 */
export const suggestInAzit = async (
  novelId: number,
  name: AzitName,
): Promise<SearchResult | undefined> => {
  const aniListId = getAniListId(novelId);
  if (!aniListId) {
    return undefined;
  }
  const found = await lookUpNovel(novelId, name).catch(() => undefined);
  if (found?.link.anilistId !== aniListId) {
    return undefined;
  }
  const { id, title, coverImage, totalChapters, status } = found.link;
  return {
    id,
    title,
    coverImage,
    totalChapters,
    libraryStatus: found.inLibrary ? status : null,
  };
};

/** Resolves to whether the novel is linked to the site. */
export const autoLinkAzit = async (
  novelId: number,
  name: AzitName,
): Promise<boolean> => {
  if (
    !isLinked(novelId, name) &&
    !isKnownMissing(name, novelId) &&
    trackSettings.autoLinkAzit.get()
  ) {
    await findInAzit(novelId, name).catch(() => undefined);
  }
  return isLinked(novelId, name);
};
