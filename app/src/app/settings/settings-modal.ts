import { Component, ElementRef, afterRenderEffect, inject, viewChild } from '@angular/core';
import { Icon } from '../icon/icon';
import { SettingsContent } from './settings-content';
import { SettingsStore } from './settings-store';

/**
 * Settings as a modal over the main window (spec §27): the header ✕ and Esc
 * close it; focus starts on the selected section in the list.
 */
@Component({
  selector: 'app-settings-modal',
  imports: [Icon, SettingsContent],
  template: `
    @if (store.hooks.dialog() === 'settings') {
      <dialog
        data-ui="settings"
        aria-label="Settings"
        (cancel)="$event.preventDefault(); store.hooks.closeDialog()"
      >
        <header>
          <h2>Settings</h2>
          <button
            type="button"
            class="close"
            aria-label="Close settings"
            (click)="store.hooks.closeDialog()"
          >
            <app-icon name="x" />
          </button>
        </header>
        <app-settings-content />
      </dialog>
    }
  `,
  styleUrl: './settings-modal.css',
})
export class SettingsModal {
  protected readonly store = inject(SettingsStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly content = viewChild(SettingsContent);

  constructor() {
    afterRenderEffect(() => {
      this.store.hooks.dialog();
      const dialog = this.host.querySelector<HTMLDialogElement>('dialog');
      if (dialog && !dialog.open) {
        dialog.showModal();
        this.content()?.focusSelected();
      }
    });
  }
}
