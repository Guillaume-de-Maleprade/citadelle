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
import {
  PACK_NAMES,
  PACK_TITLES,
  PackName,
  isPackName,
  loadedPack,
  packIconsMatching,
  splitIcon,
} from '../icon/icon-pack';
import { iconsMatching } from '../icon/built-in-icons';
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

/** The popover's tabs: the client's own icons, then each icon pack. */
type Tab = 'citadelle' | PackName;
const TABS: readonly { id: Tab; title: string }[] = [
  { id: 'citadelle', title: 'Citadelle' },
  ...PACK_NAMES.map((pack) => ({ id: pack, title: PACK_TITLES[pack] })),
];

/** One grid tile: the name it shows and the `icon =` value it picks. */
interface Tile {
  name: string;
  value: string;
}

/**
 * The editor's Icon field (spec §33.2): a button showing the current icon
 * that opens a popover with one tab per icon source (the client's own icons
 * plus "none", then each icon pack), a search box over the open tab, and a
 * grid of its icons; beside it the 3-way layout toggle drawn with the action's own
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
                [action]="{
                  icon: fields.icon,
                  label: fields.label || 'Label',
                  layout: choice.layout,
                }"
              />
            </button>
          }
        </span>
      </span>
      @if (open()) {
        <div class="icon-popover" [style.left.px]="at().x" [style.top.px]="at().y">
          <div class="tabs" role="tablist" aria-label="Icon source">
            @for (choice of tabs; track choice.id) {
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="tab() === choice.id"
                (click)="openTab(choice.id)"
              >
                {{ choice.title }}
              </button>
            }
          </div>
          <input
            class="search"
            placeholder="Search icons"
            aria-label="Search icons"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            (keydown.enter)="$event.preventDefault(); pickFirst()"
          />
          <div
            class="icon-grid"
            role="listbox"
            aria-label="Icons"
            [class.pack]="tab() !== 'citadelle'"
          >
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
            @for (tile of tiles(); track tile.value) {
              <button
                type="button"
                role="option"
                [attr.aria-label]="tile.name"
                [attr.aria-selected]="selected() === tile.value"
                (pointerenter)="hovered.set(tile.value)"
                (click)="pick(tile.value)"
              >
                <app-icon [name]="tile.value" />
              </button>
            } @empty {
              @if (!showNone()) {
                <span class="empty">{{ loading() ? 'Loading icons…' : 'No icon matches' }}</span>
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
      width: 320px;
      padding: 8px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .tabs {
      display: flex;
      gap: 2px;
    }
    .tabs button {
      padding: 3px 10px;
      border-color: transparent;
      background: transparent;
    }
    .tabs button[aria-selected='true'] {
      border-color: var(--line);
      background: var(--panel2);
    }
    .icon-grid {
      display: grid;
      grid-template-columns: repeat(8, 34px);
      gap: 2px;
      max-height: 240px;
      overflow-x: hidden;
      overflow-y: auto;
      /* The same 8 columns whether or not the tab scrolls. */
      scrollbar-gutter: stable;
    }
    .icon-grid button {
      justify-content: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border-color: transparent;
      background: transparent;
    }
    /* A pack has thousands of tiles: skip drawing the ones off-screen. */
    .icon-grid.pack button {
      content-visibility: auto;
      contain-intrinsic-size: 34px 34px;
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
  protected readonly tabs = TABS;
  protected readonly none = NONE;
  protected readonly open = signal(false);
  protected readonly tab = signal<Tab>('citadelle');
  protected readonly query = signal('');
  protected readonly hovered = signal<string | null>(null);
  protected readonly at = signal({ x: -9999, y: -9999 });

  /** The open tab's icons matching the search; empty while a pack loads. */
  protected readonly tiles = computed<readonly Tile[]>(() => {
    const tab = this.tab();
    if (tab === 'citadelle')
      return iconsMatching(this.query()).map((name) => ({ name, value: name }));
    const pack = loadedPack(tab);
    if (!pack) return [];
    return packIconsMatching(pack, this.query()).map((name) => ({ name, value: `${tab}:${name}` }));
  });
  protected readonly loading = computed(
    () => this.tab() !== 'citadelle' && !loadedPack(this.tab() as PackName),
  );
  protected readonly showNone = computed(() => {
    if (this.tab() !== 'citadelle') return false;
    const words = this.query().trim().toLowerCase();
    return !words || NONE.toLowerCase().includes(words);
  });

  /** The current icon as the tile that picks it: an alias reads as its current name. */
  protected readonly selected = computed(() => {
    const icon = this.editor.fields()?.icon ?? '';
    const { pack, name } = splitIcon(icon);
    if (pack === null || !isPackName(pack)) return icon;
    return `${pack}:${loadedPack(pack)?.current(name) ?? name}`;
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
    const { pack } = splitIcon(this.editor.fields()?.icon ?? '');
    this.tab.set(pack !== null && isPackName(pack) ? pack : 'citadelle');
    this.query.set('');
    this.hovered.set(null);
    this.open.set(true);
  }

  /** Switches tab, keeping the search, which then covers the new tab. */
  protected openTab(tab: Tab): void {
    this.tab.set(tab);
    this.hovered.set(null);
    this.host.querySelector<HTMLInputElement>('.search')?.focus();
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
    const first = this.tiles()[0];
    if (first) this.pick(first.value);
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
