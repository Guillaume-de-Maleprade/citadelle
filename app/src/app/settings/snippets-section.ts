import { Component, ElementRef, inject, signal } from '@angular/core';
import { Icon } from '../icon/icon';
import { SnippetReference } from '../snippets/snippet-reference';
import { Tooltip } from '../tooltip/tooltip';
import { SettingsStore } from './settings-store';

/** The CSS snippets section of Settings (spec §27, ADR 0003). */
@Component({
  selector: 'app-snippets-section',
  imports: [Icon, SnippetReference, Tooltip],
  template: `
    <h3>CSS snippets</h3>
    @if (store.snippets.bypassed()) {
      <p class="notice">
        Started with <code>--no-snippets</code>: no snippet applies this session. Your choices are
        kept, but changes you make here are saved: suspend all snippets to keep them off on the next
        launch.
      </p>
    }
    <div class="rows">
      <div class="row">
        <div>
          <div class="name" id="snippets-suspended">Suspend all snippets</div>
          <div class="help" id="snippets-suspended-help">
            @if (store.snippets.suspended()) {
              Suspended: the built-in appearance is back. Each snippet keeps its choice.
            } @else {
              Returns to the built-in appearance without changing each snippet's choice
            }
          </div>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          aria-labelledby="snippets-suspended"
          aria-describedby="snippets-suspended-help"
          [attr.aria-checked]="store.snippets.suspended()"
          (click)="store.toggleSuspended()"
        ></button>
      </div>
    </div>
    <ul
      class="snippet-list"
      aria-label="CSS snippets"
      [class.suspended]="store.snippets.suspended()"
    >
      @for (snippet of store.snippets.snippets(); track snippet.name) {
        <li
          class="snippet-row"
          [attr.data-index]="$index"
          [class.dragging]="dragFrom() === $index"
          [class.drop-target]="dragFrom() !== null && dragOver() === $index"
        >
          <button
            type="button"
            class="drag-handle"
            appTooltip="Drag to change precedence; later snippets win ties"
            [attr.aria-label]="'Move ' + snippet.name + ' (arrow keys)'"
            (pointerdown)="startDrag($event, $index)"
            (pointermove)="dragTo($event)"
            (pointerup)="endDrag()"
            (pointercancel)="cancelDrag()"
            (keydown.arrowup)="$event.preventDefault(); store.dropSnippet($index, $index - 1)"
            (keydown.arrowdown)="$event.preventDefault(); store.dropSnippet($index, $index + 1)"
          >
            <app-icon name="grip-vertical" />
          </button>
          <span class="snippet-name" [id]="'snippet-' + $index">{{ snippet.name }}</span>
          <button
            type="button"
            class="switch"
            role="switch"
            [attr.aria-labelledby]="'snippet-' + $index"
            [attr.aria-checked]="snippet.enabled"
            (click)="store.toggleSnippet(snippet)"
          ></button>
        </li>
      } @empty {
        <li class="muted">No CSS files in the snippets folder</li>
      }
    </ul>
    <div class="btns">
      <button type="button" class="btn" (click)="store.snippets.openFolder()">
        <app-icon name="external-link" /> Open snippets folder
      </button>
      @if (store.snippets.manualOrder()) {
        <button type="button" class="btn" (click)="store.snippets.resetOrder()">
          <app-icon name="undo" /> Reset to alphabetical order
        </button>
      }
      <button
        type="button"
        class="btn"
        [disabled]="store.snippets.checking()"
        (click)="store.snippets.check()"
      >
        Check enabled snippets
      </button>
      <button
        type="button"
        class="btn"
        appTooltip="Opens the developer tools: pick an element to see its parts and styles"
        (click)="store.snippets.inspect()"
      >
        Inspect interface
      </button>
    </div>
    @if (store.snippets.checks(); as checks) {
      <div class="snippet-checks" aria-label="Snippet check results">
        @for (check of checks; track check.name) {
          <section class="snippet-check">
            <h4 [appTooltip]="check.file">{{ check.name }}</h4>
            <ul>
              @for (diagnostic of check.diagnostics; track $index) {
                <li [class]="'diagnostic ' + diagnostic.kind">
                  <span class="kind">{{ diagnosticKinds[diagnostic.kind] }}</span>
                  @if (diagnostic.line !== null) {
                    <span class="position">{{ diagnostic.line }}:{{ diagnostic.column }}</span>
                  }
                  <span>{{ diagnostic.message }}</span>
                </li>
              } @empty {
                <li class="muted">No problems found</li>
              }
            </ul>
          </section>
        } @empty {
          <p class="muted">No enabled snippets to check</p>
        }
      </div>
    }
    @for (error of store.snippets.errors(); track error.file) {
      <p class="error" role="alert">{{ error.message }}</p>
    }
    @if (store.snippets.actionError(); as error) {
      <p class="error" role="alert">{{ error }}</p>
    }
    <app-snippet-reference />
  `,
  styleUrls: ['./settings-controls.css', './snippets-section.css'],
})
export class SnippetsSection {
  protected readonly store = inject(SettingsStore);
  /** How Check enabled snippets labels each kind of diagnostic. */
  protected readonly diagnosticKinds = {
    read: 'Read error',
    syntax: 'Syntax',
    ignored: 'Ignored',
  } as const;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** The snippet row being dragged, and the row it would drop on. */
  protected readonly dragFrom = signal<number | null>(null);
  protected readonly dragOver = signal<number | null>(null);

  protected startDrag(event: PointerEvent, index: number): void {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.dragFrom.set(index);
    this.dragOver.set(index);
  }

  protected dragTo(event: PointerEvent): void {
    if (this.dragFrom() === null) return;
    const row = this.host.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('.snippet-row');
    if (row?.dataset['index'] !== undefined) this.dragOver.set(Number(row.dataset['index']));
  }

  protected endDrag(): void {
    const from = this.dragFrom();
    const to = this.dragOver();
    this.cancelDrag();
    if (from !== null && to !== null) void this.store.dropSnippet(from, to);
  }

  protected cancelDrag(): void {
    this.dragFrom.set(null);
    this.dragOver.set(null);
  }
}
