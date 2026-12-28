/** A day as `YYYY-MM-DD`, the way the phone sees it (not in UTC). */
export const toDateText = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-');
