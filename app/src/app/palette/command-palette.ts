import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';
import { Tooltip } from '../tooltip/tooltip';
import { PaneFocus } from '../keyboard/pane-focus';
import { PaletteStore } from './palette-store';

@Component({
  selector: 'app-command-palette',
  imports: [Tooltip],
  template: `
    @if (store.isOpen()) {
      <div
        class="backdrop"
        (pointerdown)="$event.target === $event.currentTarget ? store.close() : undefined"
      >
        <section
          class="palette"
          role="dialog"
          data-ui="command-palette"
          aria-modal="true"
          aria-label="Command palette"
          (keydown)="onKey($event)"
        >
          <div class="selection">{{ store.header() }}</div>
          <input
            role="combobox"
            aria-label="Search commands"
            aria-autocomplete="list"
            aria-controls="palette-results"
            aria-expanded="true"
            [attr.aria-activedescendant]="
              store.items().length ? 'palette-row-' + store.active() : null
            "
            [placeholder]="
              store.mode() === 'branches'
                ? 'Switch branch'
                : store.mode() === 'repos'
                  ? 'Open repo in new tab'
                  : store.mode() === 'worktrees'
                    ? 'Remove worktree'
                    : 'Search actions and commands'
            "
            [value]="store.query()"
            (input)="store.setQuery($any($event.target).value)"
            spellcheck="false"
          />
          @if (store.mode() !== 'commands') {
            <button class="back" type="button" (click)="store.setQuery(''); store.back()">
              ← Commands <kbd>Backspace</kbd>
            </button>
          }
          @if (store.pickerReason(); as reason) {
            <p class="picker-reason">{{ reason }}</p>
          }
          <div
            id="palette-results"
            class="results"
            role="listbox"
            aria-label="Commands"
            [attr.aria-busy]="store.loading()"
          >
            @for (entry of store.items(); track entry.id; let i = $index) {
              <button
                class="entry"
                type="button"
                role="option"
                [id]="'palette-row-' + i"
                data-ui="palette-entry"
                [attr.data-ui-selected]="store.active() === i ? '' : null"
                [attr.data-ui-greyed]="entry.greyed !== null ? '' : null"
                [class.active]="store.active() === i"
                [class.greyed]="entry.greyed !== null"
                [attr.aria-selected]="store.active() === i"
                [attr.aria-disabled]="entry.greyed !== null"
                [appTooltip]="entry.tip"
                (pointerenter)="store.active.set(i)"
                (click)="store.choose(entry)"
              >
                <span class="text"
                  ><span class="label">{{ entry.label }}</span>
                  @if (entry.description) {
                    <span class="description">{{ entry.description }}</span>
                  }
                </span>
                @if (entry.repo) {
                  <span class="tag">repo</span>
                }
                @if (entry.shortcut) {
                  <kbd>{{ entry.shortcut }}</kbd>
                }
              </button>
            } @empty {
              <p class="empty">{{ store.loading() ? 'Loading…' : 'No matching command' }}</p>
            }
          </div>
          <footer><span>↑↓ Navigate · Enter Run</span><span>Esc Close</span></footer>
        </section>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 40;
      background: #0005;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      padding-top: min(16vh, 100px);
    }
    .palette {
      width: min(620px, calc(100vw - 48px));
      max-height: 70vh;
      display: flex;
      flex-direction: column;
      padding: 10px;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .selection {
      padding: 2px 10px 10px;
      color: var(--muted);
      font: 12px var(--mono);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    input {
      flex: none;
      padding: 10px 16px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--bg);
      color: var(--text);
      font: inherit;
      outline-color: var(--accent);
    }
    .results {
      overflow: auto;
      min-height: 0;
      margin-top: 8px;
    }
    .entry {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 8px 12px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .entry.active {
      background: var(--accent-soft);
    }
    .entry.greyed {
      opacity: 0.45;
      cursor: default;
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .label,
    .description {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .description,
    .tag,
    kbd,
    footer {
      color: var(--muted);
      font-size: 11px;
    }
    kbd {
      font-family: var(--mono);
      white-space: nowrap;
    }
    .tag {
      border: 1px solid var(--line);
      border-radius: 4px;
      padding: 1px 5px;
    }
    footer {
      display: flex;
      justify-content: space-between;
      padding: 10px 10px 0;
      border-top: 1px solid var(--line);
      margin-top: 8px;
    }
    .empty {
      padding: 16px;
      color: var(--muted);
    }
    .picker-reason {
      padding: 6px 10px;
      margin: 6px 0 0;
      color: var(--warn);
      background: var(--warn-soft);
      border-radius: var(--radius);
    }
    .back {
      margin-top: 6px;
      border: 0;
      background: transparent;
      color: var(--muted);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
  `,
})
export class CommandPalette {
  protected readonly store = inject(PaletteStore);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly paneFocus = inject(PaneFocus);
  private previous: HTMLElement | null = null;
  constructor() {
    afterRenderEffect(() => {
      if (this.store.isOpen()) {
        const input = this.host.querySelector<HTMLInputElement>('input');
        if (input && !this.host.contains(document.activeElement)) {
          this.previous =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          this.paneFocus.returnTo = this.previous;
          input.focus();
        }
        this.store.active();
        this.host.querySelector('.entry.active')?.scrollIntoView({ block: 'nearest' });
      } else if (this.previous) {
        this.previous.focus();
        this.previous = this.paneFocus.returnTo = null;
      }
    });
  }
  protected onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.store.move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.store.move(-1);
        break;
      case 'Enter':
        event.preventDefault();
        void this.store.enter();
        break;
      case 'Backspace':
        if (this.store.back()) event.preventDefault();
        break;
      case 'Escape':
        event.preventDefault();
        this.store.close();
        break;
      case 'Tab':
        event.preventDefault();
        this.host.querySelector<HTMLInputElement>('input')?.focus();
        break;
    }
  }
}
