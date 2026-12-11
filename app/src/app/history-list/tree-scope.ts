import { BranchTreeSnapshot, Commands, HistoryScope } from '../commands/commands';
import { shownRefs } from '../branch-tree/branch-visibility';
import { SavedTreeState } from '../branch-tree/saved-tree-state';
import { sharedRead } from '../shared-read';

/**
 * The branch tree read and the history scope it resolves to with the saved
 * pins and branch visibility rules (spec §14).
 */
export class TreeScope {
  /** The branch tree read in flight, shared by the history and the tree. */
  private readonly reading = new Map<'tree', Promise<BranchTreeSnapshot>>();

  constructor(
    private readonly commands: Commands,
    private readonly saved: SavedTreeState,
  ) {}

  /** The branch tree; a read in flight is shared, so the tree and the history read it once. */
  readTree(): Promise<BranchTreeSnapshot> {
    return sharedRead(this.reading, 'tree', () => this.commands.branchTree());
  }

  /** The scope the branch tree resolves to now, once the saved state is read. */
  async read(): Promise<HistoryScope> {
    const [tree] = await Promise.all([this.readTree(), this.saved.loaded()]);
    return this.of(tree);
  }

  /** The scope `tree` resolves to with the saved pins and branch visibility rules. */
  of(tree: BranchTreeSnapshot): HistoryScope {
    return { tips: shownRefs(this.saved.visibilityOf(tree)) };
  }
}
