import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { MODE_VARIABLES, PARTS, SHARED_VARIABLES, STATES } from './css-surface';
import { SnippetReference } from './snippet-reference';

describe('SnippetReference', () => {
  let mock: MockCommands;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--accent');
    TestBed.resetTestingModule();
  });

  function render(): HTMLElement {
    const fixture = TestBed.createComponent(SnippetReference);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  function nameButton(host: HTMLElement, label: string): HTMLButtonElement {
    const button = [...host.querySelectorAll<HTMLButtonElement>('button.name')].find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    if (!button) throw new Error(`no ${label} in the reference`);
    return button;
  }

  it('lists every supported variable, part and state', () => {
    const host = render();
    const names = [...host.querySelectorAll('button.name')].map((b) => b.textContent?.trim());

    for (const { name } of [...SHARED_VARIABLES, ...MODE_VARIABLES, ...PARTS, ...STATES]) {
      expect(names).toContain(name);
    }
  });

  it('lists the diff ligature switch with the font variables (#85)', () => {
    const host = render();
    const names = [...host.querySelectorAll('button.name')].map((b) => b.textContent?.trim());

    expect(names).toEqual(
      expect.arrayContaining(['--font', '--head', '--mono', '--diff-ligatures']),
    );
  });

  it('lists the tag chip colours, apart from the warning colours (#257)', () => {
    const host = render();
    const names = [...host.querySelectorAll('button.name')].map((b) => b.textContent?.trim());

    expect(names).toEqual(expect.arrayContaining(['--tag-bg', '--tag-text', '--warn']));
  });

  it('copies what a snippet writes for each kind of name', async () => {
    const host = render();

    nameButton(host, 'history').click();
    await Promise.resolve();
    expect(mock.copied).toBe('[data-ui~="history"]');

    nameButton(host, '--accent').click();
    await Promise.resolve();
    expect(mock.copied).toBe('var(--accent)');

    nameButton(host, 'data-ui-selected').click();
    await Promise.resolve();
    expect(mock.copied).toBe('[data-ui-selected]');
  });

  it("shows a variable's current value, reread when opened", () => {
    document.documentElement.style.setProperty('--accent', '#123456');
    const host = render();
    const value = () =>
      nameButton(host, '--accent').parentElement?.querySelector('.value')?.textContent;
    expect(value()).toBe('#123456');

    document.documentElement.style.setProperty('--accent', '#abcdef');
    host.querySelector('details')!.dispatchEvent(new Event('toggle'));
    TestBed.tick();
    expect(value()).toBe('#abcdef');
  });
});
