import { Component, ElementRef, afterRenderEffect, computed, inject } from '@angular/core';
import { isTextField } from '../keyboard/keymap';

import { FileDiff, Zone, ZoneFile } from '../commands/commands';
import { DiffColumn, DiffPane } from '../diff/diff-pane';
import { DiffViewToggle } from '../diff/diff-view-toggle';
import { WrapToggle } from '../diff/wrap-toggle';
import { FileDiffCard } from '../diff/file-diff';
import { Divider } from '../divider/divider';
import { StatsChip } from '../diff/stats-chip';
import { Icon } from '../icon/icon';
import { LayoutStore } from '../layout-store';
import { MenuStore } from '../menus/menu-store';
import { wantsNativeMenu } from '../menus/native-menu';
import { zoneFiles } from './zones-state';
import { ZonesStore } from './zones-store';

/** The Unstaged | Staged divider's name in app state, and its default share. */
const ZONES_DIVIDER = 'zones';
const ZONES_DEFAULT = 0.5;

interface ZoneView {
  zone: Zone;
  name: string;
  files: ZoneFile[];
  /** What the header counts: Unstaged's files include the conflicted ones. */
  counted: FileDiff[];
  expanded: boolean;
  all: string;
  empty: string;
}

/**
 * The working-directory changes pane (spec §16): the Unstaged and Staged
 * zones, stacked, with a divider between them.
 */
