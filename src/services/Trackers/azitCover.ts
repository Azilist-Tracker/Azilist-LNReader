/**
 * The cover of a title created in Azilist, sent as a file: sites often refuse
 * Azilist's own download, but not the app's, which has their headers.
 */
import { File } from 'expo-file-system';
import {
  cacheDirectory,
  deleteAsync,
  EncodingType,
  readAsStringAsync,
} from 'expo-file-system/legacy';
import type { NovelInfo } from '@database/types';
import { downloadFile } from '@plugins/helpers/fetch';
import { type AzitAuth, callAzit } from './azit';
import { getPlugin } from './lazyPlugin';

/** The first bytes of each kind of picture, in base64, with its type and extension. */
const IMAGE_TYPES: [start: RegExp, mimeType: string, extension: string][] = [
  [/^\/9j\//, 'image/jpeg', 'jpg'],
  [/^iVBORw0KGgo/, 'image/png', 'png'],
  [/^R0lGOD/, 'image/gif', 'gif'],
  [/^UklGR/, 'image/webp', 'webp'],
  [/^.{5,6}(?:Z0eX|ZnR5)/, 'image/avif', 'avif'],
];

/** What a file really is: a site's ".jpg" is often a webp, and an error page no picture at all. */
export const getImageType = (base64Start: string) => {
  const found = IMAGE_TYPES.find(([start]) => start.test(base64Start));
  return found && { mimeType: found[1], extension: found[2] };
};

/**
 * Sends the cover as a file. Undefined when it can't be read: Azilist then
 * tries its address itself.
 */
export const uploadCover = async (
  auth: AzitAuth,
  novel: Pick<NovelInfo, 'pluginId'>,
  cover: string | undefined,
): Promise<number | undefined> => {
  if (!cover) {
    return undefined;
  }
  let downloaded: string | undefined;
  try {
    let uri = cover;
    if (/^https?:/i.test(cover)) {
      downloaded = `${cacheDirectory}azit-cover-${Date.now()}`;
      await downloadFile(
        cover,
        downloaded.replace(/^file:\/\//, ''),
        getPlugin(novel.pluginId)?.imageRequestInit,
      );
      uri = downloaded;
    }
    // A cover replaced by hand carries "?<time>" to be read again.
    uri = uri.startsWith('file:') ? uri.split('?')[0] : uri;
    const start = await readAsStringAsync(uri, {
      encoding: EncodingType.Base64,
      position: 0,
      length: 24,
    });
    const type = getImageType(start);
    if (!type) {
      return undefined;
    }
    const form = new FormData();
    // Expo's fetch reads the file through `bytes`: it refuses React Native's `uri`.
    form.append('file', {
      name: `cover.${type.extension}`,
      type: type.mimeType,
      bytes: () => new File(uri).bytes(),
    } as unknown as Blob);
    const image = await callAzit<{ id: number }>(
      auth,
      'POST',
      '/api/tracking/images',
      form,
    );
    return image.id;
  } catch {
    return undefined;
  } finally {
    if (downloaded) {
      deleteAsync(downloaded, { idempotent: true }).catch(() => undefined);
    }
  }
};
