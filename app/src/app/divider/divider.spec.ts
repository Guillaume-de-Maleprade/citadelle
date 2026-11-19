import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Divider } from './divider';

/** A row like the window body: a pane before the resized one, then the divider. */
@Component({
  imports: [Divider],
  template: `
    <div class="row" style="padding: 0 5px">
      <aside class="tree"></aside>
      <section class="pane"></section>
      <app-divider (move)="shares.push($event)" />
      <section class="rest"></section>
    </div>
  `,
})
class Host {
  shares: number[] = [];
}

function stubBox(element: Element, left: number, width: number): void {
  element.getBoundingClientRect = () =>
    ({
      left,
      top: 0,
      width,
      height: 100,
      right: left + width,
      bottom: 100,
      x: left,
      y: 0,
    }) as DOMRect;
}

function pointer(type: string, clientX: number): PointerEvent {
  const event = new MouseEvent(type, { clientX, clientY: 50, button: 0, bubbles: true });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event as PointerEvent;
}

describe('Divider', () => {
  it('keeps the divider under the pointer when a pane sits before the resized one', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    // The row is 1920 wide with 5px padding; a 260px tree comes first, so the
    // resized pane starts at 270; the divider is one 5px gap wide.
    stubBox(root.querySelector('.row')!, 0, 1920);
    stubBox(root.querySelector('.pane')!, 270, 800);
    const divider = root.querySelector('app-divider')!;
    stubBox(divider, 1070, 5);

    divider.dispatchEvent(pointer('pointerdown', 1072.5));
    divider.dispatchEvent(pointer('pointermove', 900));

    // The pane's flex-basis is a share of the row's content box (1910), and it
    // starts at 270: its right edge, plus half the divider, is the pointer.
    const [share] = fixture.componentInstance.shares;
    expect(270 + share * 1910 + 2.5).toBeCloseTo(900);
  });
});
