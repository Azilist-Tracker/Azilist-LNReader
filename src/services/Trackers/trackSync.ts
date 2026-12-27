/**
 * Keeps the novels and the trackers in step, the way the Komikku fork does:
 *
 * - a chapter read goes to every tracker the novel is linked to, and what a
 *   tracker could not receive waits in a list of its own, sent as soon as that
 *   tracker answers again;
 * - opening a novel marks the chapters read elsewhere;
 * - a novel already in Azilist links itself, on each site that has it.
 */
import type { ChapterInfo } from '@database/types';
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import {
  deleteChapters,
  markChaptersRead,
} from '@database/queries/ChapterQueries';
import { getNovelById } from '@database/queries/NovelQueries';
import { getTracker } from '@hooks/persisted/useTracker';
import { getMMKVAppSettings } from '@hooks/persisted/useSettings';
import { getString } from '@i18n/translations';
import { NovelStatus } from '@plugins/types';
import { getTrackNumber } from '@utils/chapterEdition';
import { getErrorMessage } from '@utils/error';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import { type AzitAuth, lookupInAzit, toLink } from './azit';
import { getTrackerLabel } from './azitSites';
import type {
  AzitName,
  SearchResult,
  TrackerName,
  UpdateContext,
  UserListEntry,
  UserListStatus,
} from './index';
import {
  getAniListId,
  getAzitNames,
  getLink,
  getLinks,
  getReadingPage,
  getTrackerAuths,
  isAzit,
  isLinked,
  removeLink,
  saveLink,
  type TrackLink,
  trackSettings,
} from './trackLinks';

/** Plugins are loaded on first use: their manager brings an encryption library with it. */
const pluginFetch = () =>
  require('@services/plugin/fetch') as typeof import('@services/plugin/fetch');
const getPlugin = (pluginId: string) =>
  (
    require('@plugins/pluginManager') as typeof import('@plugins/pluginManager')
  ).getPlugin(pluginId);

const isUrl = (url: unknown): url is string =>
  typeof url === 'string' && /^https?:\/\//i.test(url);

/** The page of a novel on its site, and that site's name. */
export const getNovelPage = (novel: {
  pluginId: string;
  path: string;
  isLocal?: boolean | null;
}): Pick<UpdateContext, 'novelUrl' | 'siteName'> => {
  if (novel.isLocal) {
    return {};
  }
  const url = pluginFetch().resolveUrl(novel.pluginId, novel.path, true);
  return {
    ...(isUrl(url) ? { novelUrl: url } : {}),
    siteName: getPlugin(novel.pluginId)?.name ?? novel.pluginId,
  };
};

const getContext = (novelId: number): UpdateContext => {
  const novel = getNovelById(novelId);
  if (!novel) {
    return { title: '' };
  }
  const chapterPath = getReadingPage(novelId);
  const chapterUrl =
    chapterPath && !novel.isLocal
      ? pluginFetch().resolveUrl(novel.pluginId, chapterPath)
      : undefined;
  return {
    title: novel.name,
    ...getNovelPage(novel),
    ...(isUrl(chapterUrl) ? { chapterUrl } : {}),
  };
};

/**
 * No answer at all (or only from what stands before it: 502 to 504), as opposed
 * to a tracker refusing the update.
 */
export const isOffline = (error: unknown) =>
  [502, 503, 504].includes(Number((error as { status?: number })?.status)) ||
  /\b50[234]\b|network request failed|failed to fetch|aborted|timed? ?out/i.test(
    getErrorMessage(error),
  );

const today = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-');
};

// ---- waiting list

const WAITING_KEY = 'TRACK_WAITING';
const OLD_AZIT_QUEUE_KEY = 'AZIT_QUEUE';

export type WaitingUpdate = {
  novelId: number;
  trackerName: TrackerName;
  title: string;
  payload: Partial<UserListEntry>;
  /** Chapters read: the tracker's progress never goes back. */
  onlyForward: boolean;
  /** Holds changes made in the tracking sheet, sent whatever the progress is. */
  edited?: boolean;
  at: number;
  /** Why it was not sent, the last time. */
  error?: string;
  /** When that was. */
  failedAt?: number;
};

/** Updates kept by the first versions, for Azilist alone. */
const readOldQueue = (): WaitingUpdate[] => {
  const queue = getMMKVObject<
    {
      mediaId: number;
      title: string;
      payload: Partial<UserListEntry>;
      at: number;
    }[]
  >(OLD_AZIT_QUEUE_KEY);
  if (!queue) {
    return [];
  }
  const links = getLinks({ trackerName: 'Azit' });
  return queue.flatMap(({ mediaId, title, payload, at }) =>
    links
      .filter(({ link }) => Number(link.id) === mediaId)
      .slice(0, 1)
      .map(({ novelId }) => ({
        novelId,
        trackerName: 'Azit' as const,
        title,
        payload,
        onlyForward: true,
        at,
      })),
  );
};

