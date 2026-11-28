import { Component, DOCUMENT, inject, signal } from '@angular/core';

import { Commands } from '../commands/commands';
import {
  MODE_VARIABLES,
  PARTS,
  SHARED_VARIABLES,
  STATES,
  SurfaceName,
  partSelector,
  stateSelector,
} from './css-surface';
import { Tooltip } from '../tooltip/tooltip';

/** One row of the reference: what it shows, and what clicking it copies. */
interface Row {
  label: string;
  copy: string;
  use: string;
  /** A variable's value under the current mode; `null` for a part or a state. */
  value: string | null;
}

/**
 * Settings' cheat sheet of the names a CSS snippet can rely on (ADR 0003):
 * variables with their current values, parts and states. Clicking a name
 * copies what a snippet writes for it.
 */
@Component({
  selector: 'app-snippet-reference',
  imports: [Tooltip],
  template: `
    <details class="snippet-reference" (toggle)="refresh()">
      <summary>Supported names</summary>
      <p class="muted">
        Click a name to copy it. Other selectors work too, but can change in any release. Use the
        developer tools to find the part under the pointer.
      </p>
      @for (group of groups(); track group.title) {
        <h4>{{ group.title }}</h4>
        <p class="muted">{{ group.hint }}</p>
        <ul>
          @for (row of group.rows; track row.label) {
            <li>
              <button
                type="button"
                class="name"
                [appTooltip]="'Copy ' + row.copy"
                (click)="copy(row.copy)"
              >
                <code>{{ row.label }}</code>
              </button>
              @if (row.value !== null) {
                <code class="value">{{ row.value }}</code>
              }
              <span class="muted">{{ row.use }}</span>
            </li>
          }
        </ul>
      }
      @if (copied(); as text) {
        <p class="copied" role="status">
          Copied <code>{{ text }}</code>
        </p>
      }
    </details>
  `,
  styles: `
    .snippet-reference ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .snippet-reference li {
      display: flex;
      gap: 8px;
      align-items: baseline;
      flex-wrap: wrap;
    }
    .snippet-reference h4 {
      margin: 10px 0 2px;
    }
    .snippet-reference p {
      margin: 2px 0 6px;
    }
    .name {
      padding: 0 4px;
      border: 0;
      background: none;
      color: var(--accent);
      cursor: copy;
    }
    .value {
      color: var(--muted);
      max-width: 22ch;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class SnippetReference {
  private readonly commands = inject(Commands);
  private readonly root = inject(DOCUMENT).documentElement;

  /** The last name copied, confirmed under the list. */
  protected readonly copied = signal<string | null>(null);
  protected readonly groups = signal(this.read());

  /** Rereads the variables' values: the mode or a snippet may have changed them. */
  protected refresh(): void {
    this.groups.set(this.read());
  }

  protected async copy(text: string): Promise<void> {
    await this.commands.copyText(text);
    this.copied.set(text);
  }

  private read() {
    const style = getComputedStyle(this.root);
    const variable = ({ name, use }: SurfaceName): Row => ({
      label: name,
      copy: `var(${name})`,
      use,
      value: style.getPropertyValue(name).trim(),
    });
    return [
      {
        title: 'Variables, both modes',
        hint: 'Set on :root',
        rows: SHARED_VARIABLES.map(variable),
      },
      {
        title: 'Variables, per mode',
        hint: "Set on :root, or :root[data-theme='dark'] / :root[data-theme='light'] for one mode",
        rows: MODE_VARIABLES.map(variable),
      },
      {
        title: 'Parts',
        hint: 'Match with [data-ui~="name"]',
        rows: PARTS.map(({ name, use }): Row => ({
          label: name,
          copy: partSelector(name),
          use,
          value: null,
        })),
      },
      {
        title: 'States',
        hint: 'Boolean attributes on a part',
        rows: STATES.map(({ name, use }): Row => ({
          label: name,
          copy: stateSelector(name),
          use,
          value: null,
        })),
      },
    ];
  }
}
