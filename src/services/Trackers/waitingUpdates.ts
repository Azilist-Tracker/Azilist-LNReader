/**
 * The updates a tracker could not receive, kept in MMKV until it answers again:
 * one per novel and tracker.
 */
import { getErrorMessage } from '@utils/error';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import type { TrackerName, UserListEntry } from './index';
import { getLinks } from './trackLinks';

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

/** What an update is for: at most one waits per novel and tracker. */
export type WaitingEntry = Pick<WaitingUpdate, 'novelId' | 'trackerName'>;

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

/** Every update not sent yet. */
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

const isSameEntry = (a: WaitingEntry, b: WaitingEntry) =>
  a.novelId === b.novelId && a.trackerName === b.trackerName;

/** What waits for an entry, if anything. */
export const getWaitingFor = (entry: WaitingEntry) =>
  getWaiting().find(item => isSameEntry(item, entry));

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
    ...getWaiting().filter(item => !isSameEntry(item, update)),
    update,
  ]);

/** Drops what waits for an entry. Returns whether something did. */
export const stopWaiting = (update: WaitingEntry): boolean => {
  const waiting = getWaiting();
  if (waiting.some(item => isSameEntry(item, update))) {
    saveWaiting(waiting.filter(item => !isSameEntry(item, update)));
    return true;
  }
  return false;
};

/** Why and when an update was not sent, as the waiting list shows it. */
export const failure = (error: unknown) => ({
  error: getErrorMessage(error),
  failedAt: Date.now(),
});

export const recordFailure = (updates: WaitingUpdate[], error: unknown) =>
  saveWaiting(
    getWaiting().map(item =>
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
