import { placedAction } from '../commands/mock-commands';
import { actionIcon, menuSide } from './action-face';

describe('action face', () => {
  it('shows the action icon, or the play triangle when it has none or an unknown one', () => {
    expect(actionIcon(placedAction({ icon: 'push' }))).toBe('push');
    expect(actionIcon(placedAction({ icon: null }))).toBe('run');
    expect(actionIcon(placedAction({ icon: 'material:home' }))).toBe('run');
    expect(actionIcon(placedAction({ icon: 'rocket' }))).toBe('run');
    expect(actionIcon(placedAction({ icon: 'lucide:git-fork' }))).toBe('lucide:git-fork');
  });

  it('puts the menu icon on the layout side, icon-only reading as icon-left', () => {
    expect(menuSide(placedAction({ layout: 'icon-left' }))).toBe('left');
    expect(menuSide(placedAction({ layout: 'icon-right' }))).toBe('right');
    expect(menuSide(placedAction({ layout: 'icon-only', icon: 'push' }))).toBe('left');
  });
});
