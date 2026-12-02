import { deepEqual } from './deep-equal';

describe('deepEqual', () => {
  it('compares primitives and null by value', () => {
    expect(deepEqual(1, 1)).toBe(true);
    expect(deepEqual('a', 'b')).toBe(false);
    expect(deepEqual(null, null)).toBe(true);
    expect(deepEqual(null, undefined)).toBe(false);
    expect(deepEqual(0, null)).toBe(false);
    expect(deepEqual(NaN, NaN)).toBe(true);
  });

  it('compares nested objects and arrays by content', () => {
    const a = { files: [{ path: 'a.ts', hunks: [{ lines: [1, 2] }] }], head: null };
    const b = { files: [{ path: 'a.ts', hunks: [{ lines: [1, 2] }] }], head: null };
    expect(deepEqual(a, b)).toBe(true);
    expect(deepEqual(a, { ...b, files: [{ path: 'a.ts', hunks: [{ lines: [1, 3] }] }] })).toBe(
      false,
    );
  });

  it('tells apart missing keys, extra keys and length changes', () => {
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(deepEqual({ a: 1, b: 2 }, { a: 1, c: 2 })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual([], {})).toBe(false);
  });

  it('compares sets and maps by content', () => {
    expect(deepEqual(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(deepEqual(new Set(['a']), new Set(['b']))).toBe(false);
    expect(deepEqual(new Map([['k', { v: 1 }]]), new Map([['k', { v: 1 }]]))).toBe(true);
    expect(deepEqual(new Map([['k', { v: 1 }]]), new Map([['k', { v: 2 }]]))).toBe(false);
  });
});
