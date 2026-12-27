/** Texts typed in the tracking dialogs. */

export const toNumberText = (value: number | null | undefined) =>
  value ? String(value) : '';

/** A real day written YYYY-MM-DD. */
export const isDateText = (text: string): boolean => {
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return false;
  }
  const date = new Date(`${text}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
  );
};

export const toDateText = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-');
