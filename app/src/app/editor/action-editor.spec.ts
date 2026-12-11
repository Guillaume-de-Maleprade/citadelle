import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ConfigChangeView, Selection } from '../commands/commands';
import {
  MockCommands,
  configView,
  editorViewWith,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { loadLucide } from '../icon/lucide';
import { RepoStore } from '../repo-store';
import { ActionEditor } from './action-editor';
import { ActionEditorStore } from './action-editor-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const COMMIT: Selection = { kind: 'commits', shas: ['abc'] };
const DEPLOY = placedAction({ id: 'deploy', layer: 'user', label: 'Deploy', command: 'make' });

function change(id: string, writer: ConfigChangeView['writer']): ConfigChangeView {
  return {
    id,
    time: '2026-11-17T10:00:00.000Z',
    writer,
    file: 'user',
    action: 'deploy',
    before: 'x',
    after: 'y',
    fields: [],
    undoable: false,
  };
}

describe('ActionEditor', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<ActionEditor>;
  let editor: ActionEditorStore;

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  function text(selector: string): string[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll(selector)].map(
      (element) => element.textContent?.trim() ?? '',
    );
  }

  beforeEach(async () => {
    mock = new MockCommands();
    mock.config = configView({ actions: [DEPLOY], unreviewed: ['deploy'] });
    mock.histories['deploy'] = [change('2', 'mcp'), change('1', 'form')];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    TestBed.inject(RepoStore).repo.set(REPO);
    await TestBed.inject(ConfigStore).start();
    editor = TestBed.inject(ActionEditorStore);
    fixture = TestBed.createComponent(ActionEditor);
  });

  it('shows each check error next to its field and the rest at the end', async () => {
    mock.answerEditorView = () =>
      editorViewWith({
        errors: { label: 'A label is required', icon: 'unknown icon', form: 'Broken' },
      });
    editor.openEdit('deploy', COMMIT);
    await settle();

    expect(text('app-field-note .err')).toEqual(['A label is required', 'unknown icon']);
    expect(text('.body > .err')).toEqual(['form: Broken']);
  });

  it('shows Remove in the footer of a user action only, and it opens the confirm', async () => {
    const footerButtons = () => text('footer button');
    editor.openEdit('deploy', COMMIT);
    await settle();
    expect(footerButtons()).toEqual(['Remove', 'Cancel', 'Save']);

    const remove = [...(fixture.nativeElement as HTMLElement).querySelectorAll('footer button')][0];
    (remove as HTMLButtonElement).click();
    expect(editor.removing()?.title).toBe('Remove action "Deploy"?');

    editor.cancelRemove();
    editor.openNew('toolbar', COMMIT);
    await settle();
    expect(footerButtons()).toEqual(['Cancel', 'Save']);
  });

  it('explains the Detached field and saves it ticked', async () => {
    editor.openEdit('deploy', COMMIT);
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    const detached = [...root.querySelectorAll('label.check')].find(
      (label) => label.textContent?.trim() === 'Detached',
    )!;

    expect(text('app-field-note .hint')).toContain(
      'Starts the command and lets it keep running. No output, no Cancel, no timeout.',
    );
    detached.querySelector('input')!.click();
    expect(editor.fields()?.detach).toBe(true);
  });

  it('picks the icon from one searchable grid of every Lucide icon, and the layout', async () => {
    await loadLucide();
    editor.openEdit('deploy', COMMIT);
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    const tiles = () =>
      [...root.querySelectorAll<HTMLButtonElement>('.icon-grid [role="option"]')].map((tile) =>
        tile.getAttribute('aria-label'),
      );

    root.querySelector<HTMLButtonElement>('.icon-button')!.click();
    await settle();
    expect(root.querySelector('.icon-popover [role="tab"]')).toBeNull();
    expect(tiles()[0]).toBe('No icon');
    expect(tiles().length).toBeGreaterThan(1000);
    expect(tiles()).not.toContain('alarm-check');

    const search = root.querySelector<HTMLInputElement>('.icon-popover input')!;
    search.value = 'alarm-check';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(tiles()).toEqual(['alarm-clock-check']);

    search.value = 'cherry';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(tiles()[0]).toBe('cherry');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(editor.fields()!.icon).toBe('cherry');
    expect(root.querySelector('.icon-popover')).toBeNull();

    root.querySelector<HTMLButtonElement>('.icon-button')!.click();
    await settle();
    expect(
      root.querySelector('.icon-grid [aria-label="cherry"]')?.getAttribute('aria-selected'),
    ).toBe('true');
    root.querySelector<HTMLButtonElement>('.icon-grid [aria-label="git-fork"]')!.click();
    await settle();
    expect(editor.fields()!.icon).toBe('git-fork');

    root.querySelector<HTMLButtonElement>('.layout button[aria-label="Icon only"]')!.click();
    await settle();
    expect(editor.fields()!.layout).toBe('icon-only');
    expect(
      root.querySelector('.layout button[aria-label="Icon only"]')!.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('marks the current name selected when the action names an alias', async () => {
    await loadLucide();
    editor.openEdit('deploy', COMMIT);
    await settle();
    editor.update({ icon: 'alarm-check' });
    await settle();
    const root = fixture.nativeElement as HTMLElement;

    root.querySelector<HTMLButtonElement>('.icon-button')!.click();
    await settle();
    expect(
      root
        .querySelector('.icon-grid [aria-label="alarm-clock-check"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');
  });

  /** Clicks the Icon field's button and lets the popover draw. */
  async function openIconPicker(root: HTMLElement): Promise<void> {
    root.querySelector<HTMLButtonElement>('.icon-button')!.click();
    await settle();
  }

  it('keeps the icon popover open while its grid scrolls, and closes it when the dialog scrolls', async () => {
    await loadLucide();
    editor.openEdit('deploy', COMMIT);
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    await openIconPicker(root);

    root.querySelector('.icon-grid')!.dispatchEvent(new Event('scroll'));
    await settle();
    expect(root.querySelector('.icon-popover')).not.toBeNull();

    root.querySelector('.dialog')!.dispatchEvent(new Event('scroll'));
    await settle();
    expect(root.querySelector('.icon-popover')).toBeNull();
  });

  // #190: once an action has an icon, opening the picker scrolls its grid to
  // that icon, and the scroll used to close the picker at once.
  for (const action of [
    placedAction({ id: 'builtin.fetch', label: 'Fetch', icon: 'refresh-cw' }),
    DEPLOY,
  ]) {
    it(`keeps the Action editor and its icon picker open after ${action.layer} action ${action.id}'s icon changed and saved`, async () => {
      await loadLucide();
      mock.emitConfig(configView({ actions: [action] }));
      const root = fixture.nativeElement as HTMLElement;
      editor.openEdit(action.id, COMMIT);
      await settle();
      await openIconPicker(root);
      root.querySelector<HTMLButtonElement>('.icon-grid [aria-label="cherry"]')!.click();
      await settle();
      await editor.save();
      mock.emitConfig(configView({ actions: [{ ...action, icon: 'cherry' }] }));
      await settle();

      editor.openEdit(action.id, COMMIT);
      await settle();
      await openIconPicker(root);
      // What the browser fires once the grid has scrolled to the current icon.
      root.querySelector('.icon-grid')!.dispatchEvent(new Event('scroll'));
      await settle();

      expect(editor.isOpen()).toBe(true);
      expect(root.querySelector('.icon-popover')).not.toBeNull();
      expect(
        root.querySelector('.icon-grid [aria-label="cherry"]')?.getAttribute('aria-selected'),
      ).toBe('true');
    });
  }

  it("opens History from the unreviewed bar with the agent's change singled out", async () => {
    editor.openEdit('deploy', COMMIT);
    await settle();

    const see = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (button) => button.textContent?.includes('See the change'),
    );
    see!.click();
    await settle();

    expect(editor.tab()).toBe('history');
    const linked = (fixture.nativeElement as HTMLElement).querySelectorAll('.change.linked');
    expect(linked.length).toBe(1);
    expect(linked[0].getAttribute('aria-current')).toBe('true');
    expect(linked[0].textContent).toContain('An agent, over MCP');
  });
});
