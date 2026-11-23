import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Commit } from '../commands/commands';
import { provideMockCommands } from '../commands/mock-commands';
import { HistoryList } from './history-list';
import { WORKING_DIR, click } from './history-selection';

const commit = (sha: string, fields: Partial<Commit>): Commit => ({
  sha,
  subject: `Subject ${sha}`,
  authorName: 'Ada',
  authorTime: 0,
  refs: [],
  head: false,
  files: 0,
  ...fields,
});

describe('history list rows', () => {
  let fixture: ComponentFixture<HistoryList>;

  beforeAll(() => {
    // jsdom lays nothing out.
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  function render(commits: Commit[], counts = { unstaged: 0, staged: 0 }): HTMLElement[] {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    fixture = TestBed.createComponent(HistoryList);
    fixture.componentRef.setInput('commits', commits);
    fixture.componentRef.setInput('counts', counts);
    fixture.componentRef.setInput('selection', click(WORKING_DIR));
    fixture.componentRef.setInput('complete', true);
    fixture.detectChanges();
    return [...fixture.nativeElement.querySelectorAll('[data-ui~="history-row"]')];
  }

  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows the working-directory counts over "Commit Changes"', () => {
    const [working] = render([], { unstaged: 3, staged: 1 });
    expect([...working.querySelectorAll('.line')].map(text)).toEqual([
      '3 unstaged · 1 staged',
      'Commit Changes',
    ]);
  });

  it('puts the chips in place of the date, and the full SHA in the tooltip', () => {
    const [, tagged, plain] = render([
      commit('a1', {
        head: true,
        files: 3,
        refs: [
          { kind: 'local', name: 'main', head: true },
          { kind: 'tag', name: 'v1' },
        ],
      }),
      commit('b2', { authorTime: 1_700_000_000 }),
    ]);

    expect(tagged.title).toBe('a1');
    expect(text(tagged.querySelector('[data-ui~="file-count"]'))).toBe('3');
    expect(
      [...tagged.querySelectorAll('[data-ui~="ref-chip"]')].map((chip) => [
        text(chip),
        chip.hasAttribute('data-ui-current'),
      ]),
    ).toEqual([
      ['main', true],
      ['v1', false],
    ]);
    expect(tagged.querySelector('.date')).toBeNull();
    expect(tagged.querySelector('.subject.head')).not.toBeNull();

    expect(plain.querySelector('[data-ui~="file-count"]')).toBeNull();
    expect(plain.querySelector('[data-ui~="ref-chip"]')).toBeNull();
    expect(plain.querySelector('.date')).not.toBeNull();
    expect(plain.querySelector('.subject.head')).toBeNull();
  });
});
