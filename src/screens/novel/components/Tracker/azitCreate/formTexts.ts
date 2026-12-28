/** The texts typed in "Create in Azilist", and the form they stand for. */
import { type AzitCreateForm, toList } from '@services/Trackers/azitCreate';
import { isDateText, toNumberText } from '../values';

/** The numbers and lists as typed: they are only read when the form is sent. */
export type FormTexts = Record<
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

/** The score is out of 100 in the form, and out of 10 on screen. */
export const toTexts = (form: AzitCreateForm): FormTexts => ({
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

/** The form with what was typed: a number that is not one is left out. */
export const readForm = (
  form: AzitCreateForm,
  texts: FormTexts,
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

/** An empty date is fine: the entry then has none. */
export const areDatesValid = ({ startedOn, finishedOn }: FormTexts) =>
  [startedOn, finishedOn].every(
    date => !date.trim() || isDateText(date.trim()),
  );
