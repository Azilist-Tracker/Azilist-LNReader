import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import MaterialDesignIcons from '@react-native-vector-icons/material-design-icons';
import { useAppSettings, useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { NumberKey } from '@utils/numberKeys';

/** Digits, then erase, next / done, "-" (2-4) and "." (10.5) on the side. */
const KEYS: (NumberKey | null)[][] = [
  ['1', '2', '3', 'erase'],
  ['4', '5', '6', 'action'],
  ['7', '8', '9', '-'],
  [null, '0', null, '.'],
];
const REPEAT_DELAY_MS = 400;
const REPEAT_EVERY_MS = 60;
const SLIDE_MS = 200;

interface NumberKeyboardProps {
  /** The action key says "Done" on the last box, "Next" on the others. */
  last: boolean;
  onKey: (key: NumberKey) => void;
}

/**
 * A number keyboard docked at the bottom like the phone's own, so "-" and "."
 * each have a key whatever keyboard the phone uses.
 */
const NumberKeyboard = ({ last, onKey }: NumberKeyboardProps) => {
  const theme = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { reduceAppAnimations = false } = useAppSettings();

  return (
    <Animated.View
      entering={
        reduceAppAnimations ? undefined : SlideInDown.duration(SLIDE_MS)
      }
      exiting={
        reduceAppAnimations ? undefined : SlideOutDown.duration(SLIDE_MS)
      }
      style={[
        styles.keyboard,
        {
          backgroundColor: theme.surfaceContainerLow ?? theme.surface,
          paddingBottom: bottom + 8,
        },
      ]}
      testID="number-keyboard"
    >
      {KEYS.map((row, i) => (
        <View key={i} style={styles.row}>
          {row.map((key, j) =>
            key === null ? (
              <View key={j} style={styles.key} />
            ) : (
              <KeyboardKey key={key} value={key} last={last} onKey={onKey} />
            ),
          )}
        </View>
      ))}
    </Animated.View>
  );
};

const KeyboardKey = ({
  value,
  last,
  onKey,
}: NumberKeyboardProps & { value: NumberKey }) => {
  const theme = useTheme();
  const { disableHapticFeedback } = useAppSettings();
  const [pressed, setPressed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typedOnPressIn = useRef(false);
  // A held key keeps calling the newest handler, after each erase.
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  const type = () => {
    if (!disableHapticFeedback) {
      void Haptics.selectionAsync();
    }
    onKeyRef.current(value);
  };
  const repeat = () => {
    type();
    timer.current = setTimeout(repeat, REPEAT_EVERY_MS);
  };
  const actionLabel = getString(
    last ? 'novelScreen.edition.keyDone' : 'novelScreen.edition.keyNext',
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        value === 'erase'
          ? getString('novelScreen.edition.keyErase')
          : value === 'action'
            ? actionLabel
            : value
      }
      // A key types when touched, like a keyboard's. "Done" waits for the
      // release: it closes the keyboard, and a key removed while held would
      // swallow the next touch.
      onPressIn={() => {
        setPressed(true);
        if (value === 'action') return;
        typedOnPressIn.current = true;
        type();
        if (value === 'erase') {
          timer.current = setTimeout(repeat, REPEAT_DELAY_MS);
        }
      }}
      onPressOut={() => {
        setPressed(false);
        clearTimeout(timer.current);
      }}
      // A screen reader presses without touching.
      onPress={() => {
        if (!typedOnPressIn.current) type();
        typedOnPressIn.current = false;
      }}
      style={[
        styles.key,
        {
          backgroundColor: pressed
            ? theme.surfaceVariant
            : (theme.surfaceContainerHigh ?? theme.surface),
        },
      ]}
    >
      {value === 'erase' ? (
        <MaterialDesignIcons
          name="backspace-outline"
          size={24}
          color={theme.onSurface}
        />
      ) : value === 'action' ? (
        <Text style={[styles.action, { color: theme.primary }]}>
          {actionLabel}
        </Text>
      ) : (
        <Text style={[styles.digit, { color: theme.onSurface }]}>{value}</Text>
      )}
    </Pressable>
  );
};

export default NumberKeyboard;

const styles = StyleSheet.create({
  action: { fontSize: 20 },
  digit: { fontSize: 26 },
  key: {
    alignItems: 'center',
    borderRadius: 8,
    flex: 1,
    height: 56,
    justifyContent: 'center',
  },
  keyboard: { gap: 6, paddingHorizontal: 6, paddingTop: 8 },
  row: { flexDirection: 'row', gap: 6 },
});
