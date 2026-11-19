import { PACK_NAMES, iconMarkup, loadPack, packIconsMatching } from './icon-pack';

describe('icon packs', () => {
  it('ships Lucide', () => {
    expect(PACK_NAMES).toEqual(['lucide']);
  });

  it('lists current names only and draws an alias as its current icon', async () => {
    const lucide = await loadPack('lucide');

    expect(lucide.names).toContain('git-fork');
    expect(lucide.names).not.toContain('alarm-check');
    expect(lucide.svg('alarm-check')).toBe(lucide.svg('alarm-clock-check'));
    expect(lucide.svg('nope')).toBeNull();
  });

  it('draws single-tone with the client stroke, on a 24 px grid', async () => {
    const svg = (await loadPack('lucide')).svg('git-fork')!;

    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 24 24"/);
    expect(svg).toContain('<circle');
    expect(svg).not.toContain('class="duo"');
    expect(svg).not.toContain('stroke-width');
  });

  it('searches by name and by alias, answering current names', async () => {
    const lucide = await loadPack('lucide');

    expect(packIconsMatching(lucide, ' Fork ')).toContain('git-fork');
    expect(packIconsMatching(lucide, 'alarm-check')).toEqual(['alarm-clock-check']);
    expect(packIconsMatching(lucide, '')).toBe(lucide.names);
  });

  it('draws a pack icon once its pack has loaded, and a bare name at once', async () => {
    expect(iconMarkup('push')).toContain('class="duo"');
    expect(iconMarkup('material:home')).toBeNull();

    await loadPack('lucide');

    expect(iconMarkup('lucide:git-fork')).toContain('<circle');
    expect(iconMarkup('lucide:nope')).toBeNull();
  });
});
