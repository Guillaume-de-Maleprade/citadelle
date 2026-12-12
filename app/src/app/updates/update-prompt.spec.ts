import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { UpdatePromptDialog } from './update-prompt';
import { UpdateStore } from './update-store';

describe('Update prompt', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<UpdatePromptDialog>;
  let host: HTMLElement;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    fixture = TestBed.createComponent(UpdatePromptDialog);
    host = fixture.nativeElement;
  });

  async function settle(): Promise<void> {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

  it('shows the new version and its release notes, with Install and restart and Later', async () => {
    mock.update = { version: '0.2.0', notes: '## What changed\n- Faster history' };
    await TestBed.inject(UpdateStore).checkAtStartup();
    await settle();
    expect(host.textContent).toContain('Citadelle 0.2.0 is available');
    expect(host.querySelector('.notes h2')?.textContent).toBe('What changed');
    expect(host.querySelector('.notes li')?.textContent?.trim()).toBe('Faster history');
    expect(button('Install and restart')).toBeDefined();
    button('Later')!.click();
    await settle();
    expect(host.querySelector('[role=dialog]')).toBeNull();
  });

  it('opens a release notes link in the browser, not in the app window', async () => {
    mock.update = {
      version: '0.2.0',
      notes: '* Faster history by @someone in https://github.com/owner/repo/pull/7',
    };
    await TestBed.inject(UpdateStore).checkAtStartup();
    await settle();
    const link = host.querySelector<HTMLAnchorElement>('.notes a')!;
    expect(link.textContent).toBe('#7');
    expect(host.querySelector('.notes li')!.textContent).toBe('Faster history (#7)');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(mock.calls).toContain('openLink https://github.com/owner/repo/pull/7');
  });

  it('starts the install from Install and restart', async () => {
    mock.update = { version: '0.2.0', notes: null };
    await TestBed.inject(UpdateStore).checkAtStartup();
    await settle();
    button('Install and restart')!.click();
    await settle();
    expect(mock.calls).toContain('installUpdate');
  });

  it('shows why Check for updates failed', async () => {
    mock.update = new Error('error sending request');
    await TestBed.inject(UpdateStore).check();
    await settle();
    expect(host.textContent).toContain("Couldn't check for updates");
    expect(host.textContent).toContain('error sending request');
  });

  it('says so when Citadelle is up to date', async () => {
    await TestBed.inject(UpdateStore).check();
    await settle();
    expect(host.textContent).toContain('Citadelle is up to date');
  });

  it('stays open on a click outside, so an update is never dismissed by accident', async () => {
    mock.update = { version: '0.2.0', notes: null };
    await TestBed.inject(UpdateStore).checkAtStartup();
    await settle();
    const backdrop = host.querySelector<HTMLElement>('.backdrop')!;
    backdrop.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await settle();
    expect(host.querySelector('[role=dialog]')).not.toBeNull();
  });

  it('closes on Esc', async () => {
    mock.update = { version: '0.2.0', notes: null };
    await TestBed.inject(UpdateStore).checkAtStartup();
    await settle();
    host
      .querySelector('button.primary')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(host.querySelector('[role=dialog]')).toBeNull();
  });
});
