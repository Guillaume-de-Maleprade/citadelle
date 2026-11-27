import { placedAction } from '../commands/mock-commands';
import { actionIcon, menuSide } from './action-face';

describe('action face', () => {
  it('shows the action icon, or the play triangle when it has none', () => {
    expect(actionIcon(placedAction({ icon: 'git-fork' }))).toBe('git-fork');
    expect(actionIcon(placedAction({ icon: null }))).toBe('play');
    expect(actionIcon(placedAction({ icon: '' }))).toBe('play');
  });

  it('puts the menu icon on the layout side, icon-only reading as icon-left', () => {
    expect(menuSide(placedAction({ layout: 'icon-left' }))).toBe('left');
    expect(menuSide(placedAction({ layout: 'icon-right' }))).toBe('right');
    expect(menuSide(placedAction({ layout: 'icon-only', icon: 'git-fork' }))).toBe('left');
  });
});
