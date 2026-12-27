import { isDateText, toDateText, toNumberText } from '../values';

it('accepts only real days', () => {
  expect(isDateText('2026-02-28')).toBe(true);
  expect(isDateText('2026-02-30')).toBe(false);
  expect(isDateText('2026-2-3')).toBe(false);
  expect(isDateText('')).toBe(false);
});

it('writes the day of the phone, not of UTC', () => {
  expect(toDateText(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
});

it('leaves an empty box for nothing', () => {
  expect(toNumberText(0)).toBe('');
  expect(toNumberText(2.5)).toBe('2.5');
});
