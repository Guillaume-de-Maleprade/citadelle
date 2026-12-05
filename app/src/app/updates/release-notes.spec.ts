import { parseReleaseNotes } from './release-notes';

describe('parseReleaseNotes', () => {
  it('reads headings, bullet lists and paragraphs', () => {
    const notes = "## What's Changed\n* Faster history\n- Smaller installer\n\nThanks to everyone.";
    expect(parseReleaseNotes(notes)).toEqual([
      { kind: 'heading', inlines: [{ kind: 'text', text: "What's Changed" }] },
      {
        kind: 'list',
        items: [
          [{ kind: 'text', text: 'Faster history' }],
          [{ kind: 'text', text: 'Smaller installer' }],
        ],
      },
      { kind: 'paragraph', inlines: [{ kind: 'text', text: 'Thanks to everyone.' }] },
    ]);
  });

  it('joins wrapped lines into one paragraph', () => {
    expect(parseReleaseNotes('One line\r\nand the next')).toEqual([
      { kind: 'paragraph', inlines: [{ kind: 'text', text: 'One line and the next' }] },
    ]);
  });

  it('shortens a generated PR line to its number, linked', () => {
    const notes = '* Add the updater by @someone in https://github.com/owner/repo/pull/198';
    expect(parseReleaseNotes(notes)).toEqual([
      {
        kind: 'list',
        items: [
          [
            { kind: 'text', text: 'Add the updater (' },
            { kind: 'link', text: '#198', href: 'https://github.com/owner/repo/pull/198' },
            { kind: 'text', text: ')' },
          ],
        ],
      },
    ]);
  });

  it('reads bold, inline code, Markdown links and bare URLs', () => {
    const notes =
      '**Full Changelog**: https://github.com/owner/repo/compare/v0.1.0...v0.2.0 and `cargo` [docs](https://example.com/a)';
    expect(parseReleaseNotes(notes)).toEqual([
      {
        kind: 'paragraph',
        inlines: [
          { kind: 'strong', text: 'Full Changelog' },
          { kind: 'text', text: ': ' },
          {
            kind: 'link',
            text: 'v0.1.0...v0.2.0',
            href: 'https://github.com/owner/repo/compare/v0.1.0...v0.2.0',
          },
          { kind: 'text', text: ' and ' },
          { kind: 'code', text: 'cargo' },
          { kind: 'text', text: ' ' },
          { kind: 'link', text: 'docs', href: 'https://example.com/a' },
        ],
      },
    ]);
  });

  it('keeps a link that is not http(s) as plain text', () => {
    expect(parseReleaseNotes('[run](javascript:alert(1))')).toEqual([
      { kind: 'paragraph', inlines: [{ kind: 'text', text: 'run' }] },
    ]);
  });

  it('keeps HTML as text', () => {
    expect(parseReleaseNotes('<img src=x onerror=alert(1)>')).toEqual([
      { kind: 'paragraph', inlines: [{ kind: 'text', text: '<img src=x onerror=alert(1)>' }] },
    ]);
  });
});
