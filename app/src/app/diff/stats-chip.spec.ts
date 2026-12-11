import { TestBed } from '@angular/core/testing';

import { FileDiff } from '../commands/commands';
import { StatsChip } from './stats-chip';

function file(path: string, added: number, removed: number): FileDiff {
  return { status: 'M', path, oldPath: null, added, removed, binary: null, hunks: [] };
}

describe('StatsChip', () => {
  function render(files: FileDiff[]): string[] {
    const fixture = TestBed.createComponent(StatsChip);
    fixture.componentRef.setInput('files', files);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return [...host.querySelectorAll('span')].map((span) => span.textContent!.trim());
  }

  it('shows the file count and the total added and removed lines', () => {
    expect(render([file('a', 3, 1), file('b', 10, 0)])).toEqual(['2', '+13', '−1']);
  });

  it('shows zeros for no files', () => {
    expect(render([])).toEqual(['0', '+0', '−0']);
  });
});
