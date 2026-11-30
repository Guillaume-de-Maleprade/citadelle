import { DOCUMENT, DestroyRef, Service, computed, inject, signal } from '@angular/core';

import { APP_WINDOW } from '../app-window';
import {
  Commands,
  ConfigFileError,
  SnippetCheck,
  SnippetsView,
  snippetStylingOff,
} from '../commands/commands';

/** The attribute naming the snippet a `<style>` element holds. */
const SNIPPET_ATTRIBUTE = 'data-snippet';

/**
 * The CSS snippets as the window sees them (see `GLOSSARY.md`): the Settings
 * list and the snippets' `<style>` elements, kept at the end of `<head>` so
 * they come after every built-in style, component styles included. Every
 * change replaces the view whole. The dark/light mode is never touched:
 * snippets target it with `:root[data-theme='light']` and the like.
 */
@Service()
export class SnippetsStore {
  private readonly commands = inject(Commands);
  private readonly head = inject(DOCUMENT).head;
  private readonly view = signal<SnippetsView | null>(null);
  /** Snippets style the main window only: the Settings window keeps the built-in look. */
  private readonly styled = inject(APP_WINDOW) === 'main';
  private styles: HTMLStyleElement[] = [];

  /** The last snippet action that failed (a save, Open folder, Check), shown in Settings. */
  readonly actionError = signal<string | null>(null);
  readonly snippets = computed(() => this.view()?.snippets ?? []);
  readonly bypassed = computed(() => this.view()?.bypassed ?? false);
  /** All snippets are suspended, a saved choice; each snippet keeps its own. */
  readonly suspended = computed(() => this.view()?.suspended ?? false);
  /** The list is in a dragged order; Reset order goes back to alphabetical. */
  readonly manualOrder = computed(() => this.view()?.manualOrder ?? false);
  readonly errors = computed<ConfigFileError[]>(() => this.view()?.errors ?? []);
  /** The last Check enabled snippets, by file; `null` before one, or after one failed. */
  readonly checks = signal<SnippetCheck[] | null>(null);
  readonly checking = signal(false);

  constructor() {
    // Styles added later (a component's on first render) would otherwise
    // come after the snippets.
    const observer = new MutationObserver(() => this.keepLast());
    observer.observe(this.head, { childList: true });
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      for (const style of this.styles) style.remove();
    });
  }

  /** Starts following changes, then loads the snippets. */
  async start(): Promise<void> {
    await this.commands.onSnippetsChanged((view) => this.apply(view));
    this.apply(await this.commands.loadSnippets());
  }

  /** Saves a snippet's activation; the change event applies it. */
  setEnabled(name: string, enabled: boolean): Promise<void> {
    return this.run(() => this.commands.setSnippetEnabled(name, enabled));
  }

  /** Suspends or resumes all snippets; the change event applies it. */
  setSuspended(suspended: boolean): Promise<void> {
    return this.run(() => this.commands.setSnippetsSuspended(suspended));
  }

  /** Moves the snippet at `from` to `to` and saves that order; the change event applies it. */
  async move(from: number, to: number): Promise<void> {
    const names = this.snippets().map((snippet) => snippet.name);
    if (from === to || !(from in names) || !(to in names)) return;
    const [moved] = names.splice(from, 1);
    names.splice(to, 0, moved);
    await this.run(() => this.commands.setSnippetOrder(names));
  }

  /** Returns to alphabetical order. */
  resetOrder(): Promise<void> {
    return this.run(() => this.commands.resetSnippetOrder());
  }

  openFolder(): Promise<void> {
    return this.run(() => this.commands.openSnippetsFolder());
  }

  /** Opens the developer tools, to find the part under the pointer. */
  inspect(): Promise<void> {
    return this.run(() => this.commands.openDevtools());
  }

  /** Runs `action`, reporting its failure in `actionError`. */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
      this.actionError.set(null);
    } catch (message) {
      this.actionError.set(String(message));
    }
  }

  /** Check enabled snippets: replaces the shown diagnostics; changes nothing else. */
  async check(): Promise<void> {
    this.checking.set(true);
    try {
      this.checks.set(await this.commands.checkSnippets());
      this.actionError.set(null);
    } catch (message) {
      this.checks.set(null);
      this.actionError.set(String(message));
    } finally {
      this.checking.set(false);
    }
  }

  private apply(view: SnippetsView): void {
    this.view.set(view);
    for (const style of this.styles) style.remove();
    // Suspended or bypassed, no update brings snippet styling back.
    const applied = snippetStylingOff(view) || !this.styled ? [] : view.applied;
    this.styles = applied.map((snippet) => {
      const style = this.head.ownerDocument.createElement('style');
      style.setAttribute(SNIPPET_ATTRIBUTE, snippet.name);
      // Text, never markup: the CSS can't end the element.
      style.textContent = snippet.css;
      return style;
    });
    this.head.append(...this.styles);
  }

  /** Moves the snippets back to the end of `<head>` when something came after them. */
  private keepLast(): void {
    const last = this.styles.at(-1);
    if (last && this.head.lastElementChild !== last) this.head.append(...this.styles);
  }
}
