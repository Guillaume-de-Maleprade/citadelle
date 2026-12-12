import DOMPurify from 'dompurify';
import { Marked, type Tokens, type TokenizerAndRendererExtension } from 'marked';

/**
 * Release notes as safe HTML (#224): GitHub-flavored Markdown read by
 * `marked`, then cleaned by DOMPurify.
 *
 * The notes can never inject markup or script. Raw HTML in the notes shows
 * as text, links keep only http(s) targets, and DOMPurify keeps only the
 * tags and attributes that Markdown makes. The `ReleaseNotes` view is the
 * only user.
 */
export function renderReleaseNotes(markdown: string): string {
  const html = notesMarkdown.parse(markdown, { async: false });
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'aria-description', 'align', 'start', 'type', 'checked', 'disabled'],
    ALLOWED_URI_REGEXP: HTTP_URL,
    ALLOW_DATA_ATTR: false,
  });
}

/** The only link targets the notes keep. */
const HTTP_URL = /^https?:\/\//i;

/**
 * The tags `marked` makes from GitHub-flavored Markdown (`input` is a task
 * list's checkbox). The `ReleaseNotes` view styles these same tags.
 */
const ALLOWED_TAGS = [
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'hr', 'br'],
  ...['ul', 'ol', 'li', 'input'],
  ...['strong', 'em', 'del', 'code', 'pre', 'a'],
  ...['table', 'thead', 'tbody', 'tr', 'th', 'td'],
];

/**
 * GitHub's " by @user in <PR URL>" becomes " (#N)", linked. An inline
 * extension, so code spans and code blocks keep the text as it is.
 */
const prCredit: TokenizerAndRendererExtension = {
  name: 'prCredit',
  level: 'inline',
  start: (src) => src.match(/ by @/)?.index,
  tokenizer(src) {
    const match =
      /^ by @[\w-]+(?:\[bot\])? in (https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/pull\/(\d+))/.exec(
        src,
      );
    if (match) return { type: 'prCredit', raw: match[0], href: match[1], number: match[2] };
    return undefined;
  },
  renderer: ({ href, number }) => ` (${anchor(href, `#${number}`)})`,
};

const notesMarkdown = new Marked({
  gfm: true,
  extensions: [prCredit],
  renderer: {
    /** Raw HTML shows as the text it is. */
    html({ text }: Tokens.HTML | Tokens.Tag): string {
      return escapeHtml(text);
    },
    /** An http(s) link, with a short label for a bare GitHub URL; else its text only. */
    link({ href, tokens, text }: Tokens.Link): string {
      const label = text === href ? escapeHtml(shortLabel(href)) : this.parser.parseInline(tokens);
      return HTTP_URL.test(href) ? anchor(href, label) : label;
    },
    /** An image shows as its alt text: the notes load nothing. */
    image({ text }: Tokens.Image): string {
      return escapeHtml(text);
    },
  },
});

/** A link whose URL shows in its accessible description, as a tooltip gives. */
function anchor(href: string, labelHtml: string): string {
  const url = escapeHtml(href);
  return `<a href="${url}" aria-description="${url}">${labelHtml}</a>`;
}

/** "#198" for a GitHub PR or issue, "a...b" for a compare URL, else the URL. */
function shortLabel(href: string): string {
  const github = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(pull|issues|compare)\/([^\s?#]+)$/.exec(
    href,
  );
  if (!github) return href;
  return github[1] === 'compare' ? github[2] : `#${github[2]}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
