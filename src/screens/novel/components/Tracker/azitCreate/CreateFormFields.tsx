import { StyleSheet, Text, View } from 'react-native';

import { NovelCoverImage } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { getPlugin } from '@plugins/pluginManager';
import type {
  AzitCreateDraft,
  AzitCreateForm,
  AzitEntryStatus,
  AzitReleaseStatus,
} from '@services/Trackers/azitCreate';
import { STATUS_LABELS } from '../constants';
import CoverChoices from './CoverChoices';
import { FormChips, FormField, FormHeading } from './FormParts';
import { areDatesValid, type FormTexts } from './formTexts';
import { getNovelTypeLabel, NOVEL_TYPES } from './novelTypes';

const ENTRY_STATUSES: [AzitEntryStatus, string][] = [
  ['current', STATUS_LABELS.CURRENT],
  ['planning', STATUS_LABELS.PLANNING],
  ['completed', STATUS_LABELS.COMPLETED],
  ['paused', STATUS_LABELS.PAUSED],
  ['dropped', STATUS_LABELS.DROPPED],
  ['repeating', STATUS_LABELS.REPEATING],
];
const RELEASE_STATUSES: AzitReleaseStatus[] = [
  'releasing',
  'finished',
  'hiatus',
  'cancelled',
  'not_yet_released',
];

interface SectionProps {
  form: AzitCreateForm;
  texts: FormTexts;
  onChange: (changes: Partial<AzitCreateForm>) => void;
  onChangeTexts: (changes: Partial<FormTexts>) => void;
}

interface CreateFormFieldsProps extends SectionProps {
  draft: AzitCreateDraft;
  pluginId: string;
  onTitleBlur: () => void;
}

/** The name, where it comes from, and the cover. */
const TitleSection = ({
  draft,
  form,
  pluginId,
  onChange,
  onTitleBlur,
}: Omit<CreateFormFieldsProps, 'texts' | 'onChangeTexts'>) => {
  const theme = useTheme();
  const requestInit = getPlugin(pluginId)?.imageRequestInit;
  return (
    <>
      <View style={styles.top}>
        <NovelCoverImage
          uri={form.cover ?? ''}
          requestInit={requestInit}
          theme={theme}
          iconSize={36}
          style={styles.cover}
        />
        <View style={styles.flex}>
          <FormField
            label={getString('azit.create.name')}
            value={form.title}
            onChangeText={title => onChange({ title })}
            multiline
            onBlur={onTitleBlur}
          />
          {draft.siteName ? (
            <Text style={{ color: theme.onSurfaceVariant }}>
              {getString('azit.create.from', { name: draft.siteName })}
            </Text>
          ) : null}
          <Text style={{ color: theme.onSurfaceVariant }}>
            {getString(
              form.cover ? 'azit.create.coverHint' : 'azit.create.noCover',
            )}
          </Text>
        </View>
      </View>
      <FormField
        label={getString('azit.create.coverAddress')}
        value={form.cover ?? ''}
        onChangeText={address =>
          onChange({ cover: address.trim() || undefined })
        }
        autoCapitalize="none"
        keyboardType="url"
      />
      {draft.covers.length > 0 ? (
        <CoverChoices
          covers={draft.covers}
          selected={form.cover}
          requestInit={requestInit}
          onPick={cover => onChange({ cover })}
        />
      ) : null}
    </>
  );
};

/** My own entry: status, progress, score and dates. */
const EntrySection = ({
  form,
  texts,
  onChange,
  onChangeTexts,
}: SectionProps) => {
  const theme = useTheme();
  return (
    <>
      <FormHeading title={getString('azit.create.entry')} />
      <FormChips
        choices={ENTRY_STATUSES}
        value={form.status}
        onPick={status => onChange({ status })}
      />
      <View style={styles.row}>
        <FormField
          label={getString('azit.create.chaptersRead')}
          value={texts.chapter}
          onChangeText={chapter => onChangeTexts({ chapter })}
          keyboardType="decimal-pad"
          style={styles.flex}
        />
        <FormField
          label={getString('azit.create.volumesRead')}
          value={texts.volume}
          onChangeText={volume => onChangeTexts({ volume })}
          keyboardType="decimal-pad"
          style={styles.flex}
        />
      </View>
      <FormField
        label={getString('azit.create.score')}
        value={texts.score}
        onChangeText={score => onChangeTexts({ score })}
        keyboardType="decimal-pad"
      />
      <View style={styles.row}>
        <FormField
          label={getString('azit.create.startedOn')}
          value={texts.startedOn}
          onChangeText={startedOn => onChangeTexts({ startedOn })}
          keyboardType="numbers-and-punctuation"
          style={styles.flex}
        />
        <FormField
          label={getString('azit.create.finishedOn')}
          value={texts.finishedOn}
          onChangeText={finishedOn => onChangeTexts({ finishedOn })}
          keyboardType="numbers-and-punctuation"
          style={styles.flex}
        />
      </View>
      {areDatesValid(texts) ? null : (
        <Text style={{ color: theme.error }}>
          {getString('trackingScreen.edit.invalidDate')}
        </Text>
      )}
    </>
  );
};

/** What everyone sees on the title's page. */
const DetailsSection = ({
  form,
  texts,
  onChange,
  onChangeTexts,
}: SectionProps) => (
  <>
    <FormHeading title={getString('azit.create.details')} />
    <FormField
      label={getString('azit.create.summary')}
      value={form.description}
      onChangeText={description => onChange({ description })}
      multiline
      style={styles.summary}
    />
    <FormField
      label={getString('azit.create.altTitles')}
      value={texts.altTitles}
      onChangeText={altTitles => onChangeTexts({ altTitles })}
      multiline
    />
    <FormField
      label={getString('azit.create.authors')}
      value={texts.authors}
      onChangeText={authors => onChangeTexts({ authors })}
    />
    <FormField
      label={getString('azit.create.genres')}
      value={texts.genres}
      onChangeText={genres => onChangeTexts({ genres })}
      multiline
    />
    <FormField
      label={getString('azit.create.total')}
      value={texts.total}
      onChangeText={total => onChangeTexts({ total })}
      keyboardType="number-pad"
    />
    <FormHeading title={getString('azit.create.release')} />
    <FormChips
      choices={RELEASE_STATUSES.map(release => [
        release,
        getString(`azit.create.releases.${release}`),
      ])}
      value={form.releaseStatus}
      onPick={releaseStatus => onChange({ releaseStatus })}
    />
  </>
);

/** Everything that can be changed before the title is made. */
const CreateFormFields = ({
  draft,
  pluginId,
  onTitleBlur,
  ...section
}: CreateFormFieldsProps) => {
  const { form, onChange } = section;
  return (
    <>
      <TitleSection
        draft={draft}
        form={form}
        pluginId={pluginId}
        onChange={onChange}
        onTitleBlur={onTitleBlur}
      />
      <FormHeading
        title={getString('azit.create.type')}
        hint={form.type ? undefined : getString('azit.create.pickType')}
      />
      <FormChips
        choices={NOVEL_TYPES.map(type => [
          type,
          getNovelTypeLabel(type) ?? type,
        ])}
        value={form.type}
        onPick={type => onChange({ type })}
      />
      <EntrySection {...section} />
      <DetailsSection {...section} />
    </>
  );
};

export default CreateFormFields;

const styles = StyleSheet.create({
  cover: { borderRadius: 8, height: 180, width: 120 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: 12 },
  summary: { maxHeight: 220 },
  top: { flexDirection: 'row', gap: 16 },
});
