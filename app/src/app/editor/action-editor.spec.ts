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
      editorViewWith({ errors: { label: 'A label is required', icon: 'unknown icon', form: 'Broken' } });
    editor.openEdit('deploy', COMMIT);
    await settle();

    expect(text('app-field-note .err')).toEqual(['A label is required', 'unknown icon']);
    expect(text('.body > .err')).toEqual(['form: Broken']);
  });

  it('picks the icon from a grid and the layout from a toggle', async () => {
    editor.openEdit('deploy', COMMIT);
    await settle();
    const root = fixture.nativeElement as HTMLElement;

    root.querySelector<HTMLButtonElement>('.icon-button')!.click();
    await settle();
    const tiles = () =>
      [...root.querySelectorAll<HTMLButtonElement>('.icon-grid [role="option"]')].map((tile) =>
        tile.getAttribute('aria-label'),
      );
    expect(tiles()[0]).toBe('No icon');
    expect(tiles().length).toBe(38);

    const search = root.querySelector<HTMLInputElement>('.icon-popover input')!;
    search.value = 'cher';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(tiles()).toEqual(['cherry-pick']);

    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(editor.fields()!.icon).toBe('cherry-pick');
    expect(root.querySelector('.icon-popover')).toBeNull();

    root.querySelector<HTMLButtonElement>('.layout button[aria-label="Icon only"]')!.click();
    await settle();
    expect(editor.fields()!.layout).toBe('icon-only');
    expect(
      root.querySelector('.layout button[aria-label="Icon only"]')!.getAttribute('aria-pressed'),
    ).toBe('true');
  });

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
