import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideMockCommands } from '../commands/mock-commands';
import { rowGraph } from './graph-paths';
import { GraphRow } from './lane-layout';
import { Glow, RowGraphView } from './row-graph';

/** Lane 0 passes through in colour 0; lane 1 curves in from colour 3 to the dot. */
const ROW: GraphRow = {
  lane: 0,
  color: 0,
  merge: true,
  edges: [
    { half: 'top', from: 0, to: 0, color: 0 },
    { half: 'top', from: 1, to: 0, color: 3 },
    { half: 'bottom', from: 0, to: 0, color: 0 },
  ],
  width: 2,
};

describe('a row of the graph, with its glow (#135)', () => {
  let fixture: ComponentFixture<RowGraphView>;

  function render(glow: Glow): HTMLElement {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    fixture = TestBed.createComponent(RowGraphView);
    fixture.componentRef.setInput('graph', rowGraph(ROW, 2));
    fixture.componentRef.setInput('glow', glow);
    fixture.detectChanges();
    return fixture.nativeElement;
  }
  const glowing = (host: HTMLElement) =>
    [...host.querySelectorAll<SVGPathElement>('path.glow')].map((path) => path.style.stroke);

  it('glows nothing when off', () => {
    const host = render(null);
    expect(glowing(host)).toEqual([]);
    expect(host.querySelector('.dot')!.classList).not.toContain('glowing');
  });

  it('glows every line and the dot, under the crisp lines', () => {
    const host = render('all');
    expect(glowing(host)).toEqual(['var(--lane-0)', 'var(--lane-3)']);
    const paths = [...host.querySelectorAll('svg.lanes path')];
    expect(paths.map((path) => path.classList.contains('glow'))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(host.querySelector('.dot')!.classList).toContain('glowing');
  });

  it("glows one lane's colour alone", () => {
    const host = render(3);
    expect(glowing(host)).toEqual(['var(--lane-3)']);
    expect(host.querySelector('.dot')!.classList).not.toContain('glowing');
  });

  it('reports the colour of the lane under the mouse, and null once it leaves', () => {
    const host = render(null);
    const seen: (number | null)[] = [];
    fixture.componentInstance.hover.subscribe((color) => seen.push(color));
    host.getBoundingClientRect = () => ({ left: 100 }) as DOMRect;

    host.dispatchEvent(new MouseEvent('mousemove', { clientX: 108 }));
    host.dispatchEvent(new MouseEvent('mousemove', { clientX: 121 }));
    host.dispatchEvent(new MouseEvent('mouseleave'));

    expect(seen).toEqual([0, 3, null]);
  });

  it('toggles a collapsing merge from its dot, with a styled tooltip', () => {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    fixture = TestBed.createComponent(RowGraphView);
    fixture.componentRef.setInput('graph', rowGraph({ ...ROW, collapse: 'collapsed' }, 2));
    fixture.detectChanges();
    const opened: boolean[] = [];
    fixture.componentInstance.toggleMerge.subscribe((open) => opened.push(open));

    const dot = fixture.nativeElement.querySelector('.dot') as HTMLElement;
    expect(dot.getAttribute('aria-description')).toBe('Expand merge');
    expect(dot.hasAttribute('title')).toBe(false);
    dot.click();

    expect(opened).toEqual([true]);
  });
});
