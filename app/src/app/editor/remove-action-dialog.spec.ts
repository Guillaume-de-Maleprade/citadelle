import { TestBed } from '@angular/core/testing';

import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { ActionEditorStore } from './action-editor-store';
import { RemoveActionDialog } from './remove-action-dialog';

describe('RemoveActionDialog', () => {
  it('shows the title and lines, focuses Cancel, and removes on Remove', async () => {
    const mock = new MockCommands();
    mock.config = configView({
      actions: [placedAction({ id: 'lint', layer: 'repo', label: 'Lint' })],
    });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(ConfigStore).start();
    const editor = TestBed.inject(ActionEditorStore);
    const fixture = TestBed.createComponent(RemoveActionDialog);
    document.body.appendChild(fixture.nativeElement);
    const root = fixture.nativeElement as HTMLElement;

    editor.askRemove('lint');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(root.querySelector('h2')?.textContent).toBe('Remove action "Lint"?');
    expect([...root.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'This removes it from .citadelle.toml.',
      'This file is committed and shared with the repo.',
    ]);
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');

    root.querySelector<HTMLButtonElement>('button.danger')!.click();
    await fixture.whenStable();

    expect(mock.calls).toContain('removeAction lint');
    fixture.detectChanges();
    expect(root.querySelector('h2')).toBeNull();
    root.remove();
  });
});
