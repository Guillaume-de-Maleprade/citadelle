/**
 * Syntax colours for diff lines, picked by file extension (spec §15). A small
 * line-at-a-time tokenizer: keywords, strings, comments and numbers. Good
 * enough for reading a diff; not a parser.
 */

export type TokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number';

export interface Token {
  kind: TokenKind;
  text: string;
}

interface Language {
  keywords: ReadonlySet<string>;
  lineComments: readonly string[];
  blockComment?: readonly [string, string];
  quotes: readonly string[];
}

function language(
  keywords: string,
  lineComments: string[],
  quotes: string[],
  blockComment?: [string, string],
): Language {
  return {
    keywords: new Set(keywords.split(/\s+/).filter(Boolean)),
    lineComments,
    blockComment,
    quotes,
  };
}

const C_BLOCK: [string, string] = ['/*', '*/'];

const RUST = language(
  `as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move
   mut pub ref return self Self static struct super trait true type unsafe use where while`,
  ['//'],
  ['"'],
  C_BLOCK,
);
const TYPESCRIPT = language(
  `abstract any as async await boolean break case catch class const continue default delete do else enum export
   extends false finally for from function if implements import in instanceof interface let new null number of
   private protected public readonly return static string super switch this throw true try type typeof undefined
   var void while yield`,
  ['//'],
  ['"', "'", '`'],
  C_BLOCK,
);
const PYTHON = language(
  `and as assert async await break class continue def del elif else except False finally for from global if import
   in is lambda None nonlocal not or pass raise return True try while with yield`,
  ['#'],
  ['"', "'"],
);
const SHELL = language(
  `case do done elif else esac exit export fi for function if in local return set then until while`,
  ['#'],
  ['"', "'"],
);
const POWERSHELL = language(
  `begin break catch continue do else elseif end exit filter finally for foreach function if in param process
   return switch throw trap try until while`,
  ['#'],
  ['"', "'"],
  ['<#', '#>'],
);
const C_LIKE = language(
  `auto bool break case catch char class const continue default delete do double else enum extern false float for
   goto if inline int long namespace new null nullptr private protected public return short signed sizeof static
   struct switch template this throw true try typedef typename union unsigned using var virtual void volatile while
   func package import go defer chan map range select interface type string`,
  ['//'],
  ['"', "'"],
  C_BLOCK,
);
const CSS = language(`important`, [], ['"', "'"], C_BLOCK);
const DATA = language(`true false null`, ['#'], ['"', "'"]);
const JSON_LANGUAGE = language(`true false null`, [], ['"']);

const BY_EXTENSION: Record<string, Language> = {
  rs: RUST,
  ts: TYPESCRIPT,
  tsx: TYPESCRIPT,
  js: TYPESCRIPT,
  jsx: TYPESCRIPT,
  mjs: TYPESCRIPT,
  cjs: TYPESCRIPT,
  py: PYTHON,
  sh: SHELL,
  bash: SHELL,
  ps1: POWERSHELL,
  psm1: POWERSHELL,
  c: C_LIKE,
  h: C_LIKE,
  cpp: C_LIKE,
  hpp: C_LIKE,
  cs: C_LIKE,
  java: C_LIKE,
  kt: C_LIKE,
  go: C_LIKE,
  css: CSS,
  scss: CSS,
  toml: DATA,
  yml: DATA,
  yaml: DATA,
  json: JSON_LANGUAGE,
};

/** The language for this path's extension, or `null` for none (plain text). */
function languageFor(path: string): Language | null {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  return BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null;
}

const WORD = /[A-Za-z_$][\w$]*/y;
const NUMBER = /\d[\w.]*/y;

/** Splits one line into coloured tokens; their texts join back to `text`. */
export function highlight(text: string, path: string): Token[] {
  const lang = languageFor(path);
  if (!lang) return [{ kind: 'plain', text }];
  const tokens: Token[] = [];
  const push = (kind: TokenKind, part: string) => {
    const last = tokens.at(-1);
    if (last && last.kind === kind && kind === 'plain') last.text += part;
    else tokens.push({ kind, text: part });
  };
  let i = 0;
  while (i < text.length) {
    if (lang.lineComments.some((start) => text.startsWith(start, i))) {
      push('comment', text.slice(i));
      break;
    }
    const block = lang.blockComment;
    if (block && text.startsWith(block[0], i)) {
      const end = text.indexOf(block[1], i + block[0].length);
      const stop = end < 0 ? text.length : end + block[1].length;
      push('comment', text.slice(i, stop));
      i = stop;
      continue;
    }
    const char = text[i];
    if (lang.quotes.includes(char)) {
      let j = i + 1;
      while (j < text.length && text[j] !== char) j += text[j] === '\\' ? 2 : 1;
      const stop = Math.min(j + 1, text.length);
      push('string', text.slice(i, stop));
      i = stop;
      continue;
    }
    const afterWord = i > 0 && /[\w$]/.test(text[i - 1]);
    if (!afterWord) {
      NUMBER.lastIndex = i;
      const number = NUMBER.exec(text);
      if (number) {
        push('number', number[0]);
        i += number[0].length;
        continue;
      }
      WORD.lastIndex = i;
      const word = WORD.exec(text);
      if (word) {
        push(lang.keywords.has(word[0]) ? 'keyword' : 'plain', word[0]);
        i += word[0].length;
        continue;
      }
    }
    push('plain', char);
    i++;
  }
  return tokens;
}
