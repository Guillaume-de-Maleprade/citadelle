import { TestBed } from '@angular/core/testing';

import { DiffLine, FileDiff, Zone } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { LayoutStore } from '../layout-store';
import { TOOLTIP_DELAY_MS, TooltipStore } from '../tooltip/tooltip-store';
import { DiffPane } from './diff-pane';
import { FileDiffCard } from './file-diff';

function line(kind: DiffLine['kind'], text: string): DiffLine {
  return { kind, oldLine: null, newLine: null, text };
}

const FILE: FileDiff = {
  status: 'M',
  path: 'src/main.rs',
  oldPath: null,
  added: 1,
  removed: 1,
  binary: null,
  hunks: [
    {
      header: '@@ -1,2 +1,2 @@',
      lines: [
        line('context', 'fn main() {'),
        line('removed', 'let count = 1;'),
        line('added', 'let total = 1;'),
      ],
    },
  ],
};

describe('word highlights in a file card', () => {
  function render(conflicts: number | null, view: 'unified' | 'split'): HTMLElement {
    TestBed.configureTestingModule({
      providers: [provideMockCommands(new MockCommands()), DiffPane],
    });
    TestBed.inject(LayoutStore).layout.update((layout) => ({ ...layout, diffView: view }));
    const fixture = TestBed.createComponent(FileDiffCard);
    fixture.componentRef.setInput('file', FILE);
    fixture.componentRef.setInput('conflicts', conflicts);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const marked = (host: HTMLElement, row: string) =>
    [...host.querySelectorAll(`${row} .word-hl`)].map((span) => span.textContent);

  it.each(['unified', 'split'] as const)('marks the changed word on both sides, in %s', (view) => {
    const host = render(null, view);
    const row = view === 'unified' ? '.line' : '.half';
    expect(marked(host, `${row}.removed`)).toEqual(['count']);
    expect(marked(host, `${row}.added`)).toEqual(['total']);
    // The syntax colour stays on the line's keyword, and the text is whole.
    expect(host.querySelector(`${row}.added .t-keyword`)?.textContent).toBe('let');
    expect(host.querySelector(`${row}.added .code`)?.textContent?.trim()).toBe('let total = 1;');
  });

  it('shows no word highlights in a conflict diff', () => {
    expect(render(1, 'unified').querySelectorAll('.word-hl').length).toBe(0);
  });
});

describe('hunk header in a file card', () => {
  function render(file: FileDiff, view: 'unified' | 'split', untracked = false): HTMLElement {
    TestBed.configureTestingModule({
      providers: [provideMockCommands(new MockCommands()), DiffPane],
    });
    TestBed.inject(LayoutStore).layout.update((layout) => ({ ...layout, diffView: view }));
    const fixture = TestBed.createComponent(FileDiffCard);
    fixture.componentRef.setInput('file', file);
    fixture.componentRef.setInput('untracked', untracked);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const withHeader = (header: string): FileDiff => ({
    ...FILE,
    hunks: [{ ...FILE.hunks[0], header }],
  });

  it.each(['unified', 'split'] as const)(
    'shows the line range, the muted context and the raw line as tooltip, in %s',
    (view) => {
      const head = render(withHeader('@@ -1,2 +1,2 @@ fn main() {'), view).querySelector(
        '.hunk-head',
      );
      // .hunk-head keeps white space, so the template must add none.
      expect(head?.querySelector('.hunk-text')?.textContent).toBe('Lines 1–2fn main() {');
      expect(head?.querySelector('.hunk-range')?.textContent?.trim()).toBe('Lines 1–2');
      expect(head?.querySelector('.hunk-context')?.textContent?.trim()).toBe('fn main() {');
      expect(head?.getAttribute('aria-description')).toBe('@@ -1,2 +1,2 @@ fn main() {');
    },
  );

  it('shows the raw line on hover anywhere over the hunk header row (#277)', () => {
    vi.useFakeTimers();
    try {
      const head = render(withHeader('@@ -1,2 +1,2 @@ fn main() {'), 'unified').querySelector(
        '.hunk-head',
      )!;
      head.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(TestBed.inject(TooltipStore).shown()).toEqual({
        lines: ['@@ -1,2 +1,2 @@ fn main() {'],
        anchor: head,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows no context element when Git gives none', () => {
    expect(render(FILE, 'unified').querySelector('.hunk-context')).toBeNull();
  });

  it('names a wholly added or untracked file', () => {
    const added: FileDiff = {
      ...FILE,
      status: 'A',
      hunks: [{ header: '@@ -0,0 +1,3 @@', lines: [] }],
    };
    expect(render(added, 'unified').querySelector('.hunk-range')?.textContent?.trim()).toBe(
      'New file · 3 lines',
    );
  });

  it('names a wholly deleted file', () => {
    const deleted: FileDiff = {
      ...FILE,
      status: 'D',
      hunks: [{ header: '@@ -1,40 +0,0 @@', lines: [] }],
    };
    expect(render(deleted, 'unified').querySelector('.hunk-range')?.textContent?.trim()).toBe(
      'Deleted file · 40 lines',
    );
  });
});

describe('file card height before it is drawn', () => {
  it('reserves the compact header, the hunk header and the rows (spec §16)', () => {
    TestBed.configureTestingModule({
      providers: [provideMockCommands(new MockCommands()), DiffPane],
    });
    TestBed.inject(LayoutStore).layout.update((layout) => ({ ...layout, diffView: 'unified' }));
    const fixture = TestBed.createComponent(FileDiffCard);
    fixture.componentRef.setInput('file', FILE);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    // A 26px file header and the card's two 1px borders, one 22px hunk header, three 18px rows.
    expect(host.style.getPropertyValue('contain-intrinsic-block-size')).toBe('auto 104px');
  });
});

describe('collapsing a file card', () => {
  function render(zone: Zone | null) {
    TestBed.configureTestingModule({
      providers: [provideMockCommands(new MockCommands()), DiffPane],
    });
    TestBed.inject(LayoutStore).layout.update((layout) => ({ ...layout, diffView: 'unified' }));
    const fixture = TestBed.createComponent(FileDiffCard);
    fixture.componentRef.setInput('file', FILE);
    fixture.componentRef.setInput('zone', zone);
    const clicks: MouseEvent[] = [];
    fixture.componentInstance.headerClick.subscribe((event) => clicks.push(event));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const head = host.querySelector<HTMLElement>('header')!;
    const click = (target: HTMLElement, init: MouseEventInit = {}) => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
      fixture.detectChanges();
    };
    return { host, head, clicks, click, open: () => !!host.querySelector('.diff') };
  }

  it('shows a collapsed file as its header only, with no Show diff row', () => {
    const { host, open } = render('staged');
    expect(open()).toBe(false);
    expect(host.children).toHaveLength(1);
    expect(host.textContent).not.toContain('Show diff');
    // The 26px header and the card's two 1px borders.
    expect(host.style.getPropertyValue('contain-intrinsic-block-size')).toBe('auto 28px');
  });

  it('starts expanded in Unstaged and in commit details', () => {
    expect(render('unstaged').open()).toBe(true);
    TestBed.resetTestingModule();
    expect(render(null).open()).toBe(true);
  });

  it('toggles the file and selects it on a plain header click', () => {
    const { head, clicks, click, open } = render('staged');
    click(head.querySelector('.path')!);
    expect(open()).toBe(true);
    expect(clicks).toHaveLength(1);
    click(head);
    expect(open()).toBe(false);
  });

  it('keeps the file as it is on a click on a header button', () => {
    const { head, click, open } = render('staged');
    const stage = [...head.querySelectorAll<HTMLElement>('button')].find((button) =>
      button.textContent?.includes('Unstage file'),
    )!;
    click(stage);
    expect(open()).toBe(false);
  });

  it('only changes the selection on a Ctrl-click or Shift-click', () => {
    const { head, clicks, click, open } = render('staged');
    click(head, { ctrlKey: true });
    click(head, { shiftKey: true });
    expect(open()).toBe(false);
    expect(clicks).toHaveLength(2);
  });
});
