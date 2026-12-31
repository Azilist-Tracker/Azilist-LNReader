/**
 * The updates a tracker could not receive, kept in MMKV until it answers again:
 * one per novel and tracker. Those of the Azilist sites are kept apart
 * (`azitWaiting.ts`), and only listed here.
 */
import { getString } from '@i18n/translations';
import { getErrorMessage } from '@utils/error';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import { getTrackerLabel } from './azitSites';
import {
  dropItems,
  getAzitItem,
  getAzitItems,
  getParts,
  getPayload,
  takeOver,
} from './azitWaiting';
import type { AzitName, TrackerName, UserListEntry } from './index';
import { getLink, getLinks, isAzit, isLinked } from './trackLinks';

const WAITING_KEY = 'TRACK_WAITING';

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

/** What an update is for: at most one waits per novel and tracker. */
export type WaitingEntry = Pick<WaitingUpdate, 'novelId' | 'trackerName'>;

/** What waits for the trackers other than Azilist. */
const getOthersWaiting = (): WaitingUpdate[] => {
  // First: this list is written back without what was kept in it for Azilist.
  takeOver();
  return getMMKVObject<WaitingUpdate[]>(WAITING_KEY) ?? [];
};

/** Every update not sent yet. */
export const getWaiting = (): WaitingUpdate[] => [
  ...getOthersWaiting(),
  ...getAzitItems().map(item => ({
    novelId: isLinked(item.novelId, item.site)
      ? item.novelId
      : (getLinks({ trackerName: item.site }).find(
          ({ link }) => String(link.id) === item.mediaId,
        )?.novelId ?? item.novelId),
    trackerName: item.site,
    title: item.title,
    payload: getPayload(item),
    onlyForward: !!item.read,
    at: getParts(item).at(-1)?.at ?? 0,
    error: item.error,
    failedAt: item.failedAt,
  })),
];

const saveWaiting = (updates: WaitingUpdate[]) => {
  if (updates.length) {
    setMMKVObject(WAITING_KEY, updates);
  } else {
    MMKVStorage.remove(WAITING_KEY);
  }
};

const isSameEntry = (a: WaitingEntry, b: WaitingEntry) =>
  a.novelId === b.novelId && a.trackerName === b.trackerName;

/** What waits for an entry, if anything. */
export const getWaitingFor = (entry: WaitingEntry) =>
  getOthersWaiting().find(item => isSameEntry(item, entry));

/**
 * An update together with what already waits for the same entry: the furthest
 * chapter read, else the last thing asked.
 */
export const withWaiting = (update: WaitingUpdate): WaitingUpdate => {
  const previous = getWaitingFor(update);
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

/** Replaces what waits for the same entry. */
export const keepWaiting = (update: WaitingUpdate) =>
  saveWaiting([
    ...getOthersWaiting().filter(item => !isSameEntry(item, update)),
    update,
  ]);

/** Drops what waits for an entry. Returns whether something did. */
export const stopWaiting = (update: WaitingEntry): boolean => {
  if (isAzit(update.trackerName)) {
    return stopWaitingForSite(update.novelId, update.trackerName);
  }
  const waiting = getOthersWaiting();
  if (waiting.some(item => isSameEntry(item, update))) {
    saveWaiting(waiting.filter(item => !isSameEntry(item, update)));
    return true;
  }
  return false;
};

/** Another novel linked to the same title still needs what waits for it. */
const stopWaitingForSite = (novelId: number, site: AzitName) => {
  const id = getLink(novelId, site)?.id;
  const isShared = getLinks({ trackerName: site }).some(
    other => other.novelId !== novelId && String(other.link.id) === String(id),
  );
  if (id === undefined || isShared || !getAzitItem(site, id)) {
    return false;
  }
  dropItems(site, item => item.mediaId === String(id));
  return true;
};

/** Why and when an update was not sent, as the waiting list shows it. */
export const failure = (error: unknown) => ({
  error: getErrorMessage(error),
  failedAt: Date.now(),
});

export const recordFailure = (updates: WaitingUpdate[], error: unknown) =>
  saveWaiting(
    getOthersWaiting().map(item =>
      updates.some(update => isSameEntry(item, update))
        ? { ...item, ...failure(error) }
        : item,
    ),
  );

/**
 * No answer at all (or only from what stands before it: 502 to 504), as opposed
 * to a tracker refusing the update.
 */
export const isOffline = (error: unknown) =>
  [502, 503, 504].includes(Number((error as { status?: number })?.status)) ||
  /\b50[234]\b|network request failed|failed to fetch|aborted|timed? ?out/i.test(
    getErrorMessage(error),
  );

/** Says that what had to wait was sent. */
export const announceSent = (trackerName: TrackerName, count: number) => {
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
