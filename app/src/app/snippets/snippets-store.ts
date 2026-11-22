import { DOCUMENT, DestroyRef, Service, computed, inject, signal } from '@angular/core';

import { Commands, ConfigFileError, SnippetCheck, SnippetsView } from '../commands/commands';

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
  private styles: HTMLStyleElement[] = [];

  /** A snippet choice that failed to save, shown in Settings. */
  readonly saveError = signal<string | null>(null);
  readonly snippets = computed(() => this.view()?.snippets ?? []);
  readonly bypassed = computed(() => this.view()?.bypassed ?? false);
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
  async setEnabled(name: string, enabled: boolean): Promise<void> {
    try {
      await this.commands.setSnippetEnabled(name, enabled);
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  async openFolder(): Promise<void> {
    try {
      await this.commands.openSnippetsFolder();
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  /** Check enabled snippets: replaces the shown diagnostics; changes nothing else. */
  async check(): Promise<void> {
    this.checking.set(true);
    try {
      this.checks.set(await this.commands.checkSnippets());
      this.saveError.set(null);
    } catch (message) {
      this.checks.set(null);
      this.saveError.set(String(message));
    } finally {
      this.checking.set(false);
    }
  }

  private apply(view: SnippetsView): void {
    this.view.set(view);
    for (const style of this.styles) style.remove();
    this.styles = view.applied.map((snippet) => {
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
