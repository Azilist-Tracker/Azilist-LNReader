/**
 * Keeps the novels and the trackers in step, the way the Komikku fork does:
 *
 * - a chapter read goes to every tracker the novel is linked to, and what a
 *   tracker could not receive waits for it (`sendUpdates.ts`, `waitingUpdates.ts`);
 * - the Azilist sites get theirs as one list, and are read in one request
 *   (`azitWaiting.ts`, `azitSync.ts`);
 * - opening a novel marks the chapters read elsewhere;
 * - a novel already in Azilist links itself, on each site that has it
 *   (`novelLinks.ts`).
 *
 * The rest of the app imports all of it from here.
 */
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import {
  deleteChapters,
  markChaptersRead,
} from '@database/queries/ChapterQueries';
import { getNovelById } from '@database/queries/NovelQueries';
import { getTracker } from '@hooks/persisted/useTracker';
import { getMMKVAppSettings } from '@hooks/persisted/useSettings';
import { getString } from '@i18n/translations';
import { getTrackNumber } from '@utils/chapterEdition';
import { showToast } from '@utils/showToast';
import { getTrackerLabel } from './azitSites';
import { OPENED_NOVEL_MAX_AGE, readSite, sendLater } from './azitSync';
import { addEdit, withWaitingChanges } from './azitWaiting';
import { getChaptersReadElsewhere, getLastReadNumber } from './chapterProgress';
import { statusAfterChapterEdit } from './entryStatus';
import type { TrackerName, UserListEntry } from './index';
import { autoLinkAzit } from './novelLinks';
import {
  flushWaiting,
  onAnswer,
  sendChapterRead,
  sendUpdate,
} from './sendUpdates';
import {
  getAzitNames,
  getLink,
  getLinks,
  getTrackerAuths,
  isAzit,
  isLinked,
  saveLink,
  type TrackLink,
  trackSettings,
} from './trackLinks';
import {
  failure,
  getWaitingFor,
  isOffline,
  keepWaiting,
  withWaiting,
} from './waitingUpdates';

export { getChaptersReadElsewhere, getLastReadNumber } from './chapterProgress';
export { statusAfterChapterEdit, statusAfterReading } from './entryStatus';
export {
  findInAzit,
  findManyInAzit,
  linkNovel,
  refreshLink,
  suggestInAzit,
  unlinkNovel,
} from './novelLinks';
export { getNovelPage } from './novelPage';
export { flushAllWaiting, flushOthersWaiting } from './sendUpdates';
export { getWaiting, isOffline, type WaitingUpdate } from './waitingUpdates';

/**
 * A chapter was read: every linked tracker behind it is updated. A novel an
 * Azilist site already has links itself there first, which holds only that site
 * back. Nothing is shown when a tracker can't be reached: the chapter waits
 * for it.
 */
export const trackChapterRead = async (
  novelId: number,
  chapter: number,
): Promise<void> => {
  if (!(chapter >= 0)) {
    return;
  }
  const linked = getLinks({ novelId }).map(({ trackerName }) => trackerName);
  await Promise.all([
    sendChapterRead(novelId, chapter, linked),
    ...getAzitNames()
      .filter(name => !linked.includes(name))
      .map(async name => {
        if (await autoLinkAzit(novelId, name)) {
          await sendChapterRead(novelId, chapter, [name]);
        }
      }),
  ]);
};

/** Chapters marked read by hand: the trackers follow the furthest one. */
export const trackChaptersMarkedRead = async (
  novelId: number,
  chapterIds: number[] | ((id: number) => boolean),
): Promise<void> => {
  if (
    !trackSettings.updateOnMarkRead.get() ||
    (!getLinks({ novelId }).length && !getAzitNames().length)
  ) {
    return;
  }
  const ids = Array.isArray(chapterIds) ? new Set(chapterIds) : undefined;
  const isMarked = (id: number) =>
    ids ? ids.has(id) : (chapterIds as (id: number) => boolean)(id);
  const numbers = (await getChapterNumbers(novelId))
    .filter(row => isMarked(row.id))
    .map(getTrackNumber);
  if (numbers.length) {
    await trackChapterRead(novelId, Math.max(...numbers));
  }
};

/**
 * An entry changed in the tracking sheet, sent as it is (down too). Without an
 * answer it is kept and shown as changed; a refusal is thrown. For Azilist it is
 * always kept first, and a refusal is said once it was sent.
 */
export const editEntry = async (
  novelId: number,
  trackerName: TrackerName,
  changes: Partial<UserListEntry>,
): Promise<void> => {
  const link = getLink(novelId, trackerName);
  if (!link) {
    return;
  }
  const payload = { ...changes };
  if (payload.progress !== undefined && !payload.status) {
    const status = statusAfterChapterEdit(link, payload.progress);
    if (status !== link.status) {
      payload.status = status;
    }
  }
  const title = getNovelById(novelId)?.name ?? link.title;
  if (isAzit(trackerName)) {
    addEdit({ site: trackerName, novelId, title }, payload);
    saveLink(novelId, trackerName, {
      ...withWaitingChanges(trackerName, link),
      ...((payload.progress ?? link.progress) < link.progress
        ? { setBackFrom: Math.max(link.progress, link.setBackFrom ?? 0) }
        : {}),
    });
    sendLater();
    return;
  }
  const update = withWaiting({
    novelId,
    trackerName,
    title,
    payload,
    onlyForward: false,
    edited: true,
    at: Date.now(),
  });
  try {
    await sendUpdate(update, { title: update.title });
    onAnswer(update);
  } catch (error) {
    if (!isOffline(error)) {
      throw error;
    }
    keepWaiting({ ...update, ...failure(error) });
    saveLink(novelId, trackerName, { ...link, ...payload });
    showToast(
      getString('trackingScreen.waiting.kept', {
        name: getTrackerLabel(trackerName),
      }),
    );
  }
};

