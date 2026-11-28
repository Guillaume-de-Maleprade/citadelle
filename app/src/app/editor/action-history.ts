import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { absoluteDate, relativeTime } from '../relative-time';
import { ActionEditorStore } from './action-editor-store';
import { writerLabel } from './editor-fields';
import { Tooltip } from '../tooltip/tooltip';

/**
 * The editor's History (spec §33.3): the action's config changes, newest
 * first, who made each and when, a before/after per field, and Undo on the
 * newest one. The change the Unreviewed bar links to is singled out and
 * scrolled to.
 */
@Component({
  selector: 'app-action-history',
  imports: [Icon, Tooltip],
  template: `
    @for (change of editor.history(); track change.id) {
      <div
        class="change"
        [class.agent]="change.writer === 'mcp'"
        [class.linked]="change.id === editor.linkedChange()"
        [attr.aria-current]="change.id === editor.linkedChange() ? 'true' : null"
      >
        <div class="head">
          <strong>{{ writerLabel(change.writer) }}</strong>
          <span class="muted" [appTooltip]="absolute(change.time)">{{ when(change.time) }}</span>
          <span class="muted">{{ change.file === 'user' ? 'user file' : 'repo file' }}</span>
          <span class="grow"></span>
          @if (change.writer !== 'review') {
            <button
              type="button"
              [disabled]="!change.undoable"
              [appTooltip]="
                change.undoable
                  ? 'Undo this change'
                  : 'Refused: the action changed since; undo the newer change first'
              "
              (click)="editor.undo(change.id)"
            >
              <app-icon name="undo" /> Undo
            </button>
          }
        </div>
        @if (!change.before) {
          <div class="diff muted">Created</div>
        } @else if (!change.after) {
          <div class="diff muted">Removed</div>
        }
        @for (field of change.fields; track field.field) {
          <div class="diff">
            <span class="muted">{{ field.field }}:</span>
            @if (field.before !== null) {
              <del>{{ field.before }}</del>
            }
            @if (field.before !== null && field.after !== null) {
              →
            }
            @if (field.after !== null) {
              <ins>{{ field.after }}</ins>
            } @else {
              <span class="muted">(removed)</span>
            }
          </div>
        }
      </div>
    } @empty {
      <p class="muted">No recorded changes.</p>
    }
  `,
  styles: `
    .change {
      margin-left: 4px;
      padding: 4px 0 10px 12px;
      border-left: 2px solid var(--line);
    }
    .change.agent {
      border-left-color: var(--warn);
    }
    .change.linked {
      padding-right: 8px;
      border-radius: 0 var(--radius) var(--radius) 0;
      background: var(--warn-soft);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }
    .grow {
      flex: 1;
    }
    .muted {
      color: var(--muted);
    }
    .diff {
      font: 11px var(--mono);
      overflow-wrap: anywhere;
    }
    del {
      color: var(--del-text);
    }
    ins {
      color: var(--add-text);
      text-decoration: none;
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 8px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel2);
      color: inherit;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.45;
      cursor: default;
    }
  `,
})
export class ActionHistory {
  protected readonly editor = inject(ActionEditorStore);
  protected readonly writerLabel = writerLabel;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    afterRenderEffect(() => {
      if (this.editor.linkedChange() === null) return;
      this.host.querySelector('.change.linked')?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  protected when(time: string): string {
    return relativeTime(Date.parse(time) / 1000, Date.now() / 1000);
  }

  protected absolute(time: string): string {
    return absoluteDate(Date.parse(time) / 1000);
  }
}