@Component({
  selector: 'app-zones-pane',
  providers: [DiffPane],
  imports: [DiffColumn, DiffViewToggle, FileDiffCard, Divider, Icon, StatsChip, WrapToggle],
  host: {
    'data-ui': 'changes',
    tabindex: '-1',
    'aria-label': 'Working-directory changes',
    '(document:pointerup)': 'endDrag()',
    '(document:pointercancel)': 'endDrag()',
    '(contextmenu)': 'onBackgroundMenu($event)',
    '(keydown)': 'onKey($event)',
    '(pointerdown)': 'focusPane($event)',
  },
  template: `
    <header class="pane-head">
      <h2>Changes</h2>
      <span class="view-toggles">
        <app-wrap-toggle />
        <app-diff-view-toggle />
      </span>
    </header>
    <div class="zones">
      @for (view of views(); track view.zone; let first = $first) {
        @if (!first && zones.dividerShown()) {
          <app-divider
            axis="y"
            (move)="layout.previewShare(ZONES_DIVIDER, $event)"
            (release)="layout.setShare(ZONES_DIVIDER, $event)"
            (reset)="layout.resetShare(ZONES_DIVIDER)"
          />
        }
        <section
          class="zone"
          data-ui="zone"
          [class.zone-active]="zones.activeZone() === view.zone"
          [attr.data-ui-collapsed]="view.expanded ? null : ''"
          [attr.data-zone]="view.zone"
          (pointerdown)="zones.activeZone.set(view.zone)"
          [attr.aria-label]="view.name"
          [style.flex]="zoneFlex(view, first)"
        >
          <header
            class="zone-head"
            [attr.aria-expanded]="view.expanded"
            (click)="onZoneHead($event, view.zone)"
          >
            <app-icon class="chev" name="chevron-down" [class.closed]="!view.expanded" />
            <span class="zone-name">{{ view.name }}</span>
            <app-stats-chip class="stats" [files]="view.counted" />
            <button
              class="all"
              type="button"
              [disabled]="view.files.length === 0"
              (click)="view.zone === 'unstaged' ? zones.stageAll() : zones.unstageAll()"
            >
              <app-icon [name]="view.zone === 'unstaged' ? 'plus' : 'minus'" />
              {{ view.all }}
            </button>
          </header>
          @if (view.expanded) {
            <div class="files" appDiffColumn>
              @if (view.zone === 'unstaged' && zones.changes()?.conflicted?.length) {
                <section class="conflicted" aria-label="Conflicted files">
                  <header class="conflicted-head">
                    <strong>Conflicted</strong>
                    <span>{{ zones.changes()!.conflicted.length }}</span>
                    <small>Hunk and line staging off</small>
                  </header>
                  @for (file of zones.changes()!.conflicted; track file.path) {
                    <app-file-diff
                      [file]="file"
                      [conflicts]="file.conflicts"
                      (openFile)="zones.openFile(file.path)"
                      (markResolved)="zones.markResolved(file.path)"
                    />
                  }
                </section>
              }
              @for (file of view.files; track file.path) {
                <app-file-diff
                  [file]="file"
                  [zone]="view.zone"
                  [untracked]="file.untracked"
                  [selected]="isSelected(view.zone, file.path)"
                  [pickedLines]="pickedLines(view.zone, file.path)"
                  [focusedHunk]="
                    zones.activeZone() === view.zone &&
                    zones.focused()[view.zone]?.path === file.path
                      ? zones.focused()[view.zone]!.hunk
                      : null
                  "
                  (hunkFocus)="zones.focusHunk(view.zone, { path: file.path, hunk: $event }, false)"
                  (headerClick)="
                    zones.clickFile(view.zone, file.path, {
                      ctrl: $event.ctrlKey || $event.metaKey,
                      shift: $event.shiftKey,
                    })
                  "
                  (headerMenu)="onFileMenu($event, view.zone, file)"
                  (fileAction)="zones.moveFile(view.zone, file)"
                  (hunkAction)="zones.moveHunk(view.zone, file, $event)"
                  (fileDiscard)="zones.discardFile(file)"
                  (hunkDiscard)="zones.discardHunk(file, $event)"
                  (linePress)="
                    dragging = true;
                    zones.pressLine(view.zone, file, $event.at, $event.shift, $event.side)
                  "
                  (lineDrag)="dragging && zones.dragLine(view.zone, file, $event)"
                />
              } @empty {
                <!-- Conflicted files fill Unstaged: no "Nothing to stage" under them. -->
                @if (!zones.changes()?.conflicted?.length || view.zone !== 'unstaged') {
                  <p class="empty">{{ zones.changes() ? view.empty : 'Reading changes…' }}</p>
                }
              }
            </div>
          }
        </section>
      } @empty {
        <p class="empty no-changes">No changes</p>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      outline: none;
    }
    .pane-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 28px;
      flex: none;
      padding: 0 8px;
    }
    h2 {
      margin: 0;
      font-size: 13px;
    }
    .view-toggles {
      display: inline-flex;
      gap: 4px;
    }
    .zones {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: var(--gap);
      padding: 0 var(--gap) var(--gap);
    }
    .zone {
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
    }
    .zone-head {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      flex: none;
      padding: 0 8px;
      cursor: pointer;
      user-select: none;
    }
    .zone-head:hover {
      background: var(--panel2);
    }
    .zone:not([data-ui-collapsed]) .zone-head {
      border-bottom: 1px solid var(--line);
    }
    .chev {
      color: var(--muted);
      transition: transform 0.12s;
    }
    .chev.closed {
      transform: rotate(-90deg);
    }
    :host(:focus-within) .zone-active {
      border-color: var(--accent);
    }
    .zone-name {
      font-weight: 600;
    }
    .stats {
      flex: 1;
    }
    /* Stage all / Unstage all keep their border (spec §16). */
    .all {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 20px;
      padding: 0 7px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
      color: var(--text);
      font: 12px var(--font);
      cursor: pointer;
    }
    .all:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .files {
      flex: 1;
      min-height: 0;
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: var(--gap);
      padding: var(--gap);
    }
    .conflicted {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
    }
    .conflicted-head {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      color: var(--warn);
      padding: 6px;
      background: var(--warn-soft);
      border-radius: 6px;
    }
    .conflicted-head small {
      color: var(--muted);
    }
    .empty {
      margin: 24px auto;
      color: var(--muted);
    }
  `,
})
export class ZonesPane {
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private scrollFocus = false;
  protected readonly zones = inject(ZonesStore);
  protected readonly layout = inject(LayoutStore);
  private readonly menus = inject(MenuStore);
  protected readonly ZONES_DIVIDER = ZONES_DIVIDER;
  /** True while a gutter drag is picking lines. */
  protected dragging = false;

