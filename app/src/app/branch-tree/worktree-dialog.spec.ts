import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { TabStore } from '../tabs/tab-store';
import { WorktreeDialog } from './worktree-dialog';
import { WorktreeStore } from './worktree-store';

describe('WorktreeDialog', () => {
  let store: WorktreeStore;
  let host: HTMLElement;

  beforeEach(async () => {
    const mock = new MockCommands();
    mock.repos.set('C:/code/app', {
      root: 'C:/code/app',
      gitDir: 'C:/code/app/.git',
      commonDir: 'C:/code/app/.git',
    });
    mock.tabs = { tabs: [{ path: 'C:/code/app', group: null }], groups: [], shown: 0 };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(TabStore).start();
    store = TestBed.inject(WorktreeStore);
    const fixture = TestBed.createComponent(WorktreeDialog);
    host = fixture.nativeElement as HTMLElement;
    await store.openCreate();
    fixture.detectChanges();
  });

  const pointerdown = (target: Element) => {
    const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('lets a pointer press inside the dialog reach its fields, so a click can focus them', () => {
    const event = pointerdown(host.querySelector('#worktree-folder')!);

    expect(event.defaultPrevented).toBe(false);
    expect(store.dialog()).not.toBeNull();
  });

  it('closes on a pointer press on the backdrop', () => {
    pointerdown(host.querySelector('.backdrop')!);

    expect(store.dialog()).toBeNull();
  });
});
