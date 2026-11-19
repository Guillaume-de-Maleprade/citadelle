import { Component, ElementRef, inject, signal } from '@angular/core';

import { ActionLayout } from '../commands/commands';
import { Icon } from '../icon/icon';
import { actionIcon } from '../icon/action-face';
import { ActionFace } from '../icon/action-face-view';
import { ICON_NAMES } from '../icon/icon-set';
import { ActionEditorStore } from './action-editor-store';
import { FieldNote } from './field-note';

/** The layout toggle's three choices, as the button would show them. */
const LAYOUTS: readonly { layout: ActionLayout; title: string }[] = [
  { layout: 'icon-left', title: 'Icon left' },
  { layout: 'icon-right', title: 'Icon right' },
  { layout: 'icon-only', title: 'Icon only' },
];

/**
 * The editor's Icon field (spec §33.2): a button showing the current icon
 * that opens a grid of every icon plus "none", and beside it the 3-way
 * layout toggle drawn with the action's own icon and label.
 */
@Component({
  selector: 'app-icon-field',
  imports: [Icon, ActionFace, FieldNote],
  host: {
    '(document:pointerdown)': 'onPointerDown($event)',
    '(keydown.escape)': 'closeGrid($event)',
  },
  styleUrl: './editor-controls.css',
  template: `
    @if (editor.fields(); as fields) {
      <span class="caption">Icon</span>
      <span class="row">
        <button
          type="button"
          class="icon-button"
          aria-haspopup="true"
          [attr.aria-expanded]="open()"
          [title]="fields.icon || 'No icon'"
          (click)="open.set(!open())"
        >
          <app-icon [name]="shown(fields)" [class.none]="!fields.icon" />
        </button>
        <span class="layout" role="group" aria-label="Layout">
          @for (choice of layouts; track choice.layout) {
            <button
              type="button"
              class="small"
              [title]="choice.title"
              [attr.aria-pressed]="fields.layout === choice.layout"
              (click)="editor.update({ layout: choice.layout })"
            >
              <app-action-face
                [action]="{ icon: fields.icon, label: fields.label || 'Label', layout: choice.layout }"
              />
            </button>
          }
        </span>
      </span>
      @if (open()) {
        <div class="icon-grid" role="listbox" aria-label="Icons">
          <button
            type="button"
            title="No icon"
            role="option"
            [attr.aria-selected]="!fields.icon"
            (click)="pick('')"
          >
            <span class="none-tile" aria-hidden="true">∅</span>
          </button>
          @for (icon of icons; track icon) {
            <button
              type="button"
              role="option"
              [title]="icon"
              [attr.aria-selected]="fields.icon === icon"
              (click)="pick(icon)"
            >
              <app-icon [name]="icon" />
            </button>
          }
        </div>
      }
      <app-field-note field="icon" />
      <app-field-note field="layout" />
    }
  `,
  styles: `
    :host {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 3px;
      margin-top: 10px;
    }
    .icon-button {
      padding: 5px 8px;
    }
    .none {
      opacity: 0.35;
    }
    .layout {
      display: inline-flex;
      gap: 2px;
    }
    .layout ::ng-deep .face-label {
      max-width: 72px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .icon-grid {
      position: absolute;
      top: 100%;
      left: 0;
      z-index: 5;
      display: grid;
      grid-template-columns: repeat(8, 32px);
      gap: 2px;
      padding: 6px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .icon-grid button {
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border-color: transparent;
      background: transparent;
    }
    .icon-grid button[aria-selected='true'] {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .none-tile {
      color: var(--muted);
    }
  `,
})
export class IconField {
  protected readonly editor = inject(ActionEditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly icons = ICON_NAMES;
  protected readonly layouts = LAYOUTS;
  protected readonly open = signal(false);

  /** The icon the button shows: the play triangle when there is none. */
  protected readonly shown = actionIcon;

  protected pick(icon: string): void {
    this.editor.update({ icon });
    this.open.set(false);
  }

  protected onPointerDown(event: PointerEvent): void {
    if (this.open() && !(event.target instanceof Node && this.host.contains(event.target))) {
      this.open.set(false);
    }
  }

  /** Esc closes the grid without closing the editor. */
  protected closeGrid(event: Event): void {
    if (!this.open()) return;
    event.preventDefault();
    this.open.set(false);
  }
}
