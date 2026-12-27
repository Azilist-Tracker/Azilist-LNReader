import { setDuplicateRule } from '@database/queries/ChapterMarkQueries';
import { getNovelByPath } from '@database/queries/NovelQueries';
import {
  defaultNovelSettings,
  getDuplicateRule,
} from '@hooks/persisted/useNovel/types';
import { novelPersistence } from '@hooks/persisted/useNovel/store-helper/contracts';
import type { MigrateNovelData } from '@services/backgroundTasks/contracts';
import { moveLinks } from '@services/Trackers/trackLinks';

/**
 * What follows a novel to its new source once its chapters are there: its
 * tracker links, and the copies its list settings (already copied) hide.
 */
export const carryOverNovel = async ({
  pluginId,
  fromNovel,
  toNovelPath,
}: Pick<MigrateNovelData, 'pluginId' | 'fromNovel' | 'toNovelPath'>) => {
  const destination = getNovelByPath(toNovelPath, pluginId);
  if (!destination || destination.id === fromNovel.id) {
    return;
  }
  moveLinks(fromNovel.id, destination.id);
  await setDuplicateRule(
    destination.id,
    getDuplicateRule({
      ...defaultNovelSettings,
      ...novelPersistence.readSettings({
        pluginId: destination.pluginId,
        novelPath: destination.path,
      }),
    }),
  );
};
