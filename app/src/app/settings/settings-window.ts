import { Component, DestroyRef, OnInit, afterNextRender, inject, viewChild } from '@angular/core';
import { Commands } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { loadLucide } from '../icon/lucide';
import { LayoutStore } from '../layout-store';
import { SnippetsStore } from '../snippets/snippets-store';
import { TitleBar } from '../title-bar/title-bar';
import { TooltipView } from '../tooltip/tooltip-view';
import { SettingsContent } from './settings-content';
import { SettingsStore } from './settings-store';

/**
 * The root of the Settings window (spec §27): the main window's title bar,
 * titled Settings, over the Settings content. Esc closes it (the backend
 * hides it, so it keeps its section). No CSS snippet applies here.
 */
@Component({
  selector: 'app-root',
  imports: [TitleBar, SettingsContent, TooltipView],
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    <app-title-bar />
    <app-settings-content />
    <app-tooltip />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
      background: var(--bg);
    }
    app-settings-content {
      border-top: 1px solid var(--line);
    }
  `,
})
export class SettingsWindow implements OnInit {
  private readonly commands = inject(Commands);
  private readonly store = inject(SettingsStore);
  private readonly config = inject(ConfigStore);
  private readonly snippets = inject(SnippetsStore);
  private readonly layout = inject(LayoutStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly content = viewChild.required(SettingsContent);

  constructor() {
    afterNextRender(() => {
      this.content().focusSelected();
      setTimeout(() => void loadLucide());
    });
  }

  ngOnInit(): void {
    void this.config.start();
    void this.snippets.start();
    void this.layout.start();
    void this.store.readCommandLine();
    const stop = this.commands.onSettingsShown(() => {
      void this.store.readCommandLine();
      this.content().focusSelected();
    });
    this.destroyRef.onDestroy(() => void stop.then((unlisten) => unlisten()));
  }

  protected close(): void {
    void this.commands.closeWindow();
  }
}
