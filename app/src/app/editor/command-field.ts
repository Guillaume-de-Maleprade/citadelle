import { Component, computed, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { selectionHeader } from '../palette/palette-list';
import { outcomeText } from '../runs/run-store';
import { ActionEditorStore } from './action-editor-store';
import { VARIABLES, insertToken } from './editor-fields';
import { FieldNote } from './field-note';
import { eventValue } from './field-events';
import { Tooltip } from '../tooltip/tooltip';

/** The Test output shows at most this many lines; the Run log keeps them all. */
const TEST_LINES = 200;

/**
 * The editor's Command and Preview (spec §33.2 items 5 and 6): the command
 * with its variable chips, the command resolved for the selection the dialog
 * opened on, and Test with its output.
 */
@Component({
  selector: 'app-command-field',
  imports: [Icon, FieldNote, Tooltip],
  templateUrl: './command-field.html',
  styleUrls: ['./editor-controls.css', './command-field.css'],
})
export class CommandField {
  protected readonly editor = inject(ActionEditorStore);
  protected readonly value = eventValue;

  protected readonly chips = computed(() => [
    ...VARIABLES,
    ...(this.editor
      .fields()
      ?.inputs.map((input) => input.name)
      .filter(Boolean) ?? []),
  ]);
  protected readonly selectionText = computed(() => {
    const selection = this.editor.selection();
    return selection ? selectionHeader(selection) : '';
  });
  protected readonly testLines = computed(() => {
    const run = this.editor.testRun();
    if (!run) return '';
    const lines = run.lines.slice(-TEST_LINES).map((line) => line.text);
    return lines.length ? lines.join('\n') + '\n' : '';
  });

  protected struck(name: string): boolean {
    return this.editor.view()?.unfillable.includes(name) ?? false;
  }

  protected insert(textarea: HTMLTextAreaElement, name: string): void {
    const { text, caret } = insertToken(
      textarea.value,
      textarea.selectionStart,
      textarea.selectionEnd,
      name,
    );
    this.editor.update({ command: text });
    textarea.value = text;
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
  }

  protected outcome(outcome: Parameters<typeof outcomeText>[0]): string {
    return outcomeText(outcome);
  }
}
