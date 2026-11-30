import { TestBed } from '@angular/core/testing';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { SettingsModal } from './settings-modal';

describe('Settings modal', () => {
  let mock: MockCommands;
  let host: HTMLElement;

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  beforeEach(async () => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(ConfigStore).start();
    const fixture = TestBed.createComponent(SettingsModal);
    host = fixture.nativeElement;
    document.body.append(host);
  });

  afterEach(() => host.remove());

  async function open(): Promise<void> {
    TestBed.inject(UiCommandHooks).dialog.set('settings');
    await settle();
  }

  async function settle(): Promise<void> {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  const tabs = () => [...host.querySelectorAll<HTMLElement>('[role=tab]')];
  const selected = () => host.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim();
  const heading = () => host.querySelector('[role=tabpanel] h3')?.textContent?.trim();
  const press = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  it('lists the eight sections and opens on Appearance with focus in the list', async () => {
    await open();

    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual([
      'Appearance',
      'History',
      'Diffs',
      'Branch tree',
      'Actions',
      'CSS snippets',
      'Command line',
      'About',
    ]);
    expect(document.activeElement?.textContent?.trim()).toBe('Appearance');
    expect(heading()).toBe('Appearance');
    expect(host.querySelector('footer')).toBeNull();
  });

  it('moves through the sections with ↑/↓/Home/End, showing each at once', async () => {
    await open();

    press(document.activeElement!, 'ArrowDown');
    await settle();
    expect(selected()).toBe('History');
    expect(heading()).toBe('History');
    expect(document.activeElement?.textContent?.trim()).toBe('History');

    press(document.activeElement!, 'End');
    await settle();
    expect(heading()).toBe('About');

    press(document.activeElement!, 'ArrowDown');
    await settle();
    expect(heading()).toBe('Appearance');

    press(document.activeElement!, 'ArrowUp');
    await settle();
    expect(heading()).toBe('About');

    press(document.activeElement!, 'Home');
    await settle();
    expect(heading()).toBe('Appearance');
    // One Tab stop in the list: the selected section.
    expect(tabs().filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
  });

  it('shows the last section viewed when Settings opens again', async () => {
    await open();
    tabs()[2].click();
    await settle();
    TestBed.inject(UiCommandHooks).closeDialog();
    await settle();
    expect(host.querySelector('dialog')).toBeNull();

    await open();

    expect(heading()).toBe('Diffs');
    expect(document.activeElement?.textContent?.trim()).toBe('Diffs');
  });

  it('gives each choice group one Tab stop, and the arrow keys pick', async () => {
    await open();
    const group = host.querySelector('[role=radiogroup][aria-label="Time format"]')!;
    const radios = [...group.querySelectorAll<HTMLElement>('[role=radio]')];
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);

    radios[0].focus();
    press(radios[0], 'ArrowRight');
    expect(mock.calls).toContain('setTimeFormat 24h');
    expect(document.activeElement).toBe(radios[1]);

    press(radios[1], 'ArrowLeft');
    press(radios[0], 'ArrowUp');
    expect(mock.calls.slice(-2)).toEqual(['setTimeFormat system', 'setTimeFormat 12h']);
    expect(document.activeElement).toBe(radios[2]);
  });

  it('greys out the graph rows while the commit graph is off', async () => {
    mock.config = { ...mock.config, settings: { ...mock.config.settings, graph: false } };
    await TestBed.inject(ConfigStore).start();
    await open();
    tabs()[1].click();
    await settle();

    const width = host.querySelector('[role=radiogroup][aria-label="Graph width"]')!;
    expect(width.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelectorAll('.row.dim')).toHaveLength(3);
    expect(
      host.querySelector<HTMLButtonElement>('[aria-labelledby="collapse-merges-label"]')!.disabled,
    ).toBe(true);
  });

  it('opens the actions list from the Actions section', async () => {
    await open();
    tabs()[4].click();
    await settle();

    [...host.querySelectorAll<HTMLElement>('button')]
      .find((button) => button.textContent?.includes('Open actions list'))!
      .click();

    expect(TestBed.inject(UiCommandHooks).dialog()).toBe('actions');
  });

  it('shows a settings save error in the strip at the top of the section', async () => {
    mock.saveError = 'config.toml has a config error';
    await open();

    host.querySelector<HTMLElement>('[role=radio]:not([aria-checked=true])')!.click();
    await settle();

    expect(host.querySelector('.main > .errors')?.textContent).toContain(
      'config.toml has a config error',
    );
  });
});
