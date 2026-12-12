import { Component, input, output } from '@angular/core';

import { Tooltip } from '../tooltip/tooltip';
import { MergeState } from './lane-layout';
import { RowGraph, laneAt, laneColor } from './graph-paths';

/** What glows: every lane, the lanes of one colour, or nothing. */
export type Glow = 'all' | number | null;

/**
 * One commit row's slice of the graph (spec §14): 1 px lines on half
 * pixels, its dot, and the neon glow under the lines that `[settings]
 * graph_glow` asks for (#135). The host is the row's `.graph` column.
 */
@Component({
  selector: 'app-row-graph',
  imports: [Tooltip],
  host: {
    '(mousemove)': 'hover.emit(laneUnder($event))',
    '(mouseleave)': 'hover.emit(null)',
  },
  template: `
    @let drawing = graph();
    <svg class="lanes" [attr.viewBox]="drawing.viewBox" preserveAspectRatio="none">
      @for (stroke of drawing.strokes; track $index) {
        @if (glows(stroke.color)) {
          <path class="glow" [attr.d]="stroke.glow" [style.stroke]="laneColor(stroke.color)" />
        }
      }
      @for (stroke of drawing.strokes; track $index) {
        <path
          [attr.d]="stroke.d"
          [class.dashed]="stroke.dashed"
          [style.stroke]="laneColor(stroke.color)"
        />
      }
    </svg>
    @if (drawing.fades.length) {
      <svg class="fades" [attr.viewBox]="drawing.viewBox" preserveAspectRatio="none">
        @for (stroke of drawing.fades; track $index) {
          <path [attr.d]="stroke.d" [style.stroke]="laneColor(stroke.color)" />
        }
      </svg>
    }
    @if (drawing.dot; as dot) {
      <span
        class="dot"
        data-ui="graph-dot"
        [class.merge]="dot.merge"
        [class.toggles]="!!dot.collapse"
        [class.collapsed]="dot.collapse === 'collapsed'"
        [class.glowing]="glows(dot.color)"
        [attr.data-ui-collapsed]="dot.collapse === 'collapsed' ? '' : null"
        [appTooltip]="
          dot.collapse ? (dot.collapse === 'collapsed' ? 'Expand merge' : 'Collapse merge') : ''
        "
        [style.left.px]="dot.x"
        [style.color]="laneColor(dot.color)"
        (click)="dot.collapse ? onDot($event, dot.collapse) : undefined"
      ></span>
    }
  `,
  styles: `
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      fill: none;
    }
    path {
      stroke: var(--lane-0);
      stroke-width: 1px;
      vector-effect: non-scaling-stroke;
    }
    path.dashed {
      stroke-dasharray: 2 3;
    }
    /* Under the crisp line, in its colour (#135). */
    path.glow {
      stroke-width: 3px;
      opacity: 0.6;
      filter: blur(3px);
    }
    /* Edges leaving the drawn lanes fade out at the column's edge. */
    svg.fades {
      mask-image: linear-gradient(to right, #000 calc(100% - 14px), transparent);
    }
    /* Centred on a half pixel, like the lanes (the column is 61 px tall,
       graph-paths.ts): a 9 px box then fills whole pixels. */
    .dot {
      position: absolute;
      top: 50%;
      box-sizing: border-box;
      width: 9px;
      height: 9px;
      margin: -4.5px 0 0 -4.5px;
      border-radius: 50%;
      background: currentColor;
    }
    .dot.glowing {
      box-shadow: 0 0 6px color-mix(in srgb, currentColor 60%, transparent);
    }
    .dot.merge {
      border: 1px solid currentColor;
      background: var(--panel);
    }
    /* A merge that collapses: its dot toggles it (spec §14). */
    .dot.toggles {
      cursor: pointer;
    }
    /* A larger target than the ring itself. */
    .dot.toggles::before {
      content: '';
      position: absolute;
      inset: -6px;
      border-radius: 50%;
    }
    /* Collapsed: a dash across the ring. */
    .dot.collapsed::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 3px;
      height: 1px;
      margin: -0.5px 0 0 -1.5px;
      background: currentColor;
    }
  `,
})
export class RowGraphView {
  readonly graph = input.required<RowGraph>();
  readonly glow = input<Glow>(null);
  /** The colour of the lane under the mouse, `null` once it leaves. */
  readonly hover = output<number | null>();
  /** A collapsing merge's dot: expand (`open`) or collapse it. */
  readonly toggleMerge = output<boolean>();

  protected readonly laneColor = laneColor;

  protected glows(color: number): boolean {
    const glow = this.glow();
    return glow === 'all' || glow === color;
  }

  protected laneUnder(event: MouseEvent): number | null {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return this.graph().laneColors[laneAt(event.clientX - box.left)] ?? null;
  }

  /** A merge's dot toggles it, and selects nothing. */
  protected onDot(event: MouseEvent, collapse: MergeState): void {
    event.stopPropagation();
    this.toggleMerge.emit(collapse === 'collapsed');
  }
}
