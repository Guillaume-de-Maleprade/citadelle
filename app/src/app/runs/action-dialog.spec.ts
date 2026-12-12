import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { ActionDialog } from './action-dialog';
import { ActionStarter } from './action-starter';

const BRANCH_HERE = placedAction({
  id: 'branch-here',
  label: 'New branch here',
  command: 'git switch -c ${name} ${sha}',
  places: ['commit'],
  inputs: [{ name: 'name', title: 'Branch name', type: 'text', default: null }],
  resolved: "git switch -c '' 'abc'",
});

describe('ActionDialog', () => {
  let starter: ActionStarter;
  let host: HTMLElement;
  let fixture: ComponentFixture<ActionDialog>;

  beforeEach(async () => {
    const mock = new MockCommands();
    mock.repos.set('C:/code/app', {
      root: 'C:/code/app',
      gitDir: 'C:/code/app/.git',
      commonDir: 'C:/code/app/.git',
    });
    mock.placed = { commit: [BRANCH_HERE] };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath('C:/code/app');
    starter = TestBed.inject(ActionStarter);
    fixture = TestBed.createComponent(ActionDialog);
    host = fixture.nativeElement as HTMLElement;
    await starter.request('commit', BRANCH_HERE, { kind: 'commits', shas: ['abc'] });
    fixture.detectChanges();
  });

  const pointerdown = (target: Element) => {
    const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('lets a pointer press inside the dialog reach its inputs, so a click can focus them', () => {
    const event = pointerdown(host.querySelector('#input-name')!);

    expect(event.defaultPrevented).toBe(false);
    expect(starter.dialog()).not.toBeNull();
  });

  it('cancels on a pointer press on the backdrop', () => {
    pointerdown(host.querySelector('.backdrop')!);

    expect(starter.dialog()).toBeNull();
  });

  it('puts the caret after the start value of a text field', async () => {
    starter.cancel();
    fixture.detectChanges();
    await starter.request(
      'commit',
      BRANCH_HERE,
      { kind: 'commits', shas: ['abc'] },
      { values: { name: 'feat/' } },
    );
    fixture.detectChanges();
    await fixture.whenStable();

    const input = host.querySelector<HTMLInputElement>('#input-name')!;
    expect(input.value).toBe('feat/');
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([5, 5]);
  });
});
