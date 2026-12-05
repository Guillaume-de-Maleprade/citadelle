import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';

import { Commands } from '../commands/commands';
import { Tooltip } from '../tooltip/tooltip';
import { Inline, parseReleaseNotes } from './release-notes';

/**
 * Release notes as formatted text (#203), from the small reader in
 * `release-notes.ts`. Angular escapes every piece, and links open in the
 * default browser, never in the app window. Swap this component to change
 * the Markdown renderer.
 */
@Component({
  selector: 'app-release-notes',
  template: `
    <ng-template #line let-inlines>
      @for (inline of inlines; track $index) {
        @switch (inline.kind) {
          @case ('strong') {
            <strong>{{ inline.text }}</strong>
          }
          @case ('code') {
            <code>{{ inline.text }}</code>
          }
          @case ('link') {
            <a [href]="inline.href" [appTooltip]="inline.href" (click)="open($event, inline)">{{
              inline.text
            }}</a>
          }
          @default {
            <!-- A span, so the template's line breaks never add spaces around the text. -->
            <span>{{ inline.text }}</span>
          }
        }
      }
    </ng-template>
    @for (block of blocks(); track $index) {
      @switch (block.kind) {
        @case ('heading') {
          <h3><ng-container *ngTemplateOutlet="line; context: { $implicit: block.inlines }" /></h3>
        }
        @case ('list') {
          <ul>
            @for (item of block.items; track $index) {
              <li><ng-container *ngTemplateOutlet="line; context: { $implicit: item }" /></li>
            }
          </ul>
        }
        @case ('paragraph') {
          <p><ng-container *ngTemplateOutlet="line; context: { $implicit: block.inlines }" /></p>
        }
      }
    }
  `,
  imports: [NgTemplateOutlet, Tooltip],
  styles: `
    :host {
      display: block;
      font-size: 13px;
      line-height: 1.5;
    }
    h3 {
      margin: 0 0 4px;
      font-size: 13px;
    }
    h3:not(:first-child) {
      margin-top: 10px;
    }
    p,
    ul {
      margin: 0 0 6px;
    }
    ul {
      padding-left: 18px;
    }
    code {
      font: 12px var(--mono);
    }
    a {
      color: var(--accent);
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
  `,
})
export class ReleaseNotes {
  readonly markdown = input.required<string>();
  protected readonly blocks = computed(() => parseReleaseNotes(this.markdown()));
  private readonly commands = inject(Commands);

  protected open(event: MouseEvent, link: Extract<Inline, { kind: 'link' }>): void {
    event.preventDefault();
    void this.commands.openLink(link.href);
  }
}
