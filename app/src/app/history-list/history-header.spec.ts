import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { LayoutStore } from '../layout-store';
import { HistoryHeader } from './history-header';
import { tableColumns } from './history-columns';

function pointer(type: string, clientX: number): PointerEvent {
  const event = new MouseEvent(type, { clientX, button: 0, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event as PointerEvent;
}

describe('table history header', () => {
  let mock: MockCommands;
  let host: HTMLElement;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    const fixture = TestBed.createComponent(HistoryHeader);
    fixture.componentRef.setInput('columns', tableColumns({}, true));
    fixture.detectChanges();
    host = fixture.nativeElement;
  });

  const cell = (name: string) => host.querySelector<HTMLElement>(`.cell.${name}`)!;

  it('names the five columns in order', () => {
    expect([...host.querySelectorAll('.label')].map((label) => label.textContent)).toEqual([
      'Graph',
      'Description',
      'Author',
      'Date',
      'Commit',
    ]);
  });

  it('resizes a column while its border is dragged, and saves the width on release', () => {
    // jsdom lays nothing out: the cell is as wide as its default.
    Object.defineProperty(cell('author'), 'offsetWidth', { value: 140 });
    const grip = cell('author').querySelector('[data-ui~="column-grip"]')!;

    grip.dispatchEvent(pointer('pointerdown', 500));
    grip.dispatchEvent(pointer('pointermove', 530));
    expect(TestBed.inject(LayoutStore).layout().historyColumns).toEqual({ author: 170 });
    expect(mock.calls).toEqual([]);

    grip.dispatchEvent(pointer('pointerup', 400));

    expect(mock.layout.historyColumns).toEqual({ author: 60 });
    expect(mock.calls).toEqual(['saveLayout']);
  });
});
