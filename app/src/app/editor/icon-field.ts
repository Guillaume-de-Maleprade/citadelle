import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
} from '@angular/core';

import { ActionLayout } from '../commands/commands';
import { Icon } from '../icon/icon';
import { actionIcon } from '../icon/action-face';
import { ActionFace } from '../icon/action-face-view';
import { iconsMatching } from '../icon/icon-set';
import { placeBelow } from '../tooltip/place';
import { Tooltip } from '../tooltip/tooltip';
import { ActionEditorStore } from './action-editor-store';
import { FieldNote } from './field-note';

/** The layout toggle's three choices, as the button would show them. */
const LAYOUTS: readonly { layout: ActionLayout; title: string }[] = [
  { layout: 'icon-left', title: 'Icon left' },
  { layout: 'icon-right', title: 'Icon right' },
  { layout: 'icon-only', title: 'Icon only' },
];

/** The "none" tile's name, which the search also finds. */
const NONE = 'No icon';

/**
 * The editor's Icon field (spec §33.2): a button showing the current icon
 * that opens a popover with a search box and a grid of every icon plus
 * "none", and beside it the 3-way layout toggle drawn with the action's own
 * icon and label. The popover floats over the window, so the dialog never
 * clips it.
 */
@Component({
  selector: 'app-icon-field',
  imports: [Icon, ActionFace, FieldNote, Tooltip],
  host: {
    '(document:pointerdown)': 'onPointerDown($event)',
    '(window:resize)': 'close()',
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
          aria-haspopup="listbox"
          [attr.aria-expanded]="open()"
          [appTooltip]="fields.icon || 'No icon'"
          (click)="toggle()"
        >
          <app-icon [name]="shown(fields)" [class.none]="!fields.icon" />
        </button>
        <span class="layout" role="group" aria-label="Layout">
          @for (choice of layouts; track choice.layout) {
            <button
              type="button"
              class="small"
              [attr.aria-label]="choice.title"
              [appTooltip]="choice.title"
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
        <div class="icon-popover" [style.left.px]="at().x" [style.top.px]="at().y">
          <input
            class="search"
            placeholder="Search icons"
            aria-label="Search icons"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            (keydown.enter)="$event.preventDefault(); pickFirst()"
          />
          <div class="icon-grid" role="listbox" aria-label="Icons">
            @if (showNone()) {
              <button
                type="button"
                role="option"
                [attr.aria-label]="none"
                [attr.aria-selected]="!fields.icon"
                (pointerenter)="hovered.set(none)"
                (click)="pick('')"
              >
                <span class="none-tile" aria-hidden="true">∅</span>
              </button>
            }
            @for (icon of matches(); track icon) {
              <button
                type="button"
                role="option"
                [attr.aria-label]="icon"
                [attr.aria-selected]="fields.icon === icon"
                (pointerenter)="hovered.set(icon)"
                (click)="pick(icon)"
              >
                <app-icon [name]="icon" />
              </button>
            } @empty {
              @if (!showNone()) {
                <span class="empty">No icon matches</span>
              }
            }
          </div>
          <div class="name">{{ hovered() ?? (fields.icon || none) }}</div>
        </div>
      }
      <app-field-note field="icon" />
      <app-field-note field="layout" />
    }
  `,
  styles: `
    :host {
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
    .icon-popover {
      position: fixed;
      z-index: 30;
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 304px;
      padding: 8px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .icon-grid {
      display: grid;
      grid-template-columns: repeat(8, 34px);
      gap: 2px;
      max-height: 240px;
      overflow-y: auto;
    }
    .icon-grid button {
      justify-content: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border-color: transparent;
      background: transparent;
    }
    .icon-grid button:hover {
      background: var(--panel2);
    }
    .icon-grid button[aria-selected='true'] {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .none-tile,
    .empty,
    .name {
      color: var(--muted);
    }
    .empty {
      grid-column: 1 / -1;
      padding: 6px 2px;
      font-size: 12px;
    }
    .name {
      min-height: 16px;
      font: 11px var(--mono);
    }
  `,
})
export class IconField {
  protected readonly editor = inject(ActionEditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly layouts = LAYOUTS;
  protected readonly none = NONE;
  protected readonly open = signal(false);
  protected readonly query = signal('');
  protected readonly hovered = signal<string | null>(null);
  protected readonly at = signal({ x: -9999, y: -9999 });

  protected readonly matches = computed(() => iconsMatching(this.query()));
  protected readonly showNone = computed(() => {
    const words = this.query().trim().toLowerCase();
    return !words || NONE.toLowerCase().includes(words);
  });

  /** The icon the button shows: the play triangle when there is none. */
  protected readonly shown = actionIcon;

  constructor() {
    // Scrolling the dialog (or anything else) would leave the popover behind.
    const onScroll = () => this.close();
    document.addEventListener('scroll', onScroll, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', onScroll, true));
    afterRenderEffect(() => {
      if (!this.open()) return;
      const button = this.host.querySelector<HTMLElement>('.icon-button');
      const popover = this.host.querySelector<HTMLElement>('.icon-popover');
      if (!button || !popover) return;
      const next = placeBelow(
        button.getBoundingClientRect(),
        { width: popover.offsetWidth, height: popover.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      const current = this.at();
      if (current.x !== next.x || current.y !== next.y) this.at.set(next);
    });
    let focused = false;
    afterRenderEffect(() => {
      const open = this.open();
      if (open && !focused) this.host.querySelector<HTMLInputElement>('.search')?.focus();
      focused = open;
    });
  }

  protected toggle(): void {
    if (this.open()) return this.close();
    this.query.set('');
    this.hovered.set(null);
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
  }

  protected pick(icon: string): void {
    this.editor.update({ icon });
    this.close();
  }

  /** Enter in the search box picks the first tile it shows. */
  protected pickFirst(): void {
    if (this.showNone()) return this.pick('');
    const first = this.matches()[0];
    if (first) this.pick(first);
  }

  protected onPointerDown(event: PointerEvent): void {
    if (this.open() && !(event.target instanceof Node && this.host.contains(event.target))) {
      this.close();
    }
  }

  /** Esc closes the popover without closing the editor. */
  protected closeGrid(event: Event): void {
    if (!this.open()) return;
    event.preventDefault();
    this.close();
  }
}
