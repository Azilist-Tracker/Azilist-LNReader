import { compareStrings } from '@utils/compareStrings';
import React, {
  type ReactNode,
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
} from 'react';
import {
  StyleSheet,
  View,
  Text,
  useWindowDimensions,
  Pressable,
  ScrollView,
  Modal as RNModal,
  type ScrollViewInstance,
} from 'react-native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';
import color from 'color';

import { TabViewProps } from 'react-native-tab-view';
import SheetTabView from '@components/BottomSheet/SheetTabView';
import BottomSheet, {
  BottomSheetRef,
} from '@components/BottomSheet/BottomSheet';
import { getString } from '@i18n/translations';

import { Checkbox, SortItem } from '@components/Checkbox/Checkbox';
import { Button, RadioButton, TopTabBar } from '@components';

import { ThemeColors } from '@theme/types';
import { useNovelSettings } from '@hooks/persisted/useNovelSettings';
import { useAppSettings } from '@hooks/persisted';
import { useNovelActions, useNovelValue } from '@screens/novel/NovelContext';
import { getHiddenChapterIds } from '@database/queries/ChapterMarkQueries';

const SHEET_HEIGHT = 440;
const SNAP_POINTS = [SHEET_HEIGHT];

interface ChaptersSettingsSheetProps {
  bottomSheetRef: React.RefObject<BottomSheetRef | null>;
  theme: ThemeColors;
}

/** One kind of option, set apart from the ones around it. */
const FilterGroup = ({
  title,
  description,
  first,
  theme,
  children,
}: {
  title: string;
  description?: string;
  first?: boolean;
  theme: ThemeColors;
  children: ReactNode;
}) => (
  <View
    style={
      first
        ? styles.group
        : [
            styles.group,
            styles.dividedGroup,
            { borderTopColor: theme.outlineVariant },
          ]
    }
  >
    <Text
      accessibilityRole="header"
      style={[styles.sectionHeader, { color: theme.primary }]}
    >
      {title}
    </Text>
    {description ? (
      <Text style={[styles.description, { color: theme.onSurfaceVariant }]}>
        {description}
      </Text>
    ) : null}
    {children}
  </View>
);

type SettingsRoute = {
  key: 'first' | 'second' | 'third';
  title: string;
};

