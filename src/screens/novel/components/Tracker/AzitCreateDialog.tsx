import { type ReactNode, useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TextInput } from 'react-native-paper';

import { Appbar, Button, NovelCoverImage, SelectableChip } from '@components';
import type { NovelInfo } from '@database/types';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { getPlugin } from '@plugins/pluginManager';
import type { AzitName } from '@services/Trackers';
import { type AzitAuth, fromAzit } from '@services/Trackers/azit';
import {
  type AzitCandidate,
  type AzitCreateDraft,
  type AzitCreateForm,
  type AzitEntryStatus,
  type AzitNovelType,
  type AzitReleaseStatus,
  createInAzit,
  findCandidates,
  prepareCreation,
  toList,
} from '@services/Trackers/azitCreate';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import { getStatusLabel, STATUS_LABELS } from './constants';
import { isDateText, toNumberText } from './values';

const TYPES: AzitNovelType[] = ['novel', 'light_novel', 'web_novel'];

const typeName = (type?: string | null) => {
  const known = TYPES.find(slug => slug === type);
  return known ? getString(`azit.create.types.${known}`) : type;
};
const ENTRY_STATUSES: [AzitEntryStatus, string][] = [
  ['current', STATUS_LABELS.CURRENT],
  ['planning', STATUS_LABELS.PLANNING],
  ['completed', STATUS_LABELS.COMPLETED],
  ['paused', STATUS_LABELS.PAUSED],
  ['dropped', STATUS_LABELS.DROPPED],
  ['repeating', STATUS_LABELS.REPEATING],
];
const RELEASES: AzitReleaseStatus[] = [
  'releasing',
  'finished',
  'hiatus',
  'cancelled',
  'not_yet_released',
];

interface AzitCreateDialogProps {
  auth: AzitAuth;
  /** The Azilist site it is created in. */
  siteName?: AzitName;
  novel: NovelInfo;
  /** The name searched, when it is not the novel's. */
  title?: string;
  onDismiss: () => void;
  /** The novel is linked: to the new title, or to the one picked. */
  onLinked: () => void;
}

/** The numbers and lists as typed: they are only read when the form is sent. */
type Texts = Record<
  | 'chapter'
  | 'volume'
  | 'score'
  | 'total'
  | 'altTitles'
  | 'authors'
  | 'genres'
  | 'startedOn'
  | 'finishedOn',
  string
>;

const toTexts = (form: AzitCreateForm): Texts => ({
  chapter: toNumberText(form.chapter),
  volume: toNumberText(form.volume),
  score: form.score ? String(form.score / 10) : '',
  total: toNumberText(form.total),
  altTitles: form.altTitles.join('\n'),
  authors: form.authors.join(', '),
  genres: form.genres.join(', '),
  startedOn: form.startedOn ?? '',
  finishedOn: form.finishedOn ?? '',
});

const readNumber = (text: string) => {
  const number = Number(text.replace(',', '.'));
  return text.trim() && number >= 0 ? number : undefined;
};

export const readForm = (
  form: AzitCreateForm,
  texts: Texts,
): AzitCreateForm => {
  const score = readNumber(texts.score);
  const total = readNumber(texts.total);
  return {
    ...form,
    title: form.title.trim(),
    chapter: readNumber(texts.chapter),
    volume: readNumber(texts.volume),
    score: score ? Math.min(100, Math.round(score * 10)) : undefined,
    total: total ? Math.round(total) : undefined,
    altTitles: [
      ...new Set(
        texts.altTitles
          .split('\n')
          .map(name => name.trim())
          .filter(Boolean),
      ),
    ],
    authors: toList(texts.authors),
    genres: toList(texts.genres),
    startedOn: texts.startedOn.trim() || undefined,
    finishedOn: texts.finishedOn.trim() || undefined,
  };
};

/**
 * "Create in Azilist": the title as Azilist would make it from the novel's page and
 * from what the app knows, to check and change before anything is made. A
 * title Azilist already has is offered first.
 */
