// PROTOTYPE (issue #91), throwaway: should Lucide replace the client's own
// (Crest) icons as the default set? Builds index.html next to this file from
// the real icon data: app/src/app/icon/built-in-icons.ts and
// assets/icon-packs/lucide.json. Run: node prototypes/lucide-default-icons/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

// Crest: evaluate the ICONS object literal straight out of the TS source.
const ts = readFileSync(join(root, 'app/src/app/icon/built-in-icons.ts'), 'utf8');
const literal = ts.slice(ts.indexOf('const ICONS = ') + 14, ts.indexOf('} satisfies') + 1);
const crest = Function(`return (${literal});`)();

const lucide = JSON.parse(readFileSync(join(root, 'assets/icon-packs/lucide.json'), 'utf8'));
const body = (name) => {
  const cur = lucide.icons[name] ? name : lucide.aliases[name]?.parent;
  if (!cur || !lucide.icons[cur]) throw new Error(`no Lucide icon "${name}"`);
  return lucide.icons[cur].body;
};

// Each bare name -> best Lucide match first, then alternatives.
const MAP = {
  fetch: ['refresh-cw', 'cloud-download', 'arrow-down-up'],
  pull: ['arrow-down-to-line'],
  push: ['arrow-up-from-line'],
  branch: ['git-branch', 'git-fork'],
  commit: ['git-commit-horizontal'],
  merge: ['git-merge'],
  rebase: ['git-pull-request-arrow', 'git-compare-arrows', 'list-restart'],
  stash: ['archive'],
  unstash: ['archive-restore'],
  tag: ['tag'],
  stage: ['plus', 'square-plus', 'circle-plus'],
  unstage: ['minus', 'square-minus'],
  discard: ['eraser', 'undo-2', 'rotate-ccw', 'circle-x'],
  file: ['file'],
  repo: ['folder-git-2', 'folder', 'book-marked'],
  search: ['search'],
  run: ['play'],
  shield: ['shield-check'],
  warning: ['triangle-alert'],
  copy: ['copy'],
  undo: ['undo-2', 'undo', 'undo-dot', 'iteration-ccw'],
  edit: ['pencil'],
  ai: ['bot', 'brain', 'wand-sparkles'],
  sparkles: ['sparkles'],
  history: ['history'],
  settings: ['sliders-horizontal', 'settings'],
  sun: ['sun'],
  moon: ['moon'],
  chevron: ['chevron-down'],
  check: ['check'],
  close: ['x'],
  external: ['external-link'],
  terminal: ['square-terminal', 'terminal'],
  checkout: ['git-commit-vertical', 'log-in', 'arrow-down-to-dot'],
  'cherry-pick': ['cherry', 'git-pull-request-create-arrow'],
  reset: ['skip-back', 'rotate-ccw', 'timer-reset', 'step-back'],
  trash: ['trash-2'],
  'diff-unified': ['rows-2'],
  'diff-split': ['columns-2'],
  wrap: ['text-wrap'],
  'collapse-all': ['chevrons-down-up'],
  'expand-all': ['chevrons-up-down'],
};
const WEAK = ['undo', 'fetch', 'rebase', 'cherry-pick', 'checkout', 'reset', 'ai', 'discard', 'repo', 'stage'];

const missing = Object.keys(crest).filter((n) => !MAP[n]);
if (missing.length) throw new Error(`unmapped Crest names: ${missing.join(', ')}`);

const data = {
  version: lucide.info.version,
  crest,
  map: MAP,
  weak: WEAK,
  lucide: Object.fromEntries([...new Set(Object.values(MAP).flat())].map((n) => [n, body(n)])),
};

const html = readFileSync(join(here, 'template.html'), 'utf8').replace(
  '/*DATA*/',
  `const DATA = ${JSON.stringify(data)};`,
);
writeFileSync(join(here, 'index.html'), html);
console.log(`index.html: ${Object.keys(crest).length} Crest icons, Lucide ${data.version}`);
