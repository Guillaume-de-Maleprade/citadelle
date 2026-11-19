import { Component, computed, input } from '@angular/core';

import type { Action } from '../commands/commands';
import { actionIcon } from './action-face';
import { Icon } from './icon';

/**
 * An action's button content laid out as its `layout` says (spec §20): icon
 * then label, label then icon, or the icon alone.
 */
@Component({
  selector: 'app-action-face',
  imports: [Icon],
  host: { style: 'display: contents' },
  template: `
    @if (action().layout !== 'icon-right') {
      <app-icon [name]="icon()" />
    }
    @if (action().layout !== 'icon-only') {
      <span class="face-label">{{ action().label }}</span>
    }
    @if (action().layout === 'icon-right') {
      <app-icon [name]="icon()" />
    }
  `,
})
export class ActionFace {
  readonly action = input.required<Pick<Action, 'icon' | 'label' | 'layout'>>();
  protected readonly icon = computed(() => actionIcon(this.action()));
}