const AzitCreateDialog = ({
  auth,
  siteName = 'Azit',
  novel,
  title,
  onDismiss,
  onLinked,
}: AzitCreateDialogProps) => {
  const theme = useTheme();
  const siteLabel = getTrackerLabel(siteName);
  const [draft, setDraft] = useState<AzitCreateDraft>();
  const [form, setForm] = useState<AzitCreateForm>();
  const [texts, setTexts] = useState<Texts>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [checkedTitle, setCheckedTitle] = useState('');

  const load = useCallback(
    () =>
      prepareCreation(auth, novel, title).then(
        prepared => {
          setDraft(prepared);
          setForm(prepared.form);
          setTexts(toTexts(prepared.form));
          setCheckedTitle(prepared.form.title);
        },
        (reason: unknown) => setError(getErrorMessage(reason)),
      ),
    [auth, novel, title],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const set = (changes: Partial<AzitCreateForm>) =>
    setForm(current => current && { ...current, ...changes });
  const setText = (changes: Partial<Texts>) =>
    setTexts(current => current && { ...current, ...changes });

  const checkTitle = () => {
    const typed = form?.title.trim();
    if (!draft || !typed || typed === checkedTitle) {
      return;
    }
    setCheckedTitle(typed);
    findCandidates(auth, draft, typed)
      .then(found => setDraft(current => current && { ...current, ...found }))
      .catch(() => undefined);
  };

  const save = async (candidate?: AzitCandidate) => {
    if (!draft || !form || !texts) {
      return;
    }
    setSaving(true);
    try {
      const { created, hasCover } = await createInAzit(
        auth,
        novel,
        draft,
        readForm(form, texts),
        candidate?.id,
        siteName,
      );
      const name = candidate?.title ?? form.title.trim();
      showToast(
        getString(
          !created
            ? 'azit.create.linked'
            : hasCover || !form.cover
              ? 'azit.create.created'
              : 'azit.create.createdNoCover',
          { title: name },
        ),
      );
      onLinked();
    } catch (reason) {
      showToast(
        getString('azit.create.error', { error: getErrorMessage(reason) }),
      );
      setSaving(false);
    }
  };

  const areDatesValid =
    !texts ||
    [texts.startedOn, texts.finishedOn].every(
      date => !date.trim() || isDateText(date.trim()),
    );
  const canCreate =
    !!form?.title.trim() && !!form.type && areDatesValid && !saving;

  const inputTheme = {
    colors: { primary: theme.primary, text: theme.onSurface },
  };
  const field = (
    label: string,
    value: string,
    onChangeText: (text: string) => void,
    options: Partial<React.ComponentProps<typeof TextInput>> = {},
  ) => (
    <TextInput
      mode="outlined"
      dense
      label={label}
      value={value}
      onChangeText={onChangeText}
      textColor={theme.onSurface}
      outlineColor={theme.outline}
      theme={inputTheme}
      {...options}
      style={[
        styles.input,
        { backgroundColor: theme.background },
        options.style,
      ]}
    />
  );
  const chips = <T extends string>(
    choices: [T, string][],
    value: T | undefined,
    onPick: (choice: T) => void,
  ) => (
    <View style={styles.chips}>
      {choices.map(([key, label]) => (
        <SelectableChip
          key={key}
          label={label}
          selected={key === value}
          mode="outlined"
          theme={theme}
          onPress={() => onPick(key)}
        />
      ))}
    </View>
  );
  const heading = (text: string, hint?: string) => (
    <View style={[styles.heading, { borderTopColor: theme.outlineVariant }]}>
      <Text
        accessibilityRole="header"
        style={[styles.headingText, { color: theme.primary }]}
      >
        {text}
      </Text>
      {hint ? (
        <Text style={{ color: theme.onSurfaceVariant }}>{hint}</Text>
      ) : null}
    </View>
  );
  const requestInit = getPlugin(novel.pluginId)?.imageRequestInit;

  const candidateRow = (candidate: AzitCandidate) => (
    <View key={candidate.id} style={styles.candidate}>
      <NovelCoverImage
        uri={candidate.coverImage}
        theme={theme}
        iconSize={20}
        style={styles.candidateCover}
      />
      <View style={styles.flex}>
        <Text
          numberOfLines={2}
          style={[styles.candidateTitle, { color: theme.onSurface }]}
        >
          {candidate.title}
        </Text>
        <Text style={{ color: theme.onSurfaceVariant }}>
          {[
            typeName(candidate.type),
            candidate.status && fromAzit[candidate.status]
              ? getString('trackingScreen.search.inLibrary', {
                  name: siteLabel,
                  status: getStatusLabel(fromAzit[candidate.status]),
                })
              : getString('trackingScreen.search.notInLibrary'),
          ].join(' • ')}
        </Text>
        {candidate.theirName && candidate.theirName !== candidate.title ? (
          <Text numberOfLines={2} style={{ color: theme.onSurfaceVariant }}>
            {getString('azit.create.similarName', {
              name: candidate.theirName,
            })}
          </Text>
        ) : null}
      </View>
      <Button
        mode="outlined"
        disabled={saving}
        onPress={() => void save(candidate)}
        title={getString('azit.create.linkThis')}
      />
    </View>
  );
  const card = (title_: string, text: string, children: ReactNode) => (
    <View
      style={[styles.card, { backgroundColor: theme.surfaceContainerHigh }]}
    >
      <Text style={[styles.cardTitle, { color: theme.onSurface }]}>
        {title_}
      </Text>
      <Text style={{ color: theme.onSurfaceVariant }}>{text}</Text>
      {children}
    </View>
  );

  const similar = draft?.similar.filter(
    candidate => candidate.id !== draft.existing?.id,
  );

  return (
    <Modal
      visible
      animationType="slide"
      navigationBarTranslucent
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={[styles.flex, { backgroundColor: theme.background }]}
      >
        <Appbar
          mode="small"
          title={
            siteLabel === 'Azilist'
              ? getString('azit.create.title')
              : getString('azit.create.titleOn', { name: siteLabel })
          }
          handleGoBack={onDismiss}
          theme={theme}
        />
        {!draft || !form || !texts ? (
          <View style={styles.center}>
            {error ? (
              <>
                <Text style={[styles.message, { color: theme.onSurface }]}>
                  {getString('azit.create.failed', { error })}
                </Text>
                <Button
                  mode="outlined"
                  title={getString('azit.create.retry')}
                  onPress={() => {
                    setError(undefined);
                    void load();
                  }}
                />
              </>
            ) : (
              <>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text
                  style={[styles.message, { color: theme.onSurfaceVariant }]}
                >
                  {getString('azit.create.reading')}
                </Text>
              </>
            )}
          </View>
        ) : (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.flex}
          >
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
            >
              {draft.existing
                ? card(
                    getString('azit.create.existing'),
                    getString('azit.create.existingText'),
                    candidateRow(draft.existing),
                  )
                : null}
              {similar?.length
                ? card(
                    getString('azit.create.similar'),
                    getString('azit.create.similarText'),
                    similar.map(candidateRow),
                  )
                : null}

              <View style={styles.top}>
                <NovelCoverImage
                  uri={form.cover ?? ''}
                  requestInit={requestInit}
                  theme={theme}
                  iconSize={36}
                  style={styles.cover}
                />
                <View style={styles.flex}>
                  {field(
                    getString('azit.create.name'),
                    form.title,
                    name => set({ title: name }),
                    { multiline: true, onBlur: checkTitle },
                  )}
                  {draft.siteName ? (
                    <Text style={{ color: theme.onSurfaceVariant }}>
                      {getString('azit.create.from', { name: draft.siteName })}
                    </Text>
                  ) : null}
                  <Text style={{ color: theme.onSurfaceVariant }}>
                    {getString(
                      form.cover
                        ? 'azit.create.coverHint'
                        : 'azit.create.noCover',
                    )}
                  </Text>
                </View>
              </View>
              {field(
                getString('azit.create.coverAddress'),
                form.cover ?? '',
                address => set({ cover: address.trim() || undefined }),
                { autoCapitalize: 'none', keyboardType: 'url' },
              )}
              {draft.covers.length > 0 ? (
                <View style={styles.covers}>
                  {[...draft.covers, undefined].map((cover, index) => (
                    <Pressable
                      key={cover ?? 'none'}
                      accessibilityRole="button"
                      accessibilityState={{ selected: form.cover === cover }}
                      accessibilityLabel={
                        cover
                          ? getString('azit.create.image', {
                              number: index + 1,
                            })
                          : getString('azit.create.noCover')
                      }
                      onPress={() => set({ cover })}
                      style={[
                        styles.coverChoice,
                        {
                          borderColor:
                            form.cover === cover
                              ? theme.primary
                              : 'transparent',
                        },
                      ]}
                    >
                      <NovelCoverImage
                        uri={cover ?? ''}
                        requestInit={requestInit}
                        theme={theme}
                        iconSize={18}
                        style={styles.smallCover}
                      />
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {heading(
                getString('azit.create.type'),
                form.type ? undefined : getString('azit.create.pickType'),
              )}
              {chips(
                TYPES.map(type => [
                  type,
                  getString(`azit.create.types.${type}`),
                ]),
                form.type,
                type => set({ type }),
              )}

              {heading(getString('azit.create.entry'))}
              {chips(ENTRY_STATUSES, form.status, status => set({ status }))}
              <View style={styles.row}>
                {field(
                  getString('azit.create.chaptersRead'),
                  texts.chapter,
                  chapter => setText({ chapter }),
                  { keyboardType: 'decimal-pad', style: styles.flex },
                )}
                {field(
                  getString('azit.create.volumesRead'),
                  texts.volume,
                  volume => setText({ volume }),
                  { keyboardType: 'decimal-pad', style: styles.flex },
                )}
              </View>
              {field(
                getString('azit.create.score'),
                texts.score,
                score => setText({ score }),
                { keyboardType: 'decimal-pad' },
              )}
              <View style={styles.row}>
                {field(
                  getString('azit.create.startedOn'),
                  texts.startedOn,
                  startedOn => setText({ startedOn }),
                  {
                    keyboardType: 'numbers-and-punctuation',
                    style: styles.flex,
                  },
                )}
                {field(
                  getString('azit.create.finishedOn'),
                  texts.finishedOn,
                  finishedOn => setText({ finishedOn }),
                  {
                    keyboardType: 'numbers-and-punctuation',
                    style: styles.flex,
                  },
                )}
              </View>
              {areDatesValid ? null : (
                <Text style={{ color: theme.error }}>
                  {getString('trackingScreen.edit.invalidDate')}
                </Text>
              )}

              {heading(getString('azit.create.details'))}
              {field(
                getString('azit.create.summary'),
                form.description,
                description => set({ description }),
                { multiline: true, style: styles.summary },
              )}
              {field(
                getString('azit.create.altTitles'),
                texts.altTitles,
                altTitles => setText({ altTitles }),
                { multiline: true },
              )}
              {field(getString('azit.create.authors'), texts.authors, authors =>
                setText({ authors }),
              )}
              {field(
                getString('azit.create.genres'),
                texts.genres,
                genres => setText({ genres }),
                { multiline: true },
              )}
              {field(
                getString('azit.create.total'),
                texts.total,
                total => setText({ total }),
                { keyboardType: 'number-pad' },
              )}
              {heading(getString('azit.create.release'))}
              {chips(
                RELEASES.map(release => [
                  release,
                  getString(`azit.create.releases.${release}`),
                ]),
                form.releaseStatus,
                releaseStatus => set({ releaseStatus }),
              )}
            </ScrollView>
            <View
              style={[styles.footer, { borderTopColor: theme.outlineVariant }]}
            >
              <Button
                title={getString('common.cancel')}
                disabled={saving}
                onPress={onDismiss}
              />
              <Button
                mode="contained"
                title={getString('azit.create.action')}
                loading={saving}
                disabled={!canCreate}
                onPress={() => void save()}
              />
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
};

export default AzitCreateDialog;

const styles = StyleSheet.create({
  candidate: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  candidateCover: { borderRadius: 4, height: 72, width: 48 },
  candidateTitle: { fontSize: 15, fontWeight: '600' },
  card: { borderRadius: 16, gap: 10, padding: 16 },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  center: {
    alignItems: 'center',
    flex: 1,
    gap: 16,
    justifyContent: 'center',
    padding: 32,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginHorizontal: -6,
  },
  content: { gap: 12, padding: 16, paddingBottom: 32 },
  cover: { borderRadius: 8, height: 180, width: 120 },
  coverChoice: { borderRadius: 8, borderWidth: 2, padding: 2 },
  covers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flex: { flex: 1 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
    padding: 12,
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
  message: { fontSize: 15, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 12 },
  smallCover: { borderRadius: 4, height: 60, width: 40 },
  summary: { maxHeight: 220 },
  top: { flexDirection: 'row', gap: 16 },
});
