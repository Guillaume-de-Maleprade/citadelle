import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Commit, GraphWidth, HistoryScope } from '../commands/commands';
import { MockCommands, configView, provideMockCommands } from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { layoutCommits, startLayout } from './lane-layout';
import { HistoryList } from './history-list';
import { WORKING_DIR, click } from './history-selection';

const commit = (sha: string, fields: Partial<Commit>): Commit => ({
  sha,
  subject: `Subject ${sha}`,
  authorName: 'Ada',
  authorTime: 0,
  parents: [],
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

  function render(
    commits: Commit[],
    counts = { unstaged: 0, staged: 0 },
    options: { graph?: boolean; scope?: HistoryScope; width?: GraphWidth } = {},
  ): HTMLElement[] {
    const mock = new MockCommands();
    mock.config = configView({
      settings: {
        theme: 'dark',
        aiActions: false,
        timeFormat: 'system',
        graph: true,
        graphWidth: options.width ?? 'per-row',
      },
    });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    fixture = TestBed.createComponent(HistoryList);
    fixture.componentRef.setInput('commits', commits);
    fixture.componentRef.setInput(
      'graph',
      options.graph ? layoutCommits(startLayout('head'), commits).rows : null,
    );
    if (options.scope) fixture.componentRef.setInput('scope', options.scope);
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

  describe('with the graph on', () => {
    // M merges S into B; HEAD is M, on main.
    const merged = () => [
      commit('M', {
        head: true,
        parents: ['B', 'S'],
        refs: [{ kind: 'local', name: 'main', head: true }],
      }),
      commit('S', { parents: ['A'], refs: [{ kind: 'local', name: 'side', head: false }] }),
      commit('B', { parents: ['A'] }),
      commit('A', {}),
    ];

    const graphOf = (row: HTMLElement) =>
      row.querySelector<HTMLElement>('[data-ui~="history-graph"]');

    it('draws each row its slice: a ring for a merge, a dot otherwise, a square for the working directory', async () => {
      const [working, merge, side, plain] = render(merged(), undefined, { graph: true });
      await TestBed.inject(ConfigStore).start();
      fixture.detectChanges();

      expect(graphOf(working)!.querySelector('.square')).not.toBeNull();
      expect(graphOf(working)!.querySelector('.dashed')).not.toBeNull();
      expect(graphOf(merge)!.querySelector('.dot.merge')).not.toBeNull();
      expect(graphOf(plain)!.querySelector('.dot:not(.merge)')).not.toBeNull();
      expect(graphOf(merge)!.style.width).toBe('28px');
      expect(graphOf(side)!.querySelector('.dot')!.getAttribute('style')).toContain('--lane-1');
    });

    it('colours a local branch chip’s stripe with its lane', async () => {
      const [, , side] = render(merged(), undefined, { graph: true });
      await TestBed.inject(ConfigStore).start();
      fixture.detectChanges();

      expect(side.getAttribute('style')).toContain('--stripe: var(--lane-1)');
    });

    it('makes every row as wide as the widest with a fixed width', async () => {
      const rows = render(merged(), undefined, { graph: true, width: 'fixed' });
      await TestBed.inject(ConfigStore).start();
      fixture.detectChanges();

      expect(rows.slice(1).map((row) => graphOf(row)!.style.width)).toEqual([
        '28px',
        '28px',
        '28px',
        '28px',
      ]);
    });

    it('draws nothing with the graph off', () => {
      const rows = render(merged());

      expect(rows.map(graphOf)).toEqual([null, null, null, null, null]);
    });
  });

  describe('history scope', () => {
    const key = (key: string) =>
      fixture.nativeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

    it('switches to all branches from the top of the list', () => {
      render([commit('a1', {})]);
      const viewAll = vi.fn();
      fixture.componentInstance.viewAll.subscribe(viewAll);

      const toggle = fixture.nativeElement.querySelector('[data-ui~="history-scope"] button');
      expect(text(toggle)).toBe('All branches');
      toggle.click();

      expect(viewAll).toHaveBeenCalled();
    });

    it('returns to HEAD with Esc or the chip’s ✕ while viewing all branches', () => {
      render([commit('a1', {})], undefined, { scope: { kind: 'all' } });
      const clear = vi.fn();
      fixture.componentInstance.clearScope.subscribe(clear);

      expect(text(fixture.nativeElement.querySelector('.viewing'))).toContain(
        'Viewing all branches',
      );
      key('Escape');
      fixture.nativeElement.querySelector('.viewing button').click();

      expect(clear).toHaveBeenCalledTimes(2);
    });
  });
});
