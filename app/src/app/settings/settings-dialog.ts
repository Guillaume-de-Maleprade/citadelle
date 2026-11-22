import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';
import { Icon } from '../icon/icon';
import { SettingsDialogStore } from './settings-dialog-store';

/** The actions list (§26, picking opens the action editor §33.1) and the minimal Settings dialog (§27). */
@Component({
  selector: 'app-settings-dialog',
  imports: [Icon],
  template: `
    @if (store.hooks.dialog(); as kind) {
      <dialog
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
            <app-icon name="close" />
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
              <app-icon name="edit" /> New action
            </button>
          </div>
          <nav class="actions-body" aria-label="Actions by layer">
            @for (group of store.groups(); track group.label) {
              <h3>{{ group.label }}</h3>
              @for (row of group.rows; track row.action.id) {
                <button
                  type="button"
                  class="action-row"
                  [title]="'Edit ' + row.action.label"
                  (click)="store.pick(row.action.id)"
                >
                  <strong>{{ row.action.label }}</strong>
                  @if (row.action.description) {
                    <span class="muted">{{ row.action.description }}</span>
                  }
                  <span class="marks">
                    @for (mark of row.marks; track mark) {
                      <span class="mark" [title]="mark">
                        @if (mark === row.action.shortcutWarning) {
                          <app-icon name="warning" />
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
              <div class="theme-choices" role="group" aria-label="Theme">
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
              <app-icon name="external" /> Open user file
            </button>
            <div class="snippets">
              <h3>CSS snippets</h3>
              @if (store.snippets.bypassed()) {
                <p class="muted">
                  Started with <code>--no-snippets</code>: no snippet applies this session. Your
                  choices are kept.
                </p>
              }
              <ul class="snippet-list" aria-label="CSS snippets">
                @for (snippet of store.snippets.snippets(); track snippet.name) {
                  <li class="switch-line">
                    <span [id]="'snippet-' + $index">{{ snippet.name }}</span>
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
              <button type="button" (click)="store.snippets.openFolder()">
                <app-icon name="external" /> Open snippets folder
              </button>
              <button
                type="button"
                [disabled]="store.snippets.checking()"
                (click)="store.snippets.check()"
              >
                Check enabled snippets
              </button>
              @if (store.snippets.checks(); as checks) {
                <div class="snippet-checks" aria-label="Snippet check results">
                  @for (check of checks; track check.name) {
                    <section class="snippet-check">
                      <h4 [title]="check.file">{{ check.name }}</h4>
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
              @if (store.snippets.saveError(); as error) {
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
                    <app-icon name="terminal" />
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
  /** How Check enabled snippets labels each kind of diagnostic. */
  protected readonly diagnosticKinds = {
    read: 'Read error',
    syntax: 'Syntax',
    ignored: 'Ignored',
  } as const;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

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
