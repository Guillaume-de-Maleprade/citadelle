import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { DiffLine, ZoneFile } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { ZonesStore } from './zones-store';
import { DiffCollapse } from '../diff/collapse';
import { CurrentSelection } from '../current-selection';
import { RepoViews } from '../refresh/repo-views';

const REPO = { root: 'C:/code/r', gitDir: 'C:/code/r/.git', commonDir: 'C:/code/r/.git' };

function line(kind: DiffLine['kind'], text: string): DiffLine {
  return { kind, oldLine: null, newLine: null, text };
}

function zoneFile(path: string, changes: Partial<ZoneFile> = {}): ZoneFile {
  return {
    status: 'M',
    path,
    oldPath: null,
    added: 1,
    removed: 1,
    binary: null,
    untracked: false,
    hunks: [
      { header: '@@ -1,2 +1,2 @@', lines: [line('removed', 'a'), line('added', 'A')] },
      { header: '@@ -9,2 +9,2 @@', lines: [line('removed', 'z'), line('added', 'Z')] },
    ],
    ...changes,
  };
}

describe('ZonesStore', () => {
  let mock: MockCommands;
  let zones: ZonesStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.pickedFolder = 'C:/code/r';
    mock.repos.set('C:/code/r', REPO);
    mock.changes = {
      unstaged: [zoneFile('a.txt'), zoneFile('b.txt'), zoneFile('c.txt', { untracked: true })],
      staged: [zoneFile('new.txt', { status: 'R', oldPath: 'old.txt' })],
      conflicted: [],
    };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    zones = TestBed.inject(ZonesStore);
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    TestBed.tick();
    await zones.load();
    mock.calls = [];
  });

  it('reads both zones when a repo opens', () => {
    expect(zones.changes()?.unstaged.map((f) => f.path)).toEqual(['a.txt', 'b.txt', 'c.txt']);
  });

  describe('zone collapse', () => {
    it('opens with Unstaged expanded and Staged collapsed', () => {
      expect(zones.open()).toEqual({ unstaged: true, staged: false });
    });

    it('toggles a zone, and a refresh keeps the state', async () => {
      zones.toggleZone('staged');
      zones.toggleZone('unstaged');
      expect(zones.open()).toEqual({ unstaged: false, staged: true });
      await zones.load();
      expect(zones.open()).toEqual({ unstaged: false, staged: true });
    });

    it('shows the divider only while both zones are expanded', () => {
      expect(zones.dividerShown()).toBe(false);
      zones.toggleZone('staged');
      expect(zones.dividerShown()).toBe(true);
      zones.toggleZone('unstaged');
      expect(zones.dividerShown()).toBe(false);
    });

    it('keeps the state per tab, and a new tab starts from the defaults', () => {
      const views = TestBed.inject(RepoViews);
      zones.toggleZone('staged');
      const kept = views.save();
      views.switchTo('C:/code/other', null);
      expect(zones.open()).toEqual({ unstaged: true, staged: false });
      views.switchTo(REPO.root, kept);
      expect(zones.open()).toEqual({ unstaged: true, staged: true });
    });

    it('expands the zone Tab moves to', () => {
      zones.key('Tab');
      expect(zones.activeZone()).toBe('staged');
      expect(zones.open().staged).toBe(true);
    });

    it('moves between hunks only in an expanded zone', () => {
      zones.toggleZone('unstaged');
      expect(zones.key('ArrowDown')).toBe(false);
      expect(zones.key('j')).toBe(false);
      expect(zones.focused().unstaged).toBeNull();
    });

    it('does not move a hunk with Space in a collapsed zone', async () => {
      zones.toggleZone('unstaged');
      expect(zones.key(' ')).toBe(false);
      await zones.moveFocused();
      expect(mock.calls).toEqual([]);
    });
  });

  describe('empty zones', () => {
    const empty = { unstaged: [], staged: [], conflicted: [] };

    it('hides a zone with no files and counts conflicted files as Unstaged files', async () => {
      mock.changes = { ...empty, conflicted: [{ ...zoneFile('x.txt'), conflicts: 1 }] };
      await zones.load();
      expect(zones.shown()).toEqual({ unstaged: true, staged: false });
    });

    it('shows the only shown zone expanded without writing its flag', async () => {
      const unstaged = mock.changes.unstaged;
      mock.changes = { ...empty, staged: mock.changes.staged };
      await zones.load();
      expect(zones.expanded()).toEqual({ unstaged: false, staged: true });
      expect(zones.open()).toEqual({ unstaged: true, staged: false });
      mock.changes = { ...mock.changes, unstaged };
      await zones.load();
      expect(zones.expanded()).toEqual({ unstaged: true, staged: false });
    });

    it('shows no divider when one zone is hidden, even with both flags set', async () => {
      zones.toggleZone('staged');
      mock.changes = { ...mock.changes, staged: [] };
      await zones.load();
      expect(zones.dividerShown()).toBe(false);
    });

    it('does nothing on Tab with one shown zone', async () => {
      mock.changes = { ...mock.changes, staged: [] };
      await zones.load();
      zones.key('Tab');
      expect(zones.activeZone()).toBe('unstaged');
      expect(zones.open().staged).toBe(false);
    });

    it('moves the active zone off a zone that hides', async () => {
      zones.key('Tab');
      mock.changes = { ...mock.changes, staged: [] };
      await zones.load();
      expect(zones.activeZone()).toBe('unstaged');
    });

    it('moves between hunks in the only shown zone, even with its flag false', async () => {
      mock.changes = { ...empty, staged: mock.changes.staged };
      await zones.load();
      zones.key('ArrowDown');
      expect(zones.focused().staged).toEqual({ path: 'new.txt', hunk: 0 });
    });
  });

  it('keeps a focused hunk per zone, navigates with arrows/J/K, and collapses its file', () => {
    zones.key('ArrowDown');
    expect(zones.focused().unstaged).toEqual({ path: 'a.txt', hunk: 0 });
    zones.key('j');
    expect(zones.focused().unstaged).toEqual({ path: 'a.txt', hunk: 1 });
    zones.key('Tab');
    zones.key('ArrowDown');
    expect(zones.activeZone()).toBe('staged');
    expect(zones.focused().staged).toEqual({ path: 'new.txt', hunk: 1 });
    zones.key('Tab');
    expect(zones.focused().unstaged).toEqual({ path: 'a.txt', hunk: 1 });
    zones.key('k');
    const collapse = TestBed.inject(DiffCollapse);
    const a = zones.changes()!.unstaged[0];
    zones.key('ArrowLeft');
    expect(collapse.in('unstaged').isCollapsed(a)).toBe(true);
    zones.key('ArrowRight');
    expect(collapse.in('unstaged').isCollapsed(a)).toBe(false);
  });

  it('expands a Staged file when one of its hunks takes focus, in Staged only', () => {
    const collapse = TestBed.inject(DiffCollapse);
    const staged = zones.changes()!.staged[0];
    expect(collapse.in('staged').isCollapsed(staged)).toBe(true);
    zones.key('Tab');
    expect(collapse.in('staged').isCollapsed(staged)).toBe(false);
    zones.key('ArrowLeft');
    expect(collapse.in('staged').isCollapsed(staged)).toBe(true);
    expect(collapse.in('unstaged').isCollapsed(staged)).toBe(false);
  });

  it('collapses and expands every file of both zones with Shift+Left / Shift+Right', () => {
    mock.changes = { ...mock.changes, conflicted: [{ ...zoneFile('x.txt'), conflicts: 1 }] };
    const collapse = TestBed.inject(DiffCollapse);
    const all = () => {
      const changes = zones.changes()!;
      return [...changes.conflicted, ...changes.unstaged, ...changes.staged];
    };
    return zones.load().then(() => {
      expect(zones.key('ArrowLeft', true)).toBe(true);
      const collapsed = () => {
        const changes = zones.changes()!;
        return [
          ...[...changes.conflicted, ...changes.unstaged].map((file) =>
            collapse.in('unstaged').isCollapsed(file),
          ),
          ...changes.staged.map((file) => collapse.in('staged').isCollapsed(file)),
        ];
      };
      expect(all()).toHaveLength(5);
      expect(collapsed().every(Boolean)).toBe(true);
      expect(zones.focused().unstaged).toBeNull();
      zones.key('ArrowRight', true);
      expect(collapsed().some(Boolean)).toBe(false);
    });
  });

  it('extends changed lines across hunks inside one file, Escape clears, and Space stages the selection', async () => {
    zones.key('ArrowDown');
    zones.key('ArrowDown', true);
    zones.key('ArrowDown', true);
    zones.key('ArrowDown', true);
    expect([...zones.lines()!.lines]).toEqual(['0:0', '0:1', '1:0']);
    await zones.moveFocused();
    expect(mock.picks[0].map((pick) => [pick.index, pick.lines])).toEqual([
      [0, [0, 1]],
      [1, [0]],
    ]);
    zones.key('ArrowDown', true);
    zones.key('Escape');
    expect(zones.lines()).toBeNull();
    expect(zones.key('Delete')).toBe(false);
  });

  it('publishes the last file/line selection for toolbar, palette and shortcuts', () => {
    zones.clickFile('unstaged', 'b.txt', { ctrl: false, shift: false });
    zones.clickFile('unstaged', 'a.txt', { ctrl: true, shift: false });
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({
      kind: 'files',
      files: ['a.txt', 'b.txt'],
      sha: null,
    });
    zones.pressLine('staged', zones.changes()!.staged[0], { hunk: 0, line: 1 }, false);
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({
      kind: 'files',
      files: ['new.txt'],
      sha: null,
    });
    zones.endDrag();
  });

  it('drops current selected files that leave their zone and keeps each focused hunk valid', async () => {
    zones.clickFile('unstaged', 'a.txt', { ctrl: false, shift: false });
    mock.changes = { unstaged: [zoneFile('b.txt')], staged: [], conflicted: [] };
    await zones.load();
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({ kind: 'nothing' });
    expect(zones.focused().unstaged).toEqual({ path: 'b.txt', hunk: 0 });
  });

  it('stages a whole hunk, then reloads the zones and the row counts', async () => {
    await zones.moveHunk('unstaged', zones.changes()!.unstaged[0], 1);

    expect(mock.calls).toEqual(['stageHunks a.txt', 'workingDirChanges', 'workingDirCounts']);
    expect(mock.picks[0]).toEqual([
      { index: 1, hunk: zones.changes()!.unstaged[0].hunks[1], lines: null },
    ]);
  });

  it('stages the picked lines when the hunk holds some, then clears them', async () => {
    const file = zones.changes()!.unstaged[2];
    zones.pressLine('unstaged', file, { hunk: 0, line: 1 }, false);
    zones.dragLine('unstaged', file, { hunk: 1, line: 0 });
    expect(zones.hunkHasLines('unstaged', 'c.txt', 0)).toBe(true);

    await zones.moveHunk('unstaged', file, 0);

    expect(mock.calls[0]).toBe('stageHunks c.txt untracked');
    expect(mock.picks[0].map((p) => [p.index, p.lines])).toEqual([
      [0, [1]],
      [1, [0]],
    ]);
    expect(zones.lines()).toBeNull();
  });

  it("keeps a split gutter drag in its file, on the anchor's side", () => {
    const [a, b] = zones.changes()!.unstaged;
    zones.pressLine('unstaged', a, { hunk: 0, line: 0 }, false, 'removed');

    zones.dragLine('unstaged', b, { hunk: 0, line: 1 });
    expect(zones.lines()?.path).toBe('a.txt');
    zones.dragLine('unstaged', a, { hunk: 1, line: 1 });

    expect([...zones.lines()!.lines].sort()).toEqual(['0:0', '1:0']);
  });

  it('unstages a renamed file from both its paths', async () => {
    await zones.moveFile('staged', zones.changes()!.staged[0]);

    expect(mock.calls[0]).toBe('unstageFiles old.txt,new.txt');
  });

  it("fills a file menu from the zone's selected files, in list order, when it opens on one of them", () => {
    zones.clickFile('unstaged', 'c.txt', { ctrl: false, shift: false });
    zones.clickFile('unstaged', 'a.txt', { ctrl: true, shift: false });

    expect(zones.menuFiles('unstaged', 'c.txt')).toEqual(['a.txt', 'c.txt']);
  });

  it('selects a file opened a menu on outside the selection, alone', () => {
    zones.clickFile('unstaged', 'a.txt', { ctrl: false, shift: false });

    expect(zones.menuFiles('unstaged', 'b.txt')).toEqual(['b.txt']);
    expect([...zones.files().paths]).toEqual(['b.txt']);

    expect(zones.menuFiles('staged', 'new.txt')).toEqual(['new.txt']);
    expect(zones.files().zone).toBe('staged');
  });

  it('acts on every selected file when the clicked one is among them', async () => {
    zones.clickFile('unstaged', 'a.txt', { ctrl: false, shift: false });
    zones.clickFile('unstaged', 'c.txt', { ctrl: false, shift: true });

    await zones.moveFile('unstaged', zones.changes()!.unstaged[1]);
    await zones.moveFile('unstaged', zones.changes()!.unstaged[0]);

    expect(mock.calls.filter((c) => c.startsWith('stage'))).toEqual([
      'stageFiles a.txt,b.txt,c.txt',
      'stageFiles a.txt,b.txt,c.txt',
    ]);
    zones.clickFile('unstaged', 'b.txt', { ctrl: true, shift: false });
    expect([...zones.files().paths]).toEqual(['a.txt', 'c.txt']);
  });

  it('moves a staged file to Staged before git answers', async () => {
    const write = zones.moveFile('unstaged', zones.changes()!.unstaged[0]);

    expect(zones.changes()!.unstaged.map((f) => f.path)).toEqual(['b.txt', 'c.txt']);
    expect(zones.changes()!.staged.map((f) => f.path)).toEqual(['a.txt', 'new.txt']);
    await write;
    // The reload puts in what git says (here the mock, unchanged).
    expect(zones.changes()!.unstaged.map((f) => f.path)).toEqual(['a.txt', 'b.txt', 'c.txt']);
  });

  it('runs writes one at a time, in order', async () => {
    const first = zones.stageAll();
    const second = zones.unstageAll();
    await Promise.all([first, second]);

    expect(mock.calls).toEqual([
      'stageAll',
      'workingDirChanges',
      'workingDirCounts',
      'unstageAll',
      'workingDirChanges',
      'workingDirCounts',
    ]);
  });

  it('reloads from disk and shows a sticky toast with git output in the Run log', async () => {
    mock.writeError = 'error: patch failed: a.txt:1\nerror: a.txt: patch does not apply';
    mock.changes = { unstaged: [zoneFile('a.txt', { added: 7 })], staged: [], conflicted: [] };

    await zones.moveHunk('unstaged', zones.changes()!.unstaged[0], 0);

    expect(zones.changes()!.unstaged[0].added).toBe(7);
    const runs = TestBed.inject(RunStore);
    const [toast] = runs.toasts();
    expect(toast.kind).toBe('failure');
    expect(toast.kind === 'failure' && toast.title).toBe('Stage hunk failed');
    expect(runs.log()[0].lines.map((line) => line.text)).toEqual([
      'error: patch failed: a.txt:1',
      'error: a.txt: patch does not apply',
    ]);
  });
  it('discards the selected Unstaged files, then reloads the zones and the row counts', async () => {
    zones.clickFile('unstaged', 'a.txt', { ctrl: false, shift: false });
    zones.clickFile('unstaged', 'c.txt', { ctrl: true, shift: false });

    await zones.discardFile(zones.changes()!.unstaged[2]);
    await zones.discardFile(zones.changes()!.unstaged[1]);

    expect(mock.calls).toEqual([
      'discardFiles a.txt,c.txt',
      'workingDirChanges',
      'workingDirCounts',
      'discardFiles b.txt',
      'workingDirChanges',
      'workingDirCounts',
    ]);
  });

  it('discards a whole hunk, or the picked lines when the hunk holds some', async () => {
    const file = zones.changes()!.unstaged[2];

    await zones.discardHunk(file, 1);
    zones.pressLine('unstaged', file, { hunk: 0, line: 0 }, false);
    await zones.discardHunk(file, 0);

    expect(mock.calls.filter((c) => c.startsWith('discard'))).toEqual([
      'discardHunks c.txt untracked',
      'discardHunks c.txt untracked',
    ]);
    expect(mock.picks.map((picks) => picks.map((p) => [p.index, p.lines]))).toEqual([
      [[1, null]],
      [[0, [0]]],
    ]);
    expect(zones.lines()).toBeNull();
  });

  it('a refused discard names itself in the failure toast', async () => {
    mock.writeError = 'error: patch does not apply';

    await zones.discardHunk(zones.changes()!.unstaged[0], 0);

    const [toast] = TestBed.inject(RunStore).toasts();
    expect(toast.kind === 'failure' && toast.title).toBe('Discard hunk failed');
  });

  it('keeps its signals and the current selection when a refresh reads identical changes', async () => {
    zones.key('ArrowDown');
    zones.clickFile('unstaged', 'a.txt', { ctrl: false, shift: false });
    const selection = TestBed.inject(CurrentSelection);
    const before = {
      changes: zones.changes(),
      focused: zones.focused(),
      selected: selection.value(),
    };
    let notified = 0;
    TestBed.runInInjectionContext(() =>
      effect(() => {
        zones.changes();
        zones.focused();
        selection.value();
        notified++;
      }),
    );
    TestBed.tick();
    notified = 0;
    mock.changes = structuredClone(mock.changes);

    await zones.load();
    TestBed.tick();

    expect(zones.changes()).toBe(before.changes);
    expect(zones.focused()).toBe(before.focused);
    expect(selection.value()).toBe(before.selected);
    expect(notified).toBe(0);
  });
});
