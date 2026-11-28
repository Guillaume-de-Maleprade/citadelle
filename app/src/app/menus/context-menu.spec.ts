import { TestBed } from '@angular/core/testing';

import { provideMockCommands } from '../commands/mock-commands';
import { ContextMenuView } from './context-menu';
import { MenuStore } from './menu-store';

/** Context menus with a submenu, the first being Switch to on a commit row (#135). */
describe('a context menu submenu', () => {
  it('opens on hover and runs the item chosen in it', async () => {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    const fixture = TestBed.createComponent(ContextMenuView);
    const ran: string[] = [];
    await TestBed.inject(MenuStore).open({ x: 0, y: 0 }, 'commit', { kind: 'nothing' }, [
      {
        label: 'Switch to',
        run: () => ran.push('parent'),
        children: ['main', 'origin/topic'].map((name) => ({
          label: name,
          run: () => ran.push(name),
        })),
      },
    ]);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const parent = host.querySelector<HTMLElement>('.parent')!;
    expect(host.querySelector('.submenu')).toBeNull();
    expect(parent.querySelector('[aria-haspopup="menu"]')!.textContent).toContain('Switch to');

    parent.dispatchEvent(new PointerEvent('pointerenter'));
    fixture.detectChanges();
    const items = [...host.querySelectorAll<HTMLElement>('.submenu [role="menuitem"]')];
    expect(items.map((item) => item.textContent!.trim())).toEqual(['main', 'origin/topic']);

    parent.querySelector<HTMLElement>('[aria-haspopup="menu"]')!.click();
    items[1].click();
    expect(ran).toEqual(['origin/topic']);
    expect(TestBed.inject(MenuStore).menu()).toBeNull();
  });
});
