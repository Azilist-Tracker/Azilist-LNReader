import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TextInput } from 'react-native-paper';

import { SelectableChip } from '@components';
import { useTheme } from '@hooks/persisted';

type FormFieldProps = Partial<ComponentProps<typeof TextInput>> & {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
};

export const FormField = ({ style, ...props }: FormFieldProps) => {
  const theme = useTheme();
  return (
    <TextInput
      mode="outlined"
      dense
      textColor={theme.onSurface}
      outlineColor={theme.outline}
      theme={{ colors: { primary: theme.primary, text: theme.onSurface } }}
      {...props}
      style={[styles.input, { backgroundColor: theme.background }, style]}
    />
  );
};

interface FormChipsProps<T extends string> {
  choices: [value: T, label: string][];
  value: T | undefined;
  onPick: (choice: T) => void;
}

/** One choice among a few. */
export const FormChips = <T extends string>({
  choices,
  value,
  onPick,
}: FormChipsProps<T>) => {
  const theme = useTheme();
  return (
    <View style={styles.chips}>
      {choices.map(([choice, label]) => (
        <SelectableChip
          key={choice}
          label={label}
          selected={choice === value}
          mode="outlined"
          theme={theme}
          onPress={() => onPick(choice)}
        />
      ))}
    </View>
  );
};

interface FormHeadingProps {
  title: string;
  hint?: string;
}

export const FormHeading = ({ title, hint }: FormHeadingProps) => {
  const theme = useTheme();
  return (
    <View style={[styles.heading, { borderTopColor: theme.outlineVariant }]}>
      <Text
        accessibilityRole="header"
        style={[styles.headingText, { color: theme.primary }]}
      >
        {title}
      </Text>
      {hint ? (
        <Text style={{ color: theme.onSurfaceVariant }}>{hint}</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginHorizontal: -6,
  },
  heading: {
    alignItems: 'baseline',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 16,
  },
  headingText: { fontSize: 16, fontWeight: '600' },
  input: { fontSize: 15 },
});
