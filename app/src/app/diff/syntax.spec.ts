import { Token, highlight } from './syntax';

const t = (kind: Token['kind'], text: string): Token => ({ kind, text });

describe('highlight', () => {
  it('colours keywords, strings, numbers and comments in a Rust line', () => {
    expect(highlight('let name = "a \\" b"; // 42 here', 'src/lib.rs')).toEqual([
      t('keyword', 'let'),
      t('plain', ' name = '),
      t('string', '"a \\" b"'),
      t('plain', '; '),
      t('comment', '// 42 here'),
    ]);
  });

  it('picks the language by extension, ignoring case', () => {
    expect(highlight('def f(x): return 0x1F', 'tools/Build.PY')).toEqual([
      t('keyword', 'def'),
      t('plain', ' f(x): '),
      t('keyword', 'return'),
      t('plain', ' '),
      t('number', '0x1F'),
    ]);
  });

  it('keeps an unknown extension, or none, as plain text', () => {
    expect(highlight('let x = 1', 'notes.txt')).toEqual([t('plain', 'let x = 1')]);
    expect(highlight('let x = 1', 'Makefile')).toEqual([t('plain', 'let x = 1')]);
    expect(highlight('let x = 1', '.gitignore')).toEqual([t('plain', 'let x = 1')]);
  });

  it('does not take digits inside a word for a number', () => {
    expect(highlight('const v2 = x1;', 'a.ts')).toEqual([
      t('keyword', 'const'),
      t('plain', ' v2 = x1;'),
    ]);
  });

  it('closes a block comment on the same line and runs an open one to the end', () => {
    expect(highlight('a /* b */ c /* d', 'a.css')).toEqual([
      t('plain', 'a '),
      t('comment', '/* b */'),
      t('plain', ' c '),
      t('comment', '/* d'),
    ]);
  });

  it('runs an unclosed string to the end of the line', () => {
    expect(highlight("x = 'open", 'a.sh')).toEqual([t('plain', 'x = '), t('string', "'open")]);
  });
});
