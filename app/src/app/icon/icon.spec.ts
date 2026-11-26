import { TestBed } from '@angular/core/testing';

import { Icon } from './icon';
import { loadLucide } from './lucide';

function draw(name: string): SVGElement | null {
  const fixture = TestBed.createComponent(Icon);
  fixture.componentRef.setInput('name', name);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('svg');
}

const PLAY = 'M5 5a2 2 0 0 1 3.008-1.728';

describe('Icon', () => {
  it('draws a window icon at once, single-tone', () => {
    const svg = draw('git-merge');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.querySelectorAll('circle').length).toBe(2);
    expect(svg?.querySelector('.duo')).toBeNull();
  });

  it('draws any Lucide icon once the full set has loaded', async () => {
    await loadLucide();
    expect(draw('git-fork')?.querySelectorAll('circle').length).toBe(3);
  });

  it('draws the play triangle for a name Lucide lacks', async () => {
    await loadLucide();
    expect(draw('fetch')?.innerHTML).toContain(PLAY);
    expect(draw('lucide:git-fork')?.innerHTML).toContain(PLAY);
  });
});
