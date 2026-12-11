import type { TreeNode } from './branch-tree-store';

/** The ids of every folder under `node`, at every depth. */
const folderIds = (node: TreeNode): string[] =>
  node.children
    .filter((child) => child.kind === 'folder')
    .flatMap((folder) => [folder.id, ...folderIds(folder)]);

/** Whether `node` holds folders: only then its section row gets the
 * expand/collapse-all button (§19.2). */
export const hasFolders = (node: TreeNode): boolean =>
  node.children.some((child) => child.kind === 'folder');

/** Whether every folder in `section`, at every depth, is open. A section
 * without folders counts as open. */
export const allFoldersOpen = (section: TreeNode, expanded: ReadonlySet<string>): boolean =>
  folderIds(section).every((id) => expanded.has(id));

/** The section row button (§19.2): while any folder inside is closed, open the
 * section and every folder; once all are open, close every folder but leave
 * the section open. */
export function toggleAllFolders(section: TreeNode, expanded: ReadonlySet<string>): Set<string> {
  const open = !allFoldersOpen(section, expanded);
  const next = new Set(expanded).add(section.id);
  for (const id of folderIds(section))
    if (open) next.add(id);
    else next.delete(id);
  return next;
}
