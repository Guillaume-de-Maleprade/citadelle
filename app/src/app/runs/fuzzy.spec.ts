import { fuzzyFilter } from './fuzzy';

const BRANCHES = ['main', 'feature/login', 'feature/logout', 'fix/typo'];

describe('fuzzyFilter', () => {
  it('keeps every item, in order, for an empty query', () => {
    expect(fuzzyFilter('', BRANCHES)).toEqual(BRANCHES);
  });

  it('keeps the items holding the query as a subsequence, ignoring case', () => {
    expect(fuzzyFilter('FLg', BRANCHES)).toEqual(['feature/login', 'feature/logout']);
    expect(fuzzyFilter('fxt', BRANCHES)).toEqual(['fix/typo']);
  });

  it('ranks a tighter match first', () => {
    expect(fuzzyFilter('logout', ['feature/log-out-now', 'logout'])).toEqual([
      'logout',
      'feature/log-out-now',
    ]);
  });

  it('drops items that miss a letter', () => {
    expect(fuzzyFilter('mz', BRANCHES)).toEqual([]);
  });
});
