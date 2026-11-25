import { ICON_NAMES, iconSvg, iconsMatching, isIconName } from './built-in-icons';

// The starting list from spec §13.4: the names `icon =` accepts.
const SPEC_NAMES = [
  'fetch',
  'pull',
  'push',
  'branch',
  'commit',
  'merge',
  'rebase',
  'stash',
  'tag',
  'stage',
  'unstage',
  'discard',
  'file',
  'repo',
  'search',
  'run',
  'shield',
  'warning',
  'copy',
  'undo',
  'edit',
  'ai',
  'sparkles',
  'history',
  'settings',
  'sun',
  'moon',
  'chevron',
  'check',
  'close',
  'external',
  'terminal',
  'checkout',
  'cherry-pick',
  'reset',
  'trash',
  'unstash',
  'diff-unified',
  'diff-split',
  'wrap',
  'collapse-all',
  'expand-all',
];

describe('built-in icons', () => {
  it('has exactly the 42 icons the spec names', () => {
    expect([...ICON_NAMES].sort()).toEqual([...SPEC_NAMES].sort());
  });

  it('accepts every spec name and rejects anything else', () => {
    for (const name of SPEC_NAMES) expect(isIconName(name)).toBe(true);
    for (const name of ['', 'Fetch', 'rocket', 'toString', '__proto__', 'material:home']) {
      expect(isIconName(name)).toBe(false);
    }
  });

  it('finds icons by any part of their name, ignoring case and spaces', () => {
    expect(iconsMatching(' Che ')).toEqual(['chevron', 'check', 'checkout', 'cherry-pick']);
    expect(iconsMatching('')).toEqual(ICON_NAMES);
    expect(iconsMatching('rocket')).toEqual([]);
  });

  it('draws run as a plain play triangle, without a circle', () => {
    expect(iconSvg('run')).not.toContain('<circle');
    expect(iconSvg('run')).toContain('M8 5.5v13l10-6.5z');
  });

  it('draws every icon on a 24 px grid with its line and a duotone layer', () => {
    for (const name of SPEC_NAMES) {
      const svg = iconSvg(name as never);
      expect(svg, name).toMatch(/^<svg [^>]*viewBox="0 0 24 24"/);
      expect(svg, name).toContain('<g class="duo">');
      expect(svg, name).toMatch(/<(path|circle|rect)\b/);
    }
  });
});
