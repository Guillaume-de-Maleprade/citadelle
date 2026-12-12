import { TestBed } from '@angular/core/testing';

import { ZoneFile } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { DiffCollapse } from '../diff/collapse';
import { iconMarkup } from '../icon/lucide';
import { RepoStore } from '../repo-store';
import { ZonesPane } from './zones-pane';
import { ZonesStore } from './zones-store';

const REPO = { root: 'C:/code/r', gitDir: 'C:/code/r/.git', commonDir: 'C:/code/r/.git' };

function zoneFile(path: string, added: number, removed: number): ZoneFile {
  return {
    status: 'M',
    path,
    oldPath: null,
    added,
    removed,
    binary: null,
    untracked: false,
    hunks: [],
  };
}

describe('ZonesPane', () => {
  let host: HTMLElement;
  let render: () => void;
  let mock: MockCommands;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.pickedFolder = 'C:/code/r';
    mock.repos.set('C:/code/r', REPO);
    mock.changes = {
      unstaged: [zoneFile('a.txt', 3, 1), zoneFile('b.txt', 2, 0)],
      staged: [zoneFile('s.txt', 5, 4)],
      conflicted: [{ ...zoneFile('x.txt', 1, 1), conflicts: 1 }],
    };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath('C:/code/r');
    TestBed.tick();
    await TestBed.inject(ZonesStore).load();
    const fixture = TestBed.createComponent(ZonesPane);
    host = fixture.nativeElement as HTMLElement;
    render = () => fixture.detectChanges();
    render();
  });

  const zone = (name: string) => host.querySelector<HTMLElement>(`[data-zone="${name}"]`)!;
  const head = (name: string) => zone(name).querySelector<HTMLElement>('.zone-head')!;
  /** The header's name, chip parts and button label, in order. */
  const parts = (name: string) =>
    [...head(name).querySelectorAll('.zone-name, app-stats-chip span, button')].map((el) =>
      el.textContent!.trim(),
    );

  it('shows the name, the file count with conflicted files, and the zone line totals', () => {
    expect(parts('unstaged')).toEqual(['Unstaged', '3', '+6', '−2', 'Stage all']);
    expect(parts('staged')).toEqual(['Staged', '1', '+5', '−4', 'Unstage all']);
  });

  const cardsOpen = (name: string) =>
    [...zone(name).querySelectorAll('app-file-diff')].map((card) => !!card.querySelector('.note'));
  /** An icon's markup as the DOM serializes it. */
  const svg = (name: string) => {
    const element = document.createElement('span');
    element.innerHTML = iconMarkup(name)!;
    return element.innerHTML;
  };

  it('shows both zones open with the divider, Staged files collapsed and Unstaged files expanded', () => {
    expect(cardsOpen('staged')).toEqual([false]);
    expect(cardsOpen('unstaged')).toEqual([true, true, true]);
    expect(host.querySelector('app-divider')).not.toBeNull();
  });

  it('toggles every file of a zone on a header click, never the zone', () => {
    head('staged').querySelector<HTMLElement>('.zone-name')!.click();
    render();
    expect(cardsOpen('staged')).toEqual([true]);
    head('staged').click();
    render();
    expect(cardsOpen('staged')).toEqual([false]);
    expect(zone('staged').querySelector('app-file-diff')).not.toBeNull();
  });

  it('shows chevrons-down-up while all files are expanded, else chevrons-up-down', () => {
    expect(head('unstaged').querySelector('app-icon.chev')!.innerHTML).toBe(
      svg('chevrons-down-up'),
    );
    expect(head('staged').querySelector('app-icon.chev')!.innerHTML).toBe(svg('chevrons-up-down'));
  });

  it('has no Collapse all button in the Changes header', () => {
    expect(host.querySelector('.pane-head app-collapse-all-toggle')).toBeNull();
  });

  it('does not toggle the files on a Stage all / Unstage all click', () => {
    head('staged').querySelector<HTMLElement>('button')!.click();
    render();
    expect(
      TestBed.inject(DiffCollapse)
        .in('staged')
        .isCollapsed(zoneFile('s.txt', 5, 4)),
    ).toBe(true);
  });

  it('hides a zone with no files, header and divider included', async () => {
    mock.changes = { ...mock.changes, staged: [] };
    await TestBed.inject(ZonesStore).load();
    render();
    expect(host.querySelector('[data-zone="staged"]')).toBeNull();
    expect(host.querySelector('app-divider')).toBeNull();
    expect(zone('unstaged').querySelector('app-file-diff')).not.toBeNull();
  });

  it('shows only "No changes" when both zones are empty', async () => {
    mock.changes = { unstaged: [], staged: [], conflicted: [] };
    await TestBed.inject(ZonesStore).load();
    render();
    expect(host.querySelector('[data-zone]')).toBeNull();
    expect(host.querySelector('.no-changes')?.textContent?.trim()).toBe('No changes');
  });

  it('shows no "Nothing to stage" under the Conflicted group of an otherwise empty Unstaged', async () => {
    mock.changes = { ...mock.changes, unstaged: [] };
    await TestBed.inject(ZonesStore).load();
    render();
    expect(zone('unstaged').querySelector('.conflicted app-file-diff')).not.toBeNull();
    expect(zone('unstaged').querySelector('.empty')).toBeNull();
  });
});
