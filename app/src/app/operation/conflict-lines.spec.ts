import { DiffLine } from '../commands/commands';
import { conflictTints } from './conflict-lines';

const added = (text: string): DiffLine => ({ kind: 'added', oldLine: null, newLine: 1, text });

describe('conflictTints', () => {
  it('distinguishes markers, HEAD and incoming lines, then ends the tint', () => {
    const lines = [
      'before',
      '<<<<<<< HEAD',
      'ours',
      '=======',
      'theirs',
      '>>>>>>> feature',
      'after',
    ];
    expect(conflictTints(lines.map(added))).toEqual([
      '',
      'marker',
      'ours',
      'marker',
      'theirs',
      'marker',
      '',
    ]);
  });

  it('handles custom markers and diff3 base lines without tinting removed HEAD text', () => {
    const removed: DiffLine = {
      kind: 'removed',
      oldLine: 1,
      newLine: null,
      text: '======= missing from disk',
    };
    const lines = [
      added('<<<<<<<<<< HEAD'),
      added('ours'),
      removed,
      added('|||||||||| base'),
      added('base'),
      added('=========='),
      added('theirs'),
      added('>>>>>>>>>> incoming'),
    ];
    expect(conflictTints(lines)).toEqual([
      'marker',
      'ours',
      '',
      'marker',
      '',
      'marker',
      'theirs',
      'marker',
    ]);
  });
});
