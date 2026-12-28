import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { NovelCoverImage } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';

interface CoverChoicesProps {
  covers: string[];
  selected: string | undefined;
  requestInit: ComponentProps<typeof NovelCoverImage>['requestInit'];
  onPick: (cover: string | undefined) => void;
}

/** The covers found, and "no cover" last. */
const CoverChoices = ({
  covers,
  selected,
  requestInit,
  onPick,
}: CoverChoicesProps) => {
  const theme = useTheme();
  return (
    <View style={styles.covers}>
      {[...covers, undefined].map((cover, index) => (
        <Pressable
          key={cover ?? 'none'}
          accessibilityRole="button"
          accessibilityState={{ selected: selected === cover }}
          accessibilityLabel={
            cover
              ? getString('azit.create.image', { number: index + 1 })
              : getString('azit.create.noCover')
          }
          onPress={() => onPick(cover)}
          style={[
            styles.choice,
            {
              borderColor: selected === cover ? theme.primary : 'transparent',
            },
          ]}
        >
          <NovelCoverImage
            uri={cover ?? ''}
            requestInit={requestInit}
            theme={theme}
            iconSize={18}
            style={styles.cover}
          />
        </Pressable>
      ))}
    </View>
  );
};

export default CoverChoices;

const styles = StyleSheet.create({
  choice: { borderRadius: 8, borderWidth: 2, padding: 2 },
  cover: { borderRadius: 4, height: 60, width: 40 },
  covers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