export const getWaiting = (): WaitingUpdate[] => [
  ...(getMMKVObject<WaitingUpdate[]>(WAITING_KEY) ?? []),
  ...readOldQueue(),
];

const saveWaiting = (updates: WaitingUpdate[]) => {
  if (updates.length) {
    setMMKVObject(WAITING_KEY, updates);
  } else {
    MMKVStorage.remove(WAITING_KEY);
  }
  MMKVStorage.remove(OLD_AZIT_QUEUE_KEY);
};

const isSameEntry = (
  a: Pick<WaitingUpdate, 'novelId' | 'trackerName'>,
  b: Pick<WaitingUpdate, 'novelId' | 'trackerName'>,
) => a.novelId === b.novelId && a.trackerName === b.trackerName;

/**
 * An update together with what already waits for the same entry: the furthest
 * chapter read, else the last thing asked.
 */
const withWaiting = (update: WaitingUpdate): WaitingUpdate => {
  const previous = getWaiting().find(item => isSameEntry(item, update));
  if (!previous) {
    return update;
  }
  const { progress: before } = previous.payload;
  const { progress: now } = update.payload;
  if (update.onlyForward && now !== undefined && (before ?? 0) > now) {
    // An earlier chapter read again changes nothing.
    return previous;
  }
  return {
    ...update,
    payload: { ...previous.payload, ...update.payload },
    onlyForward:
      now === undefined
        ? previous.onlyForward
        : update.onlyForward && previous.onlyForward,
    edited: update.edited || previous.edited,
  };
};

const keepWaiting = (update: WaitingUpdate) =>
  saveWaiting([
    ...getWaiting().filter(item => !isSameEntry(item, update)),
    update,
  ]);

const stopWaiting = (
  update: Pick<WaitingUpdate, 'novelId' | 'trackerName'>,
) => {
  const waiting = getWaiting();
  if (waiting.some(item => isSameEntry(item, update))) {
    saveWaiting(waiting.filter(item => !isSameEntry(item, update)));
    return true;
  }
  return false;
};

const failure = (error: unknown) => ({
  error: getErrorMessage(error),
  failedAt: Date.now(),
});

const recordFailure = (updates: WaitingUpdate[], error: unknown) =>
  saveWaiting(
    getWaiting().map(item =>
      updates.some(update => isSameEntry(item, update))
        ? { ...item, ...failure(error) }
        : item,
    ),
  );

// ---- sending

/** The whole entry: most trackers write every field, so one left out would be reset. */
const completeEntry = (
  remote: UserListEntry,
  payload: Partial<UserListEntry>,
): Partial<UserListEntry> => ({
  status: remote.status,
  progress: remote.progress,
  score: remote.score,
  ...payload,
});

/**
 * The status after a chapter was read. The last chapter of an entry completes
 * it, even when the tracker does not know how many there are but the source
 * says the novel is finished (`finishedTotal`).
 */
export const statusAfterReading = (
  entry: Pick<UserListEntry, 'status' | 'totalChapters'>,
  progress: number,
  finishedTotal?: number,
): UserListStatus => {
  const total = entry.totalChapters || finishedTotal;
  if (entry.status === 'COMPLETED' || (total && progress >= total)) {
    return 'COMPLETED';
  }
  return entry.status === 'REPEATING' ? 'REPEATING' : 'CURRENT';
};

/**
 * The status when the chapters read are changed by hand: a completed entry
 * brought below its count is no longer completed (trackers would put the
 * chapters back to the full count).
 */
export const statusAfterChapterEdit = (
  entry: Pick<UserListEntry, 'status' | 'totalChapters'>,
  progress: number,
): UserListStatus => {
  if (entry.status !== 'COMPLETED') {
    return entry.status;
  }
  if (progress <= 0) {
    return 'PLANNING';
  }
  return entry.totalChapters && progress < entry.totalChapters
    ? 'CURRENT'
    : 'COMPLETED';
};

/** The number that completes the entry when `chapter` ends a finished novel. */
const getFinishedTotal = async (novelId: number, chapter: number) => {
  const status = getNovelById(novelId)?.status;
  if (
    status !== NovelStatus.Completed &&
    status !== NovelStatus.PublishingFinished
  ) {
    return undefined;
  }
  const last = Math.max(
    ...(await getChapterNumbers(novelId)).map(getTrackNumber),
  );
  return chapter >= last ? Math.ceil(last) : undefined;
};

