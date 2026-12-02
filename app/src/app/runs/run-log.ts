import { Component, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { folderName } from '../switchers/repo-switcher';
import { RunLogEntry, RunStore, outcomeText } from './run-store';

/**
 * The Run log (spec §9.4): an overlay drawer over the bottom of the window,
 * listing recent runs of every tab newest first, each tagged with its repo
 * folder name (`docs/spec/tabs.md`), with the shown run's output in plain
 * monospace. Streams live during a run.
 */
@Component({
  selector: 'app-run-log',
  imports: [Icon],
  template: `
    <section class="drawer" data-ui="run-log" role="dialog" aria-label="Run log">
      <header>
        <h2>Run log</h2>
        <button type="button" aria-label="Close the Run log" (click)="runs.closeLog()">
          <app-icon name="x" />
        </button>
      </header>
      <div class="body">
        <ul class="runs">
          @for (entry of runs.log(); track entry.runId) {
            <li>
              <button
                type="button"
                [class.shown]="runs.shownRun()?.runId === entry.runId"
                (click)="runs.shownRunId.set(entry.runId)"
              >
                <span class="label">{{ entry.label }}</span>
                @if (entry.repo) {
                  <span class="repo">{{ folderName(entry.repo) }}</span>
                }
                <span class="status" [class.failed]="failed(entry)">{{ status(entry) }}</span>
              </button>
            </li>
          } @empty {
            <li class="none">No runs yet</li>
          }
        </ul>
        @if (runs.shownRun(); as entry) {
          <div class="run">
            <dl>
              <dt>Command</dt>
              <dd>
                <code>{{ entry.command }}</code>
              </dd>
              <dt>Repo</dt>
              <dd>{{ entry.repo }}</dd>
              <dt>Result</dt>
              <dd>{{ status(entry) }}</dd>
              <dt>Duration</dt>
              <dd>{{ duration(entry) }}</dd>
            </dl>
            @if (entry.end?.hint; as hint) {
              <p class="hint">{{ hint.text }}</p>
            }
            @if (entry.end?.outcome?.kind === 'notStarted') {
              <p class="hint">{{ notStarted(entry) }}</p>
            }
            <pre
              class="output"
            >@if (entry.dropped) {<span class="dropped">({{ entry.dropped }} earlier lines dropped)
</span>}@for (line of entry.lines; track $index) {<span [class.err]="line.stream === 'stderr'">{{ line.text }}
</span>}</pre>
          </div>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      position: fixed;
      inset: auto 0 0 0;
      z-index: 10;
      padding: 0 var(--gap) var(--gap);
    }
    .drawer {
      display: flex;
      flex-direction: column;
      height: 45vh;
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow);
      animation: up 0.15s ease-out;
    }
    @keyframes up {
      from {
        transform: translateY(24px);
        opacity: 0;
      }
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 10px 6px 14px;
      border-bottom: 1px solid var(--line);
    }
    h2 {
      margin: 0;
      font-size: 14px;
    }
    header button {
      display: inline-flex;
      padding: 4px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .body {
      flex: 1;
      min-height: 0;
      display: flex;
    }
    .runs {
      flex: none;
      width: 220px;
      margin: 0;
      padding: 4px;
      list-style: none;
      overflow: auto;
      border-right: 1px solid var(--line);
    }
    .runs button {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 5px 8px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .runs button.shown {
      background: var(--accent-soft);
    }
    .label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .repo {
      flex: none;
      padding: 0 6px;
      border-radius: var(--radius);
      background: var(--panel2);
      color: var(--muted);
      font-size: 11px;
    }
    .status {
      flex: none;
      color: var(--muted);
    }
    .status.failed {
      color: var(--del-text);
    }
    .none {
      padding: 8px;
      color: var(--muted);
    }
    .run {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      padding: 8px 14px;
    }
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 2px 12px;
      margin: 0 0 6px;
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    code,
    .output {
      font: 12px var(--mono);
    }
    .hint {
      margin: 0 0 6px;
      padding: 4px 8px;
      border-left: 3px solid var(--warn);
      border-radius: var(--radius);
      background: var(--warn-soft);
    }
    .output {
      flex: 1;
      min-height: 0;
      margin: 0;
      padding: 6px 8px;
      overflow: auto;
      border-radius: var(--radius);
      background: var(--panel2);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .err {
      color: var(--del-text);
    }
    .dropped {
      color: var(--muted);
    }
  `,
})
export class RunLog {
  protected readonly runs = inject(RunStore);
  protected readonly folderName = folderName;

  protected status(entry: RunLogEntry): string {
    return entry.end ? outcomeText(entry.end.outcome) : 'running';
  }

  protected failed(entry: RunLogEntry): boolean {
    const outcome = entry.end?.outcome;
    return (
      !!outcome &&
      outcome.kind !== 'cancelled' &&
      outcome.kind !== 'started' &&
      !(outcome.kind === 'exited' && outcome.code === 0)
    );
  }

  protected duration(entry: RunLogEntry): string {
    if (!entry.end) return 'running';
    return `${(entry.end.durationMs / 1000).toFixed(1)} s`;
  }

  protected notStarted(entry: RunLogEntry): string {
    const outcome = entry.end?.outcome;
    return outcome?.kind === 'notStarted' ? outcome.message : '';
  }
}
