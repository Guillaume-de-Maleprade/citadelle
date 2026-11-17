import { TestBed } from '@angular/core/testing';

import { Icon } from './icon';

describe('Icon', () => {
  it('draws the named icon with its duotone layer', () => {
    const fixture = TestBed.createComponent(Icon);
    fixture.componentRef.setInput('name', 'push');
    fixture.detectChanges();

    const svg = (fixture.nativeElement as HTMLElement).querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.querySelector('g.duo')).not.toBeNull();
    expect(svg?.querySelectorAll('path').length).toBeGreaterThan(1);
  });
});
