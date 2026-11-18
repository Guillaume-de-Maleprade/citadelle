import { Component, computed, inject, input } from '@angular/core';

import { EditorFields } from '../commands/commands';
import { ActionEditorStore } from './action-editor-store';

/**
 * The line under one editor field (spec §33.2): the check's error for it,
 * else its warning, else the hint given as content.
 */
@Component({
  selector: 'app-field-note',
  template: `
    @if (error(); as error) {
      <span class="err">{{ error }}</span>
    } @else if (warning(); as warning) {
      <span class="warn">{{ warning }}</span>
    } @else {
      <span class="hint"><ng-content /></span>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    span {
      font-size: 11px;
    }
    span:empty {
      display: none;
    }
    .err {
      display: block;
      color: var(--del-text);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .warn {
      color: var(--warn);
    }
    .hint {
      color: var(--muted);
    }
  `,
})
export class FieldNote {
  private readonly editor = inject(ActionEditorStore);
  readonly field = input.required<keyof EditorFields>();

  protected readonly error = computed(() => this.editor.errors()[this.field()] ?? null);
  protected readonly warning = computed(() => this.editor.warnings()[this.field()] ?? null);
}
