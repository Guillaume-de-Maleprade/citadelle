import { isTextField } from '../keyboard/keymap';

/**
 * True when a right-click should keep the WebView's native edit menu: in a
 * text field, or on selected text, so copy and paste still work. Zone menus
 * yield to it too.
 */
export function wantsNativeMenu(event: MouseEvent): boolean {
  if (isTextField(event.target)) return true;
  const target = event.target;
  if (!(target instanceof Node)) return false;
  const selection = target.ownerDocument?.getSelection();
  if (!selection || selection.isCollapsed) return false;
  for (let i = 0; i < selection.rangeCount; i++) {
    if (onRange(target, selection.getRangeAt(i))) return true;
  }
  return false;
}

/**
 * Claims a right-click for a zone menu: stops it and hands it to `menu`,
 * unless `wantsNativeMenu` keeps it for the edit menu. Returns nothing, since
 * an Angular handler that returns false prevents the default.
 */
export function claimMenu(event: MouseEvent, menu: { emit(event: MouseEvent): void }): void {
  if (wantsNativeMenu(event)) return;
  event.preventDefault();
  event.stopPropagation();
  menu.emit(event);
}

/** True when `target` holds part of `range`, not just wraps all of it from outside. */
function onRange(target: Node, range: Range): boolean {
  const common = range.commonAncestorContainer;
  const wrapsFromOutside = target !== common && target.contains(common);
  return range.intersectsNode(target) && !wrapsFromOutside;
}

/**
 * Keeps the WebView's native menu (Back, Refresh, Save as, Print, Inspect)
 * from ever showing, except where `wantsNativeMenu` says it is the edit
 * menu. Zone menus open from their own handlers; anywhere else a
 * right-click opens nothing. Devtools stay on their keyboard shortcut.
 * Returns the function that removes the guard.
 */
export function blockNativeMenu(doc: Document): () => void {
  const guard = (event: MouseEvent): void => {
    if (!wantsNativeMenu(event)) event.preventDefault();
  };
  doc.addEventListener('contextmenu', guard);
  return () => doc.removeEventListener('contextmenu', guard);
}
