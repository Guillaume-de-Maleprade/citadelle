import { Component, ElementRef, afterRenderEffect, inject, signal } from '@angular/core';
import { DiffView, GraphGlow, GraphWidth, TimeFormat } from '../commands/commands';
import { Icon } from '../icon/icon';
import { SnippetReference } from '../snippets/snippet-reference';
import { SettingsDialogStore } from './settings-dialog-store';
import { Tooltip } from '../tooltip/tooltip';

/** The actions list (§26, picking opens the action editor §33.1) and the minimal Settings dialog (§27). */
@Component({
  selector: 'app-settings-dialog',
  imports: [Icon, SnippetReference, Tooltip],
  template: `
    @if (store.hooks.dialog(); as kind) {
      <dialog
        [attr.data-ui]="kind === 'actions' ? 'actions-list' : 'settings-dialog'"
        [class.actions-dialog]="kind === 'actions'"
        [attr.aria-label]="kind === 'actions' ? 'Actions list' : 'Settings'"
        (cancel)="$event.preventDefault(); store.hooks.closeDialog()"
      >
        <header>
          <h2>{{ kind === 'actions' ? 'Actions list' : 'Settings' }}</h2>
          <button
            type="button"
            class="close"
            aria-label="Close dialog"
            (click)="store.hooks.closeDialog()"
          >
            <app-icon name="x" />
          </button>
        </header>
        @if (kind === 'actions') {
          <div class="list-tools">
            <input
              class="filter"
              type="search"
              aria-label="Filter actions"
              placeholder="Filter by label or description…"
              [value]="store.query()"
              (input)="store.query.set($any($event.target).value)"
            />
            <button type="button" class="new-action" (click)="store.newAction()">
              <app-icon name="pencil" /> New action
            </button>
          </div>
          <nav class="actions-body" aria-label="Actions by layer">
            @for (group of store.groups(); track group.label) {
              <h3>{{ group.label }}</h3>
              @for (row of group.rows; track row.action.id) {
                <button
                  type="button"
                  class="action-row"
                  [appTooltip]="'Edit ' + row.action.label"
                  (click)="store.pick(row.action.id)"
                >
                  <strong>{{ row.action.label }}</strong>
                  @if (row.action.description) {
                    <span class="muted">{{ row.action.description }}</span>
                  }
                  <span class="marks">
                    @for (mark of row.marks; track mark) {
                      <span class="mark" [appTooltip]="mark">
                        @if (mark === row.action.shortcutWarning) {
                          <app-icon name="triangle-alert" />
                        }
                        {{ mark }}
                      </span>
                    }
                  </span>
                </button>
              }
            } @empty {
              <p class="muted">No matching actions</p>
            }
          </nav>
        } @else {
          <section class="settings-fields">
            <div>
              <h3>Theme</h3>
              <div class="choice-group" role="group" aria-label="Theme">
                <button
                  type="button"
                  [attr.aria-pressed]="store.config.theme() === 'dark'"
                  (click)="store.config.setTheme('dark')"
                >
                  Dark
                </button>
                <button
                  type="button"
                  [attr.aria-pressed]="store.config.theme() === 'light'"
                  (click)="store.config.setTheme('light')"
                >
                  Light
                </button>
              </div>
            </div>
            <div>
              <h3>Time format</h3>
              <div class="choice-group" role="group" aria-label="Time format">
                @for (choice of TIME_FORMATS; track choice.value) {
                  <button
                    type="button"
                    [attr.aria-pressed]="store.config.timeFormat() === choice.value"
                    (click)="store.config.setTimeFormat(choice.value)"
                  >
                    {{ choice.label }}
                  </button>
                }
              </div>
            </div>
            <div>
              <h3>Layout</h3>
              <div class="choice-group" role="group" aria-label="Diff view">
                @for (choice of DIFF_VIEWS; track choice.value) {
                  <button
                    type="button"
                    [attr.aria-pressed]="store.layout.layout().diffView === choice.value"
                    (click)="store.layout.setDiffView(choice.value)"
                  >
                    {{ choice.label }}
                  </button>
                }
              </div>
            </div>
            <div>
              <div class="switch-line">
                <h3 id="graph-label">Commit graph</h3>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="graph-label"
                  [attr.aria-checked]="store.config.graph()"
                  (click)="store.config.setGraph(!store.config.graph())"
                >
                  {{ store.config.graph() ? 'On' : 'Off' }}
                </button>
              </div>
              <div class="choice-group" role="group" aria-label="Graph width">
                @for (choice of GRAPH_WIDTHS; track choice.value) {
                  <button
                    type="button"
                    [disabled]="!store.config.graph()"
                    [attr.aria-pressed]="store.config.graphWidth() === choice.value"
                    (click)="store.config.setGraphWidth(choice.value)"
                  >
                    {{ choice.label }}
                  </button>
                }
              </div>
              <h3 id="graph-glow-label">Glow</h3>
              <div class="choice-group" role="group" aria-labelledby="graph-glow-label">
                @for (choice of GRAPH_GLOWS; track choice.value) {
                  <button
                    type="button"
                    [disabled]="!store.config.graph()"
                    [attr.aria-pressed]="store.config.graphGlow() === choice.value"
                    (click)="store.config.setGraphGlow(choice.value)"
                  >
                    {{ choice.label }}
                  </button>
                }
              </div>
              <div class="switch-line">
                <h3 id="collapse-merges-label">Collapse merges</h3>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="collapse-merges-label"
                  [disabled]="!store.config.graph()"
                  [attr.aria-checked]="store.config.collapseMerges()"
                  (click)="store.config.setCollapseMerges(!store.config.collapseMerges())"
                >
                  {{ store.config.collapseMerges() ? 'On' : 'Off' }}
                </button>
              </div>
              <div class="switch-line">
                <h3 id="tree-per-repo-label">Branch tree shown per repo</h3>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="tree-per-repo-label"
                  appTooltip="Each repo remembers whether its branch tree is shown"
                  [attr.aria-checked]="store.config.branchTreePerRepo()"
                  (click)="store.config.setBranchTreePerRepo(!store.config.branchTreePerRepo())"
                >
                  {{ store.config.branchTreePerRepo() ? 'On' : 'Off' }}
                </button>
              </div>
            </div>
            <div>
              <div class="switch-line">
                <h3 id="ai-label">AI actions</h3>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="ai-label"
                  aria-describedby="ai-help"
                  [attr.aria-checked]="store.config.aiActions()"
                  (click)="store.config.toggleAiActions()"
                >
                  {{ store.config.aiActions() ? 'On' : 'Off' }}
                </button>
              </div>
              <p id="ai-help" class="muted">Shows and runs actions marked <code>ai = true</code></p>
            </div>
            <button type="button" (click)="store.openFile(null)">
              <app-icon name="external-link" /> Open user file
            </button>
            <div class="snippets">
              <h3>CSS snippets</h3>
              @if (store.snippets.bypassed()) {
                <p class="muted">
                  Started with <code>--no-snippets</code>: no snippet applies this session. Your
                  choices are kept, but changes you make here are saved: suspend all snippets to
                  keep them off on the next launch.
                </p>
              }
              <div class="switch-line">
                <span id="snippets-suspended">Suspend all snippets</span>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="snippets-suspended"
                  aria-describedby="snippets-suspended-help"
                  [attr.aria-checked]="store.snippets.suspended()"
                  (click)="store.toggleSuspended()"
                >
                  {{ store.snippets.suspended() ? 'On' : 'Off' }}
                </button>
              </div>
              <p id="snippets-suspended-help" class="muted">
                @if (store.snippets.suspended()) {
                  Suspended: the built-in appearance is back. Each snippet keeps its choice.
                } @else {
                  Returns to the built-in appearance without changing each snippet's choice
                }
              </p>
              <ul class="snippet-list" aria-label="CSS snippets">
                @for (snippet of store.snippets.snippets(); track snippet.name) {
                  <li
                    class="switch-line snippet-row"
                    [attr.data-index]="$index"
                    [class.dragging]="dragFrom() === $index"
                    [class.drop-target]="dragFrom() !== null && dragOver() === $index"
                  >
                    <button
                      type="button"
                      class="drag-handle"
                      appTooltip="Drag to change precedence; later snippets win ties"
                      [attr.aria-label]="'Move ' + snippet.name + ' (arrow keys)'"
                      (pointerdown)="startDrag($event, $index)"
                      (pointermove)="dragTo($event)"
                      (pointerup)="endDrag()"
                      (pointercancel)="cancelDrag()"
                      (keydown.arrowup)="
                        $event.preventDefault(); store.dropSnippet($index, $index - 1)
                      "
                      (keydown.arrowdown)="
                        $event.preventDefault(); store.dropSnippet($index, $index + 1)
                      "
                    >
                      ⋮⋮
                    </button>
                    <span class="snippet-name" [id]="'snippet-' + $index">{{ snippet.name }}</span>
                    <button
                      type="button"
                      role="switch"
                      [attr.aria-labelledby]="'snippet-' + $index"
                      [attr.aria-checked]="snippet.enabled"
                      (click)="store.toggleSnippet(snippet)"
                    >
                      {{ snippet.enabled ? 'On' : 'Off' }}
                    </button>
                  </li>
                } @empty {
                  <li class="muted">No CSS files in the snippets folder</li>
                }
              </ul>
              <div class="snippet-tools">
                <button type="button" (click)="store.snippets.openFolder()">
                  <app-icon name="external-link" /> Open snippets folder
                </button>
                @if (store.snippets.manualOrder()) {
                  <button type="button" (click)="store.snippets.resetOrder()">
                    <app-icon name="undo" /> Reset to alphabetical order
                  </button>
                }
                <button
                  type="button"
                  [disabled]="store.snippets.checking()"
                  (click)="store.snippets.check()"
                >
                  Check enabled snippets
                </button>
                <button
                  type="button"
                  appTooltip="Opens the developer tools: pick an element to see its parts and styles"
                  (click)="store.snippets.inspect()"
                >
                  Inspect interface
                </button>
              </div>
              <app-snippet-reference />
              @if (store.snippets.checks(); as checks) {
                <div class="snippet-checks" aria-label="Snippet check results">
                  @for (check of checks; track check.name) {
                    <section class="snippet-check">
                      <h4 [appTooltip]="check.file">{{ check.name }}</h4>
                      <ul>
                        @for (diagnostic of check.diagnostics; track $index) {
                          <li [class]="'diagnostic ' + diagnostic.kind">
                            <span class="kind">{{ diagnosticKinds[diagnostic.kind] }}</span>
                            @if (diagnostic.line !== null) {
                              <span class="position">
                                {{ diagnostic.line }}:{{ diagnostic.column }}
                              </span>
                            }
                            <span>{{ diagnostic.message }}</span>
                          </li>
                        } @empty {
                          <li class="muted">No problems found</li>
                        }
                      </ul>
                    </section>
                  } @empty {
                    <p class="muted">No enabled snippets to check</p>
                  }
                </div>
              }
              @for (error of store.snippets.errors(); track error.file) {
                <p class="error" role="alert">{{ error.message }}</p>
              }
              @if (store.snippets.actionError(); as error) {
                <p class="error" role="alert">{{ error }}</p>
              }
            </div>
            <div class="command-line">
              <div class="switch-line">
                <h3 id="path-label">Command line</h3>
                @if (store.commandLine(); as line) {
                  <button
                    type="button"
                    aria-describedby="path-help"
                    (click)="store.setOnPath(!line.onPath)"
                  >
                    <app-icon name="square-terminal" />
                    {{ line.onPath ? 'Remove from PATH' : 'Add to PATH' }}
                  </button>
                }
              </div>
              @if (store.commandLine(); as line) {
                <p id="path-help" class="muted">
                  <code>citadelle</code> is {{ line.onPath ? 'on' : 'not on' }} your PATH (<code
                    class="folder"
                    >{{ line.folder }}</code
                  >). New terminals only.
                </p>
                <div class="switch-line">
                  <span id="cit-label">Also add <code>cit</code></span>
                  <button
                    type="button"
                    role="switch"
                    aria-labelledby="cit-label"
                    [attr.aria-checked]="line.alias"
                    (click)="store.setCitAlias(!line.alias)"
                  >
                    {{ line.alias ? 'On' : 'Off' }}
                  </button>
                </div>
              }
            </div>
            <button type="button" class="licenses" (click)="store.openLicenses()">Licenses</button>
          </section>
        }
        @if (store.error(); as error) {
          <p class="error" role="alert">{{ error }}</p>
        }
        @if (store.config.saveError(); as error) {
          <p class="error" role="alert">{{ error }}</p>
        }
        @for (error of store.config.errors(); track error.file) {
          <p class="error" role="alert">{{ error.message }}</p>
        }
        <footer><button type="button" (click)="store.hooks.closeDialog()">Close</button></footer>
      </dialog>
    }
  `,
  styleUrl: './settings-dialog.css',
})
export class SettingsDialog {
  protected readonly store = inject(SettingsDialogStore);
  /**
   * One label per time format, so a new `TimeFormat` fails to compile until
   * it has one; listed in the order of its twin `TimeFormat::ALL` in
   * `crates/citadelle-core/src/model.rs`.
   */
  protected readonly TIME_FORMATS = choices<TimeFormat>({
    system: 'System',
    '24h': '24-hour',
    '12h': '12-hour',
  });
  /** One label per graph width, in the order of its twin `GraphWidth::ALL`. */
  protected readonly GRAPH_WIDTHS = choices<GraphWidth>({ 'per-row': 'Per row', fixed: 'Fixed' });
  /** One label per graph glow, in the order of its twin `GraphGlow::ALL`. */
  protected readonly GRAPH_GLOWS = choices<GraphGlow>({
    off: 'Off',
    all: 'All',
    selected: 'Selected lane',
    hover: 'Hovered lane',
  });
  /**
   * One label per Diff view, in the order spec §27 lists them (no `ALL` twin:
   * app state, not config).
   */
  protected readonly DIFF_VIEWS = choices<DiffView>({ unified: 'Unified', split: 'Split' });
  /** How Check enabled snippets labels each kind of diagnostic. */
  protected readonly diagnosticKinds = {
    read: 'Read error',
    syntax: 'Syntax',
    ignored: 'Ignored',
  } as const;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** The snippet row being dragged, and the row it would drop on. */
  protected readonly dragFrom = signal<number | null>(null);
  protected readonly dragOver = signal<number | null>(null);

  protected startDrag(event: PointerEvent, index: number): void {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.dragFrom.set(index);
    this.dragOver.set(index);
  }

  protected dragTo(event: PointerEvent): void {
    if (this.dragFrom() === null) return;
    const row = this.host.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('.snippet-row');
    if (row?.dataset['index'] !== undefined) this.dragOver.set(Number(row.dataset['index']));
  }

  protected endDrag(): void {
    const from = this.dragFrom();
    const to = this.dragOver();
    this.cancelDrag();
    if (from !== null && to !== null) void this.store.dropSnippet(from, to);
  }

  protected cancelDrag(): void {
    this.dragFrom.set(null);
    this.dragOver.set(null);
  }

  constructor() {
    afterRenderEffect(() => {
      this.store.hooks.dialog();
      const dialog = this.host.querySelector<HTMLDialogElement>('dialog');
      if (dialog && !dialog.open) {
        dialog.showModal();
        (
          dialog.querySelector<HTMLElement>('.filter') ??
          dialog.querySelector<HTMLElement>('.close')
        )?.focus();
      }
    });
  }
}

/** A setting's choices, one button each, from a label for every value. */
function choices<T extends string>(labels: Record<T, string>): { value: T; label: string }[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}
