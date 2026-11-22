// Fails when code uses a term GLOSSARY.md lists under _Avoid_.
// Run from anywhere:  node scripts/check-glossary.mjs
//
// Checks identifiers and file names, where a renamed concept leaves the
// longest trail: ActionForm, action_form, action-form.ts and their plurals all
// match "action form". Prose in comments and UI strings is left to the reviewer.
// Skipped terms: single words ("key", "name"), too common to flag mechanically,
// and terms with a parenthetical note ("user file (that holds actions and
// settings)"), which are valid terms elsewhere.
// A line that must keep an avoided term ends with `glossary-allow` in a comment.

import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scanned = ['crates', 'app/src'];
const extensions = /\.(rs|ts|html|css)$/;

function words(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function plural(word) {
  return word.endsWith('y') ? word.slice(0, -1) + 'ies' : word + 's';
}

async function avoidedTerms() {
  const glossary = await readFile(join(root, 'GLOSSARY.md'), 'utf8');
  const terms = [];
  for (const line of glossary.split(/\r?\n/)) {
    const match = line.match(/^_Avoid_:\s*(.*)$/);
    if (!match) continue;
    for (const raw of match[1].split(',')) {
      if (raw.includes('(')) continue;
      const term = words(raw);
      if (term.length > 1) terms.push(term);
    }
  }
  return terms;
}

function contains(identifierWords, term) {
  const last = term.length - 1;
  for (let i = 0; i + term.length <= identifierWords.length; i++) {
    let ok = true;
    for (let j = 0; j < term.length && ok; j++) {
      const word = identifierWords[i + j];
      ok = word === term[j] || (j === last && word === plural(term[j]));
    }
    if (ok) return true;
  }
  return false;
}

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'target') yield* files(path);
    } else if (extensions.test(entry.name)) {
      yield path;
    }
  }
}

const terms = await avoidedTerms();
const hits = [];
for (const dir of scanned) {
  for await (const path of files(join(root, dir))) {
    const name = relative(root, path).replaceAll('\\', '/');
    const lines = [name, ...(await readFile(path, 'utf8')).split(/\r?\n/)];
    lines.forEach((line, index) => {
      if (line.includes('glossary-allow')) return;
      const identifiers = line.match(/[A-Za-z0-9_-]+/g) ?? [];
      for (const term of terms) {
        if (identifiers.some((identifier) => contains(words(identifier), term))) {
          const where = index === 0 ? `${name} (file name)` : `${name}:${index}`;
          hits.push(`${where}: "${term.join(' ')}"`);
        }
      }
    });
  }
}

if (hits.length > 0) {
  console.error(`Avoided glossary terms (see GLOSSARY.md):\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`Glossary check passed (${terms.length} avoided terms).`);
