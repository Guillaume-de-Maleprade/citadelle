import { Component, ElementRef, computed, inject, input, signal } from '@angular/core';

import { Commands } from '../commands/commands';
import { Icon } from '../icon/icon';
import { RepoStore } from '../repo-store';
import { OperationStore } from './operation-store';
import { lockLine, switcherLabel } from './operation-text';

/** The gold branch context while Git has stopped an operation (§24.2). */
@Component({
  selector: 'app-operation-branches',
  imports: [Icon],
  host: {
    '[class.rail]': 'rail()',
    '(document:keydown.escape)': 'open.set(false)',
    '(document:pointerdown)': 'outside($event)',
  },
  template: `
    @if (store.operation(); as op) {
      <button
        class="switcher"
        type="button"
        aria-label="Switch branch"
        aria-haspopup="menu"
        [attr.aria-expanded]="open()"
        (click)="toggle()"
      >
        <app-icon [name]="op.kind === 'rebase' ? 'rebase' : 'merge'" />
        <span>
          @for (segment of label(); track $index) {
            @if (segment.code) {
              <code>{{ segment.text }}</code>
            } @else {
              {{ segment.text }}
            }
          }
        </span>
        <app-icon name="chevron" />
      </button>
      @if (open()) {
        <div class="branches" role="menu" aria-label="Branches">
          <p>{{ lockLine(op.kind) }}</p>
          @for (branch of branches(); track branch) {
            <button type="button" role="menuitem" disabled>{{ branch }}</button>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }
    .switcher {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      background: var(--warn-soft);
      color: var(--warn);
      border: 0;
      cursor: pointer;
    }
    .branches {
      position: absolute;
      top: 100%;
      left: 0;
      z-index: 25;
      min-width: 260px;
      padding: 8px;
      border-radius: 9px;
      border: 1px solid var(--warn);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    p {
      margin: 0 0 6px;
      color: var(--warn);
    }
    .branches button {
      display: block;
      width: 100%;
      padding: 4px;
      text-align: left;
      border: 0;
      background: transparent;
      opacity: 0.45;
    }
    :host.rail {
      flex: none;
      width: 36px;
      padding-top: 8px;
      border-radius: 9px;
      background: var(--warn-soft);
    }
    :host.rail .switcher {
      writing-mode: vertical-rl;
      padding: 4px;
      width: 36px;
    }
    :host.rail .branches {
      top: 0;
      left: 100%;
    }
  `,
})
export class OperationBranches {
  protected readonly store = inject(OperationStore);
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  // The same label is used horizontally in the switcher and vertically in the rail.
  readonly rail = input(false);
  protected readonly open = signal(false);
  protected readonly branches = signal<string[]>([]);
  protected readonly lockLine = lockLine;
  protected readonly label = computed(() => {
    const op = this.store.operation();
    const head =
      this.repos.commits()[0]?.refs.find((ref) => ref.kind === 'local' && ref.head)?.name ??
      op?.onto ??
      null;
    return op ? switcherLabel(op, head) : [];
  });

  async toggle(): Promise<void> {
    this.open.update((open) => !open);
    if (!this.open()) return;
    this.branches.set([]);
    try {
      this.branches.set(await this.commands.localBranches());
    } catch (message) {
      this.repos.toast.set(String(message));
    }
  }

  protected outside(event: PointerEvent): void {
    if (!this.host.contains(event.target as Node)) this.open.set(false);
  }
}
