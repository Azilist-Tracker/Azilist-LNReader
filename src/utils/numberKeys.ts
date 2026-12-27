export type NumberKey = 'erase' | 'action' | (string & {});

export interface TypedText {
  text: string;
  /** Where the cursor is, or what is selected. */
  selection: { start: number; end: number };
}

/** What a key does to the text: it types over the selection, or at the cursor. */
export const pressNumberKey = (
  { text, selection }: TypedText,
  key: NumberKey,
): TypedText => {
  const start = Math.min(selection.start, text.length);
  const end = Math.min(selection.end, text.length);
  const from =
    key === 'erase' && start === end ? Math.max(0, start - 1) : start;
  const typed = key === 'erase' ? '' : key;
  const cursor = from + typed.length;
  return {
    text: text.slice(0, from) + typed + text.slice(end),
    selection: { start: cursor, end: cursor },
  };
};
