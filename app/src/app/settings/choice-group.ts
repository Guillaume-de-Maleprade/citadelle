import { Component, ElementRef, computed, inject, input, output } from '@angular/core';
import { stepIndex } from './settings-sections';

/** One choice of a setting: the value saved and its label. */
export interface Choice<T extends string = string> {
  value: T;
  label: string;
}

/** A setting's choices, one per value, in the order the labels are written. */
export function choices<T extends string>(labels: Record<T, string>): Choice<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

/**
 * A choice group in Settings (spec §27): a radio group with one Tab stop;
 * ←/→ (and ↑/↓) pick the next or previous choice, wrapping.
 */
@Component({
  selector: 'app-choice-group',
  template: `
    <div
      class="choices"
      role="radiogroup"
      [attr.aria-label]="label()"
      [attr.aria-disabled]="disabled() || null"
    >
      @for (choice of choices(); track choice.value) {
        <button
          type="button"
          role="radio"
          [attr.aria-checked]="choice.value === value()"
          [tabIndex]="$index === tabStop() ? 0 : -1"
          [disabled]="disabled()"
          (click)="pick.emit(choice.value)"
          (keydown)="step($event, $index)"
        >
          {{ choice.label }}
        </button>
      }
    </div>
  `,
  styles: `
    .choices {
      display: inline-flex;
      flex: none;
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--line);
      border-radius: 7px;
      background: var(--panel2);
    }
    button {
      padding: 3px 10px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: var(--muted);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    button:hover {
      color: var(--text);
    }
    button[aria-checked='true'] {
      background: var(--panel);
      color: var(--text);
      box-shadow: 0 0 0 1px var(--accent);
      font-weight: 550;
    }
    .choices[aria-disabled='true'] {
      opacity: 0.5;
    }
    button:disabled {
      cursor: default;
    }
  `,
})
export class ChoiceGroup {
  /** The group's accessible name: the setting's name. */
  readonly label = input.required<string>();
  readonly choices = input.required<readonly Choice[]>();
  readonly value = input.required<string>();
  readonly disabled = input(false);
  /** A choice picked by click or arrow key. */
  readonly pick = output<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** The one choice Tab reaches: the current one, else the first. */
  protected readonly tabStop = computed(() =>
    Math.max(
      0,
      this.choices().findIndex((choice) => choice.value === this.value()),
    ),
  );

  protected step(event: KeyboardEvent, index: number): void {
    const next = stepIndex(event.key, index, this.choices().length, 'both');
    if (next === null) return;
    event.preventDefault();
    this.pick.emit(this.choices()[next].value);
    this.host.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
  }
}
