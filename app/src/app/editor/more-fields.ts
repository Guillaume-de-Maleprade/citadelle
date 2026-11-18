import { Component, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { ICON_NAMES, IconName, isIconName } from '../icon/icon-set';
import { ActionEditorStore } from './action-editor-store';
import { shortcutOf } from './editor-fields';
import { FieldNote } from './field-note';
import { eventChecked, eventValue } from './field-events';

/**
 * The editor's More section (spec §33.2 item 9): Confirm, Icon, Shortcut,
 * Output, Timeout, AI action and Enabled.
 */
@Component({
  selector: 'app-more-fields',
  imports: [Icon, FieldNote],
  templateUrl: './more-fields.html',
  styleUrl: './editor-controls.css',
  styles: `
    .more {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0 16px;
    }
    .flags {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
    }
  `,
})
export class MoreFields {
  protected readonly editor = inject(ActionEditorStore);
  protected readonly value = eventValue;
  protected readonly checked = eventChecked;
  protected readonly icons = ICON_NAMES;

  protected setConfirm(kind: string): void {
    const confirm = this.editor.fields()?.confirm;
    this.editor.update({
      confirm:
        kind === 'message'
          ? {
              kind: 'message',
              message: confirm?.kind === 'message' ? confirm.message : 'Are you sure?',
            }
          : kind === 'yes'
            ? { kind: 'yes' }
            : { kind: 'no' },
    });
  }

  protected timeout(text: string): number | null {
    return text.trim() === '' ? null : Math.trunc(Number(text));
  }

  protected record(event: KeyboardEvent): void {
    if (event.key === 'Tab' || event.key === 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const shortcut = shortcutOf(event);
    if (shortcut !== null) this.editor.update({ shortcut });
  }

  protected iconName(name: string): IconName {
    return isIconName(name) ? name : 'run';
  }
}
