import { iconMarkup, loadLucide } from './lucide';
import { WINDOW_ICONS } from './window-icons';

describe('window icons', () => {
  it('draw before the full set loads', () => {
    // No test in this file loads the full set before this one runs.
    expect(iconMarkup('refresh-cw')).toContain('<path');
    expect(iconMarkup('panel-left-open')).toContain('<path');
    expect(iconMarkup('git-fork')).toBeNull();
  });

  it('match the vendored Lucide file, aliases drawn as their current icon', async () => {
    const lucide = await loadLucide();

    for (const [name, body] of Object.entries(WINDOW_ICONS)) {
      expect(lucide.current(name), name).not.toBeNull();
      expect(lucide.svg(name), name).toBe(
        `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`,
      );
    }
  });

  it('hold every pick the spec names, the play triangle and the window controls', () => {
    for (const name of [
      'play',
      'undo-2',
      'undo',
      'step-back',
      'eraser',
      'x',
      'chevron-down',
      'panel-left-open',
      'panel-left-close',
      'minus',
      'square',
    ]) {
      expect(Object.keys(WINDOW_ICONS), name).toContain(name);
    }
  });
});
