import { Component, ElementRef, computed, inject } from '@angular/core';
import {
  DiffView,
  GraphGlow,
  GraphWidth,
  HistoryStyle,
  Theme,
  TimeFormat,
} from '../commands/commands';
import { Icon } from '../icon/icon';
import { ChoiceGroup, choices } from './choice-group';
import { SETTINGS_SECTIONS, SettingsSection, stepIndex } from './settings-sections';
import { SettingsStore } from './settings-store';
import { SnippetsSection } from './snippets-section';

/**
 * What Settings shows (spec §27), in the modal and in the Settings window:
 * the section list on the left, a red strip for config and save errors, and
 * the selected settings section, which scrolls on its own.
 */
@Component({
  selector: 'app-settings-content',
  imports: [Icon, ChoiceGroup, SnippetsSection],
  template: `
    <div
      class="sections"
      role="tablist"
      aria-orientation="vertical"
      aria-label="Settings sections"
      (keydown)="step($event)"
    >
      @for (section of SECTIONS; track section.id) {
        <button
          type="button"
          role="tab"
          class="section-tab"
          [id]="'settings-tab-' + section.id"
          aria-controls="settings-panel"
          [attr.aria-selected]="store.section() === section.id"
          [tabIndex]="store.section() === section.id ? 0 : -1"
          (click)="store.section.set(section.id)"
        >
          <app-icon [name]="section.icon" />{{ section.label }}
        </button>
      }
    </div>
    <div class="main">
      @if (store.errors().length) {
        <div class="errors" role="alert">
          @for (error of store.errors(); track $index) {
            <p>
              <app-icon name="triangle-alert" /><span>{{ error }}</span>
            </p>
          }
        </div>
      }
      <div
        class="panel"
        id="settings-panel"
        role="tabpanel"
        [attr.aria-labelledby]="'settings-tab-' + store.section()"
      >
        @switch (store.section()) {
          @case ('appearance') {
            <h3>Appearance</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name">Theme</div>
                  <div class="help">System follows your OS light or dark setting.</div>
                </div>
                <app-choice-group
                  label="Theme"
                  [choices]="THEMES"
                  [value]="store.config.theme()"
                  (pick)="store.config.set({ theme: $any($event) })"
                />
              </div>
              <div class="row">
                <div>
                  <div class="name">Time format</div>
                  <div class="help">
                    Clock for dates in the history. System follows your regional format.
                  </div>
                </div>
                <app-choice-group
                  label="Time format"
                  [choices]="TIME_FORMATS"
                  [value]="store.config.timeFormat()"
                  (pick)="store.config.set({ timeFormat: $any($event) })"
                />
              </div>
            </div>
          }
          @case ('history') {
            <h3>History</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name">History style</div>
                  <div class="help">
                    Stacked shows two lines per commit; Table shows one line in columns.
                  </div>
                </div>
                <app-choice-group
                  label="History style"
                  [choices]="HISTORY_STYLES"
                  [value]="store.config.historyStyle()"
                  (pick)="store.config.set({ historyStyle: $any($event) })"
                />
              </div>
              <div class="row">
                <div>
                  <div class="name" id="graph-label">Commit graph</div>
                  <div class="help" id="graph-help">
                    Off shows a flat list in git's default order.
                  </div>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  aria-labelledby="graph-label"
                  aria-describedby="graph-help"
                  [attr.aria-checked]="store.config.graph()"
                  (click)="store.config.set({ graph: !store.config.graph() })"
                ></button>
              </div>
              <div class="row sub" [class.dim]="graphWidthOff()">
                <div>
                  <div class="name">Graph width</div>
                  <div class="help">
                    Per row fits each row's lanes; Fixed keeps one width for the whole list.
                  </div>
                </div>
                <app-choice-group
                  label="Graph width"
                  [choices]="GRAPH_WIDTHS"
                  [value]="store.config.graphWidth()"
                  [disabled]="graphWidthOff()"
                  (pick)="store.config.set({ graphWidth: $any($event) })"
                />
              </div>
              <div class="row sub" [class.dim]="!store.config.graph()">
                <div>
                  <div class="name">Graph glow</div>
                  <div class="help">Which lanes glow in the graph.</div>
                </div>
                <app-choice-group
                  label="Graph glow"
                  [choices]="GRAPH_GLOWS"
                  [value]="store.config.graphGlow()"
                  [disabled]="!store.config.graph()"
                  (pick)="store.config.set({ graphGlow: $any($event) })"
                />
              </div>
              <div class="row sub" [class.dim]="!store.config.graph()">
                <div>
                  <div class="name" id="collapse-merges-label">Collapse merges</div>
                  <div class="help" id="collapse-merges-help">
                    Hides each merge's side commits until you expand it.
                  </div>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  aria-labelledby="collapse-merges-label"
                  aria-describedby="collapse-merges-help"
                  [disabled]="!store.config.graph()"
                  [attr.aria-checked]="store.config.collapseMerges()"
                  (click)="store.config.set({ collapseMerges: !store.config.collapseMerges() })"
                ></button>
              </div>
            </div>
          }
          @case ('diffs') {
            <h3>Diffs</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name">Diff view</div>
                  <div class="help">
                    Unified shows removed and added lines in one column; Split shows old and new
                    side by side.
                  </div>
                </div>
                <app-choice-group
                  label="Diff view"
                  [choices]="DIFF_VIEWS"
                  [value]="store.layout.layout().diffView"
                  (pick)="store.layout.setDiffView($any($event))"
                />
              </div>
            </div>
          }
          @case ('tabs') {
            <h3>Tabs</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name" id="group-worktrees-label">
                    Group worktree tabs with their repo
                  </div>
                  <div class="help" id="group-worktrees-help">
                    A worktree's new tab joins a group with its repo's other tab.
                  </div>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  aria-labelledby="group-worktrees-label"
                  aria-describedby="group-worktrees-help"
                  [attr.aria-checked]="store.config.groupWorktreeTabs()"
                  (click)="
                    store.config.set({ groupWorktreeTabs: !store.config.groupWorktreeTabs() })
                  "
                ></button>
              </div>
            </div>
          }
          @case ('branch-tree') {
            <h3>Branch tree</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name" id="tree-per-repo-label">Branch tree shown per repo</div>
                  <div class="help" id="tree-per-repo-help">
                    Each repo remembers whether its branch tree is shown.
                  </div>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  aria-labelledby="tree-per-repo-label"
                  aria-describedby="tree-per-repo-help"
                  [attr.aria-checked]="store.config.branchTreePerRepo()"
                  (click)="
                    store.config.set({ branchTreePerRepo: !store.config.branchTreePerRepo() })
                  "
                ></button>
              </div>
            </div>
          }
          @case ('actions') {
            <h3>Actions</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name" id="ai-label">AI actions</div>
                  <div class="help" id="ai-help">
                    Shows and runs actions marked <code>ai = true</code>
                  </div>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  aria-labelledby="ai-label"
                  aria-describedby="ai-help"
                  [attr.aria-checked]="store.config.aiActions()"
                  (click)="store.config.toggleAiActions()"
                ></button>
              </div>
              <div class="row">
                <div>
                  <div class="name">Actions list</div>
                  <div class="help">Every action, grouped by config file; pick one to edit it.</div>
                </div>
                <button type="button" class="btn" (click)="store.openActionsList()">
                  <app-icon name="list" /> Open actions list
                </button>
              </div>
              <div class="row">
                <div>
                  <div class="name">User file</div>
                  <div class="help">Your actions and settings across all repos.</div>
                </div>
                <button type="button" class="btn" (click)="store.openFile(null)">
                  <app-icon name="external-link" /> Open user file
                </button>
              </div>
            </div>
          }
          @case ('snippets') {
            <app-snippets-section />
          }
          @case ('command-line') {
            <h3>Command line</h3>
            @if (store.commandLine(); as line) {
              <div class="rows">
                <div class="row">
                  <div>
                    <div class="name"><code>citadelle</code> on PATH</div>
                    <div class="help" id="path-help">
                      {{ line.onPath ? 'On' : 'Not on' }} your PATH (<code class="folder">{{
                        line.folder
                      }}</code
                      >). New terminals only.
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn"
                    aria-describedby="path-help"
                    (click)="store.setOnPath(!line.onPath)"
                  >
                    <app-icon name="square-terminal" />
                    {{ line.onPath ? 'Remove from PATH' : 'Add to PATH' }}
                  </button>
                </div>
                <div class="row">
                  <div>
                    <div class="name" id="cit-label">Also add <code>cit</code></div>
                    <div class="help" id="cit-help">
                      A short alias that runs <code>citadelle</code>.
                    </div>
                  </div>
                  <button
                    type="button"
                    class="switch"
                    role="switch"
                    aria-labelledby="cit-label"
                    aria-describedby="cit-help"
                    [attr.aria-checked]="line.alias"
                    (click)="store.setCitAlias(!line.alias)"
                  ></button>
                </div>
              </div>
            }
          }
          @case ('about') {
            <h3>About</h3>
            <div class="rows">
              <div class="row">
                <div>
                  <div class="name">Licenses</div>
                  <div class="help">
                    Third-party notices for the bundled fonts, icons and libraries.
                  </div>
                </div>
                <button type="button" class="btn" (click)="store.openLicenses()">
                  <app-icon name="external-link" /> Open licenses
                </button>
              </div>
              <div class="row">
                <div>
                  <div class="name">Log file</div>
                  <div class="help">The log file to send when something breaks.</div>
                </div>
                <button type="button" class="btn" (click)="store.openLogFolder()">
                  <app-icon name="external-link" /> Open log folder
                </button>
              </div>
              <div class="row">
                <div>
                  <div class="name">
                    @if (store.version(); as version) {
                      Version {{ version }}
                    } @else {
                      Updates
                    }
                  </div>
                  <div class="help">Citadelle checks for a newer version at startup.</div>
                </div>
                <button type="button" class="btn" (click)="store.checkForUpdates()">
                  <app-icon name="refresh-cw" /> Check for updates
                </button>
              </div>
            </div>
          }
        }
      </div>
    </div>
  `,
  styleUrls: ['./settings-controls.css', './settings-content.css'],
})
export class SettingsContent {
  protected readonly store = inject(SettingsStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly SECTIONS = SETTINGS_SECTIONS;
  /** One label per theme, in the order of its twin `Theme::ALL` in `crates/citadelle-core/src/settings.rs`. */
  protected readonly THEMES = choices<Theme>({ system: 'System', light: 'Light', dark: 'Dark' });
  /**
   * One label per time format, so a new `TimeFormat` fails to compile until
   * it has one; listed in the order of its twin `TimeFormat::ALL` in
   * `crates/citadelle-core/src/settings.rs`.
   */
  protected readonly TIME_FORMATS = choices<TimeFormat>({
    system: 'System',
    '24h': '24-hour',
    '12h': '12-hour',
  });
  /** One label per history style, in the order of its twin `HistoryStyle::ALL`. */
  protected readonly HISTORY_STYLES = choices<HistoryStyle>({ stacked: 'Stacked', table: 'Table' });
  /** Graph width has no effect with the graph off, or in the table, where the column is resized. */
  protected readonly graphWidthOff = computed(
    () => !this.store.config.graph() || this.store.config.historyStyle() === 'table',
  );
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

  /** Moves focus to the selected section in the list: where Settings opens. */
  focusSelected(): void {
    this.host.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
  }

  /** ↑/↓ move through the section list and show each section at once; Home/End jump. */
  protected step(event: KeyboardEvent): void {
    const index = SETTINGS_SECTIONS.findIndex((section) => section.id === this.store.section());
    const next = stepIndex(event.key, index, SETTINGS_SECTIONS.length, 'vertical');
    if (next === null) return;
    event.preventDefault();
    const section: SettingsSection = SETTINGS_SECTIONS[next].id;
    this.store.section.set(section);
    this.host.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
  }
}
