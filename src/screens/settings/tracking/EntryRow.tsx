import { Pressable, StyleSheet, Text, View } from 'react-native';
import { NovelCoverImage } from '@components';
import type { ThemeColors } from '@theme/types';

interface EntryRowProps {
  title: string;
  description?: string;
  cover?: string | null;
  theme: ThemeColors;
  onPress?: () => void;
}

/** A title and its cover, as the lists of the tracking screens show it. */
const EntryRow = ({
  title,
  description,
  cover,
  theme,
  onPress,
}: EntryRowProps) => (
  <Pressable
    accessibilityRole={onPress ? 'button' : undefined}
    android_ripple={{ color: theme.rippleColor }}
    disabled={!onPress}
    style={styles.row}
    onPress={onPress}
  >
    <NovelCoverImage
      uri={cover ?? ''}
      theme={theme}
      iconSize={20}
      style={styles.cover}
    />
    <View style={styles.text}>
      <Text
        numberOfLines={2}
        style={[styles.title, { color: theme.onSurface }]}
      >
        {title}
      </Text>
      {description ? (
        <Text numberOfLines={3} style={{ color: theme.onSurfaceVariant }}>
          {description}
        </Text>
      ) : null}
    </View>
  </Pressable>
);

export default EntryRow;

const styles = StyleSheet.create({
  cover: { borderRadius: 4, height: 64, width: 44 },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  text: { flex: 1 },
  title: { fontSize: 15, fontWeight: '600' },
});
