import { Selection } from '../commands/commands';
import { span } from '../runs/fuzzy';

export interface SearchEntry {
  id: string;
  label: string;
  description: string | null;
  greyed: string | null;
}

/** Runnable before greyed, label before description, tighter match first.
 * Empty query: session recents, then alphabetical. IDs are never searched. */
export function rankEntries<T extends SearchEntry>(
  query: string,
  entries: readonly T[],
  recents: readonly string[],
): T[] {
  const q = query.toLowerCase();
  return entries
    .map((entry) => {
      const label = q ? span(q, entry.label.toLowerCase()) : 0;
      const description =
        q && label === null ? span(q, (entry.description ?? '').toLowerCase()) : null;
      return { entry, match: label ?? description, field: label === null ? 1 : 0 };
    })
    .filter((row) => row.match !== null)
    .sort((a, b) => {
      const runnable = Number(a.entry.greyed !== null) - Number(b.entry.greyed !== null);
      if (runnable) return runnable;
      if (q)
        return (
          a.field - b.field || a.match! - b.match! || a.entry.label.localeCompare(b.entry.label)
        );
      const recent = (id: string) => {
        const i = recents.slice(0, 5).indexOf(id);
        return i < 0 ? 5 : i;
      };
      return recent(a.entry.id) - recent(b.entry.id) || a.entry.label.localeCompare(b.entry.label);
    })
    .map((row) => row.entry);
}

export function selectionHeader(selection: Selection): string {
  const names = (items: string[]) =>
    items.slice(0, 3).join(', ') + (items.length > 3 ? ` +${items.length - 3} more` : '');
  switch (selection.kind) {
    case 'nothing':
      return 'Nothing selected';
    case 'branch':
      return `branch · ${selection.branch}`;
    case 'commits':
      return selection.shas.length
        ? `${selection.shas.length === 1 ? 'commit' : `${selection.shas.length} commits`} · ${names(selection.shas.map((sha) => sha.slice(0, 7)))}`
        : 'Nothing selected';
    case 'files':
      if (!selection.files.length) return 'Nothing selected';
      return `${selection.files.length === 1 ? 'file' : `${selection.files.length} files`} · ${names(selection.files)}${selection.sha ? ` in ${selection.sha.slice(0, 7)}` : ''}`;
  }
}
