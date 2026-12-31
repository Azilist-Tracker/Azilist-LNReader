/**
 * Sends updates to the trackers. What a tracker could not receive waits, and
 * goes out as soon as that tracker answers again. For the Azilist sites,
 * everything waits first and goes as one list (`azitSync.ts`).
 */
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import { getNovelById } from '@database/queries/NovelQueries';
import { getTracker } from '@hooks/persisted/useTracker';
import { NovelStatus } from '@plugins/types';
import { getTrackNumber } from '@utils/chapterEdition';
import { toDateText } from '@utils/dateText';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import { getTrackerLabel } from './azitSites';
import { sendLater, sendToSites } from './azitSync';
import { addRead, withWaitingChanges } from './azitWaiting';
import { statusAfterReading } from './entryStatus';
import type {
  AuthenticationResult,
  Tracker,
  TrackerName,
  UpdateContext,
  UserListEntry,
} from './index';
import { getUpdateContext } from './novelPage';
import {
  getLink,
  getLinks,
  getTrackerAuths,
  isAzit,
  isLinked,
  saveLink,
  type TrackLink,
} from './trackLinks';
import {
  announceSent,
  failure,
  getWaiting,
  isOffline,
  keepWaiting,
  recordFailure,
  stopWaiting,
  type WaitingEntry,
  type WaitingUpdate,
  withWaiting,
} from './waitingUpdates';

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
 * Updates an entry of a tracker that writes everything it is given and only
 * counts whole chapters: the entry is read first, so nothing goes back.
 */
const updateWholeEntry = async (
  tracker: Tracker,
  link: TrackLink,
  { payload, onlyForward, edited }: WaitingUpdate,
  auth: AuthenticationResult,
  context: UpdateContext,
): Promise<UserListEntry> => {
  const remote = await tracker.getUserListEntry(link.id, auth);
  const progress =
    payload.progress === undefined ? undefined : Math.floor(payload.progress);
  const isBehind =
    onlyForward && progress !== undefined && progress <= remote.progress;
  if (isBehind && !edited) {
    return remote;
  }
  const updated = await tracker.updateUserListEntry(
    link.id,
    completeEntry(remote, {
      ...payload,
      ...(progress === undefined
        ? {}
        : { progress: isBehind ? remote.progress : progress }),
    }),
    auth,
    context,
  );
  return { ...remote, ...updated };
};

/** Sends an update to one tracker and keeps what it answers. */
export const sendUpdate = async (
  update: WaitingUpdate,
  context: UpdateContext,
): Promise<void> => {
  const { novelId, trackerName } = update;
  const auth = getTrackerAuths()[trackerName];
  const link = getLink(novelId, trackerName);
  if (!auth || !link) {
    return;
  }
  const tracker = getTracker(trackerName);
  const entry = await updateWholeEntry(tracker, link, update, auth, context);
  // The novel can have been unlinked while the tracker answered.
  if (isLinked(novelId, trackerName)) {
    saveLink(novelId, trackerName, { ...link, ...entry });
  }
};

/** Sends them in turn, up to the first that fails. Resolves to how many were sent. */
const sendOneByOne = async (waiting: WaitingUpdate[]): Promise<number> => {
  let sent = 0;
  for (const update of waiting) {
    try {
      await sendUpdate(update, { title: update.title });
      stopWaiting(update);
      sent++;
    } catch (error) {
      recordFailure([update], error);
      break;
    }
  }
  return sent;
};

/** The trackers whose waiting updates are going out right now. */
const sending = new Set<TrackerName>();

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
    sent += await sendOneByOne(waiting);
  } finally {
    sending.delete(trackerName);
  }
  announceSent(trackerName, sent);
  return sent;
};

/** The trackers other than Azilist, when the app starts or comes back. */
export const flushOthersWaiting = async (): Promise<number> => {
  const names = new Set(
    getWaiting()
      .map(update => update.trackerName)
      .filter(name => !isAzit(name)),
  );
  const sent = await Promise.all([...names].map(name => flushWaiting(name)));
  return sent.reduce((total, count) => total + count, 0);
};

/** "Retry now": everything, for every tracker. */
export const flushAllWaiting = async (): Promise<number> => {
  const [others, sites] = await Promise.all([
    flushOthersWaiting(),
    sendToSites(),
  ]);
  return others + sites;
};

/** A tracker answered: what waited for it goes out too. */
export const onAnswer = (update: WaitingEntry) => {
  const wasWaiting = stopWaiting(update);
  if (
    wasWaiting ||
    getWaiting().some(item => item.trackerName === update.trackerName)
  ) {
    void flushWaiting(update.trackerName, wasWaiting ? 1 : 0);
  }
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

/** Sends a chapter read to those of these trackers that are linked and behind it. */
export const sendChapterRead = async (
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
  const context = getUpdateContext(novelId);
  const finishedTotal = await getFinishedTotal(novelId, chapter);
  await Promise.all(
    behind.map(async ({ trackerName, link }) => {
      const status = statusAfterReading(link, chapter, finishedTotal);
      const payload = {
        progress: chapter,
        status,
        ...(status === 'COMPLETED' &&
        link.status !== 'COMPLETED' &&
        !link.finishedOn
          ? { finishedOn: toDateText(new Date()) }
          : {}),
      };
      if (isAzit(trackerName)) {
        // It can have changed, or been unlinked, since it was read above.
        const current = getLink(novelId, trackerName);
        if (current) {
          const { title, ...pages } = context;
          addRead({ site: trackerName, novelId, title }, payload, pages);
          saveLink(
            novelId,
            trackerName,
            withWaitingChanges(trackerName, current),
          );
          sendLater();
        }
        return;
      }
      const update = withWaiting({
        novelId,
        trackerName,
        title: context.title,
        payload,
        onlyForward: true,
        at: Date.now(),
      });
      try {
        await sendUpdate(update, context);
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
