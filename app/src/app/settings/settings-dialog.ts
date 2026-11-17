import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';
import { Icon } from '../icon/icon';
import { SettingsDialogStore } from './settings-dialog-store';

/** The Stage 1 read-only actions list and minimal Settings dialog (§26–27). */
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
          <input
            class="filter"
            type="search"
            aria-label="Filter actions"
            placeholder="Filter by label or description…"
            [value]="store.query()"
            (input)="store.query.set($any($event.target).value)"
          />
          <div class="actions-body">
            <nav aria-label="Actions by layer">
              @for (group of store.groups(); track group.label) {
                <h3>{{ group.label }}</h3>
                @for (row of group.rows; track row.action.id) {
                  <button
                    type="button"
                    class="action-row"
                    [class.selected]="store.selectedId() === row.action.id"
                    [attr.aria-pressed]="store.selectedId() === row.action.id"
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
            <section class="detail" aria-label="Action detail" [attr.aria-busy]="store.loading()">
              @if (store.detail(); as action) {
                <div class="detail-heading">
                  <h3>{{ action.label }}</h3>
                  @if (store.hasFile()) {
                    <button type="button" (click)="store.openFile(action.id)">
                      Open file at line {{ action.entryLine }}
                    </button>
                  }
                </div>
                <p class="muted">
                  Read-only. Omitted optional fields use defaults from the defining layer.
                </p>
                <h4>Resolved command</h4>
                <p class="muted">For the current selection. Inputs use their defaults.</p>
                @if (action.resolved !== null) {
                  <pre class="command">{{ action.resolved }}</pre>
                }
                @if (action.greyed) {
                  <p class="warning">{{ action.greyed }}</p>
                }
                @if (store.marks().length) {
                  <ul class="warnings" aria-label="Action warnings">
                    @for (mark of store.marks(); track mark) {
                      <li>{{ mark }}</li>
                    }
                  </ul>
                }
                <table>
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Effective value</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (field of store.fields(); track field.name) {
                      <tr>
                        <th scope="row">{{ field.name }}</th>
                        <td>
                          <pre>{{ field.value }}</pre>
                        </td>
                        <td>{{ field.source }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              } @else {
                <p class="muted">
                  {{
                    store.loading()
                      ? 'Loading detail…'
                      : 'Pick an action to see its fields and command.'
                  }}
                </p>
              }
            </section>
          </div>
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
