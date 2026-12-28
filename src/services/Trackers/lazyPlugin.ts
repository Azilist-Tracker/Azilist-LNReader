/**
 * The plugins, loaded on first use: their manager brings an encryption library
 * with it, which most of the tracker code never needs.
 */
export const getPlugin = (pluginId: string) =>
  (
    require('@plugins/pluginManager') as typeof import('@plugins/pluginManager')
  ).getPlugin(pluginId);

/** The address of a path of a plugin's site. */
export const resolveUrl = (pluginId: string, path: string, isNovel?: boolean) =>
  (
    require('@services/plugin/fetch') as typeof import('@services/plugin/fetch')
  ).resolveUrl(pluginId, path, isNovel);
