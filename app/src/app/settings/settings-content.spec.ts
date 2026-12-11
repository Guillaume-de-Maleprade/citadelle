import { ComponentFixture, TestBed } from '@angular/core/testing';
import { APP_WINDOW } from '../app-window';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { SettingsContent } from './settings-content';

describe('Settings content', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<SettingsContent>;
  let host: HTMLElement;

  beforeEach(async () => {
    mock = new MockCommands();
    TestBed.configureTestingModule({
      providers: [...provideMockCommands(mock), { provide: APP_WINDOW, useValue: 'settings' }],
    });
    await TestBed.inject(ConfigStore).start();
    await show();
  });

  afterEach(() => host.remove());

  /** Renders the content and focuses its section list, as the Settings window does on show. */
  async function show(): Promise<void> {
    fixture = TestBed.createComponent(SettingsContent);
    host = fixture.nativeElement;
    document.body.append(host);
    await settle();
    fixture.componentInstance.focusSelected();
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

  it('lists the nine sections and starts on Appearance with focus in the list', () => {
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual([
      'Appearance',
      'History',
      'Diffs',
      'Tabs',
      'Branch tree',
      'Actions',
      'CSS snippets',
      'Command line',
      'About',
    ]);
    expect(document.activeElement?.textContent?.trim()).toBe('Appearance');
    expect(heading()).toBe('Appearance');
  });

  it('moves through the sections with ↑/↓/Home/End, showing each at once', async () => {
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

  it('shows the last section viewed when Settings shows again', async () => {
    tabs()[2].click();
    await settle();
    fixture.destroy();
    host.remove();

    await show();

    expect(heading()).toBe('Diffs');
    expect(document.activeElement?.textContent?.trim()).toBe('Diffs');
  });

  it('gives each choice group one Tab stop, and the arrow keys pick', () => {
    const group = host.querySelector('[role=radiogroup][aria-label="Time format"]')!;
    const radios = [...group.querySelectorAll<HTMLElement>('[role=radio]')];
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);

    radios[0].focus();
    press(radios[0], 'ArrowRight');
    expect(mock.calls).toContain('setSettings {"timeFormat":"24h"}');
    expect(document.activeElement).toBe(radios[1]);

    press(radios[1], 'ArrowLeft');
    press(radios[0], 'ArrowUp');
    expect(mock.calls.slice(-2)).toEqual([
      'setSettings {"timeFormat":"system"}',
      'setSettings {"timeFormat":"12h"}',
    ]);
    expect(document.activeElement).toBe(radios[2]);
  });

  it('greys out the graph rows while the commit graph is off', async () => {
    mock.config = { ...mock.config, settings: { ...mock.config.settings, graph: false } };
    await TestBed.inject(ConfigStore).start();
    tabs()[1].click();
    await settle();

    const width = host.querySelector('[role=radiogroup][aria-label="Graph width"]')!;
    expect(width.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelectorAll('.row.dim')).toHaveLength(3);
    expect(
      host.querySelector<HTMLButtonElement>('[aria-labelledby="collapse-merges-label"]')!.disabled,
    ).toBe(true);
  });

  it('picks the history style, and greys out Graph width in the table style', async () => {
    tabs()[1].click();
    await settle();
    const style = host.querySelector('[role=radiogroup][aria-label="History style"]')!;
    expect([...style.querySelectorAll('[role=radio]')].map((r) => r.textContent?.trim())).toEqual([
      'Stacked',
      'Table',
    ]);
    style.querySelectorAll<HTMLElement>('[role=radio]')[1].click();
    expect(mock.calls).toContain('setSettings {"historyStyle":"table"}');

    mock.config = {
      ...mock.config,
      settings: { ...mock.config.settings, historyStyle: 'table' },
    };
    await TestBed.inject(ConfigStore).start();
    await settle();

    const width = host.querySelector('[role=radiogroup][aria-label="Graph width"]')!;
    expect(width.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelectorAll('.row.dim')).toHaveLength(1);
  });

  it('opens the actions list in the main window from the Actions section', async () => {
    tabs()[5].click();
    await settle();

    [...host.querySelectorAll<HTMLElement>('button')]
      .find((button) => button.textContent?.includes('Open actions list'))!
      .click();

    expect(mock.calls).toContain('showActionsList');
  });

  it('shows the running version in the About section', async () => {
    tabs()
      .find((tab) => tab.textContent?.includes('About'))!
      .click();
    await settle();

    expect(host.querySelector('[role=tabpanel]')?.textContent).toContain('Version 0.1.0');
  });

  it('checks for updates in the main window from the About section', async () => {
    tabs()
      .find((tab) => tab.textContent?.includes('About'))!
      .click();
    await settle();

    [...host.querySelectorAll<HTMLElement>('button')]
      .find((button) => button.textContent?.includes('Check for updates'))!
      .click();

    expect(mock.calls).toContain('showUpdateCheck');
  });

  it('shows a settings save error in the strip at the top of the section', async () => {
    mock.saveError = 'config.toml has a config error';

    host.querySelector<HTMLElement>('[role=radio]:not([aria-checked=true])')!.click();
    await settle();

    expect(host.querySelector('.main > .errors')?.textContent).toContain(
      'config.toml has a config error',
    );
  });
});
