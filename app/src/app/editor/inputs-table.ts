import { Component, inject } from '@angular/core';

import { FormInput } from '../commands/commands';
import { Icon } from '../icon/icon';
import { ActionEditorStore } from './action-editor-store';
import { blankInput } from './action-form';
import { FieldNote } from './field-note';
import { eventChecked, eventValue } from './field-events';

/**
 * The editor's Inputs table (spec §33.2 item 8): name, type, title and
 * default per input; a checkbox's value, a choice's options row.
 */
@Component({
  selector: 'app-inputs-table',
  imports: [Icon, FieldNote],
  templateUrl: './inputs-table.html',
  styleUrl: './editor-controls.css',
  styles: `
    .inputs {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .inputs th {
      font-weight: 500;
      text-align: left;
      color: var(--muted);
    }
    .inputs td,
    .inputs th {
      padding: 3px 4px;
    }
    .add {
      margin-top: 6px;
    }
  `,
})
export class InputsTable {
  protected readonly editor = inject(ActionEditorStore);
  protected readonly value = eventValue;
  protected readonly checked = eventChecked;
  protected readonly types = ['text', 'choice', 'checkbox', 'branch'] as const;

  protected set(index: number, changes: Partial<FormInput>): void {
    this.setInputs((inputs) =>
      inputs.map((input, i) => (i === index ? { ...input, ...changes } : input)),
    );
  }

  protected add(): void {
    this.setInputs((inputs) => [...inputs, blankInput()]);
  }

  protected remove(index: number): void {
    this.setInputs((inputs) => inputs.filter((_, i) => i !== index));
  }

  protected options(text: string): string[] {
    return text.split('|').map((option) => option.trim());
  }

  private setInputs(change: (inputs: FormInput[]) => FormInput[]): void {
    const form = this.editor.form();
    if (form) this.editor.update({ inputs: change(form.inputs) });
  }
}
