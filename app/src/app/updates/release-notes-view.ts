import { Component, OnDestroy, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

import { Commands } from '../commands/commands';
import { TooltipStore } from '../tooltip/tooltip-store';
import { renderReleaseNotes } from './release-notes';

/**
 * Release notes as formatted text (#224). `renderReleaseNotes` already
 * cleans the HTML with DOMPurify, so Angular's own sanitizer is skipped.
 * Links open in the default browser, never in the app window, and show
 * their URL in the window's tooltip.
 *
 * The HTML is not part of the template, so the styles are global, scoped
 * by the element name.
 */
@Component({
  selector: 'app-release-notes',
  template: '',
  encapsulation: ViewEncapsulation.None,
  host: {
    '[innerHTML]': 'html()',
    '(click)': 'open($event)',
    '(mouseover)': 'hover($event)',
    '(mouseout)': 'leave($event)',
    '(pointerdown)': 'hide()',
  },
  styles: `
    app-release-notes {
      display: block;
      font-size: 13px;
      line-height: 1.5;
      h1,
      h2,
      h3,
      h4,
      h5,
      h6 {
        margin: 0 0 4px;
        font-size: 13px;
      }
      :is(h1, h2, h3, h4, h5, h6):not(:first-child) {
        margin-top: 10px;
      }
      p,
      ul,
      ol,
      pre,
      table,
      blockquote {
        margin: 0 0 6px;
      }
      li > :is(ul, ol) {
        margin: 0;
      }
      ul,
      ol {
        padding-left: 18px;
      }
      code {
        font: 12px var(--mono);
      }
      pre {
        padding: 6px 8px;
        overflow-x: auto;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--panel);
      }
      table {
        border-collapse: collapse;
      }
      th,
      td {
        padding: 2px 8px;
        border: 1px solid var(--line);
        text-align: left;
      }
      th {
        background: var(--panel);
      }
      blockquote {
        padding-left: 8px;
        border-left: 2px solid var(--line);
        color: var(--muted);
      }
      hr {
        border: 0;
        border-top: 1px solid var(--line);
      }
      a {
        color: var(--accent);
        text-decoration: none;
      }
      a:hover {
        text-decoration: underline;
      }
    }
  `,
})
export class ReleaseNotes implements OnDestroy {
  readonly markdown = input.required<string>();
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly html = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(renderReleaseNotes(this.markdown())),
  );
  private readonly commands = inject(Commands);
  private readonly tooltips = inject(TooltipStore);
  /** The link under the pointer, whose tooltip shows or waits to show. */
  private hovered: HTMLAnchorElement | null = null;

  protected open(event: MouseEvent): void {
    const link = linkAt(event);
    if (!link) return;
    event.preventDefault();
    void this.commands.openLink(link.getAttribute('href')!);
  }

  protected hover(event: MouseEvent): void {
    const link = linkAt(event);
    if (!link || link === this.hovered) return;
    this.hide();
    this.hovered = link;
    this.tooltips.hover(link, link.getAttribute('href')!);
  }

  protected leave(event: MouseEvent): void {
    if (this.hovered && !this.hovered.contains(event.relatedTarget as Node | null)) this.hide();
  }

  protected hide(): void {
    if (this.hovered) this.tooltips.leave(this.hovered);
    this.hovered = null;
  }

  ngOnDestroy(): void {
    this.hide();
  }
}

/** The notes link under the pointer, if any. */
function linkAt(event: MouseEvent): HTMLAnchorElement | null {
  return (event.target as Element | null)?.closest?.('a[href]') ?? null;
}
