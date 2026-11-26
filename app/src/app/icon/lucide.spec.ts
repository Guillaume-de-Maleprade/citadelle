import { iconMarkup, loadLucide, lucideIconsMatching } from './lucide';

describe('Lucide', () => {
  it('lists current names only and draws an alias as its current icon', async () => {
    const lucide = await loadLucide();

    expect(lucide.names).toContain('git-fork');
    expect(lucide.names).not.toContain('alarm-check');
    expect(lucide.current('alarm-check')).toBe('alarm-clock-check');
    expect(lucide.svg('alarm-check')).toBe(lucide.svg('alarm-clock-check'));
    expect(lucide.svg('nope')).toBeNull();
  });

  it('draws on a 24 px grid without stroke styling of its own', async () => {
    const svg = (await loadLucide()).svg('git-fork')!;

    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 24 24"/);
    expect(svg).toContain('<circle');
    expect(svg).not.toContain('stroke-width');
  });

  it('searches by name and by alias, answering current names', async () => {
    const lucide = await loadLucide();

    expect(lucideIconsMatching(lucide, ' Fork ')).toContain('git-fork');
    expect(lucideIconsMatching(lucide, 'x')[0]).toBe('x');
    const arrow = lucideIconsMatching(lucide, 'arrow');
    const firstOther = arrow.findIndex((n) => !n.startsWith('arrow'));
    expect(firstOther).toBeGreaterThan(0);
    expect(arrow.slice(firstOther).some((n) => n.startsWith('arrow'))).toBe(false);
    expect(lucideIconsMatching(lucide, 'alarm-check')).toEqual(['alarm-clock-check']);
    expect(lucideIconsMatching(lucide, '')).toBe(lucide.names);
  });

  it('draws any icon once the full set has loaded, a window icon by its alias too', async () => {
    await loadLucide();

    expect(iconMarkup('git-fork')).toContain('<circle');
    expect(iconMarkup('alarm-check')).toBe(iconMarkup('alarm-clock-check'));
    expect(iconMarkup('trash-2')).toBe(iconMarkup('trash'));
    expect(iconMarkup('lucide:git-fork')).toBeNull();
    expect(iconMarkup('fetch')).toBeNull();
  });
});
