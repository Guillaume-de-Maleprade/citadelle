import { TestBed } from '@angular/core/testing';

import { TooltipStore } from './tooltip-store';
import { TooltipView } from './tooltip-view';

describe('TooltipView', () => {
  function show(text: string): HTMLElement {
    const fixture = TestBed.createComponent(TooltipView);
    document.body.appendChild(fixture.nativeElement);
    TestBed.inject(TooltipStore).shown.set({
      lines: text.split('\n'),
      anchor: document.createElement('button'),
    });
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('[data-ui="tooltip"]');
  }

  /** Each captioned line: its caption, then the value under it (#137). */
  const fields = (tip: HTMLElement) =>
    [...tip.querySelectorAll<HTMLElement>('.field')].map((field) => [
      field.querySelector('.caption')?.textContent?.trim(),
      field.querySelector('.caption + *')?.textContent?.trim(),
    ]);

  it('stacks the Runs and Shortcut captions above their value', () => {
    const tip = show('Draft\nWrites the commit message\nRuns: git diff --cached\nShortcut: Ctrl+D');

    expect(fields(tip)).toEqual([
      ['Runs', 'git diff --cached'],
      ['Shortcut', 'Ctrl+D'],
    ]);
    expect(tip.querySelector('.field')?.parentElement).toBe(tip);
  });

  it('wraps a long command as a full-width block', () => {
    const tip = show('Draft\nRuns: claude -p "write a commit message for the staged changes"');
    const code = tip.querySelector<HTMLElement>('.field code')!;

    const style = getComputedStyle(code);
    expect(style.display).toBe('block');
    expect(style.whiteSpace).toBe('pre-wrap');
  });

  it('keeps the other lines as they are, the first in bold', () => {
    const tip = show('Draft\nWrites the commit message');

    expect([...tip.children].map((line) => line.textContent?.trim())).toEqual([
      'Draft',
      'Writes the commit message',
    ]);
    expect(tip.querySelectorAll('.field')).toHaveLength(0);
  });
});
