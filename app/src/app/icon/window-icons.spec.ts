import { iconMarkup, loadLucide } from './lucide';
import { WINDOW_ICONS } from './window-icons';

describe('window icons', () => {
  it('draw from the startup set, needing nothing from the full set', () => {
    // Other test files may have loaded the full set already, so this checks
    // the markup comes from WINDOW_ICONS, which ships in the startup bundle.
    for (const name of ['refresh-cw', 'panel-left-open', 'trash-2']) {
      expect(iconMarkup(name), name).toBe(
        `<svg viewBox="0 0 24 24" aria-hidden="true">${WINDOW_ICONS[name]}</svg>`,
      );
    }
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
