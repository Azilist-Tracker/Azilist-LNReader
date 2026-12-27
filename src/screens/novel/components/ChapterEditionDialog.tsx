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

interface ChapterEditionDialogProps {
  chapterIds: number[];
  onDismiss: () => void;
}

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

  const setVolume = (index: number, isVolume: boolean) =>
    setRows(current =>
      current.map((row, i) => (i === index ? { ...row, isVolume } : row)),
    );
  const volumes = rows.filter(row => row.isVolume).length;
  const allVolumes = rows.length > 0 && volumes === rows.length;

  return (
    <Dialog.Root visible onDismiss={onDismiss}>
      <Dialog.Title>{getString('novelScreen.selection.edition')}</Dialog.Title>
      <Dialog.ScrollArea>
        <FlatList
          data={rows}
          keyExtractor={row => String(row.chapterId)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <>
              <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
                {getString('novelScreen.edition.help')}
              </Text>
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
                onChangeText={text =>
                  setRows(current =>
                    typeInEditionRow(
                      current,
                      index,
                      text.replace(/,/g, '.').replace(/[^\d.\- ]/g, ''),
                    ),
                  )
                }
                onSubmitEditing={() => inputs.current[index + 1]?.focus()}
                submitBehavior={index < rows.length - 1 ? 'submit' : undefined}
                returnKeyType={index < rows.length - 1 ? 'next' : 'done'}
                // A plain number pad has no "-" on some keyboards.
                keyboardType={
                  row.isVolume ? 'numbers-and-punctuation' : 'decimal-pad'
                }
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