/** Sends an update to one tracker and keeps what it answers. */
const send = async (
  { novelId, trackerName, payload, onlyForward, edited }: WaitingUpdate,
  context: UpdateContext,
): Promise<TrackLink | undefined> => {
  const auth = getTrackerAuths()[trackerName];
  const link = getLink(novelId, trackerName);
  if (!auth || !link) {
    return undefined;
  }
  const tracker = getTracker(trackerName);
  let entry: UserListEntry;
  if (tracker.updateMany) {
    // Azilist compares the progress itself, and changes only what it is given.
    entry = await tracker.updateUserListEntry(link.id, payload, auth, {
      ...context,
      onlyForward,
    });
  } else {
    const remote = await tracker.getUserListEntry(link.id, auth);
    // These trackers only count whole chapters.
    const progress =
      payload.progress === undefined ? undefined : Math.floor(payload.progress);
    const isBehind =
      onlyForward && progress !== undefined && progress <= remote.progress;
    if (isBehind && !edited) {
      entry = remote;
    } else {
      entry = {
        ...remote,
        ...(await tracker.updateUserListEntry(
          link.id,
          completeEntry(remote, {
            ...payload,
            ...(progress === undefined
              ? {}
              : { progress: isBehind ? remote.progress : progress }),
          }),
          auth,
          context,
        )),
      };
    }
  }
  const updated = { ...link, ...entry };
  // The novel can have been unlinked while the tracker answered.
  if (isLinked(novelId, trackerName)) {
    saveLink(novelId, trackerName, updated);
  }
  return updated;
};

const sending = new Set<TrackerName>();

const announceSent = (trackerName: TrackerName, count: number) => {
  if (count > 0) {
    showToast(
      getString(
        count === 1
          ? 'trackingScreen.waiting.sentOne'
          : 'trackingScreen.waiting.sent',
        { count, name: getTrackerLabel(trackerName) },
      ),
    );
  }
};

/**
 * Sends everything waiting for a tracker; stops when it does not answer (the
 * rest stays). One tracker being down never holds the others back. Resolves to
 * how many were sent.
 */
export const flushWaiting = async (
  trackerName: TrackerName,
  alreadySent = 0,
): Promise<number> => {
  const auth = getTrackerAuths()[trackerName];
  if (!auth || sending.has(trackerName)) {
    announceSent(trackerName, alreadySent);
    return alreadySent;
  }
  sending.add(trackerName);
  let sent = alreadySent;
  try {
    const waiting = getWaiting().filter(update => {
      if (update.trackerName !== trackerName) {
        return false;
      }
      if (!isLinked(update.novelId, trackerName)) {
        stopWaiting(update); // no longer tracked
        return false;
      }
      return true;
    });
    const tracker = getTracker(trackerName);
    if (tracker.updateMany && waiting.length) {
      try {
        const answers = await tracker.updateMany(
          waiting.map(update => ({
            id: getLink(update.novelId, trackerName)!.id,
            payload: update.payload,
            context: { title: update.title, onlyForward: update.onlyForward },
          })),
          auth,
        );
        answers.forEach((answer, index) => {
          const update = waiting[index];
          if (answer instanceof Error) {
            recordFailure([update], answer);
            return;
          }
          stopWaiting(update);
          const link = getLink(update.novelId, trackerName);
          if (link) {
            saveLink(update.novelId, trackerName, { ...link, ...answer });
          }
          sent++;
        });
      } catch (error) {
        recordFailure(waiting, error);
      }
    } else {
      for (const update of waiting) {
        try {
          await send(update, { title: update.title });
          stopWaiting(update);
          sent++;
        } catch (error) {
          recordFailure([update], error);
          break;
        }
      }
    }
  } finally {
    sending.delete(trackerName);
  }
  announceSent(trackerName, sent);
  return sent;
};

/** "Retry now", and when the app starts or comes back. */
export const flushAllWaiting = async (): Promise<number> => {
  const names = new Set(getWaiting().map(update => update.trackerName));
  const sent = await Promise.all([...names].map(name => flushWaiting(name)));
  return sent.reduce((total, count) => total + count, 0);
};

