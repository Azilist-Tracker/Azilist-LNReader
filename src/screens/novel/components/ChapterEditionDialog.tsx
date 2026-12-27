import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { Checkbox, Dialog } from '@components';
import { getChaptersByIds } from '@database/queries/ChapterQueries';
import { ensureRecognizedNumbers } from '@database/queries/ChapterMarkQueries';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import {
  type ChapterEditionRow,
  isInvalidEditionRow,
  parseChapterEdition,
  toChapterEditionRow,
  typeInEditionRow,
} from '@utils/chapterEdition';
import { useNovelActions, useNovelValue } from '../NovelContext';
import { type NumberKey, pressNumberKey } from '@utils/numberKeys';
import NumberKeyboard from './NumberKeyboard';

interface ChapterEditionDialogProps {
  chapterIds: number[];
  onDismiss: () => void;
}

/** Only digits, "." and "-"; a "," (pasted or from a real keyboard) is a ".". */
const cleanNumber = (text: string) =>
  text.replace(/,/g, '.').replace(/[^\d.\- ]/g, '');

/**
 * Chapter edition: the selected chapters, each counted as another chapter
 * number or as a volume ("2" or "2-4"). Typing a chapter number fills the
 * chapters after it; a blank one keeps the chapter's own number.
 */
const ChapterEditionDialog = ({
  chapterIds,
  onDismiss,
}: ChapterEditionDialogProps) => {
  const theme = useTheme();
  const novelId = useNovelValue('novel')?.id;
  const { setChapterEditions } = useNovelActions();
  const [rows, setRows] = useState<ChapterEditionRow[]>([]);
  const inputs = useRef<(TextInputInstance | null)[]>([]);
  const list = useRef<FlatList<ChapterEditionRow>>(null);
  /** The box being typed in; undefined while the keyboard is closed. */
  const [focused, setFocused] = useState<number>();
  const [selection, setSelection] = useState({ start: 0, end: 0 });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (novelId !== undefined) {
        await ensureRecognizedNumbers(novelId);
      }
      const chapters = await getChaptersByIds(chapterIds);
      // Read order: the first chapter typed fills the ones after it, whatever
      // the list's order or the order they were selected in.
      chapters.sort(
        (a, b) =>
          Number(a.page) - Number(b.page) ||
          (a.recognizedNumber ?? -1) - (b.recognizedNumber ?? -1) ||
          (a.position ?? 0) - (b.position ?? 0),
      );
      if (!cancelled) {
        setRows(chapters.map(toChapterEditionRow));
      }
    };
    load().catch(error => showToast(getErrorMessage(error)));
    return () => {
      cancelled = true;
    };
  }, [chapterIds, novelId]);

  const save = () => {
    void setChapterEditions(
      rows.map(row => ({
        chapterId: row.chapterId,
        edition: parseChapterEdition(row.isVolume, row.text),
      })),
    );
    onDismiss();
  };

  const typeAt = (index: number, text: string) =>
    setRows(current => typeInEditionRow(current, index, cleanNumber(text)));
  const closeKeyboard = () => {
    if (focused !== undefined) inputs.current[focused]?.blur();
    setFocused(undefined);
  };
  const focusNext = (index: number) => {
    if (index < rows.length - 1) {
      inputs.current[index + 1]?.focus();
    } else {
      closeKeyboard();
    }
  };
  const pressKey = (key: NumberKey) => {
    const row = focused === undefined ? undefined : rows[focused];
    if (focused === undefined || !row) {
      return;
    }
    if (key === 'action') {
      focusNext(focused);
      return;
    }
    const typed = pressNumberKey({ text: row.text, selection }, key);
    typeAt(focused, typed.text);
    setSelection(typed.selection);
  };
  // Back and a touch outside close the keyboard first, like the phone's.
  const dismiss = focused === undefined ? onDismiss : closeKeyboard;

  // The keyboard takes half the screen: show the box above it.
  useEffect(() => {
    if (focused !== undefined) {
      list.current?.scrollToIndex({ index: focused, viewPosition: 0.5 });
    }
  }, [focused]);

  const setVolume = (index: number, isVolume: boolean) =>
    setRows(current =>
      current.map((row, i) => (i === index ? { ...row, isVolume } : row)),
    );
  const volumes = rows.filter(row => row.isVolume).length;
  const allVolumes = rows.length > 0 && volumes === rows.length;

  return (
    <Dialog.Root
      visible
      onDismiss={dismiss}
      footer={
        focused === undefined ? null : (
          <NumberKeyboard last={focused === rows.length - 1} onKey={pressKey} />
        )
      }
    >
      <Dialog.Title>{getString('novelScreen.selection.edition')}</Dialog.Title>
      <Dialog.ScrollArea>
        <FlatList
          ref={list}
          onScrollToIndexFailed={() => {}}
          data={rows}
          keyExtractor={row => String(row.chapterId)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <>
              {focused === undefined ? (
                <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
                  {getString('novelScreen.edition.help')}
                </Text>
              ) : null}
              <Checkbox
                theme={theme}
                label={getString('novelScreen.edition.allVolumes')}
                status={allVolumes || (volumes > 0 ? 'indeterminate' : false)}
                onPress={() =>
                  setRows(current =>
                    current.map(row => ({ ...row, isVolume: !allVolumes })),
                  )
                }
              />
            </>
          }
          renderItem={({ item: row, index }) => (
            <View style={styles.row}>
              <View style={styles.name}>
                <Text numberOfLines={2} style={{ color: theme.onSurface }}>
                  {row.name}
                </Text>
                <Checkbox
                  theme={theme}
                  label={getString('novelScreen.edition.volume')}
                  status={row.isVolume}
                  onPress={() => setVolume(index, !row.isVolume)}
                  viewStyle={styles.volume}
                />
              </View>
              <TextInput
                ref={input => {
                  inputs.current[index] = input;
                }}
                accessibilityLabel={getString('novelScreen.edition.number', {
                  name: row.name,
                })}
                value={row.text}
                onChangeText={text => typeAt(index, text)}
                onFocus={() => {
                  setFocused(index);
                  setSelection({
                    start: row.text.length,
                    end: row.text.length,
                  });
                }}
                selection={focused === index ? selection : undefined}
                onSelectionChange={event => {
                  if (focused === index) {
                    setSelection(event.nativeEvent.selection);
                  }
                }}
                // The keys below type here, not the phone's keyboard.
                showSoftInputOnFocus={false}
                onSubmitEditing={() => focusNext(index)}
                submitBehavior={index < rows.length - 1 ? 'submit' : undefined}
                placeholder={
                  row.isVolume
                    ? getString('novelScreen.edition.volumeHint')
                    : String(row.ownNumber ?? '')
                }
                placeholderTextColor={theme.onSurfaceVariant}
                style={[
                  styles.input,
                  {
                    color: theme.onSurface,
                    borderColor: isInvalidEditionRow(row)
                      ? theme.error
                      : theme.outline,
                  },
                ]}
              />
            </View>
          )}
        />
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Dialog.Action title={getString('common.cancel')} onPress={onDismiss} />
        <Dialog.Action
          title={getString('common.save')}
          disabled={!rows.length || rows.some(isInvalidEditionRow)}
          onPress={save}
        />
      </Dialog.Actions>
    </Dialog.Root>
  );
};

export default ChapterEditionDialog;

const styles = StyleSheet.create({
  help: { fontSize: 12, paddingBottom: 8 },
  input: {
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: 12,
    width: 104,
  },
  list: { paddingHorizontal: 24, paddingVertical: 8 },
  name: { flex: 1 },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 8,
  },
  volume: { paddingHorizontal: 0, paddingVertical: 4 },
});
