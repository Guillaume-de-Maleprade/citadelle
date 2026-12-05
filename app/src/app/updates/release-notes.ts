/**
 * A small reader for release notes (#203): only the Markdown that GitHub's
 * generated notes use. Headings, bullet lists, paragraphs, bold, inline code,
 * Markdown links and bare URLs. Everything else stays as text.
 *
 * It returns data, not HTML, so the notes can never inject markup. The
 * `ReleaseNotes` view is the only user: a full Markdown library can replace
 * both files later.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

export type Block =
  | { kind: 'heading'; inlines: Inline[] }
  | { kind: 'list'; items: Inline[][] }
  | { kind: 'paragraph'; inlines: Inline[] };

export function parseReleaseNotes(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: Inline[][] | null = null;

  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', inlines: inlines(paragraph.join(' ')) });
    if (list) blocks.push({ kind: 'list', items: list });
    paragraph = [];
    list = null;
  };

  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^[*+-]\s+(.*)$/.exec(line);
    if (!line) {
      flush();
    } else if (heading) {
      flush();
      blocks.push({ kind: 'heading', inlines: inlines(heading[1]) });
    } else if (item) {
      if (paragraph.length) flush();
      (list ??= []).push(inlines(item[1]));
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** GitHub's "by @user in <PR URL>" becomes "(#N)", linked. */
const PR_CREDIT =
  / by @[\w-]+(?:\[bot\])? in (https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/pull\/\d+)/g;

const INLINE =
  /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^()\s]+(?:\([^()\s]*\))?)\)|(https?:\/\/[^\s<>()]+)/g;

function inlines(text: string): Inline[] {
  const out: Inline[] = [];
  const push = (inline: Inline) => {
    const last = out.at(-1);
    if (inline.kind === 'text' && last?.kind === 'text') last.text += inline.text;
    else if (inline.kind !== 'text' || inline.text) out.push(inline);
  };
  const source = text.replace(PR_CREDIT, ' ([#PR]($1))');
  let at = 0;
  for (const match of source.matchAll(INLINE)) {
    push({ kind: 'text', text: source.slice(at, match.index) });
    const [, strong, code, label, target, bare] = match;
    if (strong !== undefined) push({ kind: 'strong', text: strong });
    else if (code !== undefined) push({ kind: 'code', text: code });
    else if (label !== undefined) push(link(label === '#PR' ? null : label, target));
    else push(link(null, bare));
    at = match.index + match[0].length;
  }
  push({ kind: 'text', text: source.slice(at) });
  return out;
}

/** A link to an http(s) URL; anything else keeps only its text. */
function link(label: string | null, href: string): Inline {
  const text = label ?? shortLabel(href);
  return /^https?:\/\//i.test(href) ? { kind: 'link', text, href } : { kind: 'text', text };
}

/** "#198" for a GitHub PR or issue, "a...b" for a compare URL, else the URL. */
function shortLabel(href: string): string {
  const github = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(pull|issues|compare)\/([^\s?#]+)$/.exec(
    href,
  );
  if (!github) return href;
  return github[1] === 'compare' ? github[2] : `#${github[2]}`;
}
