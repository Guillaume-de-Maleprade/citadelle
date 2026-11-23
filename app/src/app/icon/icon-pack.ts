import { signal } from '@angular/core';

import { iconSvg, isIconName } from './built-in-icons';

/**
 * Icon packs (spec §13.4, ADR 0004): extra icons written `pack:name`, each
 * vendored at a pinned version in `assets/icon-packs/` (Iconify JSON) and
 * loaded on first use as its own chunk, never in the startup bundle. The
 * Rust side compiles its names in from the same file.
 */

/** The vendored file: SVG bodies, the pack's aliases, the pinned version. */
interface IconifyJson {
  info: { version: string };
  icons: Record<string, { body: string }>;
  aliases?: Record<string, { parent: string }>;
}

const LOADERS = {
  lucide: () => import('../../../../assets/icon-packs/lucide.json').then((m) => m.default),
} satisfies Record<string, () => Promise<IconifyJson>>;

export type PackName = keyof typeof LOADERS;

export const PACK_NAMES = Object.keys(LOADERS) as readonly PackName[];

/** The title the picker's tab shows for each pack. */
export const PACK_TITLES: Record<PackName, string> = { lucide: 'Lucide' };

export function isPackName(name: string): name is PackName {
  return Object.prototype.hasOwnProperty.call(LOADERS, name);
}

/** One loaded pack. */
export interface IconPack {
  readonly version: string;
  /** Current names, in the pack's order; aliases never show. */
  readonly names: readonly string[];
  /** Each current name's aliases. */
  readonly aliasesOf: ReadonlyMap<string, readonly string[]>;
  /** The current name for a current name or an alias; null when unknown. */
  current(name: string): string | null;
  /** The icon by current name or alias, single-tone; null when unknown. */
  svg(name: string): string | null;
}

function toPack(json: IconifyJson): IconPack {
  const aliases = json.aliases ?? {};
  const aliasesOf = new Map<string, string[]>();
  for (const [alias, { parent }] of Object.entries(aliases)) {
    aliasesOf.set(parent, [...(aliasesOf.get(parent) ?? []), alias]);
  }
  const has = (name: string) => Object.prototype.hasOwnProperty.call(json.icons, name);
  return {
    version: json.info.version,
    names: Object.keys(json.icons),
    aliasesOf,
    current(name) {
      if (has(name)) return name;
      const parent = Object.prototype.hasOwnProperty.call(aliases, name)
        ? aliases[name].parent
        : null;
      return parent !== null && has(parent) ? parent : null;
    },
    svg(name) {
      const current = this.current(name);
      if (current === null) return null;
      return `<svg viewBox="0 0 24 24" aria-hidden="true">${json.icons[current].body}</svg>`;
    },
  };
}

const loaded = signal<ReadonlyMap<PackName, IconPack>>(new Map());
const loading = new Map<PackName, Promise<IconPack>>();

/** Loads the pack once; every later call answers the same pack. */
export function loadPack(name: PackName): Promise<IconPack> {
  let promise = loading.get(name);
  if (!promise) {
    promise = LOADERS[name]().then((json) => {
      const pack = toPack(json as IconifyJson);
      loaded.update((packs) => new Map(packs).set(name, pack));
      return pack;
    });
    loading.set(name, promise);
  }
  return promise;
}

/** The pack if it has loaded (a signal read); starts loading it if not. */
export function loadedPack(name: PackName): IconPack | null {
  const pack = loaded().get(name) ?? null;
  if (!pack) void loadPack(name);
  return pack;
}

/** The current names whose name or an alias contains `query`, in pack order. */
export function packIconsMatching(pack: IconPack, query: string): readonly string[] {
  const words = query.trim().toLowerCase();
  if (!words) return pack.names;
  return pack.names.filter(
    (name) =>
      name.includes(words) || (pack.aliasesOf.get(name) ?? []).some((a) => a.includes(words)),
  );
}

/** An `icon =` value split at its pack prefix; a bare name has no pack. */
export function splitIcon(value: string): { pack: string | null; name: string } {
  const colon = value.indexOf(':');
  return colon < 0
    ? { pack: null, name: value }
    : { pack: value.slice(0, colon), name: value.slice(colon + 1) };
}

/** An empty 24 px drawing: what a pack icon shows while its pack loads. */
const BLANK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"></svg>';

/**
 * The icon an `icon =` value names as SVG markup: a bare name from the
 * client's own icons, or `pack:name`. While the pack loads it is
 * `BLANK_SVG`; null for a name nothing draws. Reads the loaded-packs signal.
 */
export function iconMarkup(value: string): string | null {
  const { pack, name } = splitIcon(value);
  if (pack === null) return isIconName(name) ? iconSvg(name) : null;
  if (!isPackName(pack)) return null;
  const source = loadedPack(pack);
  return source ? source.svg(name) : BLANK_SVG;
}
