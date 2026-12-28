/** Where a novel is read: its page, its site and the chapter being read. */
import { getNovelById } from '@database/queries/NovelQueries';
import type { UpdateContext } from './index';
import { getPlugin, resolveUrl } from './lazyPlugin';
import { getReadingPage } from './trackLinks';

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
  const url = resolveUrl(novel.pluginId, novel.path, true);
  return {
    ...(isUrl(url) ? { novelUrl: url } : {}),
    siteName: getPlugin(novel.pluginId)?.name ?? novel.pluginId,
  };
};

/** What the trackers are told of a novel, with the page being read. */
export const getUpdateContext = (novelId: number): UpdateContext => {
  const novel = getNovelById(novelId);
  if (!novel) {
    return { title: '' };
  }
  const chapterPath = getReadingPage(novelId);
  const chapterUrl =
    chapterPath && !novel.isLocal
      ? resolveUrl(novel.pluginId, chapterPath)
      : undefined;
  return {
    title: novel.name,
    ...getNovelPage(novel),
    ...(isUrl(chapterUrl) ? { chapterUrl } : {}),
  };
};
