import { binaryLabel, formatSize } from './binary-label';

describe('binaryLabel', () => {
  it('shows both sizes of a changed binary file', () => {
    expect(binaryLabel({ oldSize: 12 * 1024, newSize: 14 * 1024 })).toBe('Binary, 12 KB → 14 KB');
  });

  it('shows one size when the file was added or deleted', () => {
    expect(binaryLabel({ oldSize: null, newSize: 4 })).toBe('Binary, 4 B, added');
    expect(binaryLabel({ oldSize: 3 * 1024 * 1024 + 400 * 1024, newSize: null })).toBe(
      'Binary, 3.4 MB, deleted',
    );
  });
});

describe('formatSize', () => {
  it('rounds to bytes, kilobytes or megabytes', () => {
    expect(formatSize(1023)).toBe('1023 B');
    expect(formatSize(1024)).toBe('1 KB');
    expect(formatSize(1536)).toBe('2 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
