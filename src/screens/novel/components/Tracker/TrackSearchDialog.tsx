import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInputSubmitEditingEvent,
  View,
} from 'react-native';
import { TextInput, TouchableRipple } from 'react-native-paper';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';
import { LegendList } from '@legendapp/list/react-native';

import { Dialog, NovelCoverImage } from '@components';
import { getTracker, useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { AzitName, SearchResult } from '@services/Trackers';
import { getStatusLabel } from './constants';
import { TrackSearchDialogProps } from './types';
import { showToast } from '@utils/showToast';
import { getErrorMessage } from '@utils/error';
import { AZIT_CREATE_PREFIX, type AzitAuth } from '@services/Trackers/azit';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import { isAzit } from '@services/Trackers/trackLinks';

/** Loaded on first use: only Azilist has it. */
const AzitCreateDialog = lazy(() => import('./AzitCreateDialog'));

const TrackSearchDialog: React.FC<TrackSearchDialogProps> = ({
  tracker,
  onTrackNovel,
  visible,
  onDismiss,
  novelName,
  novel,
}) => {
  const theme = useTheme();
  const label = getTrackerLabel(tracker.name);
  const novelId = novel?.id;
  const [loading, setLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchTextOverride, setSearchTextOverride] = useState<string>();
  const [selectedNovel, setSelectedNovel] = useState<SearchResult>();
  const [creatingTitle, setCreatingTitle] = useState<string>();
  const latestRequestId = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchText = searchTextOverride ?? novelName;

  const getSearchResults = useCallback(
    async (query: string) => {
      const normalizedQuery = query.trim();
      const requestId = ++latestRequestId.current;

      if (!normalizedQuery) {
        setLoading(false);
        setSearchResults([]);
        return;
      }

      setLoading(true);
      try {
        const trackerObj = getTracker(tracker.name);
        const [found, sameTitle] = await Promise.all([
          trackerObj.handleSearch(normalizedQuery, tracker.auth),
          // The title with the novel's AniList id comes first.
          isAzit(tracker.name) &&
          novelId !== undefined &&
          normalizedQuery === novelName.trim()
            ? import('@services/Trackers/trackSync').then(({ suggestInAzit }) =>
                suggestInAzit(novelId, tracker.name as AzitName),
              )
            : undefined,
        ]);
        const results = sameTitle
          ? [sameTitle, ...found.filter(({ id }) => id !== sameTitle.id)]
          : found;

        if (requestId === latestRequestId.current) {
          setSearchResults(results);
        }
      } catch (error) {
        if (requestId === latestRequestId.current) {
          showToast(
            `Failed to fetch search results from ${
              label
            }: ${getErrorMessage(error)}`,
          );
          setSearchResults([]);
        }
      } finally {
        if (requestId === latestRequestId.current) {
          setLoading(false);
        }
      }
    },
    [label, novelId, novelName, tracker.auth, tracker.name],
  );

  const cancelScheduledSearch = useCallback(() => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
  }, []);

  const scheduleSearch = useCallback(
    (query: string) => {
      cancelScheduledSearch();
      latestRequestId.current += 1;
      searchTimer.current = setTimeout(() => {
        void getSearchResults(query);
      }, 350);
    },
    [cancelScheduledSearch, getSearchResults],
  );

  useEffect(
    () => () => {
      cancelScheduledSearch();
      latestRequestId.current += 1;
    },
    [cancelScheduledSearch],
  );

  useEffect(() => {
    if (!visible) {
      cancelScheduledSearch();
      latestRequestId.current += 1;
      return;
    }

    cancelScheduledSearch();
    searchTimer.current = setTimeout(() => {
      void getSearchResults(novelName);
    }, 0);
  }, [cancelScheduledSearch, getSearchResults, novelName, visible]);

  const handleSearchTextChange = useCallback(
    (value: string) => {
      setSearchTextOverride(value);
      setSelectedNovel(undefined);
      scheduleSearch(value);
    },
    [scheduleSearch],
  );

  const handleSubmitSearch = useCallback(
    (event: TextInputSubmitEditingEvent) => {
      cancelScheduledSearch();
      void getSearchResults(event.nativeEvent.text);
    },
    [cancelScheduledSearch, getSearchResults],
  );

  const handleClearSearch = useCallback(() => {
    cancelScheduledSearch();
    latestRequestId.current += 1;
    setSearchTextOverride('');
    setSearchResults([]);
    setLoading(false);
  }, [cancelScheduledSearch]);

  const handleDismiss = useCallback(() => {
    cancelScheduledSearch();
    latestRequestId.current += 1;
    setSearchTextOverride(undefined);
    setSelectedNovel(undefined);
    setCreatingTitle(undefined);
    onDismiss();
  }, [cancelScheduledSearch, onDismiss]);

  const handleSelectNovel = useCallback((item: SearchResult) => {
    const id = String(item.id);
    if (id.startsWith(AZIT_CREATE_PREFIX)) {
      // Nothing is made before the form it opens is sent.
      setCreatingTitle(id.slice(AZIT_CREATE_PREFIX.length));
      return;
    }
    setSelectedNovel(item);
  }, []);

  const handleRemoveSelection = useCallback(() => {
    setSelectedNovel(undefined);
  }, []);

  const handleConfirm = useCallback(() => {
    if (selectedNovel) {
      // A failure used to be silent (nothing happened): say why.
      Promise.resolve(onTrackNovel(tracker, selectedNovel)).catch(error =>
        showToast(
          getString('trackingScreen.linkFailed', {
            name: label,
            error: getErrorMessage(error),
          }),
        ),
      );
    }
    handleDismiss();
  }, [selectedNovel, onTrackNovel, tracker, label, handleDismiss]);

  const renderSearchResultCard = useCallback(
    (item: SearchResult) => {
      const isSelected = selectedNovel?.id === item.id;

      return (
        <TouchableRipple
          style={[
            styles.searchResultCard,
            styles.searchResultBorder,
            isSelected && {
              backgroundColor: theme.primaryContainer,
              borderColor: theme.primary,
            },
          ]}
          key={item.id}
          onPress={() => handleSelectNovel(item)}
          rippleColor={theme.rippleColor}
          borderless
        >
          <>
            {isSelected && (
              <MaterialCommunityIcons
                name="check-circle"
                color={theme.primary}
                size={24}
                style={styles.checkIcon}
              />
            )}
            <NovelCoverImage
              uri={item.coverImage}
              theme={theme}
              iconSize={28}
              style={styles.coverImage}
            />
            <View style={styles.result}>
              <Text
                style={[styles.resultText, { color: theme.onSurface }]}
                numberOfLines={3}
              >
                {item.title}
              </Text>
              {item.libraryStatus === undefined ? null : (
                <Text
                  style={{
                    color: item.libraryStatus
                      ? theme.primary
                      : theme.onSurfaceVariant,
                  }}
                >
                  {item.libraryStatus
                    ? getString('trackingScreen.search.inLibrary', {
                        name: label,
                        status: getStatusLabel(item.libraryStatus),
                      })
                    : getString('trackingScreen.search.notInLibrary')}
                </Text>
              )}
            </View>
          </>
        </TouchableRipple>
      );
    },
    [selectedNovel, handleSelectNovel, theme, label],
  );

  return (
    <Dialog.Root visible={visible} onDismiss={handleDismiss}>
      <Dialog.Title>{label}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          value={searchText}
          onChangeText={handleSearchTextChange}
          onSubmitEditing={handleSubmitSearch}
          returnKeyType="search"
          textColor={theme.onSurface}
          theme={{
            colors: {
              primary: theme.primary,
              text: theme.onSurface,
            },
          }}
          style={styles.textInput}
          underlineColor={theme.outline}
          right={
            <TextInput.Icon
              color={theme.onSurfaceVariant}
              icon="close"
              onPress={handleClearSearch}
            />
          }
        />
      </Dialog.Content>
      <Dialog.ScrollArea>
        <LegendList
          data={loading ? [] : searchResults}
          recycleItems={false}
          keyExtractor={item => item.id.toString()}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator
                color={theme.primary}
                size={45}
                style={styles.loader}
              />
            ) : null
          }
          renderItem={({ item }) => renderSearchResultCard(item)}
          // Redraw when the selection changes (else the check mark never shows).
          extraData={selectedNovel?.id}
          style={styles.resultsList}
        />
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Dialog.Action
          title={getString('common.remove')}
          onPress={handleRemoveSelection}
        />
        <Dialog.Action
          title={getString('common.cancel')}
          onPress={handleDismiss}
        />
        <Dialog.Action title="OK" onPress={handleConfirm} />
      </Dialog.Actions>
      {creatingTitle !== undefined && novel ? (
        <Suspense fallback={null}>
          <AzitCreateDialog
            auth={tracker.auth as AzitAuth}
            siteName={tracker.name as AzitName}
            novel={novel}
            title={creatingTitle}
            onDismiss={() => setCreatingTitle(undefined)}
            onLinked={handleDismiss}
          />
        </Suspense>
      ) : null}
    </Dialog.Root>
  );
};

export default TrackSearchDialog;

const styles = StyleSheet.create({
  searchResultBorder: {
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 8,
  },
  checkIcon: {
    position: 'absolute',
    right: 8,
    top: 8,
    zIndex: 1,
  },
  coverImage: {
    borderRadius: 4,
    height: 150,
    width: 100,
  },
  loader: {
    margin: 16,
  },
  result: {
    flex: 1,
    gap: 4,
    marginStart: 20,
    paddingEnd: 8,
    paddingVertical: 8,
  },
  resultText: {
    fontSize: 16,
  },
  resultsList: {
    flexGrow: 1,
    marginVertical: 8,
    maxHeight: 500,
  },
  searchResultCard: {
    borderRadius: 4,
    flexDirection: 'row',
    margin: 8,
  },
  textInput: {
    backgroundColor: 'transparent',
  },
});
