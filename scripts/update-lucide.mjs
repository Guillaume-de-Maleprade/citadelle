// Regenerates the vendored Lucide icons (spec §13.4, ADR 0004, ADR 0005) for a
// hand-made upgrade:  node scripts/update-lucide.mjs [version]
//
// Writes assets/icon-packs/lucide.json in the Iconify JSON format: each icon's
// SVG body without stroke styling (the client draws Lucide's 2 px stroke itself),
// Lucide's aliases, and the pinned version in `info.version`. Also refreshes
// Lucide's license in assets/THIRD-PARTY-NOTICES.txt. Upgrading Lucide can
// drop or rename names; keep every alias Lucide ships so old configs load.

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cdn = 'https://cdn.jsdelivr.net/npm';

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.text();
}

async function latestVersion() {
  const meta = JSON.parse(await fetchText('https://registry.npmjs.org/lucide-static/latest'));
  return meta.version;
}

const escape = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** One icon node list (`[["path", {d: …}], …]`) as SVG markup. */
function body(nodes) {
  return nodes
    .map(([tag, attrs]) => {
      const list = Object.entries(attrs)
        .filter(([name]) => name !== 'key')
        .map(([name, value]) => ` ${name}="${escape(value)}"`)
        .join('');
      return `<${tag}${list}/>`;
    })
    .join('');
}

/** Lucide's aliases: the dynamic-import keys that load another icon's file. */
function aliases(dynamicImports, names) {
  const found = {};
  for (const [, alias, file] of dynamicImports.matchAll(
    /"([a-z0-9-]+)": \(\) => import\('\.\/icons\/([a-z0-9-]+)\.mjs'\)/g,
  )) {
    if (alias !== file && names.has(file) && !names.has(alias)) found[alias] = { parent: file };
  }
  return found;
}

async function main() {
  const version = process.argv[2] ?? (await latestVersion());
  const nodes = JSON.parse(await fetchText(`${cdn}/lucide-static@${version}/icon-nodes.json`));
  const dynamicImports = await fetchText(
    `${cdn}/lucide-react@${version}/dist/esm/dynamicIconImports.mjs`,
  );
  const license = await fetchText(`${cdn}/lucide-static@${version}/LICENSE`);

  const names = Object.keys(nodes).sort();
  // Dropping the aliases would break configs that use old names (ADR 0004).
  const found = aliases(dynamicImports, new Set(names));
  if (names.length === 0 || Object.keys(found).length === 0) {
    throw new Error(`lucide ${version}: ${names.length} icons, no aliases found; not writing`);
  }
  const icons = Object.fromEntries(names.map((name) => [name, { body: body(nodes[name]) }]));
  const pack = {
    prefix: 'lucide',
    info: {
      name: 'Lucide',
      version,
      author: { name: 'Lucide Contributors', url: 'https://lucide.dev' },
      license: { title: 'ISC', spdx: 'ISC', url: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE' },
      total: names.length,
    },
    width: 24,
    height: 24,
    icons,
    aliases: found,
  };
  await writeFile(join(root, 'assets/icon-packs/lucide.json'), JSON.stringify(pack) + '\n');

  const noticesPath = join(root, 'assets/THIRD-PARTY-NOTICES.txt');
  const notices = await readFile(noticesPath, 'utf8');
  const block = /(-{3} BEGIN Lucide -{3}\r?\n)[\s\S]*?(-{3} END Lucide -{3})/;
  if (!block.test(notices)) throw new Error(`${noticesPath}: no Lucide block`);
  const section = `Lucide ${version} (https://lucide.dev), the client's icons\n\n${license.trim()}\n`;
  await writeFile(noticesPath, notices.replace(block, (_, start, end) => start + section + end));

  console.log(
    `lucide ${version}: ${names.length} icons, ${Object.keys(pack.aliases).length} aliases`,
  );
}

await main();
