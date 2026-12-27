import { ScrollView, StyleSheet } from 'react-native';
import { SelectableChip } from '@components';
import type { TrackerName } from '@services/Trackers';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import type { ThemeColors } from '@theme/types';

interface TrackerTabsProps {
  names: TrackerName[];
  selected: TrackerName | undefined;
  /** Shown after the name once known. */
  counts?: Partial<Record<TrackerName, number>>;
  theme: ThemeColors;
  onSelect: (name: TrackerName) => void;
}

/** One tab per tracker; nothing to choose with only one. */
const TrackerTabs = ({
  names,
  selected,
  counts,
  theme,
  onSelect,
}: TrackerTabsProps) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    style={styles.tabs}
    contentContainerStyle={styles.content}
  >
    {names.map(name => (
      <SelectableChip
        key={name}
        label={
          counts?.[name] === undefined
            ? getTrackerLabel(name)
            : `${getTrackerLabel(name)} (${counts[name]})`
        }
        selected={name === selected}
        mode="outlined"
        theme={theme}
        onPress={() => onSelect(name)}
      />
    ))}
  </ScrollView>
);

export default TrackerTabs;

const styles = StyleSheet.create({
  content: { padding: 10 },
  tabs: { flexGrow: 0 },
});
