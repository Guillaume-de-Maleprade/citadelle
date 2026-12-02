/** Ready-made views for tests: shape them with `changes`. */

import { ConfigView, DEFAULT_SETTINGS, EditorView, PlacedAction, SnippetsView } from './commands';

/** A runnable toolbar action; pass `changes` to shape it. */
export function placedAction(changes: Partial<PlacedAction> = {}): PlacedAction {
  return {
    id: 'fetch',
    layer: 'builtIn',
    overriddenBy: [],
    fieldSources: {},
    entryLine: null,
    label: 'Fetch',
    description: null,
    command: 'git fetch --all --prune',
    places: ['toolbar'],
    multi: false,
    inputs: [],
    confirm: null,
    icon: null,
    layout: 'icon-left',
    shortcut: null,
    enabled: true,
    output: 'log',
    timeout: null,
    ai: false,
    detach: false,
    untrusted: false,
    resolved: 'git fetch --all --prune',
    greyed: null,
    unreviewed: false,
    ...changes,
  };
}

/** An editor check with nothing to report and a runnable preview. */
export function editorViewWith(changes: Partial<EditorView> = {}): EditorView {
  return {
    errors: {},
    warnings: {},
    alwaysGreyed: [],
    unfillable: [],
    overrideFields: null,
    preview: { parts: [{ kind: 'text', text: 'make' }], status: 'Runnable' },
    ...changes,
  };
}

/** A config view with defaults and no actions or errors. */
export function configView(changes: Partial<ConfigView> = {}): ConfigView {
  return {
    settings: { ...DEFAULT_SETTINGS },
    actions: [],
    errors: [],
    warnings: [],
    repoFile: null,
    unreviewed: [],
    ...changes,
  };
}

/** A snippets view with no snippets, neither bypassed nor suspended. */
export function snippetsView(changes: Partial<SnippetsView> = {}): SnippetsView {
  return {
    folder: 'C:/Citadelle/snippets',
    snippets: [],
    applied: [],
    bypassed: false,
    suspended: false,
    manualOrder: false,
    errors: [],
    ...changes,
  };
}
