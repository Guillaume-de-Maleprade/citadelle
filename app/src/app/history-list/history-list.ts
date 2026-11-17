import { Component, input } from '@angular/core';

import { Commit } from '../commands/commands';
import { absoluteDate, relativeTime } from '../relative-time';

/** The history list pane (spec §14): one row per commit, newest first. */
@Component({
  selector: 'app-history-list',
  template: `
    <ol class="rows" aria-label="History">
      @for (commit of commits(); track commit.sha) {
        <li class="row">
          <span class="subject">{{ commit.subject }}</span>
          @for (ref of commit.refs; track ref.kind + ref.name) {
            <span class="chip {{ ref.kind }}" [class.head]="ref.kind === 'local' && ref.head">
              {{ ref.name }}
            </span>
          }
          <span class="author">{{ commit.authorName }}</span>
          <span class="date" [title]="absoluteDate(commit.authorTime)">
            {{ relativeTime(commit.authorTime, now) }}
          </span>
          <span class="sha" [title]="commit.sha">{{ commit.sha.slice(0, 7) }}</span>
        </li>
      } @empty {
        <li class="empty">No commits yet</li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
      overflow: auto;
    }
    .rows {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      height: var(--row);
      padding: 0 12px;
      border-bottom: 1px solid var(--line);
      white-space: nowrap;
    }
    .row:hover {
      background: var(--panel2);
    }
    .subject {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chip {
      flex: none;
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
    .author {
      flex: none;
      width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--muted);
    }
    .date {
      flex: none;
      width: 90px;
      color: var(--muted);
    }
    .sha {
      flex: none;
      font-family: var(--mono);
      font-size: 12px;
      color: var(--muted);
    }
    .empty {
      padding: 16px;
      color: var(--muted);
    }
  `,
})
export class HistoryList {
  readonly commits = input.required<Commit[]>();
  protected readonly now = Math.floor(Date.now() / 1000);
  protected readonly relativeTime = relativeTime;
  protected readonly absoluteDate = absoluteDate;
}
