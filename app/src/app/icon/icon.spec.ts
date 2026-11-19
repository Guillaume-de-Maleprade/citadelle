import { TestBed } from '@angular/core/testing';

import { Icon } from './icon';
import { loadPack } from './icon-pack';

function draw(name: string): SVGElement | null {
  const fixture = TestBed.createComponent(Icon);
  fixture.componentRef.setInput('name', name);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('svg');
}

describe('Icon', () => {
  it('draws the named icon with its duotone layer', () => {
    const svg = draw('push');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.querySelector('g.duo')).not.toBeNull();
    expect(svg?.querySelectorAll('path').length).toBeGreaterThan(1);
  });

  it('draws a pack icon single-tone once the pack has loaded', async () => {
    await loadPack('lucide');
    const svg = draw('lucide:git-fork');
    expect(svg?.querySelector('g.duo')).toBeNull();
    expect(svg?.querySelectorAll('circle').length).toBe(3);
  });

  it('draws the play triangle for a name nothing draws', async () => {
    await loadPack('lucide');
    expect(draw('lucide:nope')?.innerHTML).toContain('M8 5.5v13l10-6.5z');
  });
});
