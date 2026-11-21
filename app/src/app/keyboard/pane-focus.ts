import { Service, signal } from '@angular/core';

export type Pane = 'branches' | 'history' | 'details' | 'commit';

/** Focus command seam for the branch tree (#54) and the shell. A pane can
 * register a handler that opens it before focusing; dispose on destruction. */
@Service()
export class PaneFocus {
  readonly requested = signal<{ pane: Pane; sequence: number } | null>(null);
  /** Where focus goes back to when an overlay closes (the palette sets it
   * while open), so a command it runs can tell which pane the user was in. */
  returnTo: HTMLElement | null = null;
  private sequence = 0;
  private readonly handlers = new Map<Pane, () => void>();
  register(pane: Pane, focus: () => void): () => void {
    this.handlers.set(pane, focus);
    return () => {
      if (this.handlers.get(pane) === focus) this.handlers.delete(pane);
    };
  }
  focus(pane: Pane): void {
    const handler = this.handlers.get(pane);
    if (handler) handler();
    else this.requested.set({ pane, sequence: ++this.sequence });
  }
}
