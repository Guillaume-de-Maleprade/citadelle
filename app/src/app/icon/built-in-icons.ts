/**
 * The client's own icons (spec §13.4): line icons on a 24 px grid, drawn from
 * scratch. Each icon is its line (`d`) plus a duotone layer (`duo`): a soft
 * accent fill drawn behind the line. Stroke and fill come from CSS. Keep the
 * names in sync with `BUILT_IN` in `crates/citadelle-core/src/icons.rs`.
 * Icon packs (`pack:name`) live in `icon-pack.ts`.
 */
const ICONS = {
  fetch: {
    d: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
    duo: '<circle cx="12" cy="12" r="8"/>',
  },
  pull: {
    d: '<path d="M12 3v11"/><path d="M7.5 9.5 12 14l4.5-4.5"/><path d="M4 16v4h16v-4"/>',
    duo: '<path d="M4 16h16v4H4z"/>',
  },
  push: {
    d: '<path d="M12 20V9"/><path d="M7.5 13.5 12 9l4.5 4.5"/><path d="M4 4h16"/>',
    duo: '<path d="M4 4h16v3H4z"/>',
  },
  branch: {
    d: '<circle cx="7" cy="5.5" r="2.2"/><circle cx="7" cy="18.5" r="2.2"/><circle cx="17" cy="7.5" r="2.2"/><path d="M7 7.7v8.6"/><path d="M17 9.7c0 4-4 3.5-8.4 7.4"/>',
    duo: '<circle cx="17" cy="7.5" r="3"/>',
  },
  commit: {
    d: '<circle cx="12" cy="12" r="3.8"/><path d="M2.5 12h5.7M16.3 12h5.2"/>',
    duo: '<circle cx="12" cy="12" r="3.8"/>',
  },
  merge: {
    d: '<circle cx="7" cy="5.5" r="2.2"/><circle cx="7" cy="18.5" r="2.2"/><circle cx="17" cy="12" r="2.2"/><path d="M7 7.7v8.6"/><path d="M7.5 7.8c1.5 3 4 4.2 7.3 4.2"/>',
    duo: '<circle cx="17" cy="12" r="3"/>',
  },
  rebase: {
    d: '<circle cx="7" cy="18.5" r="2.2"/><circle cx="7" cy="10" r="2.2"/><circle cx="17" cy="5.5" r="2.2"/><path d="M7 12.2v4.1"/><path d="M9.2 10h3.3a4.5 4.5 0 0 0 4.5-4.5"/><path d="m12.5 7.6 2.2 2.4-2.2 2.4"/>',
    duo: '<circle cx="17" cy="5.5" r="3"/>',
  },
  stash: {
    d: '<path d="M4 6h16v4H4z"/><path d="M5.5 10v9h13v-9"/><path d="M10 14h4"/>',
    duo: '<path d="M5.5 10h13v9h-13z"/>',
  },
  tag: {
    d: '<path d="M3.5 12.5V3.5h9l8 8-9 9z"/><circle cx="8" cy="8" r="1.4"/>',
    duo: '<path d="M3.5 12.5V3.5h9l8 8-9 9z"/>',
  },
  stage: {
    d: '<path d="M12 5v14M5 12h14"/>',
    duo: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
  },
  unstage: {
    d: '<path d="M5 12h14"/>',
    duo: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
  },
  discard: {
    d: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    duo: '<circle cx="14.5" cy="14.5" r="5.5"/>',
  },
  file: {
    d: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    duo: '<path d="M6 3h8l4 4v14H6z"/>',
  },
  repo: {
    d: '<path d="M3 6.5h6l2 2h10V19H3z"/>',
    duo: '<path d="M3 8.5h18V19H3z"/>',
  },
  search: {
    d: '<circle cx="11" cy="11" r="6.2"/><path d="m20 20-4.6-4.6"/>',
    duo: '<circle cx="11" cy="11" r="6.2"/>',
  },
  run: {
    d: '<path d="M8 5.5v13l10-6.5z"/>',
    duo: '<path d="M8 5.5v13l10-6.5z"/>',
  },
  shield: {
    d: '<path d="M12 3 19.5 6v5.5c0 4.8-3.3 8-7.5 9.5-4.2-1.5-7.5-4.7-7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
    duo: '<path d="M12 3 19.5 6v5.5c0 4.8-3.3 8-7.5 9.5-4.2-1.5-7.5-4.7-7.5-9.5V6z"/>',
  },
  warning: {
    d: '<path d="M12 3.5 21.5 20h-19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
    duo: '<path d="M12 3.5 21.5 20h-19z"/>',
  },
  copy: {
    d: '<path d="M8.5 8.5h11.5V20H8.5z"/><path d="M15.5 8.5V4H4v11.5h4.5"/>',
    duo: '<path d="M8.5 8.5h11.5V20H8.5z"/>',
  },
  undo: {
    d: '<path d="M9 5 4 10l5 5"/><path d="M4 10h10a6 6 0 0 1 0 12"/>',
    duo: '',
  },
  edit: {
    d: '<path d="M4 20h4.2L19.5 8.7l-4.2-4.2L4 15.8z"/><path d="m13.5 6.3 4.2 4.2"/>',
    duo: '<path d="M4 20h4.2L19.5 8.7l-4.2-4.2L4 15.8z"/>',
  },
  ai: {
    d: '<path d="M11 3.5 12.8 9l5.7 1.8-5.7 1.8L11 18.2l-1.8-5.6-5.7-1.8L9.2 9z"/><path d="M18.5 15.5v4M16.5 17.5h4"/>',
    duo: '<path d="M11 3.5 12.8 9l5.7 1.8-5.7 1.8L11 18.2l-1.8-5.6-5.7-1.8L9.2 9z"/>',
  },
  sparkles: {
    d: '<path d="M9.5 6 11 10.5l4.5 1.5-4.5 1.5L9.5 18 8 13.5 3.5 12 8 10.5z"/><path d="m17.5 3 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/><path d="m17.5 15.5.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
    duo: '<path d="M9.5 6 11 10.5l4.5 1.5-4.5 1.5L9.5 18 8 13.5 3.5 12 8 10.5z"/>',
  },
  history: {
    d: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    duo: '<circle cx="12" cy="12" r="8.5"/>',
  },
  settings: {
    d: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    duo: '<circle cx="15" cy="7" r="3"/>',
  },
  sun: {
    d: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    duo: '<circle cx="12" cy="12" r="4"/>',
  },
  moon: {
    d: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z"/>',
    duo: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z"/>',
  },
  chevron: { d: '<path d="m7 10 5 5 5-5"/>', duo: '' },
  check: { d: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', duo: '' },
  close: { d: '<path d="M6 6l12 12M18 6 6 18"/>', duo: '' },
  external: {
    d: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
    duo: '',
  },
  terminal: {
    d: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 8.5h18"/><path d="m7 12 2.5 2L7 16"/><path d="M12 16h4"/>',
    duo: '<path d="M3 8.5h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  },
  checkout: {
    d: '<circle cx="12" cy="5.5" r="2.2"/><path d="M12 7.7V20"/><path d="m8 16 4 4 4-4"/>',
    duo: '<circle cx="12" cy="5.5" r="3"/>',
  },
  'cherry-pick': {
    d: '<circle cx="7.5" cy="16.5" r="3.5"/><circle cx="16.5" cy="17.5" r="3"/><path d="M7.5 13c1-4 3.5-7 7.5-9"/><path d="M16.5 14.5c-.5-4-1-7.5-1.5-10.5"/><path d="M15 4c1.5-.5 3.5 0 4.5 1.5"/>',
    duo: '<circle cx="7.5" cy="16.5" r="3.5"/>',
  },
  reset: {
    d: '<circle cx="7" cy="12" r="2.2"/><path d="M9.2 12H21"/><path d="M13 7.5 8.5 12"/><path d="M4 4v16"/>',
    duo: '<circle cx="7" cy="12" r="3"/>',
  },
  trash: {
    d: '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
    duo: '<path d="M6 7h12l-1 13H7z"/>',
  },
  unstash: {
    d: '<path d="M4 6h16v4H4z"/><path d="M5.5 10v9h13v-9"/><path d="M12 17.5v-5"/><path d="m9.8 14.5 2.2-2.2 2.2 2.2"/>',
    duo: '<path d="M5.5 10h13v9h-13z"/>',
  },
  'diff-unified': {
    d: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 9h8M8 12h8M8 15h5"/>',
    duo: '<path d="M4 10.5h16v3H4z"/>',
  },
  'diff-split': {
    d: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M12 4v16"/><path d="M6.5 9h3M6.5 12h3M14.5 9h3M14.5 15h3"/>',
    duo: '<path d="M12 4h6a2.5 2.5 0 0 1 2.5 2.5v11A2.5 2.5 0 0 1 18 20h-6z"/>',
  },
  wrap: {
    d: '<path d="M4 6h16"/><path d="M4 12h13a3 3 0 0 1 0 6h-4"/><path d="m15 15.5-2.5 2.5 2.5 2.5"/><path d="M4 18h5"/>',
    duo: '<path d="M17 12a3 3 0 0 1 0 6h-4v-6z"/>',
  },
  'collapse-all': {
    d: '<path d="m7 3.5 5 5 5-5"/><path d="m7 20.5 5-5 5 5"/><path d="M4 12h16"/>',
    duo: '<path d="M7 3.5h10l-5 5z"/><path d="M7 20.5h10l-5-5z"/>',
  },
  'expand-all': {
    d: '<path d="m7 8.5 5-5 5 5"/><path d="m7 15.5 5 5 5-5"/><path d="M4 12h16"/>',
    duo: '<path d="M7 8.5h10l-5-5z"/><path d="M7 15.5h10l-5 5z"/>',
  },
} satisfies Record<string, { d: string; duo: string }>;

/** A name the client's own icons draw; the names `icon =` accepts. */
export type IconName = keyof typeof ICONS;

export const ICON_NAMES = Object.keys(ICONS) as readonly IconName[];

/** The icons whose name contains `query`, in set order; every icon for an empty query. */
export function iconsMatching(query: string): readonly IconName[] {
  const words = query.trim().toLowerCase();
  return words ? ICON_NAMES.filter((name) => name.includes(words)) : ICON_NAMES;
}

/** Whether `name` is in the set. An unknown name is a config error (§13.4). */
export function isIconName(name: string): name is IconName {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}

/** The icon as SVG markup: the duotone layer first, the line on top. */
export function iconSvg(name: IconName): string {
  const { d, duo } = ICONS[name];
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><g class="duo">${duo}</g>${d}</svg>`;
}
