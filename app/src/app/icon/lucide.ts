import { signal } from '@angular/core';

import { WINDOW_ICONS } from './window-icons';

/**
 * Lucide, the only icon set (spec §13.4, ADR 0005): vendored at a pinned
 * version in `assets/icon-packs/lucide.json` (Iconify JSON). The full set is
 * its own chunk, never in the startup bundle: `App` preloads it right after
 * the first frame. The window's own icons (`window-icons.ts`) draw before it
 * arrives. The Rust side compiles its names in from the same file.
 */

/** The vendored file: SVG bodies, Lucide's aliases, the pinned version. */
interface IconifyJson {
  info: { version: string };
  icons: Record<string, { body: string }>;
  aliases?: Record<string, { parent: string }>;
}

/** The loaded set. */
export interface LucideSet {
  readonly version: string;
  /** Current names, in Lucide's order; aliases never show. */
  readonly names: readonly string[];
  /** Each current name's aliases. */
  readonly aliasesOf: ReadonlyMap<string, readonly string[]>;
  /** The current name for a current name or an alias; null when unknown. */
  current(name: string): string | null;
  /** The icon by current name or alias as SVG markup; null when unknown. */
  svg(name: string): string | null;
}

const own = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

/** A body on Lucide's 24 px grid; stroke and fill come from `Icon`'s CSS. */
const wrap = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

function toSet(json: IconifyJson): LucideSet {
  const aliases = json.aliases ?? {};
  const aliasesOf = new Map<string, string[]>();
  for (const [alias, { parent }] of Object.entries(aliases)) {
    aliasesOf.set(parent, [...(aliasesOf.get(parent) ?? []), alias]);
  }
  return {
    version: json.info.version,
    names: Object.keys(json.icons),
    aliasesOf,
    current(name) {
      if (own(json.icons, name)) return name;
      const parent = own(aliases, name) ? aliases[name].parent : null;
      return parent !== null && own(json.icons, parent) ? parent : null;
    },
    svg(name) {
      const current = this.current(name);
      return current === null ? null : wrap(json.icons[current].body);
    },
  };
}

const loaded = signal<LucideSet | null>(null);
let loading: Promise<LucideSet> | null = null;

/** Loads the full set once; every later call answers the same set. */
export function loadLucide(): Promise<LucideSet> {
  loading ??= import('../../../../assets/icon-packs/lucide.json').then((module) => {
    const set = toSet(module.default as IconifyJson);
    loaded.set(set);
    return set;
  });
  return loading;
}

/** The full set if it has loaded (a signal read); starts loading it if not. */
export function loadedLucide(): LucideSet | null {
  const set = loaded();
  if (!set) void loadLucide();
  return set;
}

/**
 * The current names whose name or an alias contains `query`, ranked as
 * `citadelle icons` ranks them: an exact match first, then names that start
 * with it, then names that contain it, then alias hits, each group in
 * Lucide's order. An empty query lists every icon.
 */
export function lucideIconsMatching(set: LucideSet, query: string): readonly string[] {
  const words = query.trim().toLowerCase();
  if (!words) return set.names;
  const rank = (name: string): number | null => {
    if (name === words) return 0;
    if (name.startsWith(words)) return 1;
    if (name.includes(words)) return 2;
    return (set.aliasesOf.get(name) ?? []).some((a) => a.includes(words)) ? 3 : null;
  };
  const groups: string[][] = [[], [], [], []];
  for (const name of set.names) {
    const at = rank(name);
    if (at !== null) groups[at].push(name);
  }
  return groups.flat();
}

/**
 * The icon `name` (a Lucide name or alias) as SVG markup: at once for the
 * window's own icons, from the full set once it has loaded. Null while it
 * loads and for a name Lucide lacks. Reads the loaded-set signal.
 */
export function iconMarkup(name: string): string | null {
  if (own(WINDOW_ICONS, name)) return wrap(WINDOW_ICONS[name]);
  return loadedLucide()?.svg(name) ?? null;
}
