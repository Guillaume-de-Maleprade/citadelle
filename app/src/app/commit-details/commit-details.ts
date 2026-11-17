import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CurrentSelection } from '../current-selection';

import { CommitDetails, FileDiff, RefChip } from '../commands/commands';
import { FileDiffCard } from '../diff/file-diff';
import { Icon } from '../icon/icon';
import { absoluteDate } from '../relative-time';

/**
 * The commit details pane (spec §15): the selected commit's header, then one
 * card per changed file. An existing commit never changes, so nothing here
 * refreshes.
 */
@Component({
  selector: 'app-commit-details',
  imports: [FileDiffCard, Icon],
  host: { tabindex: '-1', 'aria-label': 'Commit details' },
  template: `
    @if (details(); as commit) {
      <header class="header" (contextmenu)="onMenu($event)">
        <h2 class="subject">{{ commit.subject }}</h2>
        @if (body()) {
          <pre class="body">{{ body() }}</pre>
        }
        <dl class="meta">
          <dt>Author</dt>
          <dd>
            {{ commit.author.name }} <span class="muted">&lt;{{ commit.author.email }}&gt;</span>
            <span class="muted">· {{ absoluteDate(commit.author.time) }}</span>
          </dd>
          <dt>Committer</dt>
          <dd>
            {{ commit.committer.name }}
            <span class="muted">&lt;{{ commit.committer.email }}&gt;</span>
            <span class="muted">· {{ absoluteDate(commit.committer.time) }}</span>
          </dd>
          <dt>SHA</dt>
          <dd class="sha-row">
            <code class="sha">{{ commit.sha }}</code>
            <button
              class="icon-button"
              type="button"
              title="Copy SHA"
              aria-label="Copy SHA"
              (click)="copy(commit.sha)"
            >
              <app-icon [name]="copied() ? 'check' : 'copy'" />
            </button>
          </dd>
          @if (commit.parents.length) {
            <dt>{{ commit.parents.length === 1 ? 'Parent' : 'Parents' }}</dt>
            <dd>
              @for (parent of commit.parents; track parent) {
                <button
                  class="parent"
                  type="button"
                  [title]="parent"
                  (click)="selectParent.emit(parent)"
                >
                  {{ parent.slice(0, 7) }}
                </button>
              }
            </dd>
          }
          @if (commit.refs.length) {
            <dt>Refs</dt>
            <dd>
              @for (ref of commit.refs; track ref.kind + ref.name) {
                <span
                  class="chip {{ ref.kind }}"
                  [class.head]="ref.kind === 'local' && ref.head"
                  (contextmenu)="onRefMenu($event, ref)"
                  >{{ ref.name }}</span
                >
              }
            </dd>
          }
        </dl>
      </header>
      <section class="files" aria-label="Changed files">
        @for (file of commit.files; track file.path) {
          <app-file-diff
            [file]="file"
            (headerClick)="selectFile(file)"
            (headerMenu)="fileMenu.emit({ event: $event, file })"
          />
        } @empty {
          <div class="note">No changed files</div>
        }
      </section>
    } @else if (loading()) {
      <div class="note">Loading…</div>
    } @else if (placeholder()) {
      <div class="note">{{ placeholder() }}</div>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: auto;
      outline: none;
    }
    .header {
      padding: 14px 16px 10px;
      border-bottom: 1px solid var(--line);
    }
    .subject {
      margin: 0 0 6px;
      font-size: 17px;
      font-weight: 600;
    }
    .body {
      margin: 0 0 10px;
      font: inherit;
      white-space: pre-wrap;
      color: var(--text);
    }
    .meta {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 4px 12px;
      margin: 0;
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      min-width: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .muted {
      color: var(--muted);
    }
    .sha {
      font-size: 12px;
      user-select: all;
    }
    .icon-button {
      display: inline-flex;
      padding: 2px;
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .icon-button:hover,
    .parent:hover {
      color: var(--accent);
    }
    .parent {
      padding: 0 6px;
      border: 1px solid var(--line);
      background: var(--panel2);
      font-family: var(--mono);
      font-size: 12px;
      cursor: pointer;
    }
    .chip {
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 11px;
      background: var(--accent-soft);
      color: var(--accent);
    }
    .chip.remote {
      background: var(--panel2);
      color: var(--muted);
    }
    .chip.tag {
      background: var(--warn-soft);
      color: var(--warn);
    }
    .chip.head {
      font-weight: 700;
    }
    .files {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px 12px;
    }
    .note {
      padding: 16px;
      color: var(--muted);
    }
  `,
})
export class CommitDetailsPane {
  private readonly selection = inject(CurrentSelection);
  protected selectFile(file: FileDiff): void {
    this.selection.set(
      { kind: 'files', files: [file.path], sha: this.details()?.sha ?? null },
      'details',
    );
  }
  readonly details = input.required<CommitDetails | null>();
  readonly loading = input(false);
  /** Shown when no single commit is selected. */
  readonly placeholder = input<string | null>(null);

  /** A parent SHA was clicked: select that commit (spec §15). */
  readonly selectParent = output<string>();
  /** Right-click on the header: the `commit` menu for this commit (spec §6.2). */
  readonly commitMenu = output<MouseEvent>();
  /** Right-click on a ref chip. */
  readonly refMenu = output<{ event: MouseEvent; ref: RefChip }>();
  /** Right-click on a file header: the `file` menu with `${sha}` filled (spec §15). */
  readonly fileMenu = output<{ event: MouseEvent; file: FileDiff }>();

  protected readonly absoluteDate = absoluteDate;
  protected readonly copied = signal(false);
  /** The message after its subject line. */
  protected readonly body = computed(() => {
    const message = this.details()?.message ?? '';
    const newline = message.indexOf('\n');
    return newline < 0 ? '' : message.slice(newline + 1).trim();
  });

  protected onMenu(event: MouseEvent): void {
    event.preventDefault();
    this.commitMenu.emit(event);
  }

  protected onRefMenu(event: MouseEvent, ref: RefChip): void {
    event.preventDefault();
    event.stopPropagation();
    this.refMenu.emit({ event, ref });
  }

  protected async copy(sha: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(sha);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1200);
    } catch {
      // The SHA text stays selectable by hand.
    }
  }
}