/** A tracker answered: what waited for it goes out too. */
const onAnswer = (update: Pick<WaitingUpdate, 'novelId' | 'trackerName'>) => {
  const wasWaiting = stopWaiting(update);
  if (
    wasWaiting ||
    getWaiting().some(item => item.trackerName === update.trackerName)
  ) {
    void flushWaiting(update.trackerName, wasWaiting ? 1 : 0);
  }
};

// ---- chapters read

/** Sends a chapter read to those of these trackers that are linked and behind it. */
const sendChapterRead = async (
  novelId: number,
  chapter: number,
  trackerNames: TrackerName[],
): Promise<void> => {
  const auths = getTrackerAuths();
  const behind = getLinks({ novelId }).filter(
    ({ trackerName, link }) =>
      trackerNames.includes(trackerName) &&
      auths[trackerName] &&
      chapter > link.progress,
  );
  if (!behind.length) {
    return;
  }
  const context = getContext(novelId);
  const finishedTotal = await getFinishedTotal(novelId, chapter);
  await Promise.all(
    behind.map(async ({ trackerName, link }) => {
      const status = statusAfterReading(link, chapter, finishedTotal);
      const update = withWaiting({
        novelId,
        trackerName,
        title: context.title,
        payload: {
          progress: chapter,
          status,
          ...(status === 'COMPLETED' &&
          link.status !== 'COMPLETED' &&
          !link.finishedOn
            ? { finishedOn: today() }
            : {}),
        },
        onlyForward: true,
        at: Date.now(),
      });
      try {
        await send(update, context);
        onAnswer(update);
      } catch (error) {
        keepWaiting({ ...update, ...failure(error) });
        if (!isOffline(error)) {
          showToast(
            `${getTrackerLabel(trackerName)}: ${getErrorMessage(error)}`,
          );
        }
      }
    }),
  );
};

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

// ---- the entry, changed by hand

/**
 * An entry changed in the tracking sheet, sent as it is (down too). Without an
 * answer it is kept and shown as changed; a refusal is thrown.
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
  const novel = getNovelById(novelId);
  const update = withWaiting({
    novelId,
    trackerName,
    title: novel?.name ?? link.title,
    payload,
    onlyForward: false,
    edited: true,
    at: Date.now(),
  });
  try {
    await send(update, { title: update.title });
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

// ---- links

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
  if (getWaiting().some(item => isSameEntry(item, { novelId, trackerName }))) {
    await flushWaiting(trackerName);
    const still = getWaiting().find(item =>
      isSameEntry(item, { novelId, trackerName }),
    );
    if (still) {
      throw new Error(still.error ?? 'not sent');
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
const autoLinkAzit = async (
  novelId: number,
  name: AzitName,
): Promise<boolean> => {
  if (!isLinked(novelId, name) && trackSettings.autoLinkAzit.get()) {
    await findInAzit(novelId, name).catch(() => undefined);
  }
  return isLinked(novelId, name);
};

// ---- from the trackers to the chapters

type NumberedChapter = Parameters<typeof getTrackNumber>[0] &
  Pick<ChapterInfo, 'id' | 'unread'>;

/**
 * The chapters read elsewhere: from the first one up to the tracker's number,
 * stopping where the numbers go down (a volume starting at 1 again). Below
 * chapter 1 nothing was read yet: a prologue numbered 0 stays unread.
 */
export const getChaptersReadElsewhere = <T extends NumberedChapter>(
  chapters: T[],
  progress: number,
): T[] => {
  if (progress < 1) {
    return [];
  }
  const read: T[] = [];
  let previous = 0;
  for (const chapter of chapters) {
    const number = getTrackNumber(chapter);
    if (number < 0) {
      continue;
    }
    if (number < previous || number > progress) {
      break;
    }
    previous = number;
    read.push(chapter);
  }
  return read.filter(chapter => chapter.unread);
};

/** The last chapter read here without a gap, whatever the order of the source. */
export const getLastReadNumber = (chapters: NumberedChapter[]): number => {
  const sorted = chapters
    .map(chapter => ({ number: getTrackNumber(chapter), chapter }))
    .filter(({ number }) => number >= 0)
    .sort((a, b) => a.number - b.number);
  const firstUnread = sorted.findIndex(({ chapter }) => chapter.unread);
  const read = firstUnread < 0 ? sorted : sorted.slice(0, firstUnread);
  return read.at(-1)?.number ?? 0;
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
  if (isAzit(trackerName) && !(await autoLinkAzit(novelId, trackerName))) {
    return undefined;
  }
  const isWaiting = () =>
    getWaiting().some(item => isSameEntry(item, { novelId, trackerName }));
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
  const isBehind = (link: TrackLink) => link.progress < Math.floor(lastRead);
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
