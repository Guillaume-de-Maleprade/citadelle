import { Component, computed, input } from '@angular/core';

import { FileDiff } from '../commands/commands';

/**
 * The size of a file list: a file-count chip, then `+N −N` for all its files
 * (spec §16.1). Zone headers and the commit details row share it.
 */
@Component({
  selector: 'app-stats-chip',
  host: { 'data-ui': 'stats-chip' },
  template: `
    <span class="files-n" [attr.aria-label]="count() + (count() === 1 ? ' file' : ' files')">{{
      count()
    }}</span>
    <span class="add">+{{ added() }}</span>
    <span class="del">−{{ removed() }}</span>
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: baseline;
      gap: 8px;
      font-size: 12px;
    }
    .files-n {
      padding: 0 6px;
      border-radius: 9px;
      background: var(--accent-soft);
      color: var(--accent);
    }
    .add,
    .del {
      font-family: var(--mono);
    }
    .add {
      color: var(--add-text);
    }
    .del {
      color: var(--del-text);
    }
  `,
})
export class StatsChip {
  readonly files = input.required<readonly FileDiff[]>();
  protected readonly count = computed(() => this.files().length);
  protected readonly added = computed(() => this.files().reduce((sum, f) => sum + f.added, 0));
  protected readonly removed = computed(() => this.files().reduce((sum, f) => sum + f.removed, 0));
}
