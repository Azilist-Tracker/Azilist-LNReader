import { useCallback, useEffect, useState } from 'react';

import type { NovelInfo } from '@database/types';
import { getString } from '@i18n/translations';
import type { AzitName } from '@services/Trackers';
import type { AzitAuth } from '@services/Trackers/azit';
import {
  type AzitCandidate,
  type AzitCreateDraft,
  type AzitCreateForm,
  createInAzit,
  findCandidates,
  prepareCreation,
} from '@services/Trackers/azitCreate';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import { type FormTexts, readForm, toTexts } from './formTexts';

interface UseAzitCreationOptions {
  auth: AzitAuth;
  siteName: AzitName;
  novel: NovelInfo;
  /** The name searched, when it is not the novel's. */
  title?: string;
  onLinked: () => void;
}

/** What "Create in Azilist" holds: the draft from the site, the form, and its sending. */
export const useAzitCreation = ({
  auth,
  siteName,
  novel,
  title,
  onLinked,
}: UseAzitCreationOptions) => {
  const [draft, setDraft] = useState<AzitCreateDraft>();
  const [form, setForm] = useState<AzitCreateForm>();
  const [texts, setTexts] = useState<FormTexts>();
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

  const retry = () => {
    setError(undefined);
    void load();
  };

  const changeForm = (changes: Partial<AzitCreateForm>) =>
    setForm(current => current && { ...current, ...changes });
  const changeTexts = (changes: Partial<FormTexts>) =>
    setTexts(current => current && { ...current, ...changes });

  /** Looks for close titles again, once the name typed is another one. */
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

  /** Creates the title, or links the novel to the one picked. */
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

  return {
    draft,
    form,
    texts,
    error,
    saving,
    retry,
    changeForm,
    changeTexts,
    checkTitle,
    save,
  };
};
