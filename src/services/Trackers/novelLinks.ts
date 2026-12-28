/**
 * Links novels to the titles of the trackers, by hand or on their own: a novel
 * already in Azilist links itself, on each site that has it.
 */
import { getNovelById } from '@database/queries/NovelQueries';
import { getTracker } from '@hooks/persisted/useTracker';
import { getString } from '@i18n/translations';
import { type AzitAuth, lookupInAzit, toLink } from './azit';
import type { AzitName, SearchResult, TrackerName } from './index';
import { getNovelPage } from './novelPage';
import { flushWaiting } from './sendUpdates';
import {
  getAniListId,
  getLink,
  getTrackerAuths,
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
  saveLink(novelId, trackerName, link);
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

/** The title an Azilist site has for a novel, found by its AniList id, its page or its name. */
const lookUpNovel = async (novelId: number, name: AzitName) => {
  const auth = getTrackerAuths()[name] as AzitAuth | undefined;
  const novel = getNovelById(novelId);
  if (!auth || !novel) {
    return undefined;
  }
  const { novelUrl } = getNovelPage(novel);
  const entry = await lookupInAzit(auth, {
    title: novel.name,
    anilist_id: getAniListId(novelId),
    home_url: novelUrl,
    url: novelUrl,
  });
  return entry && { inLibrary: entry.in_library, link: toLink(entry, auth) };
};

/**
 * Links a novel to the title an Azilist site has for it. Nothing is created nor
 * changed there.
 */
export const findInAzit = async (
  novelId: number,
  name: AzitName = 'Azit',
): Promise<'linked' | 'missing' | 'skipped'> => {
  if (
    isLinked(novelId, name) ||
    !getTrackerAuths()[name] ||
    !getNovelById(novelId)
  ) {
    return 'skipped';
  }
  const found = await lookUpNovel(novelId, name);
  // A title known to Azilist but not in the library is not one being tracked.
  if (!found?.inLibrary) {
    return 'missing';
  }
  // It can have been linked by hand, or the site disconnected, meanwhile.
  if (isLinked(novelId, name) || !getTrackerAuths()[name]) {
    return 'skipped';
  }
  saveLink(novelId, name, found.link);
  return 'linked';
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
  if (!isLinked(novelId, name) && trackSettings.autoLinkAzit.get()) {
    await findInAzit(novelId, name).catch(() => undefined);
  }
  return isLinked(novelId, name);
};
