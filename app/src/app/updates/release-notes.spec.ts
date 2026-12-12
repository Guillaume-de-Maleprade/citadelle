import { renderReleaseNotes } from './release-notes';

/** The notes as a DOM tree, to query what the prompt will show. */
function render(markdown: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderReleaseNotes(markdown);
  return root;
}

/** The body of the v0.1.1 release, as GitHub stores it. */
const V0_1_1_NOTES = `Repos now open in under half a second.

## Install

- **Installer:** \`Citadelle_0.1.1_x64-setup.exe\`. Installed copies of 0.1.0 offer this update at their next launch.
- **Portable:** \`Citadelle_0.1.1_x64-portable.zip\` holds the app, the \`citadelle\` CLI, the README and the licenses.

Windows 11 only. Git 2.40 or later must be on PATH.

## Faster repo open

The time until the history shows, release build:

| Repo | 0.1.0 | 0.1.1 |
|---|---|---|
| git.git (86k commits), first open | about 2000 ms | 385 ms |
| git.git, later opens | about 2000 ms | 218 ms |
| citadelle | about 2000 ms | 204 ms |

## Fixes

- The app no longer opens to an empty window when it starts on the repo of the tab that is already shown.

**Full Changelog**: https://github.com/Guillaume-de-Maleprade/citadelle/compare/v0.1.0...v0.1.1`;

describe('renderReleaseNotes', () => {
  it('reads headings, bullet lists and paragraphs', () => {
    const root = render("## What's Changed\n* Faster history\n* Smaller installer\n\nThanks.");
    expect(root.querySelector('h2')?.textContent).toBe("What's Changed");
    expect([...root.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Faster history',
      'Smaller installer',
    ]);
    expect(root.querySelector('p')?.textContent).toBe('Thanks.');
  });

  it('reads a GitHub table', () => {
    const root = render('| Repo | 0.1.0 | 0.1.1 |\n|---|---|---|\n| git.git | 2000 ms | 385 ms |');
    expect([...root.querySelectorAll('th')].map((th) => th.textContent)).toEqual([
      'Repo',
      '0.1.0',
      '0.1.1',
    ]);
    expect([...root.querySelectorAll('tbody td')].map((td) => td.textContent)).toEqual([
      'git.git',
      '2000 ms',
      '385 ms',
    ]);
    expect(root.textContent).not.toContain('|');
  });

  it('reads nested and ordered lists', () => {
    const root = render('1. First\n   - Inner\n2. Second');
    expect(root.querySelectorAll('ol > li')).toHaveLength(2);
    expect(root.querySelector('ol > li > ul > li')?.textContent).toBe('Inner');
  });

  it('reads code blocks, italic and strikethrough', () => {
    const root = render('```\ngit gc\n```\n\n*soon* ~~never~~');
    expect(root.querySelector('pre > code')?.textContent).toBe('git gc\n');
    expect(root.querySelector('em')?.textContent).toBe('soon');
    expect(root.querySelector('del')?.textContent).toBe('never');
  });

  it('shortens a generated PR line to its number, linked', () => {
    const root = render('* Add the updater by @someone in https://github.com/owner/repo/pull/198');
    expect(root.querySelector('li')?.textContent).toBe('Add the updater (#198)');
    expect(root.querySelector('a')?.getAttribute('href')).toBe(
      'https://github.com/owner/repo/pull/198',
    );
  });

  it('keeps a PR credit inside code as it is', () => {
    const credit = 'by @a in https://github.com/o/r/pull/3';
    const root = render(`\`x ${credit}\`\n\n\`\`\`\nx ${credit}\n\`\`\``);
    expect(root.querySelector('p > code')?.textContent).toBe(`x ${credit}`);
    expect(root.querySelector('pre > code')?.textContent).toBe(`x ${credit}\n`);
    expect(root.querySelector('a')).toBeNull();
  });

  it('shows an image as its alt text, and loads nothing', () => {
    const root = render('![the logo](https://example.com/logo.png)');
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent?.trim()).toBe('the logo');
  });

  it('reads the v0.1.1 notes, table included', () => {
    const root = render(V0_1_1_NOTES);
    expect(root.querySelectorAll('h2')).toHaveLength(3);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(root.querySelector('tbody td')?.textContent).toBe('git.git (86k commits), first open');
    expect(root.querySelector('li strong')?.textContent).toBe('Installer:');
    expect(root.querySelector('li code')?.textContent).toBe('Citadelle_0.1.1_x64-setup.exe');
    expect([...root.querySelectorAll('a')].at(-1)?.textContent).toBe('v0.1.0...v0.1.1');
    expect(root.textContent).not.toContain('|---');
  });

  it('shortens a bare compare URL to its range', () => {
    const root = render(
      '**Full Changelog**: https://github.com/owner/repo/compare/v0.1.0...v0.2.0',
    );
    expect(root.querySelector('strong')?.textContent).toBe('Full Changelog');
    expect(root.querySelector('a')?.textContent).toBe('v0.1.0...v0.2.0');
  });

  it('keeps a Markdown link label', () => {
    const link = render('[docs](https://example.com/a)').querySelector('a')!;
    expect(link.textContent).toBe('docs');
    expect(link.getAttribute('href')).toBe('https://example.com/a');
  });

  it('keeps raw HTML inert, as text', () => {
    const root = render('<img src=x onerror=alert(1)>\n\nA <script>alert(1)</script> line');
    expect(root.querySelector('img, script')).toBeNull();
    expect(root.querySelector('[onerror]')).toBeNull();
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('keeps a link that is not http(s) as plain text', () => {
    const root = render('[run](javascript:alert(1)) and <javascript:alert(2)>');
    expect(root.querySelector('a')).toBeNull();
    expect(root.textContent).toContain('run');
  });
});