type Answer = {
  trackerName: TrackerName;
  /** Undefined when what waited for the tracker was sent instead. */
  link?: TrackLink;
};

/** Reads the entry of a novel again. Undefined when it is not linked, or the tracker is away. */
const askTracker = async (
  novelId: number,
  trackerName: TrackerName,
): Promise<Answer | undefined> => {
  if (isAzit(trackerName)) {
    // Read with every other novel, and what waits is already in the link.
    const isRead =
      (await autoLinkAzit(novelId, trackerName)) &&
      (await readSite(trackerName, OPENED_NOVEL_MAX_AGE));
    const known = isRead ? getLink(novelId, trackerName) : undefined;
    return known && { trackerName, link: known };
  }
  const isWaiting = () => !!getWaitingFor({ novelId, trackerName });
  // What waits was not received yet: the tracker's answer would undo it.
  if (isWaiting()) {
    await flushWaiting(trackerName);
    return isWaiting() ? undefined : { trackerName };
  }
  const auth = getTrackerAuths()[trackerName];
  const link = getLink(novelId, trackerName);
  if (!auth || !link) {
    return undefined;
  }
  try {
    const remote = await getTracker(trackerName).getUserListEntry(
      link.id,
      auth,
    );
    if (!isLinked(novelId, trackerName)) {
      return undefined;
    }
    const updated = { ...link, ...remote };
    saveLink(novelId, trackerName, updated);
    onAnswer({ novelId, trackerName });
    return { trackerName, link: updated };
  } catch {
    return undefined;
  }
};

/**
 * A novel was opened: its entries are read again on every tracker, the
 * chapters read elsewhere are marked read, and the trackers behind this device
 * catch up. Of the Azilist sites, the main one says what was read, or the first
 * after it that answers and has the novel; the others are not waited for.
 * Resolves to how many chapters were marked.
 */
export const syncNovel = async (novelId: number): Promise<number> => {
  const auths = getTrackerAuths();
  const others = getLinks({ novelId })
    .map(({ trackerName }) => trackerName)
    .filter(name => auths[name] && !isAzit(name));
  const sites = getAzitNames().map(name => ({
    name,
    answer: askTracker(novelId, name),
  }));
  const readSites = async () => {
    const asked: TrackerName[] = [];
    for (const { name, answer } of sites) {
      asked.push(name);
      const found = await answer;
      if (found) {
        return { asked, found };
      }
    }
    return { asked, found: undefined };
  };
  const [{ asked, found }, ...otherAnswers] = await Promise.all([
    readSites(),
    ...others.map(name => askTracker(novelId, name)),
  ]);
  if (!trackSettings.syncFromTrackers.get()) {
    return 0;
  }
  if (!found && !otherAnswers.some(Boolean)) {
    return 0;
  }

  const answered = [found, ...otherAnswers].flatMap(answer =>
    answer?.link ? [answer.link] : [],
  );
  const elsewhere = Math.max(
    0,
    ...answered
      .filter(link => link.status !== 'PLANNING')
      .map(link => link.progress),
  );
  const chapters = await getChapterNumbers(novelId);
  const marked = getChaptersReadElsewhere(chapters, elsewhere);
  if (marked.length) {
    await markChaptersRead(marked.map(chapter => chapter.id));
    await deleteAutoMarked(novelId, marked);
  }

  const markedIds = new Set(marked.map(chapter => chapter.id));
  const lastRead = getLastReadNumber(
    chapters.map(chapter =>
      markedIds.has(chapter.id) ? { ...chapter, unread: false } : chapter,
    ),
  );
  // Chapters read before the user took the progress back stay out of it.
  const isBehind = (link: TrackLink) =>
    link.progress < Math.floor(lastRead) && lastRead > (link.setBackFrom ?? 0);
  for (const { name, answer } of sites) {
    if (!asked.includes(name)) {
      void answer
        .then(late =>
          late?.link && isBehind(late.link)
            ? sendChapterRead(novelId, lastRead, [name])
            : undefined,
        )
        .catch(() => undefined);
    }
  }
  if (answered.some(isBehind)) {
    await sendChapterRead(novelId, lastRead, [...asked, ...others]);
  }
  return marked.length;
};

/** Both "after marked as read" settings are needed: these were not marked by hand. */
const deleteAutoMarked = async (
  novelId: number,
  chapters: {
    id: number;
    isDownloaded: boolean | null;
    bookmark: boolean | null;
  }[],
) => {
  const { deleteAfterMarkedRead, deleteAfterAutoMarkedRead, deleteBookmarked } =
    getMMKVAppSettings();
  const novel = getNovelById(novelId);
  const ids = chapters
    .filter(
      chapter =>
        chapter.isDownloaded && (deleteBookmarked || !chapter.bookmark),
    )
    .map(chapter => chapter.id);
  if (
    deleteAfterMarkedRead &&
    deleteAfterAutoMarkedRead &&
    novel &&
    !novel.isLocal &&
    ids.length
  ) {
    await deleteChapters(novel.pluginId, novelId, ids).catch(() => undefined);
  }
};
