import { blockNativeMenu } from './native-menu';

/** Right-clicks `target` the way the WebView does; true when the native menu would show. */
function nativeMenuShows(target: Element): boolean {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
  target.dispatchEvent(event);
  return !event.defaultPrevented;
}

describe('native WebView menu', () => {
  let release: () => void;
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <section class="zone"><p class="text">Some text</p></section>
      <input class="field" />
      <textarea class="area"></textarea>
      <div class="editable" contenteditable="true"><span class="inner">x</span></div>
    `;
    document.body.append(root);
    release = blockNativeMenu(document);
  });

  afterEach(() => {
    release();
    document.getSelection()?.removeAllRanges();
    root.remove();
  });

  it('never shows on an empty area or a zone without a menu', () => {
    expect(nativeMenuShows(root.querySelector('.zone')!)).toBe(false);
    expect(nativeMenuShows(document.body)).toBe(false);
  });

  it('still shows in text inputs, so copy and paste work', () => {
    expect(nativeMenuShows(root.querySelector('.field')!)).toBe(true);
    expect(nativeMenuShows(root.querySelector('.area')!)).toBe(true);
    expect(nativeMenuShows(root.querySelector('.inner')!)).toBe(true);
  });

  it('still shows on selected text, but not on unselected text beside it', () => {
    const text = root.querySelector('.text')!;
    const range = document.createRange();
    range.selectNodeContents(text);
    document.getSelection()!.addRange(range);

    expect(nativeMenuShows(text)).toBe(true);
    expect(nativeMenuShows(root.querySelector('.zone')!)).toBe(false);
  });

  it('stops blocking once released', () => {
    release();
    expect(nativeMenuShows(root.querySelector('.zone')!)).toBe(true);
  });
});
