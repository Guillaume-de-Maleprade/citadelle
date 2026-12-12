import { renderReleaseNotes } from './release-notes';

/** The notes as a DOM tree, to query what the prompt will show. */
function render(markdown: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderReleaseNotes(markdown);
  return root;
}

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
