import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Appbar as PaperAppbar } from 'react-native-paper';
import { useIsFocused } from '@react-navigation/native';

import { Appbar, EmptyView, SafeAreaView } from '@components';
import { useTheme } from '@hooks/persisted';
import { getTracker } from '@hooks/persisted/useTracker';
import { getString } from '@i18n/translations';
import { navigationRef } from '@navigators/ShareIntentHandler';
import type { ReadingListScreenProps } from '@navigators/types';
import type { ReadingEntry, TrackerName } from '@services/Trackers';
import {
  getReadingList,
  linkAddedNovel,
  startAdding,
  withoutLinked,
} from '@services/Trackers/readingList';
import { getTrackerAuths } from '@services/Trackers/trackLinks';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import EntryRow from './EntryRow';
import TrackerTabs from './TrackerTabs';

type TrackerList = {
  entries: ReadingEntry[];
  outdated?: boolean;
  error?: string;
};

/** What is being read on each tracker and is not in the library: tap to search and add it. */
const ReadingListScreen = ({ navigation }: ReadingListScreenProps) => {
  const theme = useTheme();
  const focused = useIsFocused();
  const [names] = useState(() =>
    (Object.keys(getTrackerAuths()) as TrackerName[]).filter(
      name => getTracker(name).getReadingList,
    ),
  );
  const [selected, setSelected] = useState<TrackerName | undefined>(
    names.includes('Azit') ? 'Azit' : names[0],
  );
  const [lists, setLists] = useState<Partial<Record<TrackerName, TrackerList>>>(
    {},
  );

  /** Each tab fills on its own. */
  const load = useCallback(async (name: TrackerName, refresh = false) => {
    let list: TrackerList;
    try {
      const { entries, outdated } = await getReadingList(name, refresh);
      list = { entries: await withoutLinked(name, entries), outdated };
    } catch (error) {
      list = { entries: [], error: getErrorMessage(error) };
    }
    setLists(current => ({ ...current, [name]: list }));
  }, []);

  useEffect(() => {
    if (!focused) {
      return;
    }
    linkAddedNovel()
      .then(added => {
        if (added) {
          showToast(
            getString('trackingScreen.linkedTo', {
              title: added.entry.title,
              name: added.trackerName,
            }),
          );
        }
      })
      .catch(error => showToast(getErrorMessage(error)))
      .finally(() => names.forEach(name => void load(name)));
  }, [focused, load, names]);

  const list = selected && lists[selected];
  const search = async (entry: ReadingEntry) => {
    if (!selected) {
      return;
    }
    await startAdding(selected, entry);
    showToast(
      getString('trackingScreen.readingList.hint', {
        title: entry.title,
        name: selected,
      }),
    );
    navigationRef.navigate('GlobalSearchScreen', { searchText: entry.title });
  };

  return (
    <SafeAreaView excludeTop>
      <Appbar
        title={getString('trackingScreen.readingList.title')}
        mode="small"
        handleGoBack={() => navigation.goBack()}
        theme={theme}
      >
        {selected ? (
          <PaperAppbar.Action
            icon="refresh"
            accessibilityLabel={getString('trackingScreen.edit.refresh')}
            iconColor={theme.onSurface}
            onPress={() => {
              setLists(current => ({ ...current, [selected]: undefined }));
              void load(selected, true);
            }}
          />
        ) : null}
      </Appbar>
      {names.length > 1 ? (
        <TrackerTabs
          names={names}
          selected={selected}
          counts={Object.fromEntries(
            Object.entries(lists).flatMap(([name, value]) =>
              value && !value.error ? [[name, value.entries.length]] : [],
            ),
          )}
          theme={theme}
          onSelect={setSelected}
        />
      ) : null}
      {selected && list?.outdated ? (
        <Text style={[styles.note, { color: theme.onSurfaceVariant }]}>
          {getString('trackingScreen.readingList.outdated', { name: selected })}
        </Text>
      ) : null}
      {selected && !list ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <FlatList
          data={list?.entries ?? []}
          keyExtractor={entry => String(entry.id)}
          ListEmptyComponent={
            <EmptyView
              description={
                !selected
                  ? getString('trackingScreen.readingList.noTracker')
                  : (list?.error ??
                    getString('trackingScreen.readingList.none', {
                      name: selected,
                    }))
              }
              theme={theme}
            />
          }
          renderItem={({ item }) => (
            <EntryRow
              title={item.title}
              description={getString('trackingScreen.readingList.progress', {
                chapter: item.progress,
              })}
              cover={item.coverImage}
              theme={theme}
              onPress={() => void search(item)}
            />
          )}
        />
      )}
    </SafeAreaView>
  );
};

export default ReadingListScreen;

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: 'center' },
  note: { paddingHorizontal: 16, paddingVertical: 8 },
});
