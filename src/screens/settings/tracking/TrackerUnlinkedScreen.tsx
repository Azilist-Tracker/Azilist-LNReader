import { useEffect, useMemo, useState } from 'react';
import { FlatList } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { Appbar, EmptyView, SafeAreaView } from '@components';
import { getLibraryNovelsFromDb } from '@database/queries/LibraryQueries';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { navigationRef } from '@navigators/ShareIntentHandler';
import type { TrackerUnlinkedScreenProps } from '@navigators/types';
import { getPlugin } from '@plugins/pluginManager';
import type { TrackerName } from '@services/Trackers';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import {
  getAzitNames,
  getLinks,
  getTrackerAuths,
} from '@services/Trackers/trackLinks';
import EntryRow from './EntryRow';
import TrackerTabs from './TrackerTabs';

type LibraryNovels = Awaited<ReturnType<typeof getLibraryNovelsFromDb>>;

/** The library novels each tracker does not follow yet: open one to link it. */
const TrackerUnlinkedScreen = ({ navigation }: TrackerUnlinkedScreenProps) => {
  const theme = useTheme();
  // Read again each time the screen shows: a novel just linked leaves the list.
  const focused = useIsFocused();
  const [names] = useState(
    () => Object.keys(getTrackerAuths()) as TrackerName[],
  );
  const [selected, setSelected] = useState<TrackerName | undefined>(
    getAzitNames()[0] ?? names[0],
  );
  const [unlinked, setUnlinked] =
    useState<Partial<Record<TrackerName, LibraryNovels>>>();

  useEffect(() => {
    if (!focused) {
      return;
    }
    getLibraryNovelsFromDb()
      .then(all => {
        const novels = all.slice().sort((a, b) => a.name.localeCompare(b.name));
        setUnlinked(
          Object.fromEntries(
            names.map(name => {
              const linked = new Set(
                getLinks({ trackerName: name }).map(link => link.novelId),
              );
              return [name, novels.filter(novel => !linked.has(novel.id))];
            }),
          ),
        );
      })
      .catch(() => setUnlinked({}));
  }, [focused, names]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(unlinked ?? {}).map(([name, novels]) => [
          name,
          novels?.length ?? 0,
        ]),
      ),
    [unlinked],
  );

  return (
    <SafeAreaView excludeTop>
      <Appbar
        title={getString('trackingScreen.unlinked.title')}
        mode="small"
        handleGoBack={() => navigation.goBack()}
        theme={theme}
      />
      {names.length > 1 ? (
        <TrackerTabs
          names={names}
          selected={selected}
          counts={counts}
          theme={theme}
          onSelect={setSelected}
        />
      ) : null}
      <FlatList
        data={(selected && unlinked?.[selected]) ?? []}
        keyExtractor={novel => String(novel.id)}
        ListEmptyComponent={
          unlinked ? (
            <EmptyView
              description={
                selected
                  ? getString('trackingScreen.unlinked.none', {
                      name: getTrackerLabel(selected),
                    })
                  : getString('trackingScreen.logInFirst')
              }
              theme={theme}
            />
          ) : undefined
        }
        renderItem={({ item: novel }) => (
          <EntryRow
            title={novel.name}
            description={getPlugin(novel.pluginId)?.name ?? novel.pluginId}
            cover={novel.cover}
            theme={theme}
            onPress={() =>
              navigationRef.navigate('ReaderStack', {
                screen: 'Novel',
                params: novel,
              })
            }
          />
        )}
      />
    </SafeAreaView>
  );
};

export default TrackerUnlinkedScreen;
