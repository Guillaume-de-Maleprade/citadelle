import { Component, ElementRef, afterRenderEffect, computed, inject } from '@angular/core';

import { Commands, Place } from '../commands/commands';
import { Icon } from '../icon/icon';
import { RunStore } from '../runs/run-store';
import { ActionEditorStore } from './action-editor-store';
import { ActionHistory } from './action-history';
import { FORM_FIELDS, PLACES } from './action-form';
import { CommandField } from './command-field';
import { FieldNote } from './field-note';
import { eventChecked, eventValue } from './field-events';
import { InputsTable } from './inputs-table';
import { MoreFields } from './more-fields';

const LAYER_TAGS = { builtIn: 'Built-in', user: 'User file', repo: 'Repo file' } as const;

/**
 * The action editor (spec §33.2): a modal dialog over the window with every
 * field of one action, its preview for the selection it opened on, Test,
 * and the History of its config changes.
 */
@Component({
  selector: 'app-action-editor',
  imports: [Icon, ActionHistory, CommandField, FieldNote, InputsTable, MoreFields],
  templateUrl: './action-editor.html',
  styleUrls: ['./editor-controls.css', './action-editor.css'],
})
export class ActionEditor {
  protected readonly editor = inject(ActionEditorStore);
  private readonly commands = inject(Commands);
  private readonly runs = inject(RunStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly places = PLACES;
  protected readonly value = eventValue;
  protected readonly checked = eventChecked;

  /** Errors under a key that is no form field, so none shows them next to it. */
  protected readonly otherErrors = computed(() =>
    Object.keys(this.editor.errors()).filter(
      (key) => !(FORM_FIELDS as readonly string[]).includes(key),
    ),
  );

  constructor() {
    let opened = false;
    afterRenderEffect(() => {
      const open = this.editor.isOpen();
      if (open && !opened) this.host.querySelector<HTMLElement>('.label-input')?.focus();
      opened = open;
    });
  }

  protected layerTag(layer: keyof typeof LAYER_TAGS): string {
    return LAYER_TAGS[layer];
  }

  protected gap(place: Place): string | null {
    return this.editor.view()?.alwaysGreyed.find((gap) => gap.place === place)?.variable ?? null;
  }

  protected togglePlace(place: Place, on: boolean): void {
    const form = this.editor.form();
    if (!form) return;
    this.editor.update({
      places: PLACES.filter((p) => (p === place ? on : form.places.includes(p))),
    });
  }

  protected openFile(): void {
    const original = this.editor.original();
    if (original)
      void this.commands
        .openConfigFile(original.id)
        .catch((error) => this.runs.notify(String(error)));
  }
}
