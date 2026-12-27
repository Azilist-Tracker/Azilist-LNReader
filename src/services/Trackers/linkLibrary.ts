/**
 * Links the novels of the library to the titles Azit has for them, one at a
 * time. Linking only: nothing is created nor changed in Azit or on AniList.
 */
import { getLibraryNovelsFromDb } from '@database/queries/LibraryQueries';
import { getString } from '@i18n/translations';
import type {
  LinkAzitData,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import { setMMKVObject } from '@utils/mmkv/mmkv';
import { sleep } from '@utils/sleep';
import { isLinked } from './trackLinks';
import { findInAzit, isOffline, unlinkNovel } from './trackSync';

/** Azit is a small server: a library is not thrown at it at once. */
const PAUSE_MS = 750;
export const LINK_REPORT_KEY = 'AZIT_LINK_REPORT';

export type LinkReport = {
  at: number;
  linked: number;
  /** Novels Azit does not have, and those it could not be asked about. */
  missing: { id: number; name: string }[];
  failed: { id: number; name: string }[];
};

export const linkLibraryToAzit = async (
  { fromAniList, unlinkAniList }: LinkAzitData,
  setMeta: TaskProgressUpdater,
): Promise<LinkReport> => {
  const novels = (await getLibraryNovelsFromDb()).filter(
    novel =>
      !isLinked(novel.id, 'Azit') &&
      (!fromAniList || isLinked(novel.id, 'AniList')),
  );
  const report: LinkReport = {
    at: Date.now(),
    linked: 0,
    missing: [],
    failed: [],
  };
  let unanswered = 0;
  for (const [index, { id, name }] of novels.entries()) {
    setMeta(meta => ({
      ...meta,
      isRunning: true,
      progress: index / novels.length,
      progressText: name,
    }));
    if (index) {
      await sleep(PAUSE_MS);
    }
    try {
      const result = await findInAzit(id);
      unanswered = 0;
      if (result === 'linked') {
        report.linked++;
        if (fromAniList && unlinkAniList) {
          await unlinkNovel(id, 'AniList');
        }
      } else if (result === 'missing') {
        report.missing.push({ id, name });
      }
    } catch (error) {
      report.failed.push({ id, name });
      unanswered = isOffline(error) ? unanswered + 1 : 0;
      if (unanswered >= 3) {
        // Azit is off: running it again goes on from here.
        throw error;
      }
    } finally {
      setMMKVObject(LINK_REPORT_KEY, report);
    }
  }
  setMMKVObject(LINK_REPORT_KEY, report);
  setMeta(meta => ({
    ...meta,
    isRunning: false,
    progress: 1,
    completionText: getString('azit.link.summary', {
      linked: report.linked,
      missing: report.missing.length,
      failed: report.failed.length,
    }),
  }));
  return report;
};
