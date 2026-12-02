import { Service, signal } from '@angular/core';
import { Selection } from './commands/commands';
import { traced } from './refresh/refresh-trace';
import { deepEqual } from './refresh/deep-equal';

export function copySelection(selection: Selection): Selection {
  if (selection.kind === 'commits') return { ...selection, shas: [...selection.shas] };
  if (selection.kind === 'files') return { ...selection, files: [...selection.files] };
  return { ...selection };
}

/** Last selection made in any pane (§20). Branch tree integrations publish
 * `{kind:'branch', branch}` here. Opening an overlay never changes it. */
@Service()
export class CurrentSelection {
  private readonly selected = traced(
    'currentSelection',
    signal<Selection>({ kind: 'nothing' }, { equal: deepEqual }),
  );
  private readonly origin = signal<string | null>(null);
  readonly value = this.selected.asReadonly();
  readonly source = this.origin.asReadonly();
  set(selection: Selection, source: string | null = null): void {
    this.selected.set(copySelection(selection));
    this.origin.set(source);
  }
  snapshot(): Selection {
    return copySelection(this.selected());
  }
}
