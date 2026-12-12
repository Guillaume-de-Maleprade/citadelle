import DOMPurify from 'dompurify';
import { Marked, type Tokens } from 'marked';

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
  const html = marked.parse(markdown.replace(PR_CREDIT, ' ([#$2]($1))'), { async: false });
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'align', 'start', 'type', 'checked', 'disabled'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  });
}

/** GitHub's "by @user in <PR URL>" becomes "(#N)", linked. */
const PR_CREDIT =
  / by @[\w-]+(?:\[bot\])? in (https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/pull\/(\d+))/g;

const ALLOWED_TAGS = [
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'hr', 'br'],
  ...['ul', 'ol', 'li', 'input'],
  ...['strong', 'em', 'del', 'code', 'pre', 'a'],
  ...['table', 'thead', 'tbody', 'tr', 'th', 'td'],
];

const marked = new Marked({
  gfm: true,
  renderer: {
    /** Raw HTML shows as the text it is. */
    html({ text }: Tokens.HTML | Tokens.Tag): string {
      return escape(text);
    },
    /** An http(s) link, with a short label for a bare GitHub URL; else its text only. */
    link({ href, tokens, text }: Tokens.Link): string {
      const label = text === href ? escape(shortLabel(href)) : this.parser.parseInline(tokens);
      return /^https?:\/\//i.test(href) ? `<a href="${escape(href)}">${label}</a>` : label;
    },
  },
});

/** "#198" for a GitHub PR or issue, "a...b" for a compare URL, else the URL. */
function shortLabel(href: string): string {
  const github = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(pull|issues|compare)\/([^\s?#]+)$/.exec(
    href,
  );
  if (!github) return href;
  return github[1] === 'compare' ? github[2] : `#${github[2]}`;
}

function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
