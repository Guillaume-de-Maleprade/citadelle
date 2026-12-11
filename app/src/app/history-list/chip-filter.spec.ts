import { RefChip } from '../commands/commands';
import { visibleChips } from './chip-filter';

/** A hidden ref loses its chip (spec §14). */
describe('visible chips', () => {
  const chips: RefChip[] = [
    { kind: 'local', name: 'topic', head: true },
    { kind: 'local', name: 'main', head: false },
    { kind: 'local', name: 'feature/old', head: false },
    { kind: 'remote', name: 'origin/main' },
    { kind: 'tag', name: 'v1' },
    { kind: 'tag', name: 'v0' },
  ];

  it('keeps only the chips of shown refs, and always the checked-out branch', () => {
    const shown = ['refs/heads/main', 'refs/tags/v1'];

    expect(visibleChips(chips, shown).map((chip) => chip.name)).toEqual(['topic', 'main', 'v1']);
  });

  it('shows a remote chip once its remote branch shows', () => {
    const shown = ['refs/remotes/origin/main'];

    expect(visibleChips(chips, shown).map((chip) => chip.name)).toEqual(['topic', 'origin/main']);
  });
});
