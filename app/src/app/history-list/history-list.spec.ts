import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Commit, GraphWidth, HistoryScope } from '../commands/commands';
import { MockCommands, configView, provideMockCommands } from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { iconMarkup } from '../icon/lucide';
import { LaneCommit, layoutCommits, startLayout } from './lane-layout';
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
    options: {
      graph?: boolean;
      lanes?: LaneCommit[];
      scope?: HistoryScope;
      shown?: string[];
      width?: GraphWidth;
    } = {},
  ): HTMLElement[] {
    const mock = new MockCommands();
    mock.config = configView({
      settings: {
        theme: 'dark',
        aiActions: false,
        timeFormat: 'system',
        graph: true,
        graphWidth: options.width ?? 'per-row',
        graphGlow: 'selected',
        branchTreePerRepo: false,
        groupWorktreeTabs: true,
      },
    });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    fixture = TestBed.createComponent(HistoryList);
    fixture.componentRef.setInput('commits', commits);
    fixture.componentRef.setInput(
      'graph',
      options.graph || options.lanes
        ? layoutCommits(startLayout('head'), options.lanes ?? commits).rows
        : null,
    );
    if (options.scope) fixture.componentRef.setInput('scope', options.scope);
    if (options.shown) fixture.componentRef.setInput('shownRefs', options.shown);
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

    expect(tagged.getAttribute('aria-description')).toBe('a1');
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

  it('shows no chip for a hidden ref, and the date when no chip is left', () => {
    const [, mixed, hidden] = render(
      [
        commit('a1', {
          refs: [
            { kind: 'remote', name: 'origin/main' },
            { kind: 'tag', name: 'v1' },
          ],
        }),
        commit('b2', { refs: [{ kind: 'local', name: 'topic', head: false }] }),
      ],
      undefined,
      { shown: ['refs/tags/v1'] },
    );

    expect([...mixed.querySelectorAll('[data-ui~="ref-chip"]')].map(text)).toEqual(['v1']);
    expect(hidden.querySelector('[data-ui~="ref-chip"]')).toBeNull();
    expect(hidden.querySelector('.date')).not.toBeNull();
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

    it('outlines a local branch chip in its lane colour', async () => {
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

    describe('with merges collapsed', () => {
      // M merges S into B, collapsed: S is hidden.
      const rows = () => [commit('M', { parents: ['B', 'S'] }), commit('B', { parents: ['A'] })];
      const collapsed: LaneCommit[] = [
        { sha: 'M', parents: ['B'], head: false, collapse: 'collapsed' },
        { sha: 'B', parents: ['A'], head: false },
      ];
      const expanded: LaneCommit[] = [
        { ...collapsed[0], parents: ['B', 'S'], collapse: 'expanded' },
        collapsed[1],
      ];
      const key = (key: string) =>
        fixture.nativeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const toggles = () => {
        const collapse = vi.fn();
        fixture.componentInstance.mergeOpen.subscribe(collapse);
        return collapse;
      };

      it('draws a collapsed merge as a ring with a dash', () => {
        const [, merge] = render(rows(), undefined, { lanes: collapsed });

        expect(graphOf(merge)!.querySelector('.dot.merge.collapsed')).not.toBeNull();
      });

      it('draws an expanded merge as a plain ring', () => {
        const [, merge] = render(rows(), undefined, { lanes: expanded });

        expect(graphOf(merge)!.querySelector('.dot.merge:not(.collapsed)')).not.toBeNull();
      });

      it('expands or collapses a merge from its dot, leaving the selection alone', () => {
        const [, merge] = render(rows(), undefined, { lanes: collapsed });
        const collapse = toggles();
        const select = vi.fn();
        fixture.componentInstance.selectionChange.subscribe(select);

        graphOf(merge)!.querySelector<HTMLElement>('.dot')!.click();

        expect(collapse).toHaveBeenCalledWith({ sha: 'M', open: true });
        expect(select).not.toHaveBeenCalled();
      });

      it('expands the selected merge with → and collapses it with ←', () => {
        render(rows(), undefined, { lanes: collapsed });
        fixture.componentRef.setInput('selection', click(0));
        fixture.detectChanges();
        const collapse = toggles();

        key('ArrowLeft');
        key('ArrowRight');
        fixture.componentRef.setInput('graph', layoutCommits(startLayout('head'), expanded).rows);
        key('ArrowRight');
        key('ArrowLeft');
        fixture.componentRef.setInput('selection', click(1));
        key('ArrowLeft');

        expect(collapse.mock.calls).toEqual([
          [{ sha: 'M', open: true }],
          [{ sha: 'M', open: false }],
        ]);
      });

      it('offers no toggle on a merge with merge collapse off', () => {
        const [, merge] = render(rows(), undefined, { graph: true });
        const collapse = toggles();

        graphOf(merge)!.querySelector<HTMLElement>('.dot')!.click();
        fixture.componentRef.setInput('selection', click(0));
        key('ArrowRight');

        expect(collapse).not.toHaveBeenCalled();
      });
    });

    it('draws nothing with the graph off', () => {
      const rows = render(merged());

      expect(rows.map(graphOf)).toEqual([null, null, null, null, null]);
    });
  });

  describe('a long list', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => commit(`c${i}`, { parents: [`c${i + 1}`] }));
    const shas = () =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-sha]')].map(
        (row) => row.dataset['sha'],
      );
    /** Gives the list a 610px view, and a scroll offset jsdom keeps. */
    function sized(): { scrollTo(top: number): void; top(): number } {
      const host: HTMLElement = fixture.nativeElement;
      let top = 0;
      Object.defineProperty(host, 'clientHeight', { configurable: true, value: 610 });
      Object.defineProperty(host, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (value: number) => (top = value),
      });
      return {
        scrollTo(value: number) {
          top = value;
          host.dispatchEvent(new Event('scroll'));
          fixture.detectChanges();
        },
        top: () => top,
      };
    }

    it('renders only the rows in view, with spacers keeping the scrollbar true', () => {
      render(many(100));
      const view = sized();
      view.scrollTo(61 * 30);

      // 610px of 61px rows: rows 30 to 39, plus 20 above and 20 below.
      expect(shas()).toEqual(
        many(60)
          .slice(10)
          .map((c) => c.sha),
      );
      const after = fixture.nativeElement.querySelector('.spacer.after') as HTMLElement;
      expect(after.style.height).toBe(`${40 * 61}px`);
    });

    it('renders the rows that scroll into view', () => {
      render(many(100));
      const view = sized();
      view.scrollTo(61 * 50);

      expect(shas()[0]).toBe('c30');
      expect(shas().at(-1)).toBe('c79');
      const before = fixture.nativeElement.querySelector('.spacer.before') as HTMLElement;
      expect(before.style.height).toBe(`${30 * 61}px`);
    });

    it('scrolls a row the keys move to into view, by its index', () => {
      render(many(100));
      const view = sized();
      view.scrollTo(0);

      fixture.componentRef.setInput('selection', click(60));
      fixture.detectChanges();
      // Row 60's bottom edge meets the view's: (60 + 1) × 61 − 610.
      expect(view.top()).toBe(61 * 61 - 610);

      fixture.componentRef.setInput('selection', click(5));
      fixture.detectChanges();
      expect(view.top()).toBe(5 * 61);
    });

    it('keeps the top visible commit in place when commits arrive above it', () => {
      const commits = many(100);
      render(commits);
      const view = sized();
      view.scrollTo(61 * 50 + 10);

      fixture.componentRef.setInput('commits', [
        commit('new1', {}),
        commit('new2', {}),
        ...commits,
      ]);
      fixture.detectChanges();

      expect(view.top()).toBe(61 * 52 + 10);
    });
  });

  describe('merges button', () => {
    const button = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector('[data-ui~="history-scope"] button.merges');
    /** The icon as the DOM serializes it, to compare with what a button draws. */
    const drawn = (name: string) => {
      const element = document.createElement('span');
      element.innerHTML = iconMarkup(name)!;
      return element.innerHTML;
    };

    it('expands every merge while one is collapsed, then collapses them all', () => {
      render([commit('a1', {})], undefined, { graph: true });
      const toggle = vi.fn();
      fixture.componentInstance.toggleAllMerges.subscribe(toggle);

      expect(button()!.getAttribute('aria-label')).toBe('Expand all merges');
      expect(button()!.querySelector('app-icon')!.innerHTML).toBe(drawn('unfold-vertical'));
      button()!.click();
      expect(toggle).toHaveBeenCalledTimes(1);

      fixture.componentRef.setInput('allMergesExpanded', true);
      fixture.detectChanges();
      expect(button()!.getAttribute('aria-label')).toBe('Collapse all merges');
      expect(button()!.querySelector('app-icon')!.innerHTML).toBe(drawn('fold-vertical'));
    });

    it('is gone with the graph off, the list flat', () => {
      render([commit('a1', {})]);
      expect(button()).toBeNull();
    });
  });
});
