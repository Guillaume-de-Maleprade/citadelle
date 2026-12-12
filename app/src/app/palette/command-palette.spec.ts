import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { CommandPalette } from './command-palette';
import { PaletteStore } from './palette-store';

describe('CommandPalette', () => {
  let store: PaletteStore;
  let host: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideMockCommands(new MockCommands()) });
    store = TestBed.inject(PaletteStore);
    const fixture = TestBed.createComponent(CommandPalette);
    host = fixture.nativeElement as HTMLElement;
    await store.show();
    fixture.detectChanges();
  });

  const pointerdown = (target: Element) => {
    const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('lets a pointer press inside the palette reach its field, so a click can focus it', () => {
    const event = pointerdown(host.querySelector('input[aria-label="Search commands"]')!);

    expect(event.defaultPrevented).toBe(false);
    expect(store.isOpen()).toBe(true);
  });

  it('closes on a pointer press on the backdrop', () => {
    pointerdown(host.querySelector('.backdrop')!);

    expect(store.isOpen()).toBe(false);
  });
});