  constructor() {
    afterRenderEffect(() => {
      const focused = this.zones.focused()[this.zones.activeZone()];
      if (!focused || !this.scrollFocus) return;
      this.scrollFocus = false;
      this.host
        .querySelector(`[data-zone="${this.zones.activeZone()}"] [data-focused-hunk="true"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
  }
  protected focusPane(event: PointerEvent): void {
    if (
      event.target instanceof Element &&
      event.target.closest('button, input, textarea, select, a')
    )
      return;
    this.host.focus({ preventScroll: true });
  }
  protected onKey(event: KeyboardEvent): void {
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.isComposing ||
      isTextField(event.target)
    )
      return;
    this.scrollFocus = ['ArrowDown', 'ArrowUp', 'j', 'J', 'k', 'K', 'Tab'].includes(event.key);
    if (this.zones.key(event.key, event.shiftKey)) {
      event.preventDefault();
      this.host.focus({ preventScroll: true });
    }
  }

  protected endDrag(): void {
    this.dragging = false;
    this.zones.endDrag();
  }

  /** A click on a zone header toggles the zone; its buttons do not. */
  protected onZoneHead(event: MouseEvent, zone: Zone): void {
    if (event.target instanceof Element && event.target.closest('button')) return;
    this.zones.toggleZone(zone);
  }

  /**
   * The first zone keeps its saved share while the divider shows; otherwise
   * an expanded zone takes the free height and a collapsed one its header.
   */
  protected zoneFlex(view: ZoneView, first: boolean): string {
    if (!view.expanded) return '0 0 auto';
    return first && this.zones.dividerShown() ? '0 0 ' + this.share() * 100 + '%' : '1 1 0';
  }

  protected readonly share = computed(() => this.layout.share(ZONES_DIVIDER, ZONES_DEFAULT));
  protected readonly views = computed((): ZoneView[] => {
    const changes = this.zones.changes();
    const expanded = this.zones.expanded();
    const views: ZoneView[] = [
      {
        zone: 'unstaged',
        name: 'Unstaged',
        files: changes?.unstaged ?? [],
        counted: zoneFiles(changes, 'unstaged'),
        expanded: expanded.unstaged,
        all: 'Stage all',
        empty: 'Nothing to stage',
      },
      {
        zone: 'staged',
        name: 'Staged',
        files: changes?.staged ?? [],
        counted: zoneFiles(changes, 'staged'),
        expanded: expanded.staged,
        all: 'Unstage all',
        empty: 'Nothing staged',
      },
    ];
    // A zone with no files takes no space (spec §16.1).
    return views.filter((view) => this.zones.shown()[view.zone]);
  });

  /**
   * A file's context menu (spec §16.3): the built-in Stage/Unstage first,
   * then the `file` actions for the zone's selected files.
   */
  protected onFileMenu(event: MouseEvent, zone: Zone, file: ZoneFile): void {
    const files = this.zones.menuFiles(zone, file.path);
    const label = zone === 'unstaged' ? 'Stage file' : 'Unstage file';
    const entries = [{ label, run: () => void this.zones.moveFile(zone, file) }];
    void this.menus.open(
      { x: event.clientX, y: event.clientY },
      'file',
      { kind: 'files', files, sha: null },
      entries,
    );
  }

  /** The changes pane's background menu: the `working` place (spec §6.2). */
  protected onBackgroundMenu(event: MouseEvent): void {
    if (wantsNativeMenu(event)) return;
    event.preventDefault();
    if (event.target instanceof Element && event.target.closest('app-file-diff')) return;
    void this.menus.open({ x: event.clientX, y: event.clientY }, 'working', { kind: 'nothing' });
  }

  protected isSelected(zone: Zone, path: string): boolean {
    const files = this.zones.files();
    return files.zone === zone && files.paths.has(path);
  }

  protected pickedLines(zone: Zone, path: string): ReadonlySet<string> | null {
    const lines = this.zones.lines();
    return lines && lines.zone === zone && lines.path === path ? lines.lines : null;
  }
}
