import { pressNumberKey } from '../numberKeys';

const at = (text: string, start: number, end = start) => ({
  text,
  selection: { start, end },
});

describe('pressNumberKey', () => {
  it('types at the cursor, or over what is selected', () => {
    expect(pressNumberKey(at('24', 1), '-')).toEqual(at('2-4', 2));
    expect(pressNumberKey(at('105', 0, 3), '7')).toEqual(at('7', 1));
  });

  it('erases the character before the cursor, or the selection', () => {
    expect(pressNumberKey(at('105', 2), 'erase')).toEqual(at('15', 1));
    expect(pressNumberKey(at('105', 1, 3), 'erase')).toEqual(at('1', 1));
    expect(pressNumberKey(at('105', 0), 'erase')).toEqual(at('105', 0));
  });
});
