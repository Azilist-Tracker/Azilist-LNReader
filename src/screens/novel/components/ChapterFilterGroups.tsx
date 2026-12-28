/** The groups of the chapter filter, and those this fork adds to it. */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import { RadioButton } from '@components';
import { Checkbox } from '@components/Checkbox/Checkbox';
import { getString } from '@i18n/translations';
import type { ThemeColors } from '@theme/types';

interface FilterGroupProps {
  title: string;
  description?: string;
  /** The first group has no line above it. */
  first?: boolean;
  theme: ThemeColors;
  children: ReactNode;
}

/** One kind of option, set apart from the ones around it. */
export const FilterGroup = ({
  title,
  description,
  first,
  theme,
  children,
}: FilterGroupProps) => (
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
      style={[styles.header, { color: theme.primary }]}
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

type KeptCopy = 'first' | 'last';

interface DuplicateChaptersFilterProps {
  theme: ThemeColors;
  /** The copy that stays in the list; undefined when all of them do. */
  keep: KeptCopy | undefined;
  onChange: (keep: KeptCopy | undefined) => void;
}

export const DuplicateChaptersFilter = ({
  theme,
  keep,
  onChange,
}: DuplicateChaptersFilterProps) => (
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
      status={!!keep}
      onPress={() => onChange(keep ? undefined : 'first')}
    />
    {keep ? (
      <View style={styles.nested}>
        <RadioButton
          theme={theme}
          label={getString('novelScreen.bottomSheet.filters.keepFirst')}
          status={keep === 'first'}
          onPress={() => onChange('first')}
        />
        <RadioButton
          theme={theme}
          label={getString('novelScreen.bottomSheet.filters.keepLast')}
          status={keep === 'last'}
          onPress={() => onChange('last')}
        />
      </View>
    ) : null}
  </FilterGroup>
);

interface HiddenChaptersFilterProps {
  theme: ThemeColors;
  count: number;
  isShown: boolean;
  onToggle: () => void;
  onUnhideAll: () => void;
}

export const HiddenChaptersFilter = ({
  theme,
  count,
  isShown,
  onToggle,
  onUnhideAll,
}: HiddenChaptersFilterProps) => (
  <FilterGroup
    theme={theme}
    title={getString('novelScreen.bottomSheet.filters.hidden')}
  >
    <Checkbox
      theme={theme}
      label={getString('novelScreen.bottomSheet.filters.showHidden', { count })}
      status={isShown}
      onPress={onToggle}
    />
    <Pressable
      accessibilityRole="button"
      android_ripple={{ color: theme.rippleColor }}
      style={styles.unhideAll}
      onPress={onUnhideAll}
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
);

const styles = StyleSheet.create({
  description: {
    fontSize: 12,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  dividedGroup: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  group: {
    paddingBottom: 8,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    fontSize: 14,
    fontWeight: '600',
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
});
