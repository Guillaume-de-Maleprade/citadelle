import { Component, inject, input } from '@angular/core';

import { LayoutStore } from '../layout-store';
import { ColumnName, TableColumn, columnWidth } from './history-columns';

/**
 * The header row of the table history style (#230): the column names, each
 * with a grip on its right border that the user drags to resize the column.
 * The width shows while dragging and is saved in app state on release.
 */
@Component({
  selector: 'app-history-header',
  host: { 'data-ui': 'history-header', 'aria-hidden': 'true' },
  template: `
    @for (column of columns(); track column.name) {
      <div class="cell {{ column.name }}" [style.width.px]="column.width">
        <span class="label">{{ column.label }}</span>
        <span
          class="grip"
          data-ui="column-grip"
          (pointerdown)="start($event, column.name)"
          (pointermove)="drag($event)"
          (pointerup)="end($event)"
          (pointercancel)="end($event)"
          (lostpointercapture)="end($event)"
        ></span>
      </div>
    }
  `,
  styles: `
    /* Fixed at the top while the list scrolls down; it scrolls sideways with
       the rows, as wide as they are (--table-width, from the list). */
    :host {
      position: sticky;
      top: 0;
      z-index: 2;
      display: flex;
      min-width: var(--table-width);
      height: var(--table-header);
      box-sizing: border-box;
      border-bottom: 1px solid var(--line);
      background: var(--panel);
      color: var(--muted);
      font-size: 12px;
      white-space: nowrap;
    }
    /* The same box as a row's cell, so the columns line up. */
    .cell {
      position: relative;
      flex: none;
      display: flex;
      align-items: center;
      box-sizing: border-box;
      min-width: 0;
      padding: 0 6px;
    }
    .cell.description {
      flex-grow: 1;
    }
    .label {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* The border between two headers: a drag target wider than the line. */
    .grip {
      position: absolute;
      top: 0;
      right: -3px;
      z-index: 1;
      width: 6px;
      height: 100%;
      cursor: col-resize;
      touch-action: none;
    }
    /* The last border stays inside the table, so it adds no sideways scroll. */
    .cell:last-child .grip {
      right: 0;
    }
    .grip::after {
      content: '';
      position: absolute;
      top: 4px;
      bottom: 4px;
      left: 2px;
      width: 1px;
      background: var(--line);
    }
    .grip:hover::after {
      left: 1px;
      width: 3px;
      background: var(--accent-soft);
    }
  `,
})
export class HistoryHeader {
  readonly columns = input.required<readonly TableColumn[]>();

  private readonly layout = inject(LayoutStore);
  /** The column being resized: its width and the pointer's x when the drag started. */
  private dragging: { name: ColumnName; x: number; width: number } | null = null;

  protected start(event: PointerEvent, name: ColumnName): void {
    if (event.button !== 0) return;
    const grip = event.currentTarget as HTMLElement;
    // The shown width: the Description column can be wider than its saved one.
    this.dragging = { name, x: event.clientX, width: grip.parentElement!.offsetWidth };
    grip.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }

  protected drag(event: PointerEvent): void {
    if (this.dragging) this.layout.previewColumn(this.dragging.name, this.widthAt(event));
  }

  protected end(event: PointerEvent): void {
    if (!this.dragging) return;
    this.layout.setColumn(this.dragging.name, this.widthAt(event));
    this.dragging = null;
  }

  private widthAt(event: PointerEvent): number {
    const { name, x, width } = this.dragging!;
    return columnWidth(name, width + event.clientX - x);
  }
}
