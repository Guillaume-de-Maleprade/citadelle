import { Service } from '@angular/core';

/**
 * A store's part of the window's view of the open repo, which a tab keeps
 * while another tab shows (`docs/spec/tabs.md`).
 */
export interface ViewPart<T> {
  /** The part as it stands, to give back when the tab shows again. */
  save(): T;
  /** Shows a kept part again, as it was; the refresh after it reads the repo. */
  restore(saved: T): void;
  /** Another repo (or none) shows with nothing kept: empty the part and read `root`. */
  reset(root: string | null): void;
}

/** Each part's kept state, by part name. */
export type KeptView = ReadonlyMap<string, unknown>;

/**
 * The parts of the repo view (zones, branch tree, operation…). `RepoStore`
 * switches them all at once when the shown repo changes, synchronously, so
 * no part shows one repo while another shows the next.
 */
@Service()
export class RepoViews {
  private readonly parts = new Map<string, ViewPart<unknown>>();
  /** The repo shown now; a part registering late reads it at once. */
  private root: string | null = null;

  register<T>(name: string, part: ViewPart<T>): void {
    this.parts.set(name, part as ViewPart<unknown>);
    if (this.root !== null) part.reset(this.root);
  }

  /** Every part as it stands. */
  save(): KeptView {
    return new Map([...this.parts].map(([name, part]) => [name, part.save()]));
  }

  /** The repo at `root` (or none) shows: each part restored from `kept`, or reset. */
  switchTo(root: string | null, kept: KeptView | null): void {
    this.root = root;
    for (const [name, part] of this.parts) {
      if (root !== null && kept?.has(name)) part.restore(kept.get(name));
      else part.reset(root);
    }
  }
}