const ChaptersSettingsSheet = ({
  bottomSheetRef,
  theme,
}: ChaptersSettingsSheetProps) => {
  const { reduceAppAnimations = false } = useAppSettings();
  const {
    setChapterSort,
    getChapterFilterState,
    cycleChapterFilter,
    setChapterFilterValue,
    setShowChapterTitles,
    sort,
    showChapterTitles,
    excludedScanlators = [],
    setExcludedScanlators,
    showHidden,
    setShowHidden,
    hideDuplicates,
    setHideDuplicates,
  } = useNovelSettings();
  const novelId = useNovelValue('novel')?.id;
  const chapters = useNovelValue('chapters');
  const { setChaptersHidden } = useNovelActions();
  const [hiddenIds, setHiddenIds] = useState<number[]>([]);

  useEffect(() => {
    if (novelId === undefined) {
      return undefined;
    }
    let cancelled = false;
    // The list reloads after chapters are hidden or shown again.
    getHiddenChapterIds(novelId)
      .then(ids => {
        if (!cancelled) setHiddenIds(ids);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [novelId, chapters]);

  const rawScanlators = useNovelValue('scanlators');
  const scanlators = useMemo(
    () => [...(rawScanlators ?? [])].sort(compareStrings),
    [rawScanlators],
  );
  const [scanlatorsModalVisible, setScanlatorsModalVisible] = useState(false);
  const [tempExcludedScanlators, setTempExcludedScanlators] = useState<
    string[]
  >([]);

  const toggleTempScanlator = useCallback(
    (scanlator: string) => {
      const nextExcluded = tempExcludedScanlators.includes(scanlator)
        ? tempExcludedScanlators.filter(s => s !== scanlator)
        : [...tempExcludedScanlators, scanlator];
      setTempExcludedScanlators(nextExcluded);
    },
    [tempExcludedScanlators],
  );

  const readStatus = getChapterFilterState('read');
  const unreadStatus =
    readStatus === 'indeterminate'
      ? true
      : readStatus
        ? 'indeterminate'
        : false;

  const filtersScrollRef = useRef<ScrollViewInstance>(null);

  const renderFilters = useCallback(
    () => (
      <ScrollView ref={filtersScrollRef} style={styles.flex}>
        <FilterGroup
          first
          theme={theme}
          title={getString('novelScreen.bottomSheet.filters.showOnly')}
        >
          <Checkbox
            theme={theme}
            label={getString('novelScreen.bottomSheet.filters.downloaded')}
            status={getChapterFilterState('downloaded')}
            onPress={() => {
              cycleChapterFilter('downloaded');
            }}
          />
          <Checkbox
            theme={theme}
            label={getString('novelScreen.bottomSheet.filters.unread')}
            status={unreadStatus}
            onPress={() => {
              switch (readStatus) {
                case 'indeterminate':
                  setChapterFilterValue('read', 'ON');
                  break;
                case true:
                  setChapterFilterValue('read', 'OFF');
                  break;
                default:
                  setChapterFilterValue('read', 'INDETERMINATE');
              }
            }}
          />
          <Checkbox
            theme={theme}
            label={getString('novelScreen.bottomSheet.filters.bookmarked')}
            status={getChapterFilterState('bookmarked')}
            onPress={() => {
              cycleChapterFilter('bookmarked');
            }}
          />
        </FilterGroup>
        <FilterGroup
          theme={theme}
          title={getString('novelScreen.bottomSheet.filters.duplicates')}
          description={getString(
            'novelScreen.bottomSheet.filters.duplicatesDescription',
          )}
        >
          <Checkbox
            theme={theme}
            label={getString('novelScreen.bottomSheet.filters.hideDuplicates')}
            status={!!hideDuplicates}
            onPress={() =>
              setHideDuplicates(hideDuplicates ? undefined : 'first')
            }
          />
          {hideDuplicates ? (
            <View style={styles.nested}>
              {(['first', 'last'] as const).map(keep => (
                <RadioButton
                  key={keep}
                  theme={theme}
                  label={getString(
                    keep === 'first'
                      ? 'novelScreen.bottomSheet.filters.keepFirst'
                      : 'novelScreen.bottomSheet.filters.keepLast',
                  )}
                  status={hideDuplicates === keep}
                  onPress={() => setHideDuplicates(keep)}
                />
              ))}
            </View>
          ) : null}
        </FilterGroup>
        {hiddenIds.length > 0 ? (
          <FilterGroup
            theme={theme}
            title={getString('novelScreen.bottomSheet.filters.hidden')}
          >
            <Checkbox
              theme={theme}
              label={getString('novelScreen.bottomSheet.filters.showHidden', {
                count: hiddenIds.length,
              })}
              status={!!showHidden}
              onPress={() => setShowHidden(!showHidden)}
            />
            <Pressable
              accessibilityRole="button"
              android_ripple={{ color: theme.rippleColor }}
              style={styles.unhideAll}
              onPress={() => void setChaptersHidden(hiddenIds, false)}
            >
              <MaterialCommunityIcons
                name="eye-outline"
                color={theme.primary}
                size={24}
              />
              <Text style={{ color: theme.primary }}>
                {getString('novelScreen.bottomSheet.filters.unhideAll')}
              </Text>
            </Pressable>
          </FilterGroup>
        ) : null}
        {scanlators.length > 0 && (
          <FilterGroup
            theme={theme}
            title={getString('novelScreen.bottomSheet.filters.groups')}
          >
            <Pressable
              accessibilityRole="button"
              android_ripple={{ color: theme.rippleColor }}
              style={styles.scanlatorHeader}
              onPress={() => {
                setTempExcludedScanlators(excludedScanlators);
                setScanlatorsModalVisible(true);
              }}
            >
              <Text style={[styles.flex, { color: theme.onSurface }]}>
                {getString('novelScreen.bottomSheet.filters.scanlators')}
                {excludedScanlators.length
                  ? ` (${excludedScanlators.length})`
                  : ''}
              </Text>
              <MaterialCommunityIcons
                name="chevron-right"
                color={theme.onSurfaceVariant}
                size={20}
              />
            </Pressable>
          </FilterGroup>
        )}
      </ScrollView>
    ),
    [
      cycleChapterFilter,
      getChapterFilterState,
      readStatus,
      setChapterFilterValue,
      theme,
      unreadStatus,
      scanlators,
      excludedScanlators,
      hiddenIds,
      hideDuplicates,
      setChaptersHidden,
      setHideDuplicates,
      setShowHidden,
      showHidden,
    ],
  );

  const renderSort = useCallback(
    () => (
      <View style={styles.flex}>
        <SortItem
          label={getString('novelScreen.bottomSheet.order.bySource')}
          status={
            sort === 'positionAsc'
              ? 'asc'
              : sort === 'positionDesc'
                ? 'desc'
                : undefined
          }
          onPress={() =>
            sort === 'positionAsc'
              ? setChapterSort('positionDesc')
              : setChapterSort('positionAsc')
          }
          theme={theme}
        />
        <SortItem
          label={getString('novelScreen.bottomSheet.order.byChapterNumber')}
          status={
            sort === 'numberAsc'
              ? 'asc'
              : sort === 'numberDesc'
                ? 'desc'
                : undefined
          }
          onPress={() =>
            setChapterSort(sort === 'numberAsc' ? 'numberDesc' : 'numberAsc')
          }
          theme={theme}
        />
        <SortItem
          label={getString('novelScreen.bottomSheet.order.byChapterName')}
          status={
            sort === 'nameAsc'
              ? 'asc'
              : sort === 'nameDesc'
                ? 'desc'
                : undefined
          }
          onPress={() =>
            sort === 'nameAsc'
              ? setChapterSort('nameDesc')
              : setChapterSort('nameAsc')
          }
          theme={theme}
        />
      </View>
    ),
    [sort, setChapterSort, theme],
  );

  const renderDisplay = useCallback(
    () => (
      <View style={styles.flex}>
        <Checkbox
          status={showChapterTitles ?? true}
          label={getString('novelScreen.bottomSheet.displays.sourceTitle')}
          onPress={() => setShowChapterTitles(true)}
          theme={theme}
        />
        <Checkbox
          status={!showChapterTitles}
          label={getString('novelScreen.bottomSheet.displays.chapterNumber')}
          onPress={() => setShowChapterTitles(false)}
          theme={theme}
        />
      </View>
    ),
    [setShowChapterTitles, showChapterTitles, theme],
  );

  const renderScene = useCallback(
    ({ route }: { route: SettingsRoute }) => {
      switch (route.key) {
        case 'first':
          return renderFilters();
        case 'second':
          return renderSort();
        case 'third':
          return renderDisplay();
      }
    },
    [renderDisplay, renderFilters, renderSort],
  );

  const layout = useWindowDimensions();

  const [index, setIndex] = useState(0);
  const routes: SettingsRoute[] = [
    { key: 'first', title: getString('common.filter') },
    { key: 'second', title: getString('common.sort') },
    { key: 'third', title: getString('common.display') },
  ];

  const renderTabBar: TabViewProps<SettingsRoute>['renderTabBar'] = props => (
    <TopTabBar
      {...props}
      indicatorStyle={{ backgroundColor: theme.primary }}
      style={[
        {
          backgroundColor: theme.surfaceContainerLow ?? theme.surface,
          borderBottomColor: theme.outlineVariant,
        },
        styles.tabBar,
      ]}
      inactiveColor={theme.onSurfaceVariant}
      activeColor={theme.primary}
      pressColor={color(theme.primary).alpha(0.12).string()}
    />
  );

  const renderLabel = useCallback(
    ({ route, color: localColor }: { route: SettingsRoute; color: string }) => {
      return <Text style={{ color: localColor }}>{route.title}</Text>;
    },
    [],
  );
  return (
    <>
      <BottomSheet
        snapPoints={SNAP_POINTS}
        bottomSheetRef={bottomSheetRef}
        scrollableRef={filtersScrollRef}
      >
        <View style={styles.contentContainer}>
          <SheetTabView
            animationEnabled={!reduceAppAnimations}
            commonOptions={{
              label: renderLabel,
            }}
            navigationState={{ index, routes }}
            renderTabBar={renderTabBar}
            renderScene={renderScene}
            onIndexChange={setIndex}
            initialLayout={{ width: layout.width }}
            style={styles.tabView}
          />
        </View>
      </BottomSheet>
      {scanlators.length > 0 && (
        <RNModal
          visible={scanlatorsModalVisible}
          transparent={true}
          animationType={reduceAppAnimations ? 'none' : 'fade'}
          onRequestClose={() => setScanlatorsModalVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View
              style={[
                styles.scanlatorModalContent,
                { backgroundColor: theme.surface },
              ]}
            >
              <Text style={[styles.modalTitle, { color: theme.onSurface }]}>
                {getString('novelScreen.bottomSheet.filters.scanlators')}
              </Text>
              <ScrollView style={styles.scanlatorModalScroll}>
                {scanlators.map(scanlator => (
                  <Checkbox
                    key={scanlator}
                    theme={theme}
                    label={scanlator}
                    status={tempExcludedScanlators.includes(scanlator)}
                    onPress={() => toggleTempScanlator(scanlator)}
                  />
                ))}
              </ScrollView>
              <View style={styles.modalFooterCtn}>
                <Button
                  title={getString('common.submit')}
                  onPress={() => {
                    setExcludedScanlators(tempExcludedScanlators);
                    setScanlatorsModalVisible(false);
                  }}
                />
                <Button
                  title={getString('common.cancel')}
                  onPress={() => setScanlatorsModalVisible(false)}
                />
                <Button
                  title={getString('common.reset')}
                  onPress={() => setTempExcludedScanlators([])}
                />
              </View>
            </View>
          </View>
        </RNModal>
      )}
    </>
  );
};

export default ChaptersSettingsSheet;

const styles = StyleSheet.create({
  contentContainer: {
    flex: 1,
  },
  tabView: {
    height: SHEET_HEIGHT,
  },
  flex: {
    flex: 1,
  },
  tabBar: {
    borderBottomWidth: 1,
    elevation: 0,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    fontSize: 14,
    fontWeight: '600',
  },
  group: {
    paddingBottom: 8,
  },
  dividedGroup: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  description: {
    fontSize: 12,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  scanlatorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
  },
  nested: {
    paddingLeft: 24,
  },
  unhideAll: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  scanlatorModalContent: {
    padding: 20,
    margin: 20,
    borderRadius: 8,
    maxHeight: '80%',
    width: '90%',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanlatorModalScroll: {
    marginTop: 10,
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 10,
  },
  modalFooterCtn: {
    flexDirection: 'row-reverse',
    paddingTop: 8,
  },
});
