import { TestBed } from '@angular/core/testing';

import { Commit } from './commands/commands';
import { MockCommands, provideMockCommands } from './commands/mock-commands';
import { click } from './history-list/history-selection';
import { RepoStore } from './repo-store';

const REPO = {
  root: 'C:/code/citadelle',
  gitDir: 'C:/code/citadelle/.git',
  commonDir: 'C:/code/citadelle/.git',
};

/** A commit with a readable SHA, so rows read as their names. */
const named = (sha: string, parents: string[] = []): Commit => ({
  sha,
  subject: sha,
  authorName: 'Ada',
  authorTime: 0,
  parents,
  refs: [],
  head: false,
  files: 0,
});

describe('RepoStore merge collapse', () => {
  let mock: MockCommands;
  let store: RepoStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
  });
  const shas = () => store.commits().map((c) => c.sha);
  // main: A, B, MF (merges f: F1, MS, F2), C; MS merges s: S1.
  const F1 = named('F1', ['A']);
  const S1 = named('S1', ['F1']);
  const MS = named('MS', ['F1', 'S1']);
  const F2 = named('F2', ['MS']);
  const MF = named('MF', ['B', 'F2']);
  const pages = [named('C', ['MF']), MF, named('B', ['A']), named('A')];

  beforeEach(async () => {
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = pages;
    mock.sides.set('MF', [{ commits: [F2, MS, F1], meets: 'A' }]);
    mock.sides.set('MS', [{ commits: [S1], meets: 'F1' }]);
    await store.start();
    await store.openPath(mock.pickedFolder!);
    mock.calls = [];
  });

  describe('reading side chains ahead', () => {
    beforeEach(async () => {
      await store.openPath(mock.pickedFolder!);
      await store.sidesReadAhead();
      mock.calls = [];
    });

    it('expands a merge on a loaded page without a git call', async () => {
      await store.setMergeOpen('MF', true);

      expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
      expect(mock.calls).toEqual([]);
    });

    it('expands every loaded merge, nested ones too, without a git call', async () => {
      await store.toggleAllMerges();

      expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'S1', 'F1', 'B', 'A']);
      expect(mock.calls).toEqual([]);
    });

    it('reads ahead the merges inside a side, but not the merges inside theirs', async () => {
      const T1 = named('T1', ['F1']);
      const MT = named('MT', ['F1', 'T1']);
      mock.sides.set('MS', [{ commits: [MT, S1], meets: 'F1' }]);
      mock.sides.set('MT', [{ commits: [T1], meets: 'F1' }]);

      await store.refresh();
      await store.sidesReadAhead();

      expect(mock.calls.filter((call) => call.startsWith('mergeSides'))).toEqual([
        'mergeSides MF',
        'mergeSides MS',
      ]);
    });

    it('drops the kept side chains on refresh and reads them ahead again', async () => {
      mock.sides.set('MF', [{ commits: [F2], meets: 'A' }]);

      await store.refresh();
      await store.sidesReadAhead();
      mock.calls = [];
      await store.setMergeOpen('MF', true);

      expect(shas()).toEqual(['C', 'MF', 'F2', 'B', 'A']);
      expect(mock.calls).toEqual([]);
    });
  });

  it('offers to expand every merge while no merge is loaded', async () => {
    mock.history = [named('B', ['A']), named('A')];
    await store.openPath('C:/code/citadelle');

    expect(store.allMergesExpanded()).toBe(false);
  });

  it('shows every merge collapsed, its dot marked so', () => {
    expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
    expect(store.graph()![1]).toMatchObject({ merge: true, collapse: 'collapsed' });
  });

  it('expands a merge one level, reading its sides once, and collapses it again', async () => {
    await store.setMergeOpen('MF', true);
    expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
    expect(store.graph()!.map((row) => row.collapse ?? '')).toEqual([
      '',
      'expanded',
      '',
      'collapsed',
      '',
      '',
      '',
    ]);

    await store.setMergeOpen('MF', false);
    expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
    await store.setMergeOpen('MF', true);
    expect(mock.calls.filter((call) => call === 'mergeSides MF')).toHaveLength(1);
  });

  it('expands every loaded merge, nested ones too, then collapses them all', async () => {
    expect(store.allMergesExpanded()).toBe(false);

    await store.toggleAllMerges();
    expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'S1', 'F1', 'B', 'A']);
    expect(store.allMergesExpanded()).toBe(true);

    await store.toggleAllMerges();
    expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
    expect(store.allMergesExpanded()).toBe(false);
  });

  it('expands many merges with at most four side chain reads at once', async () => {
    const merges = Array.from({ length: 12 }, (_, i) => named(`M${i}`, [`M${i + 1}`, `S${i}`]));
    mock.history = [...merges, named('M12')];
    for (const [i, merge] of merges.entries()) {
      mock.sides.set(merge.sha, [{ commits: [named(`S${i}`, [`M${i + 1}`])], meets: `M${i + 1}` }]);
    }
    await store.openPath('C:/code/citadelle');
    // Each read answers on a later task, so reads started together overlap.
    let reading = 0;
    let peak = 0;
    const answer = mock.mergeSides.bind(mock);
    mock.mergeSides = async (merge) => {
      peak = Math.max(peak, ++reading);
      await new Promise((later) => setTimeout(later));
      reading--;
      return answer(merge);
    };

    await store.toggleAllMerges();

    expect(store.allMergesExpanded()).toBe(true);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it('collapsing an outer merge hides the inner one it expanded', async () => {
    await store.setMergeOpen('MF', true);
    await store.setMergeOpen('MS', true);
    expect(shas()).toContain('S1');

    await store.setMergeOpen('MF', false);
    await store.setMergeOpen('MF', true);
    expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
  });

  it('keeps the selected commit selected as rows come and go above it', async () => {
    await store.select(click(2));
    await store.setMergeOpen('MF', true);
    expect(store.selectedShas()).toEqual(['B']);

    await store.setMergeOpen('MF', false);
    expect(store.selectedShas()).toEqual(['B']);
  });

  it('selects the merge when collapsing it hides the selected commit', async () => {
    await store.setMergeOpen('MF', true);
    await store.select(click(3));
    expect(store.selectedShas()).toEqual(['MS']);

    await store.setMergeOpen('MF', false);
    expect(store.selectedShas()).toEqual(['MF']);
  });

  it('jumps to a hidden commit by expanding the merges hiding it', async () => {
    mock.hiding.set('S1', ['MF', 'MS']);

    await store.selectSha('S1');

    expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'S1', 'F1', 'B', 'A']);
    expect(store.selectedShas()).toEqual(['S1']);
  });

  it('shows a hidden tag’s commit in the list, not apart from it', async () => {
    mock.hiding.set('F1', ['MF']);

    await store.showTip('F1', false);

    expect(store.selectedShas()).toEqual(['F1']);
    expect(store.externalDetailsSha()).toBeNull();
  });

  it('starts collapsed again in a repo opened anew', async () => {
    await store.setMergeOpen('MF', true);
    await store.openPath('C:/code/citadelle');

    expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
  });

  describe('across a page boundary', () => {
    // 500 commits on the first page, the merge last; its side, then the next page, under it.
    const line = Array.from({ length: 499 }, (_, i) =>
      named(`L${i}`, [i === 498 ? 'M' : `L${i + 1}`]),
    );
    const M = named('M', ['N0', 'X']);
    const next = [named('N0', ['N1']), named('N1')];

    beforeEach(async () => {
      mock.history = [...line, M, ...next];
      mock.sides.set('M', [{ commits: [named('X', ['N1'])], meets: 'N1' }]);
      await store.openPath('C:/code/citadelle');
      mock.calls = [];
    });

    it('inserts the side under the page’s last row and reads the next page after it', async () => {
      await store.setMergeOpen('M', true);
      expect(shas().slice(498)).toEqual(['L498', 'M', 'X']);

      await store.loadMore();
      expect(mock.calls).toEqual(['mergeSides M', 'historyPage head 500']);
      expect(shas().slice(498)).toEqual(['L498', 'M', 'X', 'N0', 'N1']);
    });

    it('reads ahead only the merges near the shown rows', async () => {
      await store.sidesReadAhead();
      expect(mock.calls).toEqual([]);

      store.showRows({ start: 470, end: 500 });
      await store.sidesReadAhead();
      expect(mock.calls).toEqual(['mergeSides M']);
    });

    it('reads side chains ahead only while no page is being read', async () => {
      mock.history = [...line, M, named('N0', ['N1', 'Y']), named('N1')];
      mock.sides.set('N0', [{ commits: [named('Y', ['N1'])], meets: 'N1' }]);
      await store.openPath('C:/code/citadelle');
      mock.calls = [];
      store.showRows({ start: 470, end: 500 });
      let release!: () => void;
      mock.pageGate = new Promise((resolve) => (release = resolve));

      const loading = store.loadMore();
      await new Promise((later) => setTimeout(later, 20));
      expect(mock.calls).toEqual(['historyPage head 500']);

      release();
      await loading;
      await store.sidesReadAhead();
      expect(mock.calls).toEqual(['historyPage head 500', 'mergeSides M', 'mergeSides N0']);
    });

    it('leaves a merge on a page read after an expand all collapsed', async () => {
      mock.history = [...line, M, named('N0', ['N1', 'Y']), named('N1')];
      mock.sides.set('N0', [{ commits: [named('Y', ['N1'])], meets: 'N1' }]);
      await store.openPath('C:/code/citadelle');

      await store.toggleAllMerges();
      expect(store.allMergesExpanded()).toBe(true);
      await store.loadMore();

      expect(shas().slice(498)).toEqual(['L498', 'M', 'X', 'N0', 'N1']);
      expect(store.allMergesExpanded()).toBe(false);
    });

    it('removes the side when the merge collapses, the next page following the merge', async () => {
      await store.setMergeOpen('M', true);
      await store.loadMore();
      await store.select(click(501));
      expect(store.selectedShas()).toEqual(['N0']);

      await store.setMergeOpen('M', false);
      expect(shas().slice(498)).toEqual(['L498', 'M', 'N0', 'N1']);
      expect(store.selectedShas()).toEqual(['N0']);
    });
  });
});
