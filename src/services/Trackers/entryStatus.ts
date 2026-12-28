/** The status an entry gets when its chapters change. */
import type { UserListEntry, UserListStatus } from './index';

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
